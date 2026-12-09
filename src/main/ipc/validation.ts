import { APP_THEMES } from '../../shared/appearance'
import type { ClipboardHistoryConfig } from '../../shared/clipboard'
import { isAbsolute } from 'node:path'

import {
  KB_CATEGORY_PATTERN,
  KB_MAX_IMPORT_FILES,
  KB_MAX_QUERY_CHARS,
  KB_SEARCH_MODES,
  isKbDocumentStatus
} from '../../shared/knowledge-base'
import type { KbListInput, KbSearchInput } from '../../shared/knowledge-base'

import {
  parseDeveloperCommandDelete,
  parseDeveloperCommandInput,
  parseDeveloperCommandToggle
} from '../../shared/developer-command-validation'
import {
  MEMORY_EXPORT_FORMATS,
  MEMORY_KINDS,
  MEMORY_LIMITS,
  MEMORY_STATUSES
} from '../../shared/types'
import type {
  ChatAttachmentInput,
  MemoryExportFormat,
  MemoryQuery,
  MemorySaveInput,
  MemoryStateInput,
  ModelContextLimitInput,
  TodoInput,
  TodoQuery
} from '../../shared/types'
import { MAX_CHAT_ATTACHMENTS, MAX_CHAT_ATTACHMENT_PATH_CHARS } from '../../shared/chat-attachments'
import { isValidContextWindow } from '../../shared/context-budget'

import { MAX_PROMPT_BODY, validatePromptLibrary } from '../../shared/prompt-tools'
import { CODING_AGENT_IDS } from '../../shared/coding-agents'
import { AGENT_CONFIG_KEYS } from '../../shared/agent-projects'
import type {
  AgentCatalogInput,
  AgentCommandInput,
  AgentFileSearchInput,
  AgentReference,
  AgentSendInput
} from '../../shared/agent-actions'
import type {
  CodingAgentId,
  CodingAgentMessagesInput,
  CodingAgentSessionInput
} from '../../shared/coding-agents'
import { validateAgentRoles } from '../../shared/agent-handoff'
import { MAX_TOOL_FAVORITES, MAX_TOOL_RECENT, validateToolIds } from '../../shared/tool-shortcuts'
import { USAGE_CLIENTS, USAGE_SORT_KEYS } from '../../shared/agent-usage'
import { parseAgentDraftDocument } from '../../shared/agent-drafts'
import type { AgentDraftDocument, AgentDraftSaveInput } from '../../shared/agent-drafts'
import type { UsageClient, UsageQuery, UsageSortKey } from '../../shared/agent-usage'
import { TRENDING_LANGUAGE_VALUES, TRENDING_PERIOD_VALUES } from '../../shared/github-trending'
import type { TrendingQuery } from '../../shared/github-trending'
import { EXTENSION_SEARCH_MAX_LIMIT, SKILL_SEARCH_MAX_CHARS } from '../../shared/extensions'
import type { McpSearchInput, SkillSearchInput } from '../../shared/extensions'
import { TEXT_FILE_FORMATS, TEXT_FILE_MAX_FILE_CHARS } from '../../shared/text-file'
import type { TextFileCreateInput } from '../../shared/text-file'
import { MIGRATION_CATEGORIES, normalizeMigrationPassphrase } from '../../shared/migration'
import type {
  MigrationCategory,
  MigrationExportInput,
  MigrationImportInput,
  MigrationInspectInput
} from '../../shared/migration'

/** 新增内存服务入参统一在主进程做类型、数量与长度检查。 */
export function validateClipboardConfig(value: unknown): ClipboardHistoryConfig {
  const input = assertObject(value, '剪贴板设置')
  return {
    enabled: requireBoolean(input.enabled, '启用状态'),
    keywords: validateClipboardRules(input.keywords),
    prefixes: validateClipboardRules(input.prefixes)
  }
}

function validateClipboardRules(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 50) throw new Error('忽略规则最多 50 条')
  return value.map((item) => requireString(item, '忽略规则', { maxLength: 200 }))
}

/** 附件入参只做路径结构校验；存在性、类型、大小由主进程附件服务复核。 */
export function validateChatAttachments(value: unknown): ChatAttachmentInput[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error('附件必须是数组')
  if (value.length > MAX_CHAT_ATTACHMENTS) {
    throw new Error(`每条消息最多 ${MAX_CHAT_ATTACHMENTS} 个附件`)
  }
  return value.map((item, index) => {
    const label = `附件 ${index + 1}`
    const body = assertObject(item, label)
    return {
      path: requireString(body.path, `${label} 路径`, {
        maxLength: MAX_CHAT_ATTACHMENT_PATH_CHARS
      })
    }
  })
}

