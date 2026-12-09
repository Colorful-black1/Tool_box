import { parseDeveloperCommandSnapshot } from '../../../shared/developer-command-validation'
import { DEVELOPER_COMMAND_PRESETS } from '../../../shared/developer-command-presets'
import {
  KB_MAX_CHUNKS,
  KB_MAX_DOCUMENTS,
  KB_MAX_FILE_BYTES,
  isKbDocumentStatus
} from '../../../shared/knowledge-base'
import { MIGRATION_MAX_JSON_ENTRY_BYTES } from '../../../shared/migration'
import type {
  MigrationCommandPayload,
  MigrationKnowledgePayload,
  MigrationKbChunkRecord,
  MigrationKbDocumentRecord,
  MigrationMemoryPayload,
  MigrationNoteRecord,
  MigrationNotesPayload,
  MigrationPasswordsPayload,
  MigrationPasswordRecord,
  MigrationTodosPayload,
  MigrationTodoRecord
} from '../../../shared/migration'

const MAX_ID_CHARS = 128
const MAX_TITLE_CHARS = 2000
const MAX_NOTE_CHARS = 5 * 1024 * 1024
const MAX_TODO_DETAILS_CHARS = 200_000
const MAX_PASSWORD_FIELD_CHARS = 10_000
const MAX_URL_CHARS = 5_000
const MAX_KB_CHUNK_CHARS = 2 * 1024 * 1024
const MAX_KB_BASE64_CHARS = 1024 * 1024
const MAX_KB_DIM = 10_000

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label}格式无效`)
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, maxLength: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > maxLength || (!allowEmpty && !value.trim()))
    throw new Error(`${label}无效`)
  return value
}

function optionalText(value: unknown, label: string, maxLength: number): string {
  if (value === undefined || value === null) return ''
  return text(value, label, maxLength, true)
}

function id(value: unknown, label: string): string {
  const result = text(value, label, MAX_ID_CHARS)
  if (!/^[A-Za-z0-9:_-]+$/.test(result)) throw new Error(`${label}无效`)
  return result
}

/** 资料 ID 会参与目标端目录名，不能包含冒号等路径语义字符。 */
function kbId(value: unknown, label: string): string {
  const result = id(value, label)
  if (!/^[A-Za-z0-9-]+$/.test(result)) throw new Error(`${label}无效`)
  return result
}

function integer(value: unknown, label: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(`${label}无效`)
  return value
}

function optionalInteger(
  value: unknown,
  label: string,
  min = 0,
  max = Number.MAX_SAFE_INTEGER
): number | null {
  if (value === null || value === undefined) return null
  return integer(value, label, min, max)
}

function boolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${label}无效`)
  return value
}

function array(value: unknown, label: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`${label}无效`)
  return value
}

function note(value: unknown): MigrationNoteRecord {
  const item = object(value, '笔记')
  return {
    id: id(item.id, '笔记 ID'),
    title: text(item.title, '笔记标题', MAX_TITLE_CHARS, true),
    content: text(item.content, '笔记正文', MAX_NOTE_CHARS, true),
    createdAtMs: integer(item.createdAtMs, '笔记创建时间'),
    updatedAtMs: integer(item.updatedAtMs, '笔记更新时间')
  }
}

function todo(value: unknown): MigrationTodoRecord {
  const item = object(value, '待办')
  const priority = item.priority
  if (priority !== 'low' && priority !== 'normal' && priority !== 'high')
    throw new Error('待办优先级无效')
  const startAtMs = optionalInteger(item.startAtMs, '待办开始时间')
  const dueAtMs = optionalInteger(item.dueAtMs, '待办截止时间')
  if (startAtMs !== null && dueAtMs !== null && startAtMs > dueAtMs)
    throw new Error('待办时间范围无效')
  return {
    id: id(item.id, '待办 ID'),
    title: text(item.title, '待办标题', MAX_TITLE_CHARS),
    details: text(item.details, '待办详情', MAX_TODO_DETAILS_CHARS, true),
    priority,
    startAtMs,
    dueAtMs,
    remind: boolean(item.remind, '待办提醒'),
    completedAtMs: optionalInteger(item.completedAtMs, '待办完成时间'),
    archivedAtMs: optionalInteger(item.archivedAtMs, '待办归档时间'),
    createdAtMs: integer(item.createdAtMs, '待办创建时间'),
    updatedAtMs: integer(item.updatedAtMs, '待办更新时间')
  }
}

