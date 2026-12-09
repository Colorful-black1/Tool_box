import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scrypt
} from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { mkdir, mkdtemp, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Writable } from 'node:stream'
import { gzipSync, gunzipSync } from 'node:zlib'

import { KB_MAX_FILE_BYTES } from '../../../shared/knowledge-base'
import {
  MIGRATION_FORMAT_VERSION,
  MIGRATION_MAX_BUNDLE_BYTES,
  MIGRATION_MAX_ENTRIES,
  MIGRATION_MAX_JSON_ENTRY_BYTES
} from '../../../shared/migration'
import type { MigrationCategory } from '../../../shared/migration'

const MAGIC = Buffer.from('TBXM1\n')
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BYTES = 16
const KEY_BYTES = 32
const MAX_PUBLIC_HEADER_BYTES = 64 * 1024
const MAX_PRIVATE_HEADER_BYTES = 8 * 1024 * 1024
const SCRYPT_N = 32_768
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_MAX_MEM = 128 * 1024 * 1024
const HEADER_AAD = Buffer.from('toolbox:migration:header:v1')

export interface MigrationBundleEntry {
  name: string
  kind: 'json' | 'file'
  encoding: 'gzip' | 'none'
  plaintextBytes: number
  sha256: string
  iv: string
  cipherBytes: number
}

export interface MigrationBundleHeader {
  version: 1
  appVersion: string
  schemaVersion: number
  createdAtMs: number
  categories: MigrationCategory[]
  entries: MigrationBundleEntry[]
}

interface MigrationPublicHeader {
  format: 'toolbox-migration'
  version: 1
  kdf: {
    name: 'scrypt'
    N: number
    r: number
    p: number
    salt: string
  }
  headerIv: string
  headerCipherBytes: number
}

interface StoredEntry {
  meta: MigrationBundleEntry
  blobPath: string
}

interface EntryLocation {
  entry: MigrationBundleEntry
  offset: number
}

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

function isSafeInteger(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function assertEntryName(name: string): void {
  if (
    !name ||
    name.length > 512 ||
    name.startsWith('/') ||
    name.includes('\\') ||
    !/^[A-Za-z0-9._/-]+$/.test(name) ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error('迁移包条目名无效')
}

function entryAad(name: string): Buffer {
  return Buffer.from(`toolbox:migration:entry:${name}`)
}

function deriveKey(
  passphrase: string,
  salt: Buffer,
  kdf = { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      passphrase,
      salt,
      KEY_BYTES,
      { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: SCRYPT_MAX_MEM },
      (error, key) => {
        if (error) reject(error)
        else resolve(key)
      }
    )
  })
}

function encryptBuffer(key: Buffer, iv: Buffer, plain: Buffer, aad: Buffer): Buffer {
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad)
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()])
}

function decryptBuffer(key: Buffer, iv: Buffer, encrypted: Buffer, aad: Buffer): Buffer {
  if (encrypted.length < TAG_BYTES) throw new Error('迁移包密文无效')
  const data = encrypted.subarray(0, encrypted.length - TAG_BYTES)
  const tag = encrypted.subarray(encrypted.length - TAG_BYTES)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()])
}

function decodeBase64(value: unknown, label: string): Buffer {
  if (typeof value !== 'string') throw new Error(`${label}无效`)
  const buffer = Buffer.from(value, 'base64')
  if (buffer.toString('base64') !== value) throw new Error(`${label}无效`)
  return buffer
}

async function writeChunk(stream: Writable, chunk: Buffer): Promise<void> {
  if (!stream.write(chunk)) await once(stream, 'drain')
}

async function readExactly(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length)
  let offset = 0
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset)
    if (bytesRead === 0) throw new Error('迁移包已截断')
    offset += bytesRead
  }
  return buffer
}

