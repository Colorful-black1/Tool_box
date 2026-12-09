import type {
  AgentCatalog,
  AgentCatalogInput,
  AgentCommandInput,
  AgentFileSearchInput,
  AgentFileSearchResult,
  AgentSendInput
} from './agent-actions'
import type { AgentQuestionAnswer } from './agent-session'
import type { ClipboardHistoryConfig, ClipboardHistorySnapshot } from './clipboard'
import type { FileDirectoryReference, FileScanSnapshot } from './file-tools'
import type { BackupFolderReference, BackupResult } from './backup'
import type {
  AiOutputEvent,
  AgentPermission,
  AgentToolApprovalInput,
  AgentToolApprovalRequestEvent,
  AgentToolCallEvent,
  AgentToolResultEvent,
  AiConfigView,
  AiFetchModelsInput,
  AiModelListResult,
  AiProfileInput,
  AppInfo,
  AutoStartSetResult,
  AutoStartState,
  BookGroup,
  BookSummary,
  Bookmark,
  ChapterContent,
  ChapterMeta,
  ChatCompactResult,
  ChatCompletedEvent,
  ChatCompactionEvent,
  ChatContextEvent,
  ChatContextView,
  ChatDeltaEvent,
  ChatErrorEvent,
  ChatMessage,
  ChatSendRequest,
  ChatSendResult,
  ChatStoppedEvent,
  ConversationSummary,
  ImportResult,
  LocalIpAddressView,
  MemoryExportFormat,
  MemoryImportResult,
  MemoryItemView,
  MemoryListResult,
  MemoryQuery,
  MemorySaveInput,
  MemoryStateInput,
  PublicIpView,
  PortSnapshot,
  PortProcessStopResult,
  CertificateView,
  NoteSaveInput,
  NoteView,
  OpenCodeEvent,
  OpenCodeInfo,
  OpenCodeSession,
  OpenCodeSessionSummary,
  PasswordDraft,
  PasswordEntryView,
  PasswordInput,
  ReadingProgressInput,
  ShortcutConfig,
  ShortcutSetResult,
  StatsSummary,
  TodoInput,
  TodoView,
  TodoQuery,
  TodoSnapshot,
  TodoEvent
} from './types'
import type {
  CodingAgentId,
  CodingAgentEvent,
  CodingAgentRuntimeView,
  CodingAgentSessionView,
  CodingAgentSessionSummary,
  CodingAgentSessionInput,
  CodingAgentWorkspaceResult,
  CodingAgentRevertInput,
  CodingAgentRevertPreview,
  CodingAgentMessagesInput,
  CodingAgentMessagesPage,
  GitStatusView
} from './coding-agents'
import type { UsageClient, UsageQuery, UsageReport } from './agent-usage'
import type {
  McpScanResult,
  McpSearchInput,
  McpSearchResult,
  SkillRootsView,
  SkillScanResult,
  SkillSearchInput,
  SkillSearchResult
} from './extensions'
import type { TrendingQuery, TrendingResult } from './github-trending'
import type { AiWorldQuery, AiWorldResult } from './ai-model-world'
import type { AgentDraftSnapshot, AgentDraftSaveInput } from './agent-drafts'
import type {
  KbDocumentDetail,
  KbDocumentView,
  KbImportInput,
  KbImportResult,
  KbListInput,
  KbProgressEvent,
  KbSearchInput,
  KbSearchResult
} from './knowledge-base'
import type {
  DeveloperCommandDelete,
  DeveloperCommandInput,
  DeveloperCommandSnapshot,
  DeveloperCommandToggle
} from './developer-commands'
import type { AiAgentArenaQuery, AiAgentArenaResult } from './ai-agent-arena'
import type {
  AiWorldAaKeyInput,
  AiWorldAaKeyStatus,
  AiWorldAaQuery,
  AiWorldAaResult
} from './ai-world-aa'
import type { TextFileCreateInput, TextFileCreateResult, TextFileFormat } from './text-file'
import type {
  MigrationBundleReference,
  MigrationExportInput,
  MigrationExportResult,
  MigrationImportInput,
  MigrationImportResult,
  MigrationInspectInput,
  MigrationPreview
} from './migration'

