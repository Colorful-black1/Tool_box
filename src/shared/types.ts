export type ChatRole = 'user' | 'assistant'

/** 识别中的只读预览，不传输密码或原始模型 JSON。 */
export interface PasswordAiPreview {
  title: string
  account: string
  url: string
  hasPassword: boolean
}

/** 无会话 AI 工具的增量；最终结果仍通过原请求返回并完成校验。 */
export type AiOutputEvent =
  | { kind: 'prompt-polish'; requestId: string; delta: string }
  | {
      kind: 'password-import'
      requestId: string
      receivedChars: number
      entries: PasswordAiPreview[]
    }

/** 本机网卡的只读地址视图，不包含 MAC、网关或公网探测信息。 */
export interface LocalIpAddressView {
  interfaceName: string
  address: string
  family: 'IPv4' | 'IPv6'
  netmask: string
}

/** 公网出口的单个地址；同一协议可能由不同第三方服务返回。 */
export interface PublicIpEntry {
  address: string
  family: 'IPv4' | 'IPv6'
  source: string
}

/** 公网出口查询结果；IPv4 / IPv6 分别查询，结果不保存归属地或历史。 */
export interface PublicIpView {
  ipv4: PublicIpEntry | null
  ipv6: PublicIpEntry | null
  checkedAt: string
}

/** 端口快照不包含路径或命令行；停止引用仅在主进程短期有效。 */
export interface PortProcessView {
  protocol: 'TCP' | 'UDP'
  address: string
  port: number
  remote: string
  state: string
  pid: number
  processName: string
  stopToken?: string
  stopBlockedReason?: string
}

/** 停止指定进程的结果，不跨进程传递系统错误或异常栈。 */
export interface PortProcessStopResult {
  status:
    | 'stopped'
    | 'gone'
    | 'changed'
    | 'protected'
    | 'denied'
    | 'failed'
    | 'timeout'
    | 'expired'
    | 'busy'
  message: string
}

/** 大量连接时仅返回前 1000 项，并显式报告截断及进程名称降级。 */
export interface PortSnapshot {
  entries: PortProcessView[]
  total: number
  capturedAt: string
  processNamesAvailable: boolean
}

/** X.509 公共元数据；不包含输入原文、私钥或信任链认证结论。 */
export interface CertificateView {
  subject: string
  issuer: string
  subjectAltName: string
  serialNumber: string
  validFrom: string
  validTo: string
  fingerprint256: string
  publicKey: string
  ca: boolean
}

// ============ 外部编程 Agent：OpenCode ============

/** 仅包含程序与目录信息，不包含 OpenCode 登录凭据。 */
export interface OpenCodeInfo {
  executablePath: string | null
  directory: string
  version: string | null
  connected: boolean
  canLoadSession: boolean
  /** Desktop 模型勾选与默认可见规则解析出的 id，不包含目录中的原始设置或请求头。 */
  visibleModelIds: string[]
}

/** ACP 握手/会话返回的可选配置，不假设模型与模式名称固定。 */
export interface OpenCodeOption {
  id: string
  name: string
  category: string
  currentValue: string
  options: Array<{ value: string; label: string }>
}

/** 待用户单次允许或拒绝的外部工具操作。 */
export interface OpenCodeApproval {
  id: string
  title: string
  details: string
  canAllow: boolean
}

/** 工作台的有界文本/工具视图；完整会话由 OpenCode 保存。 */
export interface OpenCodeSession {
  id: string
  title: string
  directory: string
  status: 'ready' | 'running' | 'stopping' | 'disconnected' | 'error'
  /** 可选终态用于新工作台控制操作；旧桥接继续兼容缺失字段。 */
  outcome?: 'completed' | 'stopped' | 'failed' | 'unknown' | null
  contextUsage?: import('./agent-session').AgentContextUsage
  timing?: import('./agent-session').AgentTurnTiming
  questions?: import('./agent-session').AgentQuestionRequest[]
  canRevert?: boolean
  historyRevision?: string
  messages: Array<{ id: string; role: ChatRole; content: string; seq?: number }>
  /** 旧 OpenCode IPC 的尾页窗口；完整正文分页见 coding-agent:messages。 */
  messageWindow?: import('./coding-agents').CodingAgentMessageWindow
  truncatedMessages?: number
  tools: Array<{ id: string; title: string; status: string }>
  options: OpenCodeOption[]
  approvals: OpenCodeApproval[]
  error: string
}