export function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${label}必须是布尔值`)
  return value
}

export function validateClipboardPin(value: unknown): { id: string; pinned: boolean } {
  const input = assertObject(value, '固定记录')
  return {
    id: requireString(input.id, '记录标识', { maxLength: 64 }),
    pinned: requireBoolean(input.pinned, '固定状态')
  }
}

/** 专用 IPC 校验入口，正文不能经 requireString 去除首尾空白。 */
export const validateDeveloperCommandInput = parseDeveloperCommandInput
export const validateDeveloperCommandToggle = parseDeveloperCommandToggle
export const validateDeveloperCommandDelete = parseDeveloperCommandDelete

/** 知识库类别：未传 / 空串表示「全部」，其余只接受小写字母、数字与连字符。 */
export function validateKbCategory(value: unknown, name = '资料类别'): string | undefined {
  const category = optionalString(value, name, { maxLength: 20 })
  if (category === undefined) return undefined
  if (!KB_CATEGORY_PATTERN.test(category)) throw new Error('资料类别只能包含小写字母、数字和连字符')
  return category
}

export function validateKbListInput(value?: unknown): KbListInput {
  if (value === undefined || value === null) return {}
  const body = assertObject(value, '知识库筛选')
  const result: KbListInput = {}
  const category = validateKbCategory(body.category)
  if (category) result.category = category
  if (body.status !== undefined) {
    if (!isKbDocumentStatus(body.status)) throw new Error('资料状态无效')
    result.status = body.status
  }
  const query = optionalString(body.query, '搜索词', { maxLength: 120 })
  if (query) result.query = query
  return result
}

export function validateKbImportInput(value: unknown): {
  paths?: string[]
  category?: string
} {
  if (value === undefined || value === null) return {}
  const body = assertObject(value, '导入参数')
  const result: { paths?: string[]; category?: string } = {}
  if (body.paths !== undefined) {
    const paths = requireStringArray(body.paths, '文件路径')
    if (paths.length > KB_MAX_IMPORT_FILES)
      throw new Error(`单次最多导入 ${KB_MAX_IMPORT_FILES} 个文件`)
    for (const path of paths) {
      if (path.length > 4096) throw new Error('文件路径过长')
      // AI 审批导入只接受绝对路径；相对路径会随主进程 cwd 漂移。
      if (!isAbsolute(path)) throw new Error('请提供文件的绝对路径')
    }
    result.paths = paths
  }
  const category = validateKbCategory(body.category)
  if (category) result.category = category
  return result
}

export function validateKbSearchInput(value: unknown): KbSearchInput {
  const body = assertObject(value, '检索参数')
  const query = requireString(body.query, '检索词', {
    allowEmpty: true,
    maxLength: KB_MAX_QUERY_CHARS
  })
  const result: KbSearchInput = { query }
  const category = validateKbCategory(body.category)
  if (category) result.category = category
  if (body.mode !== undefined) result.mode = requireEnum(body.mode, '检索方式', KB_SEARCH_MODES)
  if (body.topK !== undefined) {
    const topK = requireNonNegativeInt(body.topK, '检索条数')
    if (topK < 1 || topK > 20) throw new Error('检索条数应在 1–20 之间')
    result.topK = topK
  }
  return result
}

export function validateKbDocumentId(value: unknown, name = '资料 ID'): string {
  const id = requireString(value, name, { maxLength: 64 })
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new Error(`${name}无效`)
  return id
}

export function validateKbDocumentInput(value: unknown): {
  documentId: string
  chunkId?: string
} {
  const body = assertObject(value, '资料定位')
  const result: { documentId: string; chunkId?: string } = {
    documentId: validateKbDocumentId(body.documentId)
  }
  if (body.chunkId !== undefined && body.chunkId !== null && body.chunkId !== '') {
    result.chunkId = validateKbDocumentId(body.chunkId, '分块 ID')
  }
  return result
}

/** 剪贴板写入保留原文，命令缩进和结尾换行不能被字符串通用校验裁掉。 */
export function validateClipboardText(value: unknown): string {
  if (typeof value !== 'string') throw new Error('复制内容必须是字符串')
  return value
}

/** 统计参数独立校验，不复用只包含两个已接入运行时的枚举。 */
export function validateUsageClient(value: unknown): UsageClient {
  if (typeof value !== 'string' || !Object.hasOwn(USAGE_CLIENTS, value))
    throw new Error('统计来源无效')
  return value as UsageClient
}

export function validateUsageQuery(value: unknown): UsageQuery {
  const r = assertObject(value, '统计筛选')
  const result: UsageQuery = {}
  if (r.client !== undefined) result.client = validateUsageClient(r.client)
  if (r.project !== undefined)
    result.project = requireString(r.project, '项目', { maxLength: 4096 })
  if (r.model !== undefined) result.model = requireString(r.model, '模型', { maxLength: 4096 })
  for (const key of ['from', 'to'] as const) {
    if (r[key] === undefined) continue
    const day = requireString(r[key], '日期', { maxLength: 10 })
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    )
      throw new Error('日期无效')
    result[key] = day
  }
  if (result.from && result.to && result.from > result.to)
    throw new Error('开始日期不能晚于结束日期')
  if (r.offset !== undefined) {
    if (
      typeof r.offset !== 'number' ||
      !Number.isSafeInteger(r.offset) ||
      r.offset < 0 ||
      r.offset > 1_000_000
    )
      throw new Error('分页位置无效')
    result.offset = r.offset
  }
  if (r.limit !== undefined) {
    if (
      typeof r.limit !== 'number' ||
      !Number.isSafeInteger(r.limit) ||
      r.limit < 1 ||
      r.limit > 5000
    )
      throw new Error('分页条数无效')
    result.limit = r.limit
  }
  if (r.sort !== undefined) {
    if (typeof r.sort !== 'string' || !(USAGE_SORT_KEYS as readonly string[]).includes(r.sort))
      throw new Error('排序字段无效')
    result.sort = r.sort as UsageSortKey
  }
  if (r.desc !== undefined) {
    if (typeof r.desc !== 'boolean') throw new Error('排序方向无效')
    result.desc = r.desc
  }
  if (r.refresh !== undefined) {
    if (typeof r.refresh !== 'boolean') throw new Error('刷新参数无效')
    result.refresh = r.refresh
  }
  return result
}

/** 仅携带本地字段校验文案，与系统和原生协议错误分开。 */
export class CodingAgentValidationError extends Error {}

/** 草稿同样在主进程校验；纯解析器也用于解密后的数据。 */
export function validateAgentDraftDocument(value: unknown): AgentDraftDocument {
  return parseAgentDraftDocument(value)
}

export function validateAgentDraftSave(value: unknown): AgentDraftSaveInput {
  const input = assertObject(value, '保存草稿')
  if (
    typeof input.revision !== 'number' ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0
  )
    throw new Error('草稿修订号无效')
  return { revision: input.revision, document: validateAgentDraftDocument(input.document) }
}

export function validateAgentDraftFlush(value: unknown): { requestId: string; saved: boolean } {
  const input = assertObject(value, '草稿刷新')
  const requestId = requireCodingAgentText(input.requestId, '刷新标识', 100)
  if (typeof input.saved !== 'boolean') throw new Error('草稿刷新状态无效')
  return { requestId, saved: input.saved }
}

function codingAgentObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CodingAgentValidationError('编程请求应为对象')
  return value as Record<string, unknown>
}

export function validateCodingAgentId(value: unknown): CodingAgentId {
  if (typeof value !== 'string' || !CODING_AGENT_IDS.some((id) => id === value))
    throw new CodingAgentValidationError('编程 Agent 无效')
  return value as CodingAgentId
}

/** 限制 trim 前的长度；所有新协议字符串均在主进程收窄。 */
export function requireCodingAgentText(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length > maxLength || !value.trim())
    throw new CodingAgentValidationError(`${name}应为 1 至 ${maxLength} 字符的文本`)
  return value.trim()
}

export function validateCodingAgentSession(value: unknown): CodingAgentSessionInput {
  const input = codingAgentObject(value)
  return {
    runtimeId: validateCodingAgentId(input.runtimeId),
    sessionId: requireCodingAgentText(input.sessionId, '编程会话', 200)
  }
}

/** 分页游标只接受非负整数；缺失表示取尾页。 */
export function validateCodingAgentMessages(value: unknown): CodingAgentMessagesInput {
  const input = codingAgentObject(value)
  const session = validateCodingAgentSession(input)
  if (input.beforeSeq === undefined) return session
  if (
    typeof input.beforeSeq !== 'number' ||
    !Number.isSafeInteger(input.beforeSeq) ||
    input.beforeSeq < 0
  )
    throw new CodingAgentValidationError('会话分页游标无效')
  return { ...session, beforeSeq: input.beforeSeq }
}

export function validateCodingAgentConnect(value: unknown): {
  runtimeId: CodingAgentId
  directory: string
} {
  const input = codingAgentObject(value)
  return {
    runtimeId: validateCodingAgentId(input.runtimeId),
    directory: requireCodingAgentText(input.directory, '项目目录', 4096)
  }
}

export function validateCodingAgentSend(value: unknown): AgentSendInput {
  const input = codingAgentObject(value)
  if (input.literal !== undefined && typeof input.literal !== 'boolean')
    throw new CodingAgentValidationError('文字发送选项无效')
  let references: AgentReference[] | undefined
  if (input.references !== undefined) {
    if (!Array.isArray(input.references) || input.references.length > 20)
      throw new CodingAgentValidationError('最多选择 20 个引用')
    references = input.references.map((value: unknown) => {
      const item = codingAgentObject(value)
      if (item.kind !== 'file' && item.kind !== 'skill' && item.kind !== 'tool')
        throw new CodingAgentValidationError('引用类型无效')
      return {
        id: requireCodingAgentText(item.id, '引用标识', 200),
        kind: item.kind,
        label: requireCodingAgentText(item.label, '引用标签', 4096)
      }
    })
    if (new Set(references.map((item) => item.id)).size !== references.length)
      throw new CodingAgentValidationError('引用不能重复')
  }
  return {
    ...validateCodingAgentSession(input),
    content: requireCodingAgentText(input.content, '编程任务', 50_000),
    references,
    literal: input.literal as boolean | undefined
  }
}

export function validateAgentCatalog(value: unknown): AgentCatalogInput {
  const input = codingAgentObject(value)
  return {
    runtimeId: validateCodingAgentId(input.runtimeId),
    ...(input.sessionId === undefined
      ? {}
      : {
          sessionId: requireCodingAgentText(input.sessionId, '编程会话', 200)
        })
  }
}

export function validateAgentFileSearch(value: unknown): AgentFileSearchInput {
  const input = codingAgentObject(value)
  if (typeof input.query !== 'string' || input.query.length > 200 || /[\0\r\n]/.test(input.query))
    throw new CodingAgentValidationError('文件搜索条件无效')
  return { ...validateCodingAgentConnect(input), query: input.query.trim() }
}

export function validateAgentCommand(value: unknown): AgentCommandInput {
  const input = codingAgentObject(value)
  if (typeof input.arguments !== 'string' || input.arguments.length > 10_000)
    throw new CodingAgentValidationError('命令参数最多 10,000 字符')
  return {
    ...validateCodingAgentSession(input),
    commandId: requireCodingAgentText(input.commandId, '命令标识', 200),
    arguments: input.arguments.trim()
  }
}

export function validateAgentExtensions(value: unknown): {
  runtimeId: CodingAgentId
  directory: string
  enabled: boolean
} {
  const input = codingAgentObject(value)
  if (typeof input.enabled !== 'boolean') throw new CodingAgentValidationError('扩展配置选项无效')
  return { ...validateCodingAgentConnect(input), enabled: input.enabled }
}

export function validateCodingAgentOption(
  value: unknown
): CodingAgentSessionInput & { optionId: string; value: string } {
  const input = codingAgentObject(value)
  return {
    ...validateCodingAgentSession(input),
    optionId: requireCodingAgentText(input.optionId, '配置项', 100),
    value: requireCodingAgentText(input.value, '配置值', 512)
  }
}

export function validateCodingAgentApproval(
  value: unknown
): CodingAgentSessionInput & { approvalId: string; approved: boolean } {
  const input = codingAgentObject(value)
  if (typeof input.approved !== 'boolean') throw new CodingAgentValidationError('审批结果无效')
  return {
    ...validateCodingAgentSession(input),
    approvalId: requireCodingAgentText(input.approvalId, '审批标识', 100),
    approved: input.approved
  }
}

/** 回退只接收本地消息引用或预览凭据，不能提交任意原生轮次。 */
export function validateCodingAgentRevert(
  value: unknown,
  preview: boolean
): CodingAgentSessionInput & { reference: string } {
  const input = codingAgentObject(value)
  return {
    ...validateCodingAgentSession(input),
    reference: requireCodingAgentText(
      preview ? input.messageId : input.token,
      preview ? '消息引用' : '回退凭据',
      200
    )
  }
}

/** 问答只接受有界文本，原生权限和回调对象不能经 IPC 传入。 */
export function validateCodingAgentQuestion(
  value: unknown
): CodingAgentSessionInput & import('../../shared/agent-session').AgentQuestionAnswer {
  const input = codingAgentObject(value)
  if (
    typeof input.cancelled !== 'boolean' ||
    !Array.isArray(input.answers) ||
    input.answers.length > 4
  )
    throw new CodingAgentValidationError('问答结果无效')
  return {
    ...validateCodingAgentSession(input),
    requestId: requireCodingAgentText(input.requestId, '问题引用', 100),
    cancelled: input.cancelled,
    answers: input.answers.map((raw) => {
      const answer = codingAgentObject(raw)
      if (!Array.isArray(answer.values) || answer.values.length > 12)
        throw new CodingAgentValidationError('答案选项无效')
      return {
        questionId: requireCodingAgentText(answer.questionId, '题目引用', 100),
        values: answer.values.map((value) => requireCodingAgentText(value, '答案', 4000))
      }
    })
  }
}

/** 停止引用只能来自端口快照，禁止任意 PID、脚本或命令进入执行服务。 */
export function validatePortStopToken(value: unknown): string {
  if (typeof value !== 'string' || value.length !== 36)
    throw new Error('进程引用无效，请重新查询端口')
  const token = requireString(value, '进程引用', { maxLength: 36 })
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token))
    throw new Error('进程引用无效，请重新查询端口')
  return token
}

/** 在 trim 前限制原始 IPC 长度，避免无效空白或大文件拖慢主进程。 */
export function validateCertificateInput(value: unknown): string {
  if (typeof value !== 'string' || value.length > 131072)
    throw new Error('证书内容应为不超过 128 KiB 的文本')
  return requireString(value, '证书内容', { maxLength: 131072 })
}

/** AI 润色接收原文，长度在 trim 前校验，避免空白绕过输入限制。 */
export function validatePromptPolishInput(value: unknown): string {
  if (typeof value === 'string' && value.length > MAX_PROMPT_BODY)
    throw new Error('提示词最多 12000 字符')
  return requireString(value, '提示词', { maxLength: MAX_PROMPT_BODY })
}

/** 文本文件正文必须保留原始换行与缩进，不能走会自动 trim 的 requireString。 */
export function validateTextFileCreateInput(value: unknown): TextFileCreateInput {
  const input = assertObject(value, '文本文件')
  const format = requireEnum(input.format, '文本文件格式', TEXT_FILE_FORMATS)
  if (typeof input.content !== 'string') throw new Error('文本内容必须是字符串')
  if (!input.content.trim()) throw new Error('文本内容不能为空')
  if (input.content.length > TEXT_FILE_MAX_FILE_CHARS) {
    throw new Error(`文本内容长度不能超过 ${TEXT_FILE_MAX_FILE_CHARS} 字符`)
  }
  return { format, content: input.content }
}

export function validateMigrationExportInput(value: unknown): MigrationExportInput {
  const input = assertObject(value, '迁移导出参数')
  if (!Array.isArray(input.categories) || input.categories.length === 0)
    throw new Error('请至少选择一个迁移类别')
  const categories: MigrationCategory[] = []
  for (const [index, item] of input.categories.entries()) {
    const category = requireEnum(item, `迁移类别 ${index + 1}`, MIGRATION_CATEGORIES)
    if (!categories.includes(category)) categories.push(category)
  }
  if (categories.length === 0) throw new Error('请至少选择一个迁移类别')
  return {
    categories,
    passphrase: normalizeMigrationPassphrase(input.passphrase),
    includeVectors: requireBoolean(input.includeVectors, '资料库向量选项')
  }
}

export function validateMigrationInspectInput(value: unknown): MigrationInspectInput {
  const input = assertObject(value, '迁移预览参数')
  return {
    token: requireString(input.token, '迁移包引用', { maxLength: 64 }),
    passphrase: normalizeMigrationPassphrase(input.passphrase)
  }
}

export function validateMigrationImportInput(value: unknown): MigrationImportInput {
  const input = assertObject(value, '迁移导入参数')
  return {
    token: requireString(input.token, '迁移包引用', { maxLength: 64 }),
    passphrase: normalizeMigrationPassphrase(input.passphrase),
    overwritePasswords: requireBoolean(input.overwritePasswords, '密码覆盖选项')
  }
}

export function requireString(
  value: unknown,
  name: string,
  options: { allowEmpty?: boolean; maxLength?: number } = {}
): string {
  if (typeof value !== 'string') {
    throw new Error(`${name}必须是字符串`)
  }
  const trimmed = value.trim()
  if (!options.allowEmpty && !trimmed) {
    throw new Error(`${name}不能为空`)
  }
  if (options.maxLength && trimmed.length > options.maxLength) {
    throw new Error(`${name}长度不能超过 ${options.maxLength} 字符`)
  }
  return trimmed
}

export function requireNonNegativeInt(value: unknown, name: string): number {
  const num = typeof value === 'string' ? Number(value) : value
  if (typeof num !== 'number' || !Number.isInteger(num) || num < 0) {
    throw new Error(`${name}无效`)
  }
  return num
}

export function requireRatio(value: unknown, name: string): number {
  const num = typeof value === 'string' ? Number(value) : value
  if (typeof num !== 'number' || Number.isNaN(num)) {
    throw new Error(`${name}无效`)
  }
  return Math.min(1, Math.max(0, num))
}

export function requireStringArray(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${name}必须是数组`)
  return value.map((item, index) => requireString(item, `${name}[${index}]`))
}