export interface ToolboxBridge {
  backup: {
    chooseFolder(purpose: 'export' | 'restore'): Promise<BackupFolderReference | null>
    export(token: string): Promise<BackupResult>
    restore(token: string): Promise<BackupResult | null>
  }
  migration: {
    exportBundle(input: MigrationExportInput): Promise<MigrationExportResult | null>
    chooseBundle(): Promise<MigrationBundleReference | null>
    inspect(input: MigrationInspectInput): Promise<MigrationPreview>
    importBundle(input: MigrationImportInput): Promise<MigrationImportResult>
  }
  files: {
    chooseDirectory(): Promise<FileDirectoryReference | null>
    findDuplicates(token: string): Promise<FileScanSnapshot>
    cancelScan(): Promise<void>
    onScan(listener: (snapshot: FileScanSnapshot) => void): () => void
  }
  clipboardHistory: {
    list(): Promise<ClipboardHistorySnapshot>
    clear(id?: string): Promise<ClipboardHistorySnapshot>
    pin(id: string, pinned: boolean): Promise<ClipboardHistorySnapshot>
    setEnabled(config: ClipboardHistoryConfig): Promise<ClipboardHistorySnapshot>
    pause(): Promise<ClipboardHistorySnapshot>
    onEvent(listener: (snapshot: ClipboardHistorySnapshot) => void): () => void
  }
  developerCommands: {
    read(): Promise<DeveloperCommandSnapshot>
    save(input: DeveloperCommandInput): Promise<DeveloperCommandSnapshot>
    setFavorite(input: DeveloperCommandToggle): Promise<DeveloperCommandSnapshot>
    setArchived(input: DeveloperCommandToggle): Promise<DeveloperCommandSnapshot>
    remove(input: DeveloperCommandDelete): Promise<DeveloperCommandSnapshot>
  }
  todos: {
    list(query: TodoQuery): Promise<TodoSnapshot>
    save(input: TodoInput): Promise<TodoView>
    complete(id: string, completed: boolean): Promise<void>
    archive(id: string, archived: boolean): Promise<void>
    testNotification(): Promise<void>
    onEvent(listener: (event: TodoEvent) => void): () => void
  }
  agentDrafts: {
    read(): Promise<AgentDraftSnapshot>
    save(input: AgentDraftSaveInput): Promise<AgentDraftSnapshot>
    onFlush(listener: (requestId: string) => void): () => void
    flushed(input: { requestId: string; saved: boolean }): Promise<void>
  }
  agentUsage: {
    query(input: UsageQuery): Promise<UsageReport>
    chooseSource(client: UsageClient): Promise<boolean>
    resetSource(client: UsageClient): Promise<void>
  }
  /** 本机技能只读扫描；在线结果只给可复制的安装命令。 */
  skillHub: {
    list(input?: { refresh?: boolean }): Promise<SkillScanResult>
    search(input: SkillSearchInput): Promise<SkillSearchResult>
    /** 默认来源与自定义扫描路径；自定义路径只写 Tool_box 自己的配置文件。 */
    roots(): Promise<SkillRootsView>
    addRoot(path: string): Promise<SkillRootsView>
    removeRoot(path: string): Promise<SkillRootsView>
  }
  /** 本机 MCP 配置只读扫描；在线结果只给启动命令与配置片段。 */
  mcpHub: {
    list(input?: { refresh?: boolean }): Promise<McpScanResult>
    search(input: McpSearchInput): Promise<McpSearchResult>
  }
  trending: {
    /** allowStale：只读缓存，可能返回 null；普通查询返回最新结果或抛错 */
    list(query: TrendingQuery): Promise<TrendingResult | null>
    open(fullName: string): Promise<void>
  }
  aiWorld: {
    /** 读取 AI 模型快照；allowStale 只读本地缓存。 */
    get(query?: AiWorldQuery): Promise<AiWorldResult>
    /** 只允许打开当前快照中出现过的来源链接。 */
    openSource(url: string): Promise<void>
  }
  aiWorldAa: {
    /** 读取 Artificial Analysis 模型榜；未配置 Key 时返回 configured=false。 */
    get(query?: AiWorldAaQuery): Promise<AiWorldAaResult>
    /** 只返回是否已配置，不返回 Key 明文。 */
    keyStatus(): Promise<AiWorldAaKeyStatus>
    saveKey(input: AiWorldAaKeyInput): Promise<AiWorldAaKeyStatus>
    clearKey(): Promise<AiWorldAaKeyStatus>
  }
  aiAgentArena: {
    /** 读取 Agent 排行；allowStale 只读本地缓存，force 跳过各来源 TTL。 */
    get(query?: AiAgentArenaQuery): Promise<AiAgentArenaResult>
  }
  knowledge: {
    /** 资料列表只回摘要，不含正文与绝对路径。 */
    list(input?: KbListInput): Promise<KbDocumentView[]>
    /** 不传 paths 时弹系统文件选择框；取消返回 null。AI 审批导入显式传绝对路径。 */
    importFiles(input?: KbImportInput): Promise<KbImportResult | null>
    reindex(documentId: string): Promise<KbDocumentView>
    remove(documentId: string): Promise<void>
    search(input: KbSearchInput): Promise<KbSearchResult>
    /** 详情含分块预览；chunkId 用于引用定位。 */
    document(documentId: string, chunkId?: string): Promise<KbDocumentDetail>
    onProgress(listener: (event: KbProgressEvent) => void): () => void
  }
  codingAgents: {
    listRuntimes(): Promise<CodingAgentRuntimeView[]>
    inspect(runtimeId: CodingAgentId): Promise<CodingAgentRuntimeView>
    chooseExecutable(runtimeId: CodingAgentId): Promise<CodingAgentRuntimeView | null>
    chooseDirectory(runtimeId?: CodingAgentId): Promise<string | null>
    selectProject(input: { runtimeId: CodingAgentId; directory: string }): Promise<string>
    connect(input: { runtimeId: CodingAgentId; directory: string }): Promise<CodingAgentRuntimeView>
    disconnect(runtimeId: CodingAgentId): Promise<void>
    listSessions(runtimeId: CodingAgentId): Promise<CodingAgentSessionSummary[]>
    attachWorkspace(input: CodingAgentSessionInput): Promise<CodingAgentWorkspaceResult>
    /** 读取已连接/已选择项目的 Git 状态；非仓库或未安装 git 时返回 null。 */
    gitStatus(runtimeId: CodingAgentId): Promise<GitStatusView | null>
    /** 按 seq 回取更早的正文页；不传 beforeSeq 时返回尾页。 */
    sessionMessages(input: CodingAgentMessagesInput): Promise<CodingAgentMessagesPage>
    createSession(runtimeId: CodingAgentId): Promise<CodingAgentSessionView>
    resumeSession(input: CodingAgentSessionInput): Promise<CodingAgentSessionView>
    setOption(
      input: CodingAgentSessionInput & { optionId: string; value: string }
    ): Promise<CodingAgentSessionView>
    send(input: AgentSendInput): Promise<void>
    readCatalog(input: AgentCatalogInput): Promise<AgentCatalog>
    searchFiles(input: AgentFileSearchInput): Promise<AgentFileSearchResult>
    executeCommand(input: AgentCommandInput): Promise<void>
    setExtensions(input: {
      runtimeId: CodingAgentId
      directory: string
      enabled: boolean
    }): Promise<void>
    stop(input: CodingAgentSessionInput): Promise<void>
    answerQuestion(input: CodingAgentSessionInput & AgentQuestionAnswer): Promise<void>
    previewRevert(input: CodingAgentRevertInput): Promise<CodingAgentRevertPreview>
    revert(input: CodingAgentSessionInput & { token: string }): Promise<CodingAgentSessionView>
    approve(
      input: CodingAgentSessionInput & { approvalId: string; approved: boolean }
    ): Promise<void>
    openDesktop(runtimeId: CodingAgentId): Promise<void>
    onEvent(listener: (event: CodingAgentEvent) => void): () => void
  }
  tools: {
    inspectCertificate(text: string): Promise<CertificateView[]>
    /** 手动润色；通过 requestId 关联增量，返回最终校验结果，不执行任务或保存会话。 */
    polishPrompt(text: string, requestId?: string): Promise<string>
    stopAi(requestId: string): Promise<void>
    onAiOutput(listener: (event: AiOutputEvent) => void): () => void
  }
  /** 文本转文件：文件只落在应用数据目录，渲染层不能指定路径。 */
  textFile: {
    create(input: TextFileCreateInput): Promise<TextFileCreateResult>
    reveal(format: TextFileFormat): Promise<void>
  }
  opencode: {
    /** 已连接时同步 Desktop 模型可见性；不创建或恢复会话。 */
    inspect(): Promise<OpenCodeInfo>
    chooseExecutable(): Promise<OpenCodeInfo | null>
    chooseDirectory(): Promise<string | null>
    connect(directory: string): Promise<OpenCodeInfo>
    disconnect(): Promise<void>
    listSessions(): Promise<OpenCodeSessionSummary[]>
    openSession(id?: string): Promise<OpenCodeSession>
    setOption(input: {
      sessionId: string
      optionId: string
      value: string
    }): Promise<OpenCodeSession>
    send(input: { sessionId: string; content: string }): Promise<void>
    stop(sessionId: string): Promise<void>
    approve(input: { sessionId: string; approvalId: string; approved: boolean }): Promise<void>
    openDesktop(): Promise<void>
    onEvent(listener: (event: OpenCodeEvent) => void): () => void
  }
  app: {
    info(): Promise<AppInfo>
  }
  settings: {
    /** 全部档案 + 当前启用档案 */
    get(): Promise<AiConfigView>
    /** 新建或更新档案（id 留空为新建），返回最新视图 */
    save(input: AiProfileInput): Promise<AiConfigView>
    remove(id: string): Promise<AiConfigView>
    /** 切换启用档案 */
    activate(id: string): Promise<AiConfigView>
    /** 拉取供应商模型列表；apiKey 留空时用档案已保存的 Key */
    fetchModels(input: AiFetchModelsInput): Promise<AiModelListResult>
  }
  config: {
    get(): Promise<Record<string, unknown> | null>
    set(patch: Record<string, unknown>): Promise<Record<string, unknown> | null>
  }
  chat: {
    listConversations(): Promise<ConversationSummary[]>
    createConversation(): Promise<ConversationSummary>
    renameConversation(id: string, title: string): Promise<ConversationSummary>
    deleteConversation(id: string): Promise<void>
    listMessages(conversationId: string): Promise<ChatMessage[]>
    send(request: ChatSendRequest): Promise<ChatSendResult>
    stop(conversationId: string): Promise<void>
    /** 用系统默认程序打开源文件；文件被移动或删除时抛错。 */
    openAttachment(id: string): Promise<void>
    /** 当前上下文占用、检查点与窗口来源 */
    context(conversationId: string): Promise<ChatContextView>
    /** 手动压缩；进行中会拒绝重复调用 */
    compact(conversationId: string): Promise<ChatCompactResult>
    onContext(listener: (event: ChatContextEvent) => void): () => void
    onCompaction(listener: (event: ChatCompactionEvent) => void): () => void
    onDelta(listener: (event: ChatDeltaEvent) => void): () => void
    onCompleted(listener: (event: ChatCompletedEvent) => void): () => void
    onError(listener: (event: ChatErrorEvent) => void): () => void
    onStopped(listener: (event: ChatStoppedEvent) => void): () => void
    onToolCall(listener: (event: AgentToolCallEvent) => void): () => void
    onToolResult(listener: (event: AgentToolResultEvent) => void): () => void
    onToolApprovalRequest(listener: (event: AgentToolApprovalRequestEvent) => void): () => void
    /** 批准 / 拒绝一次写或破坏性工具调用 */
    approveTool(input: AgentToolApprovalInput): Promise<void>
  }
  agent: {
    /** 当前 Agent 权限档位 */
    getPermission(): Promise<AgentPermission>
    setPermission(permission: AgentPermission): Promise<AgentPermission>
  }
  /** 长期记忆：只管理本机 SQLite，不触发模型请求。 */
  memory: {
    list(query?: MemoryQuery): Promise<MemoryListResult>
    save(input: MemorySaveInput): Promise<MemoryItemView>
    remove(id: string): Promise<void>
    setState(input: MemoryStateInput): Promise<MemoryItemView>
    /** 导出全部状态；返回写入的路径，取消时为 null */
    export(format: MemoryExportFormat): Promise<string | null>
    /** 选择 JSON 文件并合并；取消时为 null */
    import(): Promise<MemoryImportResult | null>
  }
  books: {
    list(): Promise<BookSummary[]>
    search(query: string): Promise<BookSummary[]>
    import(): Promise<BookSummary | null>
    listChapters(bookId: string): Promise<ChapterMeta[]>
    chapterContent(chapterId: string): Promise<ChapterContent>
    progressGet(bookId: string): Promise<{ chapterIdx: number; percent: number } | null>
    progressSave(input: ReadingProgressInput): Promise<void>
    delete(bookId: string): Promise<void>
    reorder(orderedIds: string[]): Promise<void>
    updateMeta(id: string, meta: { title?: string; author?: string }): Promise<BookSummary>
    /** 主进程弹出图片选择框并复制到受管目录；取消时静默返回 */
    setCover(id: string): Promise<void>
    setGroup(ids: string[], groupId: string | null): Promise<void>
  }
  groups: {
    list(): Promise<BookGroup[]>
    create(name: string): Promise<BookGroup>
    rename(id: string, name: string): Promise<void>
    delete(id: string): Promise<void>
  }
  bookmarks: {
    list(bookId: string): Promise<Bookmark[]>
    toggle(input: {
      bookId: string
      chapterIdx: number
      pageIdx: number
      pageIdxRatio: number
      snippet: string
    }): Promise<{ active: boolean }>
    delete(id: string): Promise<void>
  }
  stats: {
    summary(): Promise<StatsSummary>
    flush(input: { durationMs: number; charCount: number }): Promise<void>
  }
  passwords: {
    list(): Promise<PasswordEntryView[]>
    save(input: PasswordInput & { id?: string }): Promise<void>
    delete(id: string): Promise<void>
    setFavorite(id: string, isFavorite: boolean): Promise<void>
    importFixed(): Promise<ImportResult | null>
    importAi(requestId?: string): Promise<PasswordDraft[] | null>
    importSave(drafts: PasswordDraft[]): Promise<number>
  }
  notes: {
    list(): Promise<NoteView[]>
    save(input: NoteSaveInput): Promise<NoteView>
    delete(id: string): Promise<void>
    import(): Promise<NoteView | null>
    export(id: string): Promise<string | null>
  }
  background: {
    pick(): Promise<string | null>
    clear(): Promise<void>
  }
  system: {
    /** 本机非回环网卡地址，不发起公网请求。 */
    networkAddresses(): Promise<LocalIpAddressView[]>
    /** 分别查询当前公网 IPv4 / IPv6；会请求第三方服务，仅在用户触发时调用。 */
    publicIp(): Promise<PublicIpView>
    portProcesses(): Promise<PortSnapshot>
    /** 只接受本次端口快照签发的停止引用，不接受 PID 或命令。 */
    stopPortProcess(token: string): Promise<PortProcessStopResult>
    copyText(text: string): Promise<void>
    /** 把用户选择的 File 转为本机真实路径；合成或粘贴内容没有路径时返回空串。 */
    pathForFile(file: File): string
    /** 读取全局快捷键配置 */
    getShortcut(): Promise<ShortcutConfig>
    /** 修改全局快捷键配置（会立刻生效） */
    setShortcut(config: ShortcutConfig): Promise<ShortcutSetResult>
    /** 读取系统开机自启状态；系统启动项是唯一真相源 */
    getAutoStart(): Promise<AutoStartState>
    /** 修改开机自启；返回操作系统确认后的实际状态 */
    setAutoStart(enabled: boolean): Promise<AutoStartSetResult>
  }
}
