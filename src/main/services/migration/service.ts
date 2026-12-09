import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { rm, stat } from 'node:fs/promises'

import { KB_MAX_CHUNKS, KB_MAX_DOCUMENTS } from '../../../shared/knowledge-base'
import {
  MIGRATION_CATEGORIES,
  MIGRATION_CATEGORY_LABELS,
  emptyMigrationCounts,
  isMigrationCategory
} from '../../../shared/migration'
import type {
  MigrationCategory,
  MigrationCategoryCounts,
  MigrationCommandPayload,
  MigrationCounts,
  MigrationExportResult,
  MigrationImportResult,
  MigrationKnowledgePayload,
  MigrationMemoryPayload,
  MigrationNotesPayload,
  MigrationPasswordsPayload,
  MigrationPreview,
  MigrationTodosPayload
} from '../../../shared/migration'
import type { KbDocumentStatus } from '../../../shared/knowledge-base'
import type { NoteView, TodoView } from '../../../shared/types'
import type { ToolboxStore } from '../chat-store/chat-store'
import type { KbMigrationChunkInput, KbMigrationDocumentInput } from '../chat-store/chat-store'
import type { DeveloperCommandService } from '../developer-command-service'
import type { MemoryService } from '../memory/memory-service'
import type { BackupService } from '../backup/backup-service'
import { KB_SOURCES_DIR } from '../../../shared/constants'
import { MigrationBundleReader, MigrationBundleWriter } from './bundle'
import type { MigrationBundleHeader } from './bundle'
import {
  parseCommandsPayload,
  parseKnowledgePayload,
  parseMemoryPayload,
  parseNotesPayload,
  parsePasswordsPayload,
  parseTodosPayload
} from './payload'

interface MigrationServiceOptions {
  store: ToolboxStore
  memory: MemoryService
  commands: DeveloperCommandService
  backup: BackupService
  userData: string
  appVersion: string
  schemaVersion: number
}

export type { MigrationServiceOptions }

interface LoadedPayloads {
  passwords?: MigrationPasswordsPayload
  notes?: MigrationNotesPayload
  todos?: MigrationTodosPayload
  knowledge?: MigrationKnowledgePayload
  commands?: MigrationCommandPayload
  memory?: MigrationMemoryPayload
}

interface OpenedBundle {
  reader: MigrationBundleReader
  header: MigrationBundleHeader
  categories: MigrationCategory[]
  payloads: LoadedPayloads
  warnings: string[]
}

function safeFileName(name: string): string {
  const base = Array.from(basename(name))
    .filter((char) => char.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(char))
    .join('')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 180)
  if (!base || base === '.' || base === '..') return 'source.txt'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(base)) return `_${base}`
  return base
}

function countError(counts: MigrationCategoryCounts, total: number): void {
  counts.failed += total
}

function describeError(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !error.message) return fallback
  // 只把业务侧中文提示交给界面，数据库/系统英文异常统一收敛。
  if (/[\u4e00-\u9fff]/.test(error.message)) return error.message
  return fallback
}

/** 跨机迁移的编排层：包读取、冲突预览、前置快照与分类合并都只在主进程执行。 */
export class MigrationService {
  constructor(private readonly options: MigrationServiceOptions) {}