/**
 * 可选字符串数组：未传或 null 返回 undefined，其余逐项校验并限量。
 *
 * 用于「可选清单」类入参（例如勾选的模型列表）：
 * 不传 = 不改动，[] = 清空，两种语义要区分开，所以不能用 requireStringArray。
 */
export function optionalStringArray(
  value: unknown,
  name: string,
  options: { maxItems?: number; maxLength?: number } = {}
): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new Error(`${name}必须是数组`)
  if (options.maxItems && value.length > options.maxItems) {
    throw new Error(`${name}最多 ${options.maxItems} 项`)
  }
  return value.map((item, index) =>
    requireString(item, `${name}[${index}]`, { maxLength: options.maxLength })
  )
}

/** 枚举 / 白名单校验：动态排序、供应商 id 等外部可控的固定选项必须走这里 */
export function requireEnum<T extends string>(
  value: unknown,
  name: string,
  allowed: readonly T[]
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new Error(`${name}无效`)
  }
  return value as T
}

/** 可选字符串：未传或空串返回 undefined，其余走 requireString 校验 */
export function optionalString(
  value: unknown,
  name: string,
  options: { maxLength?: number } = {}
): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return requireString(value, name, { maxLength: options.maxLength })
}

/**
 * 可选模型名：未传 = 保留旧值（undefined），空串 = 清空（''）。
 * 对话切模型时只传 model，不能顺手清掉向量 / 重排配置。
 */
