import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { MIGRATION_CATEGORIES } from '../../../shared/migration'
import type { DeveloperCommand } from '../../../shared/developer-commands'
import type { BackupService } from '../backup/backup-service'
import type { KbMigrationChunkInput, KbMigrationDocumentInput } from '../chat-store/chat-store'
import { ToolboxStore } from '../chat-store/chat-store'
import type { SecretBox } from '../crypto/secret-box'
import { DeveloperCommandService } from '../developer-command-service'
import { MemoryService } from '../memory/memory-service'
import { MigrationService } from './service'

const box: SecretBox = {
  encrypt: (value) => JSON.stringify(value),
  decrypt: (value) => JSON.parse(value)
}

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
  roots.length = 0
})

function command(id: string, title: string): DeveloperCommand {
  return {
    id,
    title,
    command: `echo ${title}`,
    category: 'test',
    description: '',
    tags: [],
    shell: 'bash',
    risk: 'read',
    archivedAtMs: null
  }
}

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

async function setup(): Promise<{
  root: string
  sourceStore: ToolboxStore
  targetStore: ToolboxStore
  sourceMemory: MemoryService
  targetMemory: MemoryService
  sourceCommands: DeveloperCommandService
  targetCommands: DeveloperCommandService
  sourceService: MigrationService
  targetService: MigrationService
  sourceData: string
  targetData: string
}> {
  const root = await mkdtemp(join(tmpdir(), 'toolbox-migration-service-'))
  roots.push(root)
  const sourceData = join(root, 'source-data')
  const targetData = join(root, 'target-data')
  await mkdir(sourceData)
  await mkdir(targetData)
  const sourceStore = new ToolboxStore(join(sourceData, 'toolbox.db'), box)
  const targetStore = new ToolboxStore(join(targetData, 'toolbox.db'), box)
  const sourceMemory = new MemoryService(sourceStore)
  const targetMemory = new MemoryService(targetStore)
  const sourceCommands = new DeveloperCommandService(sourceStore)
  const targetCommands = new DeveloperCommandService(targetStore)
  const backup = {
    createSafetySnapshot: async () => join(targetData, 'backups', 'before-migration-test')
  } as unknown as BackupService
  const sourceService = new MigrationService({
    store: sourceStore,
    memory: sourceMemory,
    commands: sourceCommands,
    backup,
    userData: sourceData,
    appVersion: '0.3.0',
    schemaVersion: ToolboxStore.schemaVersion
  })
  const targetService = new MigrationService({
    store: targetStore,
    memory: targetMemory,
    commands: targetCommands,
    backup,
    userData: targetData,
    appVersion: '0.3.0',
    schemaVersion: ToolboxStore.schemaVersion
  })
  return {
    root,
    sourceStore,
    targetStore,
    sourceMemory,
    targetMemory,
    sourceCommands,
    targetCommands,
    sourceService,
    targetService,
    sourceData,
    targetData
  }
}