function password(value: unknown): MigrationPasswordRecord {
  const item = object(value, '密码条目')
  return {
    id: id(item.id, '密码条目 ID'),
    title: text(item.title, '密码标题', MAX_TITLE_CHARS),
    url: optionalText(item.url, '密码网址', MAX_URL_CHARS),
    account: optionalText(item.account, '密码账号', MAX_PASSWORD_FIELD_CHARS),
    password: text(item.password, '密码内容', MAX_PASSWORD_FIELD_CHARS, true),
    remark: optionalText(item.remark, '密码备注', MAX_PASSWORD_FIELD_CHARS),
    isFavorite: boolean(item.isFavorite, '密码收藏状态'),
    createdAtMs: integer(item.createdAtMs, '密码创建时间'),
    updatedAtMs: integer(item.updatedAtMs, '密码更新时间')
  }
}

export function parseNotesPayload(value: unknown): MigrationNotesPayload {
  const payload = object(value, '记事本数据')
  if (payload.version !== 1) throw new Error('记事本数据版本不受支持')
  const entries = array(payload.entries, '记事本列表', 100_000).map(note)
  if (new Set(entries.map((item) => item.id)).size !== entries.length)
    throw new Error('记事本 ID 重复')
  return { version: 1, entries }
}

export function parseTodosPayload(value: unknown): MigrationTodosPayload {
  const payload = object(value, '待办数据')
  if (payload.version !== 1) throw new Error('待办数据版本不受支持')
  const entries = array(payload.entries, '待办列表', 100_000).map(todo)
  if (new Set(entries.map((item) => item.id)).size !== entries.length)
    throw new Error('待办 ID 重复')
  return { version: 1, entries }
}

export function parsePasswordsPayload(value: unknown): MigrationPasswordsPayload {
  const payload = object(value, '密码箱数据')
  if (payload.version !== 1) throw new Error('密码箱数据版本不受支持')
  const entries = array(payload.entries, '密码列表', 100_000).map(password)
  if (new Set(entries.map((item) => item.id)).size !== entries.length)
    throw new Error('密码条目 ID 重复')
  return { version: 1, entries }
}

export function parseCommandsPayload(value: unknown): MigrationCommandPayload {
  const payload = object(value, '命令数据')
  if (payload.version !== 1) throw new Error('命令数据版本不受支持')
  if (!Array.isArray(payload.favoriteIds)) throw new Error('命令收藏数据无效')
  const rawEntries = array(payload.entries, '命令列表', 500)
  const rawFavorites = array(payload.favoriteIds, '命令收藏', 600)
  const presetIds = new Set(DEVELOPER_COMMAND_PRESETS.map((preset) => preset.id))
  const entryIds = new Set<string>()
  for (const entry of rawEntries) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const id = (entry as Record<string, unknown>).id
      if (typeof id === 'string') entryIds.add(id)
    }
  }
  const favoriteIds = rawFavorites.filter(
    (id): id is string => typeof id === 'string' && (presetIds.has(id) || entryIds.has(id))
  )
  const snapshot = parseDeveloperCommandSnapshot({
    version: 1,
    revision: 0,
    entries: rawEntries,
    favoriteIds
  })
  return { version: 1, entries: snapshot.entries, favoriteIds: snapshot.favoriteIds }
}

export function parseMemoryPayload(value: unknown): MigrationMemoryPayload {
  const payload = object(value, 'AI 记忆数据')
  if (payload.version !== 1) throw new Error('AI 记忆数据版本不受支持')
  const json = text(payload.json, 'AI 记忆内容', MIGRATION_MAX_JSON_ENTRY_BYTES)
  return { version: 1, json }
}