export function optionalModelName(
  value: unknown,
  name: string,
  maxLength = 80
): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`${name}必须是字符串`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new Error(`${name}长度不能超过 ${maxLength} 字符`)
  return trimmed
}

export function assertObject(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${name}无效`)
  }
  return value as Record<string, unknown>
}

/** 热榜查询：周期与语言都走白名单，缓存标记只接受布尔值。 */
export function validateTrendingQuery(value: unknown): TrendingQuery {
  const body = assertObject(value, '热榜查询')
  const result: TrendingQuery = {
    period: requireEnum(body.period, '榜单周期', TRENDING_PERIOD_VALUES)
  }
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    result.language = requireEnum(body.language, '榜单语言', TRENDING_LANGUAGE_VALUES)
  }
  if (body.force !== undefined) result.force = requireBoolean(body.force, '刷新标记')
  if (body.allowStale !== undefined) result.allowStale = requireBoolean(body.allowStale, '缓存标记')
  return result
}

/** 打开仓库只接受 owner/repo，主进程自己拼固定 GitHub 地址。 */
export function validateRepoFullName(value: unknown): string {
  const name = requireString(value, '仓库名', { maxLength: 201 })
  const [owner, repo, ...rest] = name.split('/')
  if (
    rest.length > 0 ||
    !owner ||
    !repo ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    !/^[A-Za-z0-9_.-]{1,100}$/.test(owner) ||
    !/^[A-Za-z0-9_.-]{1,100}$/.test(repo)
  ) {
    throw new Error('仓库名无效')
  }
  return name
}

/** 校验工具与外观的新增字段，保留既有阅读配置和快捷键的合并语义。 */
/** 模型窗口记录：最多 300 个模型；null 表示删除手动值 */
export function validateModelContextLimits(
  value: unknown
): Record<string, ModelContextLimitInput | null> | undefined {
  if (value === undefined || value === null) return undefined
  const input = assertObject(value, '模型窗口')
  const entries = Object.entries(input)
  if (entries.length > 300) throw new Error('模型窗口最多记录 300 个模型')

  const result: Record<string, ModelContextLimitInput | null> = {}
  for (const [model, raw] of entries) {
    if (!/^(?!.*\.\.)[A-Za-z0-9._:/-]{1,80}$/.test(model)) throw new Error('模型标识无效')
    if (raw === null) {
      result[model] = null
      continue
    }
    const entry = assertObject(raw, '模型窗口记录')
    const tokens = requireNonNegativeInt(entry.tokens, '上下文窗口')
    if (!isValidContextWindow(tokens)) {
      throw new Error('上下文窗口需在 4000 到 10000000 之间')
    }
    result[model] = {
      tokens,
      source: requireEnum(entry.source, '窗口来源', ['manual', 'api'] as const)
    }
  }
  return result
}

export function validateConfigPatch(value: unknown): Record<string, unknown> {
  const patch = assertObject(value, '配置')
  const validated = { ...patch }
  if (Object.hasOwn(patch, 'contextAutoCompact')) {
    validated.contextAutoCompact = requireBoolean(patch.contextAutoCompact, '自动压缩开关')
  }
  if (Object.hasOwn(patch, 'memoryEnabled')) {
    validated.memoryEnabled = requireBoolean(patch.memoryEnabled, '长期记忆开关')
  }
  if (Object.hasOwn(patch, 'appearance')) {
    const appearance = assertObject(patch.appearance, '外观配置')
    const theme = requireEnum(appearance.theme, '应用主题', APP_THEMES)
    if (typeof appearance.backgroundMotion !== 'boolean') throw new Error('背景动效设置无效')
    validated.appearance = { theme, backgroundMotion: appearance.backgroundMotion }
  }
  if (Object.hasOwn(patch, 'promptTemplates'))
    validated.promptTemplates = validatePromptLibrary(patch.promptTemplates)
  if (Object.hasOwn(patch, 'agentRoles'))
    validated.agentRoles = validateAgentRoles(patch.agentRoles)
  if (Object.hasOwn(patch, 'toolOrder')) {
    if (!Array.isArray(patch.toolOrder) || patch.toolOrder.length > 100)
      throw new Error('工具顺序最多 100 项')
    const order = patch.toolOrder.map((id) => requireString(id, '工具标识', { maxLength: 64 }))
    if (order.some((id) => !/^[a-z][a-z0-9-]{0,63}$/.test(id))) throw new Error('工具标识无效')
    if (new Set(order).size !== order.length) throw new Error('工具顺序不能包含重复项')
    validated.toolOrder = order
  }
  if (Object.hasOwn(patch, 'toolFavorites'))
    validated.toolFavorites = validateToolIds(patch.toolFavorites, MAX_TOOL_FAVORITES)
  if (Object.hasOwn(patch, 'toolRecent'))
    validated.toolRecent = validateToolIds(patch.toolRecent, MAX_TOOL_RECENT)
  for (const runtime of CODING_AGENT_IDS) {
    const key = AGENT_CONFIG_KEYS[runtime]
    const alias = runtime === 'claude-desktop' && Object.hasOwn(patch, runtime)
    if (alias && Object.hasOwn(patch, key)) throw new Error('Claude Desktop 配置不能同时提供新旧键')
    if (!alias && !Object.hasOwn(patch, key)) continue
    const preferences = assertObject(patch[alias ? runtime : key], '编程 Agent 配置')
    const fields: Record<string, unknown> = {}
    if (Object.hasOwn(preferences, 'executablePath'))
      fields.executablePath =
        preferences.executablePath === null
          ? null
          : requireString(preferences.executablePath, 'Agent 程序路径', { maxLength: 4096 })
    if (Object.hasOwn(preferences, 'directory'))
      fields.directory = requireString(preferences.directory, '项目目录', {
        maxLength: 4096,
        allowEmpty: true
      })
    if (!Object.keys(fields).length) throw new Error('编程 Agent 配置没有可更新字段')
    if (alias) delete validated[runtime]
    validated[key] = fields
  }
  return validated
}

/** 所有工作台 IPC 入参均先收敛，再交给不依赖 Electron 的业务服务。 */
export function validateOpenCodeInput(value: unknown): { sessionId: string; content: string } {
  const input = assertObject(value, 'OpenCode 请求')
  return {
    sessionId: requireString(input.sessionId, '编程会话', { maxLength: 200 }),
    content: requireString(input.content, '编程任务', { maxLength: 50_000 })
  }
}

export function validateOpenCodeOption(value: unknown): {
  sessionId: string
  optionId: string
  value: string
} {
  const input = assertObject(value, 'OpenCode 配置项')
  return {
    sessionId: requireString(input.sessionId, '编程会话', { maxLength: 200 }),
    optionId: requireString(input.optionId, '配置项', { maxLength: 100 }),
    value: requireString(input.value, '配置值', { maxLength: 512 })
  }
}

export function validateOpenCodeApproval(value: unknown): {
  sessionId: string
  approvalId: string
  approved: boolean
} {
  const input = assertObject(value, 'OpenCode 审批')
  if (typeof input.approved !== 'boolean') throw new Error('审批结果无效')
  return {
    sessionId: requireString(input.sessionId, '编程会话', { maxLength: 200 }),
    approvalId: requireString(input.approvalId, '审批标识', { maxLength: 100 }),
    approved: input.approved
  }
}

/** 待办写入与分页均在主进程校验，不依赖日期输入控件。 */
export function validateTodoInput(value: unknown): TodoInput {
  const body = assertObject(value, '待办内容')
  const date = (input: unknown): number | null => {
    if (input === null) return null
    if (
      typeof input !== 'number' ||
      !Number.isSafeInteger(input) ||
      input < 0 ||
      input > 253402300799999
    )
      throw new Error('待办日期时间无效')
    return input
  }
  const startAtMs = date(body.startAtMs)
  const dueAtMs = date(body.dueAtMs)
  if (startAtMs !== null && dueAtMs !== null && startAtMs > dueAtMs)
    throw new Error('开始时间不能晚于截止时间')
  return {
    id: optionalString(body.id, '待办 ID', { maxLength: 64 }),
    title: requireString(body.title, '待办标题', { maxLength: 120 }).trim(),
    details: requireString(body.details, '待办备注', { allowEmpty: true, maxLength: 4000 }),
    priority: requireEnum(body.priority, '优先级', ['low', 'normal', 'high'] as const),
    startAtMs,
    dueAtMs,
    remind: requireTodoBoolean(body.remind)
  }
}

export function requireTodoBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('待办状态无效')
  return value
}

export function validateTodoQuery(value: unknown): TodoQuery {
  const body = assertObject(value, '待办筛选')
  const offset = requireNonNegativeInt(body.offset, '分页位置')
  const limit = requireNonNegativeInt(body.limit, '分页数量')
  if (offset > 1000000 || limit < 1 || limit > 100) throw new Error('待办分页范围无效')
  return {
    filter: requireEnum(body.filter, '待办筛选', [
      'all',
      'today',
      'upcoming',
      'overdue',
      'completed',
      'archived'
    ] as const),
    focusId: optionalString(body.focusId, '待办 ID', { maxLength: 64 }),
    search: requireString(body.search, '搜索内容', { allowEmpty: true, maxLength: 120 }).trim(),
    offset,
    limit
  }
}

/** 记忆筛选：关键词、类型、状态与分页都有硬上限。 */
export function validateMemoryQuery(value: unknown): MemoryQuery {
  if (value === undefined || value === null) return {}
  const body = assertObject(value, '记忆筛选')
  const result: MemoryQuery = {}
  const query = optionalString(body.query, '记忆关键词', { maxLength: 120 })
  if (query) result.query = query
  if (body.kind !== undefined && body.kind !== null && body.kind !== 'all')
    result.kind = requireEnum(body.kind, '记忆类型', MEMORY_KINDS)
  if (body.status !== undefined && body.status !== null && body.status !== 'all')
    result.status = requireEnum(body.status, '记忆状态', MEMORY_STATUSES)
  if (body.offset !== undefined) {
    const offset = requireNonNegativeInt(body.offset, '分页位置')
    if (offset > 1_000_000) throw new Error('分页位置超出范围')
    result.offset = offset
  }
  if (body.limit !== undefined) {
    const limit = requireNonNegativeInt(body.limit, '分页数量')
    if (limit < 1 || limit > MEMORY_LIMITS.listLimit) throw new Error('分页数量超出范围')
    result.limit = limit
  }
  return result
}

/** 设置页写入：来源与置信度不在入参里，由主进程维护。 */
export function validateMemorySaveInput(value: unknown): MemorySaveInput {
  const body = assertObject(value, '记忆内容')
  const tags =
    optionalStringArray(body.tags, '记忆标签', {
      maxItems: MEMORY_LIMITS.tags,
      maxLength: MEMORY_LIMITS.tag
    }) ?? []
  return {
    id: optionalString(body.id, '记忆 ID', { maxLength: 64 }),
    kind: requireEnum(body.kind, '记忆类型', MEMORY_KINDS),
    title: requireString(body.title, '记忆标题', { maxLength: MEMORY_LIMITS.title }),
    body: requireString(body.body, '记忆正文', { maxLength: MEMORY_LIMITS.body }),
    tags,
    pinned: body.pinned === undefined ? false : requireBoolean(body.pinned, '置顶状态')
  }
}

/** 记忆状态 / 置顶的局部更新；至少带一个字段。 */
export function validateMemoryStateInput(value: unknown): MemoryStateInput {
  const body = assertObject(value, '记忆状态')
  const status =
    body.status === undefined ? undefined : requireEnum(body.status, '记忆状态', MEMORY_STATUSES)
  const pinned = body.pinned === undefined ? undefined : requireBoolean(body.pinned, '置顶状态')
  if (status === undefined && pinned === undefined) throw new Error('没有需要更新的记忆状态')
  return {
    id: requireString(body.id, '记忆 ID', { maxLength: 64 }),
    ...(status !== undefined ? { status } : {}),
    ...(pinned !== undefined ? { pinned } : {})
  }
}

/** 记忆导出只接受 json / markdown，导入没有可伪造的入参。 */
export function validateMemoryExportFormat(value: unknown): MemoryExportFormat {
  return requireEnum(value, '导出格式', MEMORY_EXPORT_FORMATS)
}

/** 技能与 MCP 只有两种入参：刷新开关、检索关键词。 */
export function validateExtensionListInput(value?: unknown): { refresh: boolean } {
  if (value === undefined || value === null) return { refresh: false }
  const body = assertObject(value, '刷新参数')
  if (body.refresh === undefined) return { refresh: false }
  return { refresh: requireBoolean(body.refresh, '刷新参数') }
}

const extensionLimit = (value: unknown): number | undefined => {
  if (value === undefined) return undefined
  const limit = requireNonNegativeInt(value, '分页数量')
  if (limit < 1 || limit > EXTENSION_SEARCH_MAX_LIMIT) throw new Error('分页数量超出范围')
  return limit
}

export function validateSkillSearchInput(value: unknown): SkillSearchInput {
  const body = assertObject(value, '技能搜索')
  const query = requireString(body.query, '搜索关键词', { maxLength: SKILL_SEARCH_MAX_CHARS })
  const result: SkillSearchInput = { query }
  const limit = extensionLimit(body.limit)
  if (limit !== undefined) result.limit = limit
  if (body.offset !== undefined) {
    const offset = requireNonNegativeInt(body.offset, '分页位置')
    if (offset > 1000) throw new Error('分页位置超出范围')
    result.offset = offset
  }
  return result
}

export function validateMcpSearchInput(value: unknown): McpSearchInput {
  const body = assertObject(value, 'MCP 搜索')
  const result: McpSearchInput = {
    query: requireString(body.query, '搜索关键词', { allowEmpty: true, maxLength: 64 })
  }
  const limit = extensionLimit(body.limit)
  if (limit !== undefined) result.limit = limit
  const cursor = optionalString(body.cursor, '分页游标', { maxLength: 256 })
  if (cursor) result.cursor = cursor
  return result
}

/** 技能扫描路径：只接受一段路径字符串，展开与存在性由主进程校验。 */
export function validateSkillRootPath(value: unknown): string {
  const body = assertObject(value, '扫描路径')
  return requireString(body.path, '扫描路径', { maxLength: 1024 }).trim()
}