/** OpenCode 原生会话列表摘要，恢复时仍校验工作目录。 */
export interface OpenCodeSessionSummary {
  id: string
  title: string
}

/** 连接状态与会话更新分别推送，避免退出连接后残留运行中状态。 */
export type OpenCodeEvent =
  { kind: 'connection'; connected: boolean } | { kind: 'session'; session: OpenCodeSession }

/** 主进程内部使用：含明文 Key，绝不跨 IPC 传输 */
export interface AiConfig {
  provider: AiProviderId
  baseUrl: string
  model: string
  apiKey: string
}

// ============ AI 供应商 ============

export const AI_PROVIDER_IDS = [
  'deepseek',
  'glm',
  'mimo',
  'openai',
  'opencode-go',
  'opencode-zen',
  'kimi',
  'qwen',
  'siliconflow',
  'custom'
] as const

/** 内置供应商 id；custom 表示用户自定义 OpenAI 兼容端点 */
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number]

export interface AiProviderPreset {
  id: AiProviderId
  name: string
  /** OpenAI 兼容端点（custom 为空，由用户填写） */
  baseUrl: string
  /** 内置推荐模型：远端拉取失败时降级展示 */
  models: string[]
  /** 申请 API Key 的控制台地址 */
  consoleUrl: string
}

/**
 * 内置供应商预设表（端点取自各家官方 OpenAI 兼容文档）。
 * 用户切换供应商时自动填入 baseUrl 与首个推荐模型；
 * 不在表内的服务商一律走 custom 手填。
 */
export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'],
    consoleUrl: 'https://platform.deepseek.com/'
  },
  {
    id: 'glm',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-5.3', 'glm-5.3-flash', 'glm-5.2', 'glm-4.7-flash'],
    consoleUrl: 'https://open.bigmodel.cn/'
  },
  {
    id: 'mimo',
    name: '小米 MiMo',
    baseUrl: 'https://api.xiaomimimo.com/v1',
    models: ['mimo-v2.5-pro', 'mimo-v2.5'],
    consoleUrl: 'https://platform.xiaomimimo.com/'
  },
  {
    id: 'openai',
    name: 'OpenAI GPT',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-5.1', 'gpt-5', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
    consoleUrl: 'https://platform.openai.com/'
  },
  {
    id: 'opencode-go',
    name: 'OpenCode Go',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    /**
     * 内置推荐 = 供应商目录的**兜底快照**，不是全部。
     * 实测该目录是动态的（两次请求返回的模型数都不一样），
     * 所以只保一批主流模型，真正的完整列表靠「获取模型」实时拉取。
     */
    models: [
      'glm-5.3',
      'glm-5.3-flash',
      'glm-5.2',
      'grok-4.6',
      'grok-4.7',
      'gpt-6-luna',
      'gpt-5.6-luna',
      'claude-haiku-5-5',
      'kimi-k3',
      'kimi-k2.7-code',
      'minimax-m3',
      'minimax-m2.7',
      'mimo-v2.6-pro',
      'qwen3.7-max',
      'qwen3.8-max',
      'deepseek-v4-pro',
      'deepseek-v4.1-flash'
    ],
    consoleUrl: 'https://opencode.ai/go'
  },
  {
    id: 'opencode-zen',
    name: 'OpenCode Zen',
    /**
     * Zen 是 OpenCode 的按量 / 免费模型入口，和 Go 订阅不是同一条链路。
     * `/zen/v1` 是 Zen 的 OpenAI 兼容根路径；免费模型都走
     * `/chat/completions`，因此不需要像 Go 那样额外发送会话头。
     */
    baseUrl: 'https://opencode.ai/zen/v1',
    /**
     * 内置推荐 = 免费模型的兜底快照，不是全部。
     * 免费档会随 OpenCode 活动调整，完整列表（含付费模型）靠「获取模型」实时拉取。
     */
    models: [
      'deepseek-v4.1-flash-free',
      'glm-5.3-flash-free',
      'mimo-v2.6-flash-free',
      'minimax-m3.1-flash-free',
      'longcat-2.5-free',
      'nemotron-3.5-lightning-free',
      'nemotron-3.5-super-vl-free',
      'iceman-free',
      'inkling-2-small-free',
      'beam-free',
      'flint-40b-free',
      'big-pickle'
    ],
    consoleUrl: 'https://opencode.ai/zen'
  },
  {
    id: 'kimi',
    name: 'Kimi 月之暗面',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['kimi-k2.5', 'kimi-k2-turbo-preview', 'moonshot-v1-128k', 'moonshot-v1-32k'],
    consoleUrl: 'https://platform.moonshot.cn/'
  },
  {
    id: 'qwen',
    name: '通义千问 Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen3-max', 'qwen3.5-plus', 'qwen3.5-turbo', 'qwen-plus', 'qwen-turbo'],
    consoleUrl: 'https://bailian.console.aliyun.com/'
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow 硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: [
      'deepseek-ai/DeepSeek-V3.2',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen3-235B-A22B-Instruct-2507',
      'moonshotai/Kimi-K2-Instruct-0905'
    ],
    consoleUrl: 'https://cloud.siliconflow.cn/'
  },
  {
    id: 'custom',
    name: '自定义（OpenAI 兼容）',
    baseUrl: '',
    models: [],
    consoleUrl: ''
  }
]