  async export(input: {
    targetPath: string
    categories: MigrationCategory[]
    passphrase: string
    includeVectors: boolean
  }): Promise<MigrationExportResult> {
    const categories = MIGRATION_CATEGORIES.filter((category) =>
      input.categories.includes(category)
    )
    if (categories.length === 0) throw new Error('请至少选择一个迁移类别')
    const writer = await MigrationBundleWriter.create(input.targetPath, input.passphrase)
    const warnings: string[] = []
    try {
      for (const category of categories) {
        if (category === 'passwords') {
          const all = this.options.store.listPasswords()
          const entries = all
            .filter((entry) => entry.isDecryptable)
            .map((entry) => ({
              id: entry.id,
              title: entry.title,
              url: entry.url,
              account: entry.account,
              password: entry.password,
              remark: entry.remark,
              isFavorite: entry.isFavorite,
              createdAtMs: entry.createdAtMs,
              updatedAtMs: entry.updatedAtMs
            }))
          const failed = all.length - entries.length
          if (failed > 0) warnings.push(`密码箱有 ${failed} 条无法解密，已跳过`)
          await writer.addJson('passwords.json', { version: 1, entries })
          continue
        }
        if (category === 'notes') {
          const entries = this.options.store.listNotes().map((note) => ({
            id: note.id,
            title: note.title,
            content: note.content,
            createdAtMs: note.createdAtMs,
            updatedAtMs: note.updatedAtMs
          }))
          await writer.addJson('notes.json', { version: 1, entries })
          continue
        }
        if (category === 'todos') {
          const entries = this.options.store.migrationListTodos()
          await writer.addJson('todos.json', { version: 1, entries })
          continue
        }
        if (category === 'commands') {
          const snapshot = this.options.commands.read()
          await writer.addJson('commands.json', {
            version: 1,
            entries: snapshot.entries,
            favoriteIds: snapshot.favoriteIds
          })
          continue
        }
        if (category === 'memory') {
          await writer.addJson('memory.json', {
            version: 1,
            json: this.options.memory.export('json')
          })
          continue
        }
        if (category === 'knowledge') {
          await this.exportKnowledge(writer, input.includeVectors, warnings)
        }
      }
      const createdAtMs = Date.now()
      const result = await writer.finalize({
        appVersion: this.options.appVersion,
        schemaVersion: this.options.schemaVersion,
        createdAtMs,
        categories
      })
      return { path: input.targetPath, bytes: result.bytes, warnings }
    } finally {
      await writer.dispose()
    }
  }

  async inspect(path: string, passphrase: string): Promise<MigrationPreview> {
    const opened = await this.openBundle(path, passphrase)
    try {
      const counts = this.previewCounts(opened)
      const warnings = [...opened.warnings]
      const missingSourceFiles = opened.payloads.knowledge
        ? opened.payloads.knowledge.documents.filter((document) => document.sourceEntry === null)
            .length
        : 0
      if (missingSourceFiles > 0)
        warnings.push(
          `资料库有 ${missingSourceFiles} 篇原始文件缺失；导入后仍可搜索，但重建索引需要重新导入原文件。`
        )
      const info = await stat(path)
      return {
        fileName: basename(path),
        bytes: info.size,
        formatVersion: opened.header.version,
        appVersion: opened.header.appVersion,
        schemaVersion: opened.header.schemaVersion,
        createdAtMs: opened.header.createdAtMs,
        categories: opened.categories,
        counts,
        missingSourceFiles,
        warnings
      }
    } finally {
      await opened.reader.close().catch(() => {
        // 预览结束关闭包句柄；关闭失败不覆盖已生成的预览结果。
      })
    }
  }

  async import(
    path: string,
    passphrase: string,
    overwritePasswords: boolean
  ): Promise<MigrationImportResult> {
    const opened = await this.openBundle(path, passphrase)
    const warnings = [...opened.warnings]
    const counts = emptyMigrationCounts()
    let safetySnapshotPath: string
    try {
      safetySnapshotPath = await this.options.backup.createSafetySnapshot()
      for (const category of opened.categories) {
        try {
          if (category === 'passwords' && opened.payloads.passwords) {
            Object.assign(
              counts.passwords,
              this.options.store.migrationImportPasswords(
                opened.payloads.passwords.entries,
                overwritePasswords
              )
            )
            continue
          }
          if (category === 'notes' && opened.payloads.notes) {
            const entries: NoteView[] = opened.payloads.notes.entries
            Object.assign(counts.notes, this.options.store.migrationImportNotes(entries))
            continue
          }
          if (category === 'todos' && opened.payloads.todos) {
            const entries: TodoView[] = opened.payloads.todos.entries
            Object.assign(counts.todos, this.options.store.migrationImportTodos(entries))
            continue
          }
          if (category === 'commands' && opened.payloads.commands) {
            const result = this.options.commands.merge(opened.payloads.commands)
            counts.commands.created = result.created
            counts.commands.skipped = result.skipped
            continue
          }
          if (category === 'memory' && opened.payloads.memory) {
            const result = this.options.memory.import(opened.payloads.memory.json)
            counts.memory.created = result.imported
            counts.memory.updated = result.updated
            counts.memory.skipped = result.skipped
            continue
          }
          if (category === 'knowledge' && opened.payloads.knowledge) {
            await this.importKnowledge(opened, counts, warnings)
          }
        } catch (error) {
          countError(counts[category], this.recordCount(category, opened.payloads))
          warnings.push(
            `${MIGRATION_CATEGORY_LABELS[category]}导入失败：${describeError(error, '请重试')}`
          )
        }
      }
      return {
        fileName: basename(path),
        safetySnapshotPath,
        counts,
        warnings,
        completedAtMs: Date.now()
      }
    } finally {
      await opened.reader.close().catch(() => {
        // 导入完成或失败都关闭包句柄；关闭失败不影响已写入的数据。
      })
    }
  }