async function parsePublicHeader(buffer: Buffer): Promise<MigrationPublicHeader> {
  let value: unknown
  try {
    value = JSON.parse(buffer.toString('utf8'))
  } catch {
    throw new Error('迁移包头部损坏')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('迁移包头部损坏')
  const header = value as Record<string, unknown>
  if (header.format !== 'toolbox-migration' || header.version !== MIGRATION_FORMAT_VERSION)
    throw new Error('迁移包版本不受支持')
  const kdf = header.kdf
  if (!kdf || typeof kdf !== 'object' || Array.isArray(kdf)) throw new Error('迁移包头部损坏')
  const kdfRecord = kdf as Record<string, unknown>
  if (
    kdfRecord.name !== 'scrypt' ||
    kdfRecord.N !== SCRYPT_N ||
    kdfRecord.r !== SCRYPT_R ||
    kdfRecord.p !== SCRYPT_P
  )
    throw new Error('迁移包加密参数不受支持')
  const headerCipherBytes = header.headerCipherBytes
  if (!isSafeInteger(headerCipherBytes, TAG_BYTES) || headerCipherBytes > MAX_PRIVATE_HEADER_BYTES)
    throw new Error('迁移包头部长度无效')
  return {
    format: 'toolbox-migration',
    version: 1,
    kdf: {
      name: 'scrypt',
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      salt: typeof kdfRecord.salt === 'string' ? kdfRecord.salt : ''
    },
    headerIv: typeof header.headerIv === 'string' ? header.headerIv : '',
    headerCipherBytes
  }
}

function parsePrivateHeader(buffer: Buffer): MigrationBundleHeader {
  let value: unknown
  try {
    value = JSON.parse(buffer.toString('utf8'))
  } catch {
    throw new Error('迁移包内容损坏')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('迁移包内容损坏')
  const header = value as Record<string, unknown>
  if (
    header.version !== MIGRATION_FORMAT_VERSION ||
    typeof header.appVersion !== 'string' ||
    !isSafeInteger(header.schemaVersion, 1) ||
    !isSafeInteger(header.createdAtMs, 1) ||
    !Array.isArray(header.categories) ||
    !Array.isArray(header.entries) ||
    header.entries.length > MIGRATION_MAX_ENTRIES
  )
    throw new Error('迁移包内容无效')
  const categories = header.categories.filter(
    (item): item is MigrationCategory => typeof item === 'string'
  ) as MigrationCategory[]
  if (
    categories.length !== header.categories.length ||
    new Set(categories).size !== categories.length
  )
    throw new Error('迁移包类别无效')
  const names = new Set<string>()
  const entries = header.entries.map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('迁移包条目无效')
    const entry = raw as Record<string, unknown>
    if (
      typeof entry.name !== 'string' ||
      (entry.kind !== 'json' && entry.kind !== 'file') ||
      (entry.encoding !== 'gzip' && entry.encoding !== 'none') ||
      !isSafeInteger(entry.plaintextBytes) ||
      typeof entry.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      typeof entry.iv !== 'string' ||
      !isSafeInteger(entry.cipherBytes, TAG_BYTES)
    )
      throw new Error('迁移包条目无效')
    assertEntryName(entry.name)
    if (names.has(entry.name)) throw new Error('迁移包条目重复')
    names.add(entry.name)
    if (entry.kind === 'file' && entry.encoding !== 'none') throw new Error('迁移包文件条目无效')
    if (entry.kind === 'json' && entry.encoding !== 'gzip') throw new Error('迁移包数据条目无效')
    if (entry.plaintextBytes > MIGRATION_MAX_JSON_ENTRY_BYTES)
      throw new Error('迁移包单条数据超过上限')
    if (
      entry.kind === 'json' &&
      entry.cipherBytes > MIGRATION_MAX_JSON_ENTRY_BYTES + 16 * 1024 * 1024
    )
      throw new Error('迁移包单条数据超过上限')
    if (entry.kind === 'file' && entry.cipherBytes > KB_MAX_FILE_BYTES + TAG_BYTES)
      throw new Error('迁移包文件超过上限')
    return {
      name: entry.name,
      kind: entry.kind,
      encoding: entry.encoding,
      plaintextBytes: entry.plaintextBytes,
      sha256: entry.sha256,
      iv: entry.iv,
      cipherBytes: entry.cipherBytes
    } satisfies MigrationBundleEntry
  })
  return {
    version: 1,
    appVersion: header.appVersion,
    schemaVersion: header.schemaVersion,
    createdAtMs: header.createdAtMs,
    categories,
    entries
  }
}

/** 单文件迁移包的写入器：JSON 条目 gzip 后加密，原始文件分块加密到临时密文。 */
export class MigrationBundleWriter {
  private readonly entries: StoredEntry[] = []
  private disposed = false

  private constructor(
    private readonly targetPath: string,
    private readonly key: Buffer,
    private readonly salt: Buffer,
    private readonly tempDir: string
  ) {}

  static async create(targetPath: string, passphrase: string): Promise<MigrationBundleWriter> {
    const salt = randomBytes(SALT_BYTES)
    const key = await deriveKey(passphrase, salt)
    const tempDir = await mkdtemp(join(tmpdir(), 'toolbox-migration-'))
    return new MigrationBundleWriter(targetPath, key, salt, tempDir)
  }