export function findAiProvider(id: AiProviderId): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find((preset) => preset.id === id) ?? AI_PROVIDER_PRESETS[0]
}

export function isAiProviderId(value: unknown): value is AiProviderId {
  return typeof value === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(value)
}

/** 按 baseUrl 反查供应商，用于旧配置迁移时补全 provider */
export function matchProviderByBaseUrl(baseUrl: string): AiProviderId {
  const target = baseUrl.trim().replace(/\/+$/, '').toLowerCase()
  if (!target) return 'custom'
  const hit = AI_PROVIDER_PRESETS.find(
    (preset) => preset.baseUrl && preset.baseUrl.replace(/\/+$/, '').toLowerCase() === target
  )
  return hit?.id ?? 'custom'
}

// ============ AI 配置档案（多套，一键切换） ============

/** 脱敏档案视图：只暴露 hasApiKey，不含明文 Key */
export interface AiProfileView {
  id: string
  name: string
  provider: AiProviderId
  baseUrl: string
  model: string
  hasApiKey: boolean
  /**
   * 用户在设置里勾选的模型清单。
   *
   * 对话下拉**只显示这里勾选的模型**（外加当前正在用的那个）。
   * 为空时回落到该供应商的内置推荐 —— 这样新配置第一次用也不会是空下拉。
   */
  selectedModels?: string[]
  /** 知识库语义检索用的向量模型；空串表示不启用语义检索。 */
  embeddingModel: string
  /** 检索结果重排模型；空串表示不重排。 */
  rerankModel: string
  /** 每个模型解析到的上下文窗口；未记录的模型回落到默认 128k。 */
  modelContextLimits?: Record<string, ModelContextLimitView>
}

export interface AiConfigView {
  profiles: AiProfileView[]
  activeId: string | null
}