function kbDocument(value: unknown): MigrationKbDocumentRecord {
  const item = object(value, '资料')
  const status = item.status
  if (!isKbDocumentStatus(status)) throw new Error('资料状态无效')
  const sourceName = optionalText(item.sourceName, '资料文件名', 255)
  if (
    sourceName &&
    (sourceName.includes('/') ||
      sourceName.includes('\\') ||
      sourceName === '.' ||
      sourceName === '..')
  )
    throw new Error('资料文件名无效')
  const sourceEntry = item.sourceEntry
  if (
    sourceEntry !== null &&
    (typeof sourceEntry !== 'string' ||
      !/^kb-files\/[A-Za-z0-9-]+\/[A-Za-z0-9-]+$/.test(sourceEntry))
  )
    throw new Error('资料文件条目无效')
  if (sourceEntry !== null && !sourceName) throw new Error('资料文件名无效')
  const sha256 = text(item.sha256, '资料哈希', 64)
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('资料哈希无效')
  const category = text(item.category, '资料类别', 20)
  if (!/^[a-z0-9-]+$/.test(category)) throw new Error('资料类别无效')
  return {
    id: kbId(item.id, '资料 ID'),
    title: text(item.title, '资料标题', MAX_TITLE_CHARS),
    category,
    fileSize: integer(item.fileSize, '资料大小', 0, KB_MAX_FILE_BYTES),
    sha256,
    status,
    chunkCount: integer(item.chunkCount, '资料分块数', 0, KB_MAX_CHUNKS),
    error: optionalText(item.error, '资料错误', 2000),
    createdAtMs: integer(item.createdAtMs, '资料创建时间'),
    updatedAtMs: integer(item.updatedAtMs, '资料更新时间'),
    sourceName,
    sourceEntry
  }
}

function decodeEmbedding(value: unknown, dim: number): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_KB_BASE64_CHARS)
    throw new Error('资料向量无效')
  const buffer = Buffer.from(value, 'base64')
  if (buffer.toString('base64') !== value || buffer.length !== dim * 4)
    throw new Error('资料向量无效')
  return value
}

function kbChunk(value: unknown): MigrationKbChunkRecord {
  const item = object(value, '资料分块')
  const embeddingDim = integer(item.embeddingDim, '资料向量维度', 0, MAX_KB_DIM)
  return {
    id: kbId(item.id, '资料分块 ID'),
    documentId: kbId(item.documentId, '资料分块文档 ID'),
    ordinal: integer(item.ordinal, '资料分块序号'),
    heading: optionalText(item.heading, '资料分块标题', MAX_TITLE_CHARS),
    content: text(item.content, '资料分块正文', MAX_KB_CHUNK_CHARS, true),
    startOffset: integer(item.startOffset, '资料分块偏移'),
    charCount: integer(item.charCount, '资料分块字符数'),
    tokens: text(item.tokens, '资料分块索引', MAX_KB_CHUNK_CHARS, true),
    embeddingBase64: decodeEmbedding(item.embeddingBase64, embeddingDim),
    embeddingModel: optionalText(item.embeddingModel, '资料向量模型', 200),
    embeddingDim
  }
}

export function parseKnowledgePayload(value: unknown): MigrationKnowledgePayload {
  const payload = object(value, '资料库数据')
  if (payload.version !== 1) throw new Error('资料库数据版本不受支持')
  const documents = array(payload.documents, '资料列表', KB_MAX_DOCUMENTS).map(kbDocument)
  if (new Set(documents.map((item) => item.id)).size !== documents.length)
    throw new Error('资料 ID 重复')
  const chunks = array(payload.chunks, '资料分块列表', KB_MAX_CHUNKS).map(kbChunk)
  if (new Set(chunks.map((item) => item.id)).size !== chunks.length)
    throw new Error('资料分块 ID 重复')
  const documentIds = new Set(documents.map((item) => item.id))
  if (chunks.some((chunk) => !documentIds.has(chunk.documentId)))
    throw new Error('资料分块引用无效')
  return { version: 1, documents, chunks }
}
