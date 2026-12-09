import { contextBridge, ipcRenderer, webUtils } from 'electron'

import { CHAT_EVENT, IPC, WINDOW_EVENT } from '../shared/ipc-contract'
import type {
  AiOutputEvent,
  AgentPermission,
  AgentToolApprovalInput,
  AgentToolApprovalRequestEvent,
  AgentToolCallEvent,
  AgentToolResultEvent,
  AiFetchModelsInput,
  AiProfileInput,
  ChatCompactResult,
  ChatCompletedEvent,
  ChatCompactionEvent,
  ChatContextEvent,
  ChatContextView,
  ChatDeltaEvent,
  ChatErrorEvent,
  ChatSendRequest,
  ChatStoppedEvent,
  MemoryExportFormat,
  MemoryQuery,
  MemorySaveInput,
  MemoryStateInput,
  NoteSaveInput,
  OpenCodeEvent,
  PasswordDraft,
  PasswordInput,
  ReadingProgressInput,
  ShortcutConfig,
  TodoEvent
} from '../shared/types'
import type { ToolboxBridge } from '../shared/bridge'
import type { ClipboardHistorySnapshot } from '../shared/clipboard'
import type { FileScanSnapshot } from '../shared/file-tools'
import type { CodingAgentEvent } from '../shared/coding-agents'
import type { KbProgressEvent } from '../shared/knowledge-base'
import type { TrendingQuery } from '../shared/github-trending'
import type { AiWorldQuery } from '../shared/ai-model-world'
import type { AiWorldAaKeyInput, AiWorldAaQuery } from '../shared/ai-world-aa'
import type { AiAgentArenaQuery } from '../shared/ai-agent-arena'
import type { McpSearchInput, SkillSearchInput } from '../shared/extensions'
import type { TextFileCreateInput, TextFileFormat } from '../shared/text-file'
import type {
  MigrationExportInput,
  MigrationImportInput,
  MigrationInspectInput
} from '../shared/migration'

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: unknown, payload: T): void => {
    listener(payload)
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

const bridge: ToolboxBridge = {
  backup: {
    chooseFolder: (purpose) => ipcRenderer.invoke(IPC.backupChooseFolder, purpose),
    export: (token) => ipcRenderer.invoke(IPC.backupExport, token),
    restore: (token) => ipcRenderer.invoke(IPC.backupRestore, token)
  },
  migration: {
    exportBundle: (input: MigrationExportInput) => ipcRenderer.invoke(IPC.migrationExport, input),
    chooseBundle: () => ipcRenderer.invoke(IPC.migrationChooseBundle),
    inspect: (input: MigrationInspectInput) => ipcRenderer.invoke(IPC.migrationInspect, input),
    importBundle: (input: MigrationImportInput) => ipcRenderer.invoke(IPC.migrationImport, input)
  },
  files: {
    chooseDirectory: () => ipcRenderer.invoke(IPC.filesChooseDirectory),
    findDuplicates: (token) => ipcRenderer.invoke(IPC.filesFindDuplicates, token),
    cancelScan: () => ipcRenderer.invoke(IPC.filesCancelScan),
    onScan: (listener) => subscribe<FileScanSnapshot>(WINDOW_EVENT.fileScan, listener)
  },
  clipboardHistory: {
    list: () => ipcRenderer.invoke(IPC.clipboardList),
    clear: (id) => ipcRenderer.invoke(IPC.clipboardClear, id),
    pin: (id, pinned) => ipcRenderer.invoke(IPC.clipboardPin, { id, pinned }),
    setEnabled: (config) => ipcRenderer.invoke(IPC.clipboardEnabled, config),
    pause: () => ipcRenderer.invoke(IPC.clipboardPause),
    onEvent: (listener) => subscribe<ClipboardHistorySnapshot>(WINDOW_EVENT.clipboard, listener)
  },
  developerCommands: {
    read: () => ipcRenderer.invoke(IPC.developerCommandsRead),
    save: (input) => ipcRenderer.invoke(IPC.developerCommandsSave, input),
    setFavorite: (input) => ipcRenderer.invoke(IPC.developerCommandsFavorite, input),
    setArchived: (input) => ipcRenderer.invoke(IPC.developerCommandsArchive, input),
    remove: (input) => ipcRenderer.invoke(IPC.developerCommandsDelete, input)
  },
  todos: {
    list: (query) => ipcRenderer.invoke(IPC.todosList, query),
    save: (input) => ipcRenderer.invoke(IPC.todosSave, input),
    complete: (id, completed) => ipcRenderer.invoke(IPC.todosComplete, id, completed),
    archive: (id, archived) => ipcRenderer.invoke(IPC.todosArchive, id, archived),
    testNotification: () => ipcRenderer.invoke(IPC.todosNotificationTest),
    onEvent: (listener) => subscribe<TodoEvent>(WINDOW_EVENT.todo, listener)
  },
  agentDrafts: {
    read: () => ipcRenderer.invoke(IPC.agentDraftRead),
    save: (input) => ipcRenderer.invoke(IPC.agentDraftSave, input),
    onFlush: (listener) => subscribe<string>(WINDOW_EVENT.agentDraftFlush, listener),
    flushed: (input) => ipcRenderer.invoke(IPC.agentDraftFlushed, input)
  },
  agentUsage: {
    query: (input) => ipcRenderer.invoke(IPC.agentUsageQuery, input),
    chooseSource: (client) => ipcRenderer.invoke(IPC.agentUsageChooseSource, client),
    resetSource: (client) => ipcRenderer.invoke(IPC.agentUsageResetSource, client)
  },
  skillHub: {
    list: (input?: { refresh?: boolean }) => ipcRenderer.invoke(IPC.skillHubList, input),
    search: (input: SkillSearchInput) => ipcRenderer.invoke(IPC.skillHubSearch, input),
    roots: () => ipcRenderer.invoke(IPC.skillHubRootsList),
    addRoot: (path: string) => ipcRenderer.invoke(IPC.skillHubRootsAdd, { path }),
    removeRoot: (path: string) => ipcRenderer.invoke(IPC.skillHubRootsRemove, { path })
  },
  mcpHub: {
    list: (input?: { refresh?: boolean }) => ipcRenderer.invoke(IPC.mcpHubList, input),
    search: (input: McpSearchInput) => ipcRenderer.invoke(IPC.mcpHubSearch, input)
  },
  trending: {
    list: (query: TrendingQuery) => ipcRenderer.invoke(IPC.trendingList, query),
    open: (fullName: string) => ipcRenderer.invoke(IPC.trendingOpen, fullName)
  },
  aiWorld: {
    get: (query?: AiWorldQuery) => ipcRenderer.invoke(IPC.aiWorldGet, query),
    openSource: (url: string) => ipcRenderer.invoke(IPC.aiWorldOpenSource, url)
  },
  aiWorldAa: {
    get: (query?: AiWorldAaQuery) => ipcRenderer.invoke(IPC.aiWorldAaGet, query),
    keyStatus: () => ipcRenderer.invoke(IPC.aiWorldAaKeyStatus),
    saveKey: (input: AiWorldAaKeyInput) => ipcRenderer.invoke(IPC.aiWorldAaKeySave, input),
    clearKey: () => ipcRenderer.invoke(IPC.aiWorldAaKeyClear)
  },
  aiAgentArena: {
    get: (query?: AiAgentArenaQuery) => ipcRenderer.invoke(IPC.aiAgentArenaGet, query)
  },
  knowledge: {
    list: (input) => ipcRenderer.invoke(IPC.kbList, input),
    importFiles: (input) => ipcRenderer.invoke(IPC.kbImport, input),
    reindex: (documentId) => ipcRenderer.invoke(IPC.kbReindex, documentId),
    remove: (documentId) => ipcRenderer.invoke(IPC.kbRemove, documentId),
    search: (input) => ipcRenderer.invoke(IPC.kbSearch, input),
    document: (documentId, chunkId) => ipcRenderer.invoke(IPC.kbDocument, { documentId, chunkId }),
    onProgress: (listener) => subscribe<KbProgressEvent>(WINDOW_EVENT.kbProgress, listener)
  },
  codingAgents: {
    listRuntimes: () => ipcRenderer.invoke(IPC.codingAgentRuntimes),
    inspect: (id) => ipcRenderer.invoke(IPC.codingAgentInspect, id),
    chooseExecutable: (id) => ipcRenderer.invoke(IPC.codingAgentExecutable, id),
    chooseDirectory: (id) => ipcRenderer.invoke(IPC.codingAgentDirectory, id),
    selectProject: (input) => ipcRenderer.invoke(IPC.codingAgentProject, input),
    connect: (input) => ipcRenderer.invoke(IPC.codingAgentConnect, input),
    gitStatus: (id) => ipcRenderer.invoke(IPC.codingAgentGit, id),
    disconnect: (id) => ipcRenderer.invoke(IPC.codingAgentDisconnect, id),
    listSessions: (id) => ipcRenderer.invoke(IPC.codingAgentSessions, id),
    attachWorkspace: (input) => ipcRenderer.invoke(IPC.codingAgentWorkspace, input),
    sessionMessages: (input) => ipcRenderer.invoke(IPC.codingAgentMessages, input),
    createSession: (id) => ipcRenderer.invoke(IPC.codingAgentCreate, id),
    resumeSession: (input) => ipcRenderer.invoke(IPC.codingAgentResume, input),
    setOption: (input) => ipcRenderer.invoke(IPC.codingAgentOption, input),
    send: (input) => ipcRenderer.invoke(IPC.codingAgentSend, input),
    readCatalog: (input) => ipcRenderer.invoke(IPC.codingAgentCatalog, input),
    searchFiles: (input) => ipcRenderer.invoke(IPC.codingAgentFiles, input),
    executeCommand: (input) => ipcRenderer.invoke(IPC.codingAgentCommand, input),
    setExtensions: (input) => ipcRenderer.invoke(IPC.codingAgentExtensions, input),
    stop: (input) => ipcRenderer.invoke(IPC.codingAgentStop, input),
    answerQuestion: (input) => ipcRenderer.invoke(IPC.codingAgentQuestion, input),
    previewRevert: (input) => ipcRenderer.invoke(IPC.codingAgentRevertPreview, input),
    revert: (input) => ipcRenderer.invoke(IPC.codingAgentRevert, input),
    approve: (input) => ipcRenderer.invoke(IPC.codingAgentApprove, input),
    openDesktop: (id) => ipcRenderer.invoke(IPC.codingAgentDesktop, id),
    onEvent: (listener) => subscribe<CodingAgentEvent>(WINDOW_EVENT.codingAgent, listener)
  },
  tools: {
    inspectCertificate: (text) => ipcRenderer.invoke(IPC.toolsCertificateInspect, text),
    polishPrompt: (text, requestId) => ipcRenderer.invoke(IPC.toolsPromptPolish, text, requestId),
    stopAi: (requestId) => ipcRenderer.invoke(IPC.toolsAiStop, requestId),
    onAiOutput: (listener) => subscribe<AiOutputEvent>(WINDOW_EVENT.aiOutput, listener)
  },
  textFile: {
    create: (input: TextFileCreateInput) => ipcRenderer.invoke(IPC.toolsTextFileCreate, input),
    reveal: (format: TextFileFormat) => ipcRenderer.invoke(IPC.toolsTextFileReveal, format)
  },
  opencode: {
    // 主进程返回已筛选的可见模型 id；不把 Desktop 原始偏好数据送入渲染层。
    inspect: () => ipcRenderer.invoke(IPC.opencodeInspect),
    chooseExecutable: () => ipcRenderer.invoke(IPC.opencodeExecutable),
    chooseDirectory: () => ipcRenderer.invoke(IPC.opencodeDirectory),
    connect: (directory) => ipcRenderer.invoke(IPC.opencodeConnect, directory),
    disconnect: () => ipcRenderer.invoke(IPC.opencodeDisconnect),
    listSessions: () => ipcRenderer.invoke(IPC.opencodeSessions),
    openSession: (id) => ipcRenderer.invoke(IPC.opencodeSessionOpen, id),
    setOption: (input) => ipcRenderer.invoke(IPC.opencodeOption, input),
    send: (input) => ipcRenderer.invoke(IPC.opencodeSend, input),
    stop: (id) => ipcRenderer.invoke(IPC.opencodeStop, id),
    approve: (input) => ipcRenderer.invoke(IPC.opencodeApprove, input),
    openDesktop: () => ipcRenderer.invoke(IPC.opencodeDesktop),
    onEvent: (listener: (event: OpenCodeEvent) => void) =>
      subscribe(WINDOW_EVENT.opencode, listener)
  },
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (input: AiProfileInput) => ipcRenderer.invoke(IPC.settingsSave, input),
    remove: (id: string) => ipcRenderer.invoke(IPC.settingsRemove, id),
    activate: (id: string) => ipcRenderer.invoke(IPC.settingsActivate, id),
    fetchModels: (input: AiFetchModelsInput) => ipcRenderer.invoke(IPC.settingsModelsFetch, input)
  },
  config: {
    get: () => ipcRenderer.invoke(IPC.configGet),
    set: (patch: Record<string, unknown>) => ipcRenderer.invoke(IPC.configSet, patch)
  },
  chat: {
    listConversations: () => ipcRenderer.invoke(IPC.conversationList),
    createConversation: () => ipcRenderer.invoke(IPC.conversationCreate),
    renameConversation: (id: string, title: string) =>
      ipcRenderer.invoke(IPC.conversationRename, id, title),
    deleteConversation: (id: string) => ipcRenderer.invoke(IPC.conversationDelete, id),
    listMessages: (conversationId: string) => ipcRenderer.invoke(IPC.messageList, conversationId),
    send: (request: ChatSendRequest) => ipcRenderer.invoke(IPC.chatSend, request),
    stop: (conversationId: string) => ipcRenderer.invoke(IPC.chatStop, conversationId),
    openAttachment: (id: string) => ipcRenderer.invoke(IPC.chatAttachmentOpen, id),
    context: (conversationId: string): Promise<ChatContextView> =>
      ipcRenderer.invoke(IPC.chatContext, conversationId),
    compact: (conversationId: string): Promise<ChatCompactResult> =>
      ipcRenderer.invoke(IPC.chatCompact, conversationId),
    onContext: (listener: (event: ChatContextEvent) => void) =>
      subscribe<ChatContextEvent>(CHAT_EVENT.context, listener),
    onCompaction: (listener: (event: ChatCompactionEvent) => void) =>
      subscribe<ChatCompactionEvent>(CHAT_EVENT.compaction, listener),
    onDelta: (listener: (event: ChatDeltaEvent) => void) =>
      subscribe<ChatDeltaEvent>(CHAT_EVENT.delta, listener),
    onCompleted: (listener: (event: ChatCompletedEvent) => void) =>
      subscribe<ChatCompletedEvent>(CHAT_EVENT.completed, listener),
    onError: (listener: (event: ChatErrorEvent) => void) =>
      subscribe<ChatErrorEvent>(CHAT_EVENT.error, listener),
    onStopped: (listener: (event: ChatStoppedEvent) => void) =>
      subscribe<ChatStoppedEvent>(CHAT_EVENT.stopped, listener),
    onToolCall: (listener: (event: AgentToolCallEvent) => void) =>
      subscribe<AgentToolCallEvent>(CHAT_EVENT.toolCall, listener),
    onToolResult: (listener: (event: AgentToolResultEvent) => void) =>
      subscribe<AgentToolResultEvent>(CHAT_EVENT.toolResult, listener),
    onToolApprovalRequest: (listener: (event: AgentToolApprovalRequestEvent) => void) =>
      subscribe<AgentToolApprovalRequestEvent>(CHAT_EVENT.toolApproval, listener),
    approveTool: (input: AgentToolApprovalInput) => ipcRenderer.invoke(IPC.chatToolApproval, input)
  },
  agent: {
    getPermission: () => ipcRenderer.invoke(IPC.agentPermissionGet),
    setPermission: (permission: AgentPermission) =>
      ipcRenderer.invoke(IPC.agentPermissionSet, permission)
  },
  memory: {
    list: (query?: MemoryQuery) => ipcRenderer.invoke(IPC.memoryList, query),
    save: (input: MemorySaveInput) => ipcRenderer.invoke(IPC.memorySave, input),
    remove: (id: string) => ipcRenderer.invoke(IPC.memoryDelete, id),
    setState: (input: MemoryStateInput) => ipcRenderer.invoke(IPC.memorySetStatus, input),
    export: (format: MemoryExportFormat) => ipcRenderer.invoke(IPC.memoryExport, format),
    import: () => ipcRenderer.invoke(IPC.memoryImport)
  },
  books: {
    list: () => ipcRenderer.invoke(IPC.booksList),
    search: (query: string) => ipcRenderer.invoke(IPC.booksSearch, query),
    import: () => ipcRenderer.invoke(IPC.booksImport),
    listChapters: (bookId: string) => ipcRenderer.invoke(IPC.booksChapters, bookId),
    chapterContent: (chapterId: string) => ipcRenderer.invoke(IPC.booksChapterContent, chapterId),
    progressGet: (bookId: string) => ipcRenderer.invoke(IPC.booksProgressGet, bookId),
    progressSave: (input: ReadingProgressInput) => ipcRenderer.invoke(IPC.booksProgressSave, input),
    delete: (bookId: string) => ipcRenderer.invoke(IPC.booksDelete, bookId),
    reorder: (orderedIds: string[]) => ipcRenderer.invoke(IPC.booksReorder, orderedIds),
    updateMeta: (id: string, meta: { title?: string; author?: string }) =>
      ipcRenderer.invoke(IPC.booksUpdateMeta, id, meta),
    setCover: (id: string) => ipcRenderer.invoke(IPC.booksSetCover, id),
    setGroup: (ids: string[], groupId: string | null) =>
      ipcRenderer.invoke(IPC.booksSetGroup, ids, groupId)
  },
  groups: {
    list: () => ipcRenderer.invoke(IPC.groupsList),
    create: (name: string) => ipcRenderer.invoke(IPC.groupsCreate, name),
    rename: (id: string, name: string) => ipcRenderer.invoke(IPC.groupsRename, id, name),
    delete: (id: string) => ipcRenderer.invoke(IPC.groupsDelete, id)
  },
  bookmarks: {
    list: (bookId: string) => ipcRenderer.invoke(IPC.bookmarksList, bookId),
    toggle: (input: {
      bookId: string
      chapterIdx: number
      pageIdx: number
      pageIdxRatio: number
      snippet: string
    }) => ipcRenderer.invoke(IPC.bookmarksToggle, input),
    delete: (id: string) => ipcRenderer.invoke(IPC.bookmarksDelete, id)
  },
  stats: {
    summary: () => ipcRenderer.invoke(IPC.statsSummary),
    flush: (input: { durationMs: number; charCount: number }) =>
      ipcRenderer.invoke(IPC.statsFlush, input)
  },
  passwords: {
    list: () => ipcRenderer.invoke(IPC.passwordList),
    save: (input: PasswordInput & { id?: string }) => ipcRenderer.invoke(IPC.passwordSave, input),
    delete: (id: string) => ipcRenderer.invoke(IPC.passwordDelete, id),
    setFavorite: (id: string, isFavorite: boolean) =>
      ipcRenderer.invoke(IPC.passwordSetFavorite, id, isFavorite),
    importFixed: () => ipcRenderer.invoke(IPC.passwordImportFixed),
    importAi: (requestId) => ipcRenderer.invoke(IPC.passwordImportAi, requestId),
    importSave: (drafts: PasswordDraft[]) => ipcRenderer.invoke(IPC.passwordImportSave, drafts)
  },
  notes: {
    list: () => ipcRenderer.invoke(IPC.notesList),
    save: (input: NoteSaveInput) => ipcRenderer.invoke(IPC.notesSave, input),
    delete: (id: string) => ipcRenderer.invoke(IPC.notesDelete, id),
    import: () => ipcRenderer.invoke(IPC.notesImport),
    export: (id: string) => ipcRenderer.invoke(IPC.notesExport, id)
  },
  background: {
    pick: () => ipcRenderer.invoke(IPC.backgroundPick),
    clear: () => ipcRenderer.invoke(IPC.backgroundClear)
  },
  system: {
    networkAddresses: () => ipcRenderer.invoke(IPC.systemNetworkAddresses),
    publicIp: () => ipcRenderer.invoke(IPC.systemNetworkPublicIp),
    portProcesses: () => ipcRenderer.invoke(IPC.systemNetworkPorts),
    stopPortProcess: (token: string) => ipcRenderer.invoke(IPC.systemNetworkProcessStop, token),
    copyText: (text: string) => ipcRenderer.invoke(IPC.systemCopy, text),
    pathForFile: (file: File) => {
      try {
        return webUtils.getPathForFile(file)
      } catch {
        // 合成 File 或剪贴板内容没有本机路径；由渲染层提示改用文件选择。
        return ''
      }
    },
    getShortcut: () => ipcRenderer.invoke(IPC.systemShortcutGet),
    setShortcut: (config: ShortcutConfig) => ipcRenderer.invoke(IPC.systemShortcutSet, config),
    getAutoStart: () => ipcRenderer.invoke(IPC.systemAutoStartGet),
    setAutoStart: (enabled: boolean) => ipcRenderer.invoke(IPC.systemAutoStartSet, { enabled })
  }
}

contextBridge.exposeInMainWorld('toolbox', bridge)