export interface AiProfileInput {
  /** 留空表示新建档案 */
  id?: string
  name: string
  provider: AiProviderId
  baseUrl: string
  model: string
  /** 留空表示沿用已保存的 Key */
  apiKey?: string
  /** 对话下拉要显示的模型清单；留空表示沿用已保存的勾选，空数组表示清空 */
  selectedModels?: string[]
  /**
   * 知识库向量模型 / 重排模型：
   * 不传 = 保留原值（对话切模型时不会顺手清掉），空串 = 清空。
   */
  embeddingModel?: string
  rerankModel?: string
  /**
   * 本次保存要更新的模型窗口：source = manual 为手填，api 为模型列表结果；
   * null 表示删除该模型的手动值。不传 = 保留已保存值。
   */
  modelContextLimits?: Record<string, ModelContextLimitInput | null>
}

/** 获取模型列表入参：apiKey 留空时回落到档案已保存的 Key */
export interface AiFetchModelsInput {
  profileId?: string
  provider: AiProviderId
  baseUrl: string
  apiKey?: string
}

/** remote = 供应商接口实时返回；preset = 远端失败，降级为内置推荐列表 */
export type AiModelSource = 'remote' | 'preset'

export interface AiModelListResult {
  models: string[]
  source: AiModelSource
  /** 从 /models 元数据解析到的上下文窗口；不含未返回窗口的模型 */
  contextWindows?: Record<string, number>
  /** 降级或异常提示文案（已脱敏） */
  message?: string
}

export interface ConversationSummary {
  id: string
  title: string
  createdAtMs: number
  updatedAtMs: number
  messageCount: number
}

export type ChatAttachmentKind = 'text' | 'image'

/** 渲染层提交的本机文件路径；主进程重新校验存在性、类型与大小。 */
export interface ChatAttachmentInput {
  path: string
}

/** 历史消息上的附件视图；数据库只保存路径与元数据，不保存文件内容。 */
export interface ChatAttachmentView {
  id: string
  kind: ChatAttachmentKind
  name: string
  mime: string
  sizeBytes: number
  truncated: boolean
  textChars?: number
  textTokens?: number
  width?: number
  height?: number
  /** 仅主进程构造模型请求时填充；listMessages 不返回文件内容。 */
  text?: string
  imageDataUrl?: string
  /** 源文件已被移动或删除。 */
  missing?: boolean
}

export interface ChatMessage {
  id: string
  conversationId: string
  role: ChatRole
  content: string
  createdAtMs: number
  attachments?: ChatAttachmentView[]
}

export interface ChatSendRequest {
  conversationId: string
  content: string
  attachments?: ChatAttachmentInput[]
}

export interface ChatSendResult {
  userMessage: ChatMessage
  conversation: ConversationSummary
}

export interface ChatDeltaEvent {
  conversationId: string
  delta: string
}

export interface ChatCompletedEvent {
  conversationId: string
  message: ChatMessage
  conversation: ConversationSummary
}

export interface ChatErrorEvent {
  conversationId: string
  message: string
}

export interface ChatStoppedEvent {
  conversationId: string
}

// ============ 对话上下文：占用与压缩 ============

/** 窗口来源：手动 / 模型列表接口 / 超长错误学习 / 目录兜底 / 保守默认 */
export type ContextWindowSource = 'manual' | 'api' | 'learned' | 'catalog' | 'default'

/** 单个模型的窗口记录（视图只读） */
export interface ModelContextLimitView {
  tokens: number
  source: Exclude<ContextWindowSource, 'default'>
  updatedAtMs: number
}

/** 档案保存时提交的窗口记录：learned 只能由主进程写入 */
export interface ModelContextLimitInput {
  tokens: number
  source: 'manual' | 'api'
}

/** 上下文占用的分项，单位为估算 token */
export interface ChatContextBreakdown {
  /** system prompt */
  system: number
  /** 上次请求注入的长期记忆（已包含在 system 中，这里单独展示） */
  memory: number
  /** 当前权限下暴露的工具 schema */
  tools: number
  /** 已生成的检查点摘要 */
  summary: number
  /** 检查点之后的原文消息 */
  messages: number
}

/** 上一次模型调用的实测用量；只存在内存，重启后为空 */
export interface ChatContextUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  model: string
  measuredAtMs: number
}