  async addJson(name: string, value: unknown): Promise<void> {
    assertEntryName(name)
    if (this.entries.some((entry) => entry.meta.name === name)) throw new Error('迁移包条目重复')
    const plain = Buffer.from(JSON.stringify(value), 'utf8')
    if (plain.length > MIGRATION_MAX_JSON_ENTRY_BYTES) throw new Error('迁移包单条数据超过上限')
    const compressed = gzipSync(plain)
    const iv = randomBytes(IV_BYTES)
    const encrypted = encryptBuffer(this.key, iv, compressed, entryAad(name))
    const blobPath = join(this.tempDir, `${this.entries.length}.bin`)
    await writeFile(blobPath, encrypted, { mode: 0o600 })
    this.entries.push({
      meta: {
        name,
        kind: 'json',
        encoding: 'gzip',
        plaintextBytes: plain.length,
        sha256: sha256(plain),
        iv: iv.toString('base64'),
        cipherBytes: encrypted.length
      },
      blobPath
    })
  }

  async addFile(name: string, sourcePath: string): Promise<void> {
    assertEntryName(name)
    if (this.entries.some((entry) => entry.meta.name === name)) throw new Error('迁移包条目重复')
    const info = await stat(sourcePath)
    if (!info.isFile() || info.size <= 0 || info.size > KB_MAX_FILE_BYTES)
      throw new Error('资料原始文件无效或超过 10MB')

    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(entryAad(name))
    const hash = createHash('sha256')
    const blobPath = join(this.tempDir, `${this.entries.length}.bin`)
    const output = createWriteStream(blobPath, { mode: 0o600 })
    let plaintextBytes = 0
    try {
      for await (const chunk of createReadStream(sourcePath)) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        plaintextBytes += buffer.length
        if (plaintextBytes > KB_MAX_FILE_BYTES) throw new Error('资料原始文件超过 10MB')
        hash.update(buffer)
        const encrypted = cipher.update(buffer)
        if (encrypted.length > 0) await writeChunk(output, encrypted)
      }
      await writeChunk(output, Buffer.concat([cipher.final(), cipher.getAuthTag()]))
      output.end()
      await once(output, 'finish')
    } catch (error) {
      output.destroy()
      throw error
    }
    if (plaintextBytes === 0) throw new Error('资料原始文件为空')
    this.entries.push({
      meta: {
        name,
        kind: 'file',
        encoding: 'none',
        plaintextBytes,
        sha256: hash.digest('hex'),
        iv: iv.toString('base64'),
        cipherBytes: plaintextBytes + TAG_BYTES
      },
      blobPath
    })
  }

  async finalize(input: {
    appVersion: string
    schemaVersion: number
    createdAtMs: number
    categories: MigrationCategory[]
  }): Promise<{ bytes: number }> {
    const header: MigrationBundleHeader = {
      version: 1,
      appVersion: input.appVersion,
      schemaVersion: input.schemaVersion,
      createdAtMs: input.createdAtMs,
      categories: input.categories,
      entries: this.entries.map((entry) => entry.meta)
    }
    const headerIv = randomBytes(IV_BYTES)
    const headerCipher = encryptBuffer(
      this.key,
      headerIv,
      Buffer.from(JSON.stringify(header), 'utf8'),
      HEADER_AAD
    )
    const publicHeader: MigrationPublicHeader = {
      format: 'toolbox-migration',
      version: 1,
      kdf: {
        name: 'scrypt',
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        salt: this.salt.toString('base64')
      },
      headerIv: headerIv.toString('base64'),
      headerCipherBytes: headerCipher.length
    }
    const publicJson = Buffer.from(JSON.stringify(publicHeader), 'utf8')
    if (publicJson.length > MAX_PUBLIC_HEADER_BYTES) throw new Error('迁移包头部过大')

    await mkdir(dirname(this.targetPath), { recursive: true })
    const tempTarget = `${this.targetPath}.tmp-${randomUUID()}`
    const output = createWriteStream(tempTarget, { mode: 0o600 })
    try {
      const length = Buffer.alloc(4)
      length.writeUInt32BE(publicJson.length, 0)
      await writeChunk(output, MAGIC)
      await writeChunk(output, length)
      await writeChunk(output, publicJson)
      await writeChunk(output, headerCipher)
      for (const entry of this.entries) {
        for await (const chunk of createReadStream(entry.blobPath)) {
          await writeChunk(output, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        }
      }
      output.end()
      await once(output, 'finish')
      await rm(this.targetPath, { force: true })
      await rename(tempTarget, this.targetPath)
      return { bytes: (await stat(this.targetPath)).size }
    } catch (error) {
      output.destroy()
      await rm(tempTarget, { force: true })
      throw error
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    try {
      await rm(this.tempDir, { recursive: true, force: true })
    } catch {
      // 临时密文目录清理失败不影响已完成的迁移包。
    }
  }
}

/** 读取器只按加密头索引定位条目，不把整个包读入内存。 */
export class MigrationBundleReader {
  private closed = false

  private constructor(
    private readonly handle: FileHandle,
    private readonly key: Buffer,
    private readonly headerValue: MigrationBundleHeader,
    private readonly locations: Map<string, EntryLocation>
  ) {}

  static async open(path: string, passphrase: string): Promise<MigrationBundleReader> {
    const info = await stat(path)
    if (!info.isFile() || info.size <= 0 || info.size > MIGRATION_MAX_BUNDLE_BYTES)
      throw new Error('迁移包大小无效')
    const handle = await open(path, 'r')
    try {
      const magic = await readExactly(handle, 0, MAGIC.length)
      if (!magic.equals(MAGIC)) throw new Error('迁移包格式不受支持')
      const lengthBuffer = await readExactly(handle, MAGIC.length, 4)
      const publicLength = lengthBuffer.readUInt32BE(0)
      if (publicLength <= 0 || publicLength > MAX_PUBLIC_HEADER_BYTES)
        throw new Error('迁移包头部长度无效')
      const publicJson = await readExactly(handle, MAGIC.length + 4, publicLength)
      const publicHeader = await parsePublicHeader(publicJson)
      const salt = decodeBase64(publicHeader.kdf.salt, '迁移包盐值')
      if (salt.length !== SALT_BYTES) throw new Error('迁移包盐值无效')
      const headerIv = decodeBase64(publicHeader.headerIv, '迁移包头部 IV')
      if (headerIv.length !== IV_BYTES) throw new Error('迁移包头部 IV 无效')

      const key = await deriveKey(passphrase, salt, publicHeader.kdf)
      const headerOffset = MAGIC.length + 4 + publicLength
      const headerCipher = await readExactly(handle, headerOffset, publicHeader.headerCipherBytes)
      let headerPlain: Buffer
      try {
        headerPlain = decryptBuffer(key, headerIv, headerCipher, HEADER_AAD)
      } catch (error) {
        throw new Error('迁移口令错误或迁移包已损坏', { cause: error })
      }
      const header = parsePrivateHeader(headerPlain)

      const payloadStart = MAGIC.length + 4 + publicLength + publicHeader.headerCipherBytes
      let offset = payloadStart
      const locations = new Map<string, EntryLocation>()
      for (const entry of header.entries) {
        if (!Number.isSafeInteger(offset + entry.cipherBytes)) throw new Error('迁移包条目偏移无效')
        locations.set(entry.name, { entry, offset })
        offset += entry.cipherBytes
      }
      if (offset !== info.size) throw new Error('迁移包已截断或包含多余数据')
      return new MigrationBundleReader(handle, key, header, locations)
    } catch (error) {
      await handle.close().catch(() => {
        // 打开失败时关闭句柄即可，原始错误更有诊断价值。
      })
      throw error
    }
  }

  get header(): MigrationBundleHeader {
    return this.headerValue
  }

  async readJson<T>(name: string): Promise<T> {
    const location = this.locations.get(name)
    if (!location || location.entry.kind !== 'json') throw new Error('迁移包缺少数据条目')
    const encrypted = await readExactly(this.handle, location.offset, location.entry.cipherBytes)
    const compressed = decryptBuffer(
      this.key,
      decodeBase64(location.entry.iv, '迁移包条目 IV'),
      encrypted,
      entryAad(name)
    )
    const plain = location.entry.encoding === 'gzip' ? gunzipSync(compressed) : compressed
    if (plain.length !== location.entry.plaintextBytes || sha256(plain) !== location.entry.sha256)
      throw new Error('迁移包数据校验失败')
    return JSON.parse(plain.toString('utf8')) as T
  }

  async extractFile(name: string, targetPath: string): Promise<void> {
    const location = this.locations.get(name)
    if (!location || location.entry.kind !== 'file') throw new Error('迁移包缺少文件条目')
    if (location.entry.cipherBytes > KB_MAX_FILE_BYTES + TAG_BYTES)
      throw new Error('迁移包文件超过上限')
    const encrypted = await readExactly(this.handle, location.offset, location.entry.cipherBytes)
    const plain = decryptBuffer(
      this.key,
      decodeBase64(location.entry.iv, '迁移包条目 IV'),
      encrypted,
      entryAad(name)
    )
    if (plain.length !== location.entry.plaintextBytes || sha256(plain) !== location.entry.sha256)
      throw new Error('迁移包文件校验失败')
    await mkdir(dirname(targetPath), { recursive: true })
    const tempPath = `${targetPath}.tmp-${randomUUID()}`
    await writeFile(tempPath, plain, { mode: 0o600 })
    await rm(targetPath, { force: true })
    await rename(tempPath, targetPath)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.handle.close()
  }
}