  private async openBundle(path: string, passphrase: string): Promise<OpenedBundle> {
    const reader = await MigrationBundleReader.open(path, passphrase)
    try {
      const header = reader.header
      if (header.schemaVersion > this.options.schemaVersion)
        throw new Error('迁移包来自更高版本，请先升级当前应用')
      const categories = header.categories
      if (
        categories.length === 0 ||
        categories.some((category) => !isMigrationCategory(category)) ||
        new Set(categories).size !== categories.length
      )
        throw new Error('迁移包类别无效')
      const payloads: LoadedPayloads = {}
      const warnings: string[] = []
      if (header.schemaVersion < this.options.schemaVersion)
        warnings.push(
          `迁移包来自 v${header.schemaVersion}，将按当前 v${this.options.schemaVersion} 结构导入`
        )
      for (const category of categories) {
        if (category === 'passwords')
          payloads.passwords = parsePasswordsPayload(await reader.readJson('passwords.json'))
        else if (category === 'notes')
          payloads.notes = parseNotesPayload(await reader.readJson('notes.json'))
        else if (category === 'todos')
          payloads.todos = parseTodosPayload(await reader.readJson('todos.json'))
        else if (category === 'commands')
          payloads.commands = parseCommandsPayload(await reader.readJson('commands.json'))
        else if (category === 'memory')
          payloads.memory = parseMemoryPayload(await reader.readJson('memory.json'))
        else if (category === 'knowledge')
          payloads.knowledge = parseKnowledgePayload(await reader.readJson('knowledge.json'))
      }
      if (payloads.knowledge) {
        const fileEntries = new Set(
          header.entries.filter((entry) => entry.kind === 'file').map((entry) => entry.name)
        )
        for (const document of payloads.knowledge.documents) {
          if (document.sourceEntry !== null && !fileEntries.has(document.sourceEntry))
            throw new Error('迁移包缺少资料原始文件')
          if (document.sourceEntry === null && document.sourceName)
            throw new Error('迁移包资料文件引用无效')
        }
      }
      return { reader, header, categories, payloads, warnings }
    } catch (error) {
      await reader.close().catch(() => {
        // 打开后的校验失败也要释放句柄。
      })
      throw error
    }
  }

  private previewCounts(opened: OpenedBundle): MigrationCounts {
    const counts = emptyMigrationCounts()
    const { store, commands, memory } = this.options
    if (opened.payloads.notes) {
      const existing = new Map(store.listNotes().map((note) => [note.id, note.updatedAtMs]))
      for (const note of opened.payloads.notes.entries) {
        const updated = existing.get(note.id)
        if (updated === undefined) counts.notes.created += 1
        else if (note.updatedAtMs > updated) counts.notes.updated += 1
        else counts.notes.skipped += 1
      }
    }
    if (opened.payloads.todos) {
      const existing = new Map(
        store.migrationListTodos().map((todo) => [todo.id, todo.updatedAtMs])
      )
      for (const todo of opened.payloads.todos.entries) {
        const updated = existing.get(todo.id)
        if (updated === undefined) counts.todos.created += 1
        else if (todo.updatedAtMs > updated) counts.todos.updated += 1
        else counts.todos.skipped += 1
      }
    }
    if (opened.payloads.passwords) {
      const existing = store.listPasswords()
      const ids = new Set(existing.map((entry) => entry.id))
      const keys = new Set(
        existing
          .filter((entry) => entry.account)
          .map((entry) => `${entry.title}\u0000${entry.account}`)
      )
      for (const entry of opened.payloads.passwords.entries) {
        if (
          ids.has(entry.id) ||
          (entry.account && keys.has(`${entry.title}\u0000${entry.account}`))
        )
          counts.passwords.skipped += 1
        else counts.passwords.created += 1
      }
    }
    if (opened.payloads.commands) {
      const snapshot = commands.read()
      const ids = new Set(snapshot.entries.map((entry) => entry.id))
      let available = Math.max(0, 500 - snapshot.entries.length)
      for (const entry of opened.payloads.commands.entries) {
        if (ids.has(entry.id) || available === 0) counts.commands.skipped += 1
        else {
          counts.commands.created += 1
          available -= 1
        }
      }
    }
    if (opened.payloads.knowledge) {
      const documents = store.migrationListKbDocuments()
      const ids = new Set(documents.map((document) => document.id))
      const shas = new Set(documents.map((document) => document.sha256))
      const chunks = new Map<string, number>()
      for (const chunk of opened.payloads.knowledge.chunks)
        chunks.set(chunk.documentId, (chunks.get(chunk.documentId) ?? 0) + 1)
      let documentCount = documents.length
      let chunkCount = store.countKbChunks()
      for (const document of opened.payloads.knowledge.documents) {
        if (ids.has(document.id) || shas.has(document.sha256)) {
          counts.knowledge.skipped += 1
          continue
        }
        const documentChunks = chunks.get(document.id) ?? 0
        if (documentChunks === 0 && document.sourceEntry === null) {
          counts.knowledge.skipped += 1
          continue
        }
        if (documentCount >= KB_MAX_DOCUMENTS || chunkCount + documentChunks > KB_MAX_CHUNKS) {
          counts.knowledge.skipped += 1
          continue
        }
        documentCount += 1
        chunkCount += documentChunks
        shas.add(document.sha256)
        counts.knowledge.created += 1
      }
    }
    if (opened.payloads.memory) {
      try {
        const result = memory.preview(opened.payloads.memory.json)
        counts.memory.created = result.imported
        counts.memory.updated = result.updated
        counts.memory.skipped = result.skipped
      } catch {
        counts.memory.failed = 1
      }
    }
    return counts
  }