/** 当前生效的检查点 */
export interface ChatCheckpointView {
  id: string
  coveredMessageId: string
  coveredMessageCount: number
  /** 摘要输入被二次裁剪、未纳入摘要的最早消息条数 */
  omittedMessageCount: number
  summary: string
  /** 摘要本身的估算 token */
  tokens: number
  /** 被摘要替换掉的原文估算 token，用于展示释放量 */
  sourceTokens: number
  model: string
  createdAtMs: number
}

/** 上下文浮层 / 标题栏所需的只读视图 */
export interface ChatContextView {
  conversationId: string
  model: string
  windowTokens: number
  windowSource: ContextWindowSource
  thresholdTokens: number
  estimatedTokens: number
  /** 0-100，可能超过 100 */
  percent: number
  breakdown: ChatContextBreakdown
  lastUsage: ChatContextUsage | null
  checkpoint: ChatCheckpointView | null
  autoCompact: boolean
  compacting: boolean
  messageCount: number
}

export interface ChatCompactResult {
  compacted: boolean
  coveredMessages: number
  freedTokens: number
  message?: string
  checkpoint?: ChatCheckpointView
}

export interface ChatContextEvent {
  conversationId: string
  context: ChatContextView
}

export type ChatCompactionPhase = 'started' | 'finished' | 'failed' | 'skipped'

export interface ChatCompactionEvent {
  conversationId: string
  phase: ChatCompactionPhase
  message?: string
  result?: ChatCompactResult
}

// ============ 助手长期记忆 ============

/** 记忆类型：偏好 / 画像 / 约束 / 流程 / 有时效的事件 */
export const MEMORY_KINDS = [
  'preference',
  'profile',
  'constraint',
  'procedural',
  'episodic'
] as const

export type MemoryKind = (typeof MEMORY_KINDS)[number]

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  preference: '偏好',
  profile: '画像',
  constraint: '约束',
  procedural: '流程',
  episodic: '事件'
}

/** 记忆状态：待确认 / 生效 / 归档 / 拒绝 */
export const MEMORY_STATUSES = ['pending', 'active', 'archived', 'rejected'] as const

export type MemoryStatus = (typeof MEMORY_STATUSES)[number]

export const MEMORY_STATUS_LABELS: Record<MemoryStatus, string> = {
  pending: '待确认',
  active: '生效',
  archived: '已归档',
  rejected: '已拒绝'
}

/** 标题、正文与标签的上限；IPC 与工具层共用，避免两套口径。 */
export const MEMORY_LIMITS = {
  title: 80,
  body: 2000,
  tags: 8,
  tag: 24,
  excerpt: 500,
  listLimit: 50
} as const

/** 一条长期记忆的只读视图。 */
export interface MemoryItemView {
  id: string
  kind: MemoryKind
  title: string
  body: string
  tags: string[]
  scope: string
  /** 0–1；显式记忆默认 0.9 */
  confidence: number
  status: MemoryStatus
  pinned: boolean
  sourceConversationId: string | null
  sourceMessageId: string | null
  /** 用户原话摘录，最多 500 字符；不保存完整对话 */
  sourceExcerpt: string | null
  createdAtMs: number
  updatedAtMs: number
  lastUsedAtMs: number | null
  expiresAtMs: number | null
}

/** 列表筛选；kind / status 为 all 时不过滤。 */
export interface MemoryQuery {
  query?: string
  kind?: MemoryKind | 'all'
  status?: MemoryStatus | 'all'
  offset?: number
  limit?: number
}

export interface MemoryListResult {
  items: MemoryItemView[]
  total: number
  /** 生效且置顶的条数，供设置页概览 */
  pinnedCount: number
  /** 等待审核的候选数，供设置页提示 */
  pendingCount: number
}

/** 设置页新建 / 编辑：来源与置信度由主进程维护，渲染层不可伪造。 */
export interface MemorySaveInput {
  id?: string
  kind: MemoryKind
  title: string
  body: string
  tags: string[]
  pinned: boolean
}

/** 状态与置顶的局部更新。 */
export interface MemoryStateInput {
  id: string
  status?: MemoryStatus
  pinned?: boolean
}

