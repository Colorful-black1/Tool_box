import type { DeveloperCommand } from './developer-commands'
import type { KbDocumentStatus } from './knowledge-base'

/** 迁移包只承载可选业务数据，不包含 AI 配置、API Key、对话或阅读数据。 */
export const MIGRATION_FORMAT_VERSION = 1
export const MIGRATION_FILE_EXTENSION = 'tbxm'
export const MIGRATION_PASSPHRASE_MIN = 12
export const MIGRATION_PASSPHRASE_MAX = 128
export const MIGRATION_MAX_BUNDLE_BYTES = 4 * 1024 * 1024 * 1024
export const MIGRATION_MAX_JSON_ENTRY_BYTES = 256 * 1024 * 1024
export const MIGRATION_MAX_ENTRIES = 10_000

export const MIGRATION_CATEGORIES = [
  'passwords',
  'notes',
  'todos',
  'knowledge',
  'commands',
  'memory'
] as const

export type MigrationCategory = (typeof MIGRATION_CATEGORIES)[number]

export function isMigrationCategory(value: unknown): value is MigrationCategory {
  return typeof value === 'string' && (MIGRATION_CATEGORIES as readonly string[]).includes(value)
}

/** 口令只做首尾空白收敛；长度限制在 IPC 与迁移包读取两端共用。 */
export function normalizeMigrationPassphrase(value: unknown): string {
  if (typeof value !== 'string') throw new Error('迁移口令必须是字符串')
  const passphrase = value.trim()
  if (passphrase.length < MIGRATION_PASSPHRASE_MIN)
    throw new Error(`迁移口令至少需要 ${MIGRATION_PASSPHRASE_MIN} 位`)
  if (passphrase.length > MIGRATION_PASSPHRASE_MAX)
    throw new Error(`迁移口令不能超过 ${MIGRATION_PASSPHRASE_MAX} 位`)
  return passphrase
}

export const MIGRATION_CATEGORY_LABELS: Record<MigrationCategory, string> = {
  passwords: '密码箱',
  notes: '记事本',
  todos: '待办',
  knowledge: '资料库',
  commands: '命令速查',
  memory: 'AI 记忆'
}

export const MIGRATION_CATEGORY_HINTS: Record<MigrationCategory, string> = {
  passwords: '含账号与密码，包内加密；导入后用本机主密钥重新加密',
  notes: '标题与正文按更新时间合并',
  todos: '保留完成与归档状态，过去时间的提醒不重发',
  knowledge: '文档、分块、向量与原始文件；按内容哈希去重',
  commands: '个人命令与收藏；按命令 ID 合并',
  memory: '长期记忆按类型与标题合并'
}

/** 迁移包内只存业务字段，不携带本机路径、主密钥或系统安全区密文。 */
export interface MigrationNoteRecord {
  id: string
  title: string
  content: string
  createdAtMs: number
  updatedAtMs: number
}

export interface MigrationTodoRecord {
  id: string
  title: string
  details: string
  priority: 'low' | 'normal' | 'high'
  startAtMs: number | null
  dueAtMs: number | null
  remind: boolean
  completedAtMs: number | null
  archivedAtMs: number | null
  createdAtMs: number
  updatedAtMs: number
}

export interface MigrationPasswordRecord {
  id: string
  title: string
  url: string
  account: string
  password: string
  remark: string
  isFavorite: boolean
  createdAtMs: number
  updatedAtMs: number
}

export interface MigrationCommandPayload {
  version: 1
  entries: DeveloperCommand[]
  favoriteIds: string[]
}

export interface MigrationKbDocumentRecord {
  id: string
  title: string
  category: string
  fileSize: number
  sha256: string
  status: KbDocumentStatus
  chunkCount: number
  error: string
  createdAtMs: number
  updatedAtMs: number
  /** 原始文件名，只用于目标端 kb-sources 下的落盘名。 */
  sourceName: string
  /** 迁移包内的文件条目名；源文件缺失时为 null。 */
  sourceEntry: string | null
}

export interface MigrationKbChunkRecord {
  id: string
  documentId: string
  ordinal: number
  heading: string
  content: string
  startOffset: number
  charCount: number
  tokens: string
  embeddingBase64: string | null
  embeddingModel: string
  embeddingDim: number
}

export interface MigrationPasswordsPayload {
  version: 1
  entries: MigrationPasswordRecord[]
}

export interface MigrationNotesPayload {
  version: 1
  entries: MigrationNoteRecord[]
}

export interface MigrationTodosPayload {
  version: 1
  entries: MigrationTodoRecord[]
}

export interface MigrationKnowledgePayload {
  version: 1
  documents: MigrationKbDocumentRecord[]
  chunks: MigrationKbChunkRecord[]
}

export interface MigrationMemoryPayload {
  version: 1
  /** 复用现有 AI 记忆 JSON 导出格式，导入时走同一套合并逻辑。 */
  json: string
}

export interface MigrationCategoryCounts {
  created: number
  updated: number
  skipped: number
  failed: number
}

export type MigrationCounts = Record<MigrationCategory, MigrationCategoryCounts>

export function emptyMigrationCounts(): MigrationCounts {
  return {
    passwords: { created: 0, updated: 0, skipped: 0, failed: 0 },
    notes: { created: 0, updated: 0, skipped: 0, failed: 0 },
    todos: { created: 0, updated: 0, skipped: 0, failed: 0 },
    knowledge: { created: 0, updated: 0, skipped: 0, failed: 0 },
    commands: { created: 0, updated: 0, skipped: 0, failed: 0 },
    memory: { created: 0, updated: 0, skipped: 0, failed: 0 }
  }
}

export interface MigrationExportInput {
  categories: MigrationCategory[]
  passphrase: string
  includeVectors: boolean
}

export interface MigrationExportResult {
  path: string
  bytes: number
  warnings: string[]
}

export interface MigrationBundleReference {
  token: string
  fileName: string
  bytes: number
}

export interface MigrationInspectInput {
  token: string
  passphrase: string
}

export interface MigrationPreview {
  fileName: string
  bytes: number
  formatVersion: number
  appVersion: string
  schemaVersion: number
  createdAtMs: number
  categories: MigrationCategory[]
  counts: MigrationCounts
  missingSourceFiles: number
  warnings: string[]
}

export interface MigrationImportInput {
  token: string
  passphrase: string
  overwritePasswords: boolean
}

export interface MigrationImportResult {
  fileName: string
  safetySnapshotPath: string
  counts: MigrationCounts
  warnings: string[]
  completedAtMs: number
}