  private async exportKnowledge(
    writer: MigrationBundleWriter,
    includeVectors: boolean,
    warnings: string[]
  ): Promise<void> {
    const documents = this.options.store.migrationListKbDocuments()
    const chunks = this.options.store.migrationListKbChunks()
    if (documents.length > KB_MAX_DOCUMENTS) throw new Error('资料库文档超过迁移上限')
    if (chunks.length > KB_MAX_CHUNKS) throw new Error('资料库分块超过迁移上限')
    const chunksByDocument = new Map<string, typeof chunks>()
    for (const chunk of chunks) {
      const list = chunksByDocument.get(chunk.documentId) ?? []
      list.push(chunk)
      chunksByDocument.set(chunk.documentId, list)
    }
    const outputDocuments = []
    let missingFiles = 0
    for (const document of documents) {
      const sourceName = document.sourcePath ? basename(document.sourcePath) : ''
      let sourceEntry: string | null = null
      if (document.sourcePath) {
        const entryName = `kb-files/${document.id}/${randomUUID()}`
        try {
          await writer.addFile(entryName, document.sourcePath)
          sourceEntry = entryName
        } catch {
          missingFiles += 1
        }
      } else {
        missingFiles += 1
      }
      outputDocuments.push({
        id: document.id,
        title: document.title,
        category: document.category,
        fileSize: document.fileSize,
        sha256: document.sha256,
        status: document.status,
        chunkCount: document.chunkCount,
        error: document.error,
        createdAtMs: document.createdAtMs,
        updatedAtMs: document.updatedAtMs,
        sourceName,
        sourceEntry
      })
    }
    if (missingFiles > 0)
      warnings.push(`资料库有 ${missingFiles} 篇原始文件缺失或超过 10MB，迁移包只包含可搜索内容`)
    if (!includeVectors) warnings.push('迁移包未包含资料库向量，导入后需要重新向量化才能语义检索')
    await writer.addJson('knowledge.json', {
      version: 1,
      documents: outputDocuments,
      chunks: chunks.map((chunk) => ({
        id: chunk.id,
        documentId: chunk.documentId,
        ordinal: chunk.ordinal,
        heading: chunk.heading,
        content: chunk.content,
        startOffset: chunk.startOffset,
        charCount: chunk.charCount,
        tokens: chunk.tokens,
        embeddingBase64:
          includeVectors && chunk.embedding ? chunk.embedding.toString('base64') : null,
        embeddingModel: chunk.embeddingModel,
        embeddingDim: chunk.embeddingDim
      }))
    })
  }