/** 导出格式：JSON 可恢复，Markdown 只做人工阅读与归档。 */
export const MEMORY_EXPORT_FORMATS = ['json', 'markdown'] as const

export type MemoryExportFormat = (typeof MEMORY_EXPORT_FORMATS)[number]

/** 导入结果：同标题按导入内容合并，非法项跳过。 */
export interface MemoryImportResult {
  total: number
  imported: number
  updated: number
  skipped: number
}

// ============ AI 助手 Agent（工具接管） ============

/**
 * Agent 权限档位（对标编辑器 Agent 的三档）：
 * - readonly  只读：仅暴露只读工具，任何写操作都不可用
 * - confirm  写操作需确认：只读自动执行，写 / 破坏性工具执行前需用户批准
 * - full     完全访问：所有工具自动执行
 */
export const AGENT_PERMISSION_MODES = ['readonly', 'confirm', 'full'] as const

export type AgentPermission = (typeof AGENT_PERMISSION_MODES)[number]

export const DEFAULT_AGENT_PERMISSION: AgentPermission = 'confirm'

/** Agent 权限的人类可读标签 */
export const AGENT_PERMISSION_LABELS: Record<AgentPermission, string> = {
  readonly: '只读',
  confirm: '写操作确认',
  full: '完全访问'
}

export function isAgentPermission(value: unknown): value is AgentPermission {
  return typeof value === 'string' && (AGENT_PERMISSION_MODES as readonly string[]).includes(value)
}

/** 工具风险级别：决定 confirm 档位下是否需要人工确认 */
export type AgentToolRisk = 'read' | 'write' | 'destructive'

/** 工具开始执行（已获批准或无需批准） */
export interface AgentToolCallEvent {
  conversationId: string
  callId: string
  name: string
  /** 人类可读的入参摘要（截断、脱敏） */
  args: string
}

/** 工具执行结束 */
export interface AgentToolResultEvent {
  conversationId: string
  callId: string
  ok: boolean
  /** 结果摘要（截断、脱敏） */
  summary: string
}

/** 请求用户批准一个写 / 破坏性工具调用 */
export interface AgentToolApprovalRequestEvent {
  conversationId: string
  callId: string
  name: string
  args: string
  risk: AgentToolRisk
}

/** 渲染层对审批请求的答复 */
export interface AgentToolApprovalInput {
  conversationId: string
  callId: string
  approved: boolean
}

// ============ 阅读配置 ============

/** 翻页模式：上下滚动 / 左右翻页 / 覆盖翻页 */
export type PageMode = 'scroll' | 'horizontal' | 'cover'

/** 书架排序：手动 / 最近阅读 / 添加时间 / 书名 */
export type BookshelfSort = 'manual' | 'recentRead' | 'addedTime' | 'title'

/** 老板键伪装目标：无 / Excel / Word */
export type DisguiseTarget = 'none' | 'excel' | 'word'

export interface ReadConfig {
  fontSize: number
  lineSpacing: number
  fontFamily: string
  themeIndex: number
  nightMode: boolean
  pageMode: PageMode
  brightnessMask: number
  disguiseTarget: DisguiseTarget
  blurOnFocusLost: boolean
  bossHotkey: string
  pinned: boolean
  appBgPreset: number
  appBgImage: string
  bookshelfSort: BookshelfSort
  lockEnabled: boolean
  relockDelayMs: number
}

export interface ReaderTheme {
  name: string
  background: string
  foreground: string
}

/** 与旧项目 reader_menu.dart 一致的 5 套主题，默认索引 1（米黄） */
export const READER_THEMES: ReaderTheme[] = [
  { name: '纸白', background: '#F7F7F5', foreground: '#2B2B2B' },
  { name: '米黄', background: '#F5EFDC', foreground: '#3B3226' },
  { name: '护眼绿', background: '#CCE8CF', foreground: '#243326' },
  { name: '羊皮纸', background: '#E8DCC0', foreground: '#4A3B2A' },
  { name: '夜黑', background: '#121212', foreground: '#B8B8B8' }
]