describe('跨机迁移服务', () => {
  it('按类别增量合并，重复资料跳过，资料原始文件落到 kb-sources', async () => {
    const setupResult = await setup()
    const {
      root,
      sourceStore,
      targetStore,
      sourceMemory,
      targetMemory,
      sourceService,
      targetService,
      targetData
    } = setupResult
    try {
      const noteA = sourceStore.saveNote({ title: '笔记 A', content: '源 A' })
      sourceStore.saveNote({ title: '笔记 C', content: '源 C' })
      targetStore.migrationImportNotes([
        {
          ...noteA,
          title: '目标旧 A',
          content: '旧 A',
          createdAtMs: noteA.createdAtMs - 1000,
          updatedAtMs: noteA.updatedAtMs - 1000
        }
      ])

      const todoA = sourceStore.saveTodo({
        title: '待办 A',
        details: '源',
        priority: 'normal',
        startAtMs: null,
        dueAtMs: null,
        remind: false
      })
      sourceStore.saveTodo({
        title: '待办 C',
        details: '源 C',
        priority: 'normal',
        startAtMs: null,
        dueAtMs: null,
        remind: false
      })
      targetStore.migrationImportTodos([
        {
          ...todoA,
          title: '目标旧待办',
          createdAtMs: todoA.createdAtMs - 1000,
          updatedAtMs: todoA.updatedAtMs - 1000
        }
      ])

      sourceStore.savePassword({
        title: '账号 A',
        url: 'https://source.example',
        account: 'user-a',
        password: 'source-pass',
        remark: '',
        updatedAtMs: Date.now() + 5_000
      })
      sourceStore.savePassword({
        title: '账号 C',
        url: 'https://source.example/c',
        account: 'user-c',
        password: 'source-pass-c',
        remark: ''
      })
      targetStore.savePassword({
        title: '账号 A',
        url: 'https://target.example',
        account: 'user-a',
        password: 'target-pass',
        remark: ''
      })

      const commandA = command(`user:${randomUUID()}`, '命令 A')
      const commandC = command(`user:${randomUUID()}`, '命令 C')
      sourceStore.commandLibrarySet(
        JSON.stringify({
          version: 1,
          revision: 1,
          entries: [commandA, commandC],
          favoriteIds: [commandA.id]
        })
      )
      targetStore.commandLibrarySet(
        JSON.stringify({
          version: 1,
          revision: 1,
          entries: [commandA],
          favoriteIds: []
        })
      )

      const kbDirectory = join(root, 'kb-source')
      await mkdir(kbDirectory)
      const fileA = join(kbDirectory, 'a.md')
      const fileD = join(kbDirectory, 'd.md')
      const contentA = '# A\n内容 A'
      const contentD = '# D\n内容 D'
      await writeFile(fileA, contentA, 'utf8')
      await writeFile(fileD, contentD, 'utf8')
      const now = Date.now()
      const docA: KbMigrationDocumentInput = {
        id: randomUUID(),
        title: '资料 A',
        category: 'work',
        sourcePath: fileA,
        fileSize: Buffer.byteLength(contentA),
        sha256: sha256(contentA),
        status: 'ready',
        chunkCount: 1,
        error: '',
        createdAtMs: now,
        updatedAtMs: now
      }
      const docD: KbMigrationDocumentInput = {
        id: randomUUID(),
        title: '资料 D',
        category: 'work',
        sourcePath: fileD,
        fileSize: Buffer.byteLength(contentD),
        sha256: sha256(contentD),
        status: 'ready',
        chunkCount: 1,
        error: '',
        createdAtMs: now,
        updatedAtMs: now
      }
      const chunk = (documentId: string, body: string): KbMigrationChunkInput => ({
        id: randomUUID(),
        documentId,
        ordinal: 0,
        heading: '',
        content: body,
        startOffset: 0,
        charCount: body.length,
        tokens: body,
        embedding: null,
        embeddingModel: '',
        embeddingDim: 0
      })
      sourceStore.migrationImportKbDocument(docA, [chunk(docA.id, contentA)])
      sourceStore.migrationImportKbDocument(docD, [chunk(docD.id, contentD)])
      targetStore.migrationImportKbDocument({ ...docA, id: randomUUID(), sourcePath: '' }, [
        chunk(randomUUID(), contentA)
      ])

      const memoryItems = (body: string, title: string): string =>
        JSON.stringify({
          version: 1,
          items: [
            {
              kind: 'preference',
              title,
              body,
              tags: [],
              pinned: false,
              status: 'active',
              confidence: 0.8,
              createdAtMs: 1,
              updatedAtMs: 2,
              expiresAtMs: null
            }
          ]
        })
      sourceMemory.import(memoryItems('源记忆 A', '记忆 A'))
      sourceMemory.import(memoryItems('源记忆 C', '记忆 C'))
      targetMemory.import(memoryItems('目标旧记忆 A', '记忆 A'))

      const bundlePath = join(root, '迁移包.tbxm')
      const passphrase = 'correct horse battery staple'
      const exported = await sourceService.export({
        targetPath: bundlePath,
        categories: [...MIGRATION_CATEGORIES],
        passphrase,
        includeVectors: true
      })
      expect(exported.bytes).toBeGreaterThan(0)

      const preview = await targetService.inspect(bundlePath, passphrase)
      expect(preview.counts.notes).toEqual({ created: 1, updated: 1, skipped: 0, failed: 0 })
      expect(preview.counts.todos).toEqual({ created: 1, updated: 1, skipped: 0, failed: 0 })
      expect(preview.counts.passwords).toEqual({
        created: 1,
        updated: 0,
        skipped: 1,
        failed: 0
      })
      expect(preview.counts.commands).toEqual({
        created: 1,
        updated: 0,
        skipped: 1,
        failed: 0
      })
      expect(preview.counts.knowledge).toEqual({
        created: 1,
        updated: 0,
        skipped: 1,
        failed: 0
      })
      expect(preview.counts.memory).toEqual({ created: 1, updated: 1, skipped: 0, failed: 0 })
      expect(preview.missingSourceFiles).toBe(0)

      const imported = await targetService.import(bundlePath, passphrase, false)
      expect(imported.counts).toEqual(preview.counts)
      expect(imported.safetySnapshotPath).toContain('before-migration-test')

      const notes = targetStore.listNotes()
      expect(notes.find((note) => note.id === noteA.id)?.title).toBe('笔记 A')
      expect(notes.some((note) => note.title === '笔记 C')).toBe(true)
      expect(targetStore.migrationListTodos().find((todo) => todo.id === todoA.id)?.title).toBe(
        '待办 A'
      )
      expect(targetStore.migrationListTodos().some((todo) => todo.title === '待办 C')).toBe(true)

      const passwords = targetStore.listPasswords()
      expect(passwords.find((entry) => entry.title === '账号 A')?.password).toBe('target-pass')
      expect(passwords.some((entry) => entry.title === '账号 C')).toBe(true)

      const commands = setupResult.targetCommands.read()
      expect(commands.entries.some((entry) => entry.id === commandC.id)).toBe(true)
      expect(commands.favoriteIds).toContain(commandA.id)

      const kbDocuments = targetStore.listKbDocuments()
      expect(kbDocuments.some((document) => document.id === docD.id)).toBe(true)
      const targetSource = targetStore.kbDocumentSourcePath(docD.id)
      expect(targetSource).toContain(join(targetData, 'kb-sources'))
      expect(await readFile(targetSource!, 'utf8')).toBe(contentD)
      expect(
        targetStore.migrationListKbDocuments().some((document) => document.sha256 === docA.sha256)
      ).toBe(true)

      const memory = targetMemory.export('json')
      expect(memory).toContain('源记忆 A')
      expect(memory).toContain('源记忆 C')

      const overwritten = await targetService.import(bundlePath, passphrase, true)
      expect(overwritten.counts.passwords.updated).toBe(1)
      expect(targetStore.listPasswords().find((entry) => entry.title === '账号 A')?.password).toBe(
        'source-pass'
      )
    } finally {
      setupResult.sourceStore.close()
      setupResult.targetStore.close()
    }
  }, 30_000)
})