  private async importKnowledge(
    opened: OpenedBundle,
    counts: MigrationCounts,
    warnings: string[]
  ): Promise<void> {
    const payload = opened.payloads.knowledge
    if (!payload) return
    const { store } = this.options
    const documents = store.migrationListKbDocuments()
    const ids = new Set(documents.map((document) => document.id))
    const shas = new Set(documents.map((document) => document.sha256))
    const chunksByDocument = new Map<string, typeof payload.chunks>()
    for (const chunk of payload.chunks) {
      const list = chunksByDocument.get(chunk.documentId) ?? []
      list.push(chunk)
      chunksByDocument.set(chunk.documentId, list)
    }
    let documentCount = documents.length
    let chunkCount = store.countKbChunks()
    let missingFiles = 0
    for (const document of payload.documents) {
      if (ids.has(document.id) || shas.has(document.sha256)) {
        counts.knowledge.skipped += 1
        continue
      }
      const sourceChunks = chunksByDocument.get(document.id) ?? []
      if (documentCount >= KB_MAX_DOCUMENTS || chunkCount + sourceChunks.length > KB_MAX_CHUNKS) {
        counts.knowledge.skipped += 1
        warnings.push(`资料库容量不足，已跳过「${document.title.slice(0, 40)}」`)
        continue
      }
      if (sourceChunks.length === 0 && document.sourceEntry === null) {
        counts.knowledge.skipped += 1
        continue
      }
      const targetDir = join(this.options.userData, KB_SOURCES_DIR, document.id)
      let targetPath = ''
      let targetSize = document.fileSize
      if (document.sourceEntry) {
        const fileName = safeFileName(document.sourceName)
        targetPath = join(targetDir, fileName)
        try {
          await opened.reader.extractFile(document.sourceEntry, targetPath)
          targetSize = (await stat(targetPath)).size
        } catch (error) {
          await rm(targetDir, { recursive: true, force: true }).catch(() => {
            // 文件校验失败时清理半成品目录，SQLite 尚未写入。
          })
          counts.knowledge.failed += 1
          warnings.push(
            `资料「${document.title.slice(0, 40)}」原始文件导入失败：${describeError(error, '文件校验失败')}`
          )
          continue
        }
      } else {
        missingFiles += 1
      }
      const chunks: KbMigrationChunkInput[] = sourceChunks.map((chunk) => ({
        id: chunk.id,
        documentId: chunk.documentId,
        ordinal: chunk.ordinal,
        heading: chunk.heading,
        content: chunk.content,
        startOffset: chunk.startOffset,
        charCount: chunk.charCount,
        tokens: chunk.tokens,
        embedding: chunk.embeddingBase64 ? Buffer.from(chunk.embeddingBase64, 'base64') : null,
        embeddingModel: chunk.embeddingModel,
        embeddingDim: chunk.embeddingDim
      }))
      const status: KbDocumentStatus = sourceChunks.length > 0 ? 'ready' : 'failed'
      const input: KbMigrationDocumentInput = {
        id: document.id,
        title: document.title,
        category: document.category,
        sourcePath: targetPath,
        fileSize: targetSize,
        sha256: document.sha256,
        status,
        chunkCount: chunks.length,
        error: chunks.length > 0 ? '' : '没有可迁移的分块',
        createdAtMs: document.createdAtMs,
        updatedAtMs: document.updatedAtMs
      }
      try {
        store.migrationImportKbDocument(input, chunks)
        ids.add(document.id)
        shas.add(document.sha256)
        documentCount += 1
        chunkCount += chunks.length
        counts.knowledge.created += 1
      } catch (error) {
        if (targetPath) {
          await rm(targetDir, { recursive: true, force: true }).catch(() => {
            // 数据库写入失败时回滚已复制的原始文件。
          })
        }
        counts.knowledge.failed += 1
        warnings.push(
          `资料「${document.title.slice(0, 40)}」写入失败：${describeError(error, '请重试')}`
        )
      }
    }
    if (missingFiles > 0)
      warnings.push(`资料库有 ${missingFiles} 篇原始文件未导入，重建索引时需要重新导入原文件`)
  }

  private recordCount(category: MigrationCategory, payloads: LoadedPayloads): number {
    if (category === 'passwords') return payloads.passwords?.entries.length ?? 0
    if (category === 'notes') return payloads.notes?.entries.length ?? 0
    if (category === 'todos') return payloads.todos?.entries.length ?? 0
    if (category === 'commands') return payloads.commands?.entries.length ?? 0
    if (category === 'knowledge') return payloads.knowledge?.documents.length ?? 0
    if (category === 'memory') {
      try {
        return payloads.memory ? this.options.memory.preview(payloads.memory.json).total : 0
      } catch {
        return 1
      }
    }
    return 0
  }
}