export const NIGHT_THEME: ReaderTheme = {
  name: '夜间',
  background: '#121212',
  foreground: '#9E9E9E'
}

export const FONT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '默认' },
  { value: 'SimSun', label: '宋体' },
  { value: 'SimHei', label: '黑体' },
  { value: 'KaiTi', label: '楷体' },
  { value: 'Microsoft YaHei', label: '雅黑' }
]

export const DEFAULT_READ_CONFIG: ReadConfig = {
  fontSize: 19,
  lineSpacing: 1.6,
  fontFamily: '',
  themeIndex: 1,
  nightMode: false,
  pageMode: 'scroll',
  brightnessMask: 0,
  disguiseTarget: 'none',
  blurOnFocusLost: true,
  bossHotkey: 'Alt+H',
  pinned: false,
  appBgPreset: 0,
  appBgImage: '',
  bookshelfSort: 'manual',
  lockEnabled: false,
  relockDelayMs: 60_000
}

export function effectiveReaderTheme(config: ReadConfig): ReaderTheme {
  if (config.nightMode) return NIGHT_THEME
  return READER_THEMES[config.themeIndex] ?? READER_THEMES[1]
}

// ============ 书架 / 阅读器 ============

export interface BookGroup {
  id: string
  name: string
  sortIndex: number
}

export interface BookSummary {
  id: string
  title: string
  author: string
  chapterCount: number
  coverPath: string
  sortIndex: number
  groupId: string | null
  createdAtMs: number
  updatedAtMs: number
  progress: {
    chapterIdx: number
    percent: number
    updatedAtMs: number
  } | null
}

export interface ChapterMeta {
  id: string
  idx: number
  title: string
  wordCount: number
}

export interface ChapterContent {
  id: string
  idx: number
  title: string
  content: string
}

/** 书内搜索命中（两端同名同义） */
export interface ChapterSearchHit {
  chapterIdx: number
  chapterTitle: string
  /** 命中位置在章节正文里的比例（0~1），用于直接跳过去 */
  ratio: number
  /** 命中前后的正文片段 */
  before: string
  match: string
  after: string
}

export interface ReadingProgressInput {
  bookId: string
  chapterIdx: number
  percent: number
}

export interface Bookmark {
  id: string
  bookId: string
  chapterIdx: number
  pageIdx: number
  /** 章内比例（0~1），用于跳转时换算页码 */
  pageIdxRatio: number
  snippet: string
  createdAtMs: number
}

export interface SearchHit {
  chapterIdx: number
  chapterTitle: string
  pageIdx: number
  before: string
  match: string
  after: string
}

export interface ReadingStat {
  date: string
  durationMs: number
  charCount: number
}

export interface StatsSummary {
  todayDurationMs: number
  totalDurationMs: number
  totalCharCount: number
  recent: ReadingStat[]
}

/** 任意日期区间的阅读统计 */
export interface StatsRange {
  fromDate: string
  toDate: string
  totalDurationMs: number
  totalCharCount: number
  /** 区间内有阅读记录的天数 */
  activeDays: number
  daily: ReadingStat[]
}

// ============ 密码箱 ============

export interface PasswordInput {
  title: string
  url: string
  account: string
  password: string
  remark: string
  isFavorite?: boolean
  updatedAtMs?: number
}

export interface PasswordEntryView extends PasswordInput {
  id: string
  firstLetter: string
  isFavorite: boolean
  isDecryptable: boolean
  createdAtMs: number
  updatedAtMs: number
}

export type PasswordImportMode = 'fixed' | 'ai'

export interface PasswordDraft {
  title: string
  url: string
  account: string
  password: string
  remark: string
  updatedAtMs?: number
  duplicate?: boolean
}

export interface PasswordImportOutcome {
  entries: PasswordDraft[]
  skipped: number
}

// ============ 待办清单 ============

/** 普通本地待办，不用于保存密码或其他秘密。 */
export interface TodoInput {
  id?: string
  title: string
  details: string
  priority: 'low' | 'normal' | 'high'
  startAtMs: number | null
  dueAtMs: number | null
  remind: boolean
}

export interface TodoView extends TodoInput {
  id: string
  completedAtMs: number | null
  archivedAtMs: number | null
  createdAtMs: number
  updatedAtMs: number
}

export type TodoFilter = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed' | 'archived'

/** 分页查询不接收 SQL 排序或动态条件。 */
export interface TodoQuery {
  focusId?: string
  filter: TodoFilter
  search: string
  offset: number
  limit: number
}

export interface TodoSnapshot {
  items: TodoView[]
  total: number
  notificationStatus: string | null
}

/** changed 只通知刷新；open 由用户点击系统通知触发。 */
export type TodoEvent = { type: 'changed' } | { type: 'open'; id: string | null }

// ============ 记事本 ============

export interface NoteSaveInput {
  id?: string
  title: string
  content: string
}

export interface NoteView {
  id: string
  title: string
  content: string
  createdAtMs: number
  updatedAtMs: number
}

export interface ImportResult {
  imported: number
  skipped: number
}

// ============ 设置 / 系统 ============

export interface AppInfo {
  name: string
  version: string
  platform: string
}

export interface BackgroundPreset {
  index: number
  name: string
  color: string
  dark: boolean
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { index: 0, name: '白', color: '#FFFFFF', dark: false },
  { index: 1, name: '灰', color: '#F2F3F5', dark: false },
  { index: 2, name: '黑', color: '#121212', dark: true }
]

export type RelockDelay = 0 | 60_000 | 300_000

export const RELOCK_OPTIONS: Array<{ value: RelockDelay; label: string }> = [
  { value: 0, label: '立即' },
  { value: 60_000, label: '1 分钟' },
  { value: 300_000, label: '5 分钟' }
]

// ============ 全局快捷键 ============

/**
 * 全局快捷键配置：唤起百宝箱窗口。
 *
 * 默认关闭 —— 全局占用快捷键容易和别的程序打架，该由用户自己开。
 */
export interface ShortcutConfig {
  /** 是否启用 */
  enabled: boolean
  /** Electron accelerator 写法，例如 Control+Shift+Space */
  accelerator: string
}

/** 可选的快捷键组合：给用户选而不是手输，避免拼错 */
export const SHORTCUT_ACCELERATORS: readonly string[] = [
  'Control+Shift+Space',
  'Control+Shift+K',
  'Control+Alt+T',
  'Alt+Space'
]

/** 默认配置：关闭状态 + 默认组合 */
export const DEFAULT_SHORTCUT_CONFIG: ShortcutConfig = {
  enabled: false,
  accelerator: 'Control+Shift+Space'
}

/** 设置全局快捷键的结果 */
export interface ShortcutSetResult {
  /** 是否设置成功 */
  ok: boolean
  /** 失败原因（快捷键被占用等），成功时为空 */
  error?: string
  /** 当前生效的配置（失败时是原来的那一份） */
  config: ShortcutConfig
}

// ============ 开机自启 ============

/**
 * 开机自启状态。
 *
 * 系统启动项是唯一真相源：用户在任务管理器或系统设置里禁用后，
 * 这里要能如实反映，而不是继续显示本地保存的偏好。
 */
export interface AutoStartState {
  /** 仅 Windows 打包版为 true；开发模式与非 Windows 为 false */
  supported: boolean
  /** 系统启动项是否已注册 */
  enabled: boolean
  /** 已注册但被任务管理器 / 系统设置禁用 */
  blocked: boolean
  /** 不可用或读取失败时的用户可读原因 */
  reason?: string
}

/** 修改开机自启的结果 */
export interface AutoStartSetResult {
  /** 是否设置成功 */
  ok: boolean
  /** 修改后重新读取到的实际状态（失败时保持原状） */
  state: AutoStartState
  /** 失败原因，成功时为空 */
  error?: string
}
