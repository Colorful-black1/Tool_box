import { BrowserWindow, dialog, ipcMain, app, net, shell } from 'electron'
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

import { BACKGROUNDS_DIR, COVERS_DIR } from '../../shared/constants'
import { readAppAppearance } from '../../shared/appearance'
import { CHAT_EVENT, IPC } from '../../shared/ipc-contract'
import {
  AGENT_PERMISSION_MODES,
  AI_PROVIDER_IDS,
  DEFAULT_AGENT_PERMISSION,
  isAgentPermission
} from '../../shared/types'
import type {
  AgentToolApprovalInput,
  ChatSendRequest,
  NoteSaveInput,
  PasswordDraft,
  PasswordInput,
  ReadingProgressInput
} from '../../shared/types'
import type { AiGateway, ChatEventSink } from '../services/ai-gateway/ai-gateway'
import { ToolboxStore } from '../services/chat-store/chat-store'
import type { ImportService } from '../services/library/import-service'
import { parsePasswordText } from '../services/library/password-text-parser'
import { PasswordAiService } from '../services/password/password-ai-service'
import type { SettingsService } from '../services/settings/settings-service'
import type { ShortcutManager } from '../shortcuts'
import { readAutoStart, setAutoStart } from '../auto-start'
import type { AutoStartAdapter } from '../auto-start'
import type { OpenCodeService } from '../services/opencode/opencode-service'
import { registerOpenCodeIpc } from './opencode-ipc'
import { registerCodingAgentsIpc } from './coding-agents-ipc'
import { registerAgentUsageIpc } from './agent-usage-ipc'
import { CodingAgentService } from '../services/coding-agents/coding-agent-service'
import { OpenCodeAdapter } from '../services/coding-agents/opencode-adapter'
import { CodexAdapter } from '../services/coding-agents/codex-adapter'
import { ClaudeAdapter } from '../services/coding-agents/claude-adapter'
import { readClaudeDesktopProviderSettings } from '../services/coding-agents/claude-desktop-settings'
import { DshAdapter } from '../services/coding-agents/dsh-adapter'
import { AgentProjectMemory } from '../services/coding-agents/agent-project-memory'
import { mergeAgentPreferences } from '../../shared/agent-projects'
import { listLocalAddresses } from '../services/developer-tools'
import { PublicIpResolver } from '../services/public-ip'
import { registerAiOutputIpc } from './ai-output-ipc'
import { registerDeveloperDiagnosticsIpc } from './developer-diagnostics-ipc'
import { registerTodosIpc } from './todos-ipc'
import { registerDeveloperCommandsIpc } from './developer-commands-ipc'
import { registerClipboardIpc } from './clipboard-ipc'
import { registerFileToolsIpc } from './file-tools-ipc'
import { registerTextFileIpc } from './text-file-ipc'
import { createBackupService, registerBackupIpc } from './backup-ipc'
import { registerMigrationIpc } from './migration-ipc'
import { DeveloperCommandService } from '../services/developer-command-service'
import type { TodoService } from '../services/todo-service'
import type { AgentUsageService } from '../services/agent-usage/usage-service'
import type { KnowledgeBaseService } from '../services/knowledge-base/kb-service'
import { registerKnowledgeIpc } from './knowledge-ipc'
import { registerTrendingIpc } from './trending-ipc'
import type { GithubTrendingService } from '../services/github-trending/service'
import { registerExtensionsIpc } from './extensions-ipc'
import type { ExtensionsService } from '../services/extensions/service'
import { registerAiWorldIpc } from './ai-world-ipc'
import type { AiWorldService } from '../services/ai-model-world/service'
import { registerAiWorldAaIpc } from './ai-world-aa-ipc'
import type { AiWorldAaService } from '../services/ai-world-aa/service'
import type { AiWorldAaKeyService } from '../services/ai-world-aa/key-service'
import type { AiAgentArenaService } from '../services/ai-agent-arena/service'
import { registerAiAgentArenaIpc } from './ai-agent-arena-ipc'
import { MemoryService } from '../services/memory/memory-service'
import { applyWindowTheme } from '../window-theme'
import {
  assertObject,
  optionalModelName,
  optionalString,
  optionalStringArray,
  requireBoolean,
  requireEnum,
  requireNonNegativeInt,
  requireRatio,
  requireString,
  requireStringArray,
  validateChatAttachments,
  validateConfigPatch,
  validateMemoryExportFormat,
  validateMemoryQuery,
  validateMemorySaveInput,
  validateMemoryStateInput,
  validateModelContextLimits
} from './validation'

export interface IpcDependencies {
  settings: SettingsService
  store: ToolboxStore
  aiGateway: AiGateway
  importService: ImportService
  passwordAi: PasswordAiService
  shortcuts: ShortcutManager
  opencode: OpenCodeService
  todos?: TodoService
  usage?: Promise<AgentUsageService>
  knowledge?: KnowledgeBaseService
  trending?: GithubTrendingService
  aiWorld?: AiWorldService
  aiWorldAa?: AiWorldAaService
  aiWorldAaKeys?: AiWorldAaKeyService
  aiAgentArena?: AiAgentArenaService
  extensions?: ExtensionsService
  memory?: MemoryService
}

export function registerIpcHandlers(dependencies: IpcDependencies): void {
  const memory = dependencies.memory ?? new MemoryService(dependencies.store)
  registerClipboardIpc()
  registerFileToolsIpc()
  registerTextFileIpc()
  registerDeveloperCommandsIpc(dependencies.store)
  registerTodosIpc(dependencies.store, dependencies.todos)
  registerAgentUsageIpc(dependencies.usage)
  registerTrendingIpc(dependencies.trending)
  registerAiWorldIpc(dependencies.aiWorld)
  registerAiWorldAaIpc(dependencies.aiWorldAa, dependencies.aiWorldAaKeys)
  registerAiAgentArenaIpc(dependencies.aiAgentArena)
  registerExtensionsIpc(dependencies.extensions)
  if (dependencies.knowledge) registerKnowledgeIpc(dependencies.knowledge)
  registerDeveloperDiagnosticsIpc()
  const codingAgents = new CodingAgentService(
    [
      new OpenCodeAdapter(dependencies.opencode),
      new CodexAdapter(dependencies.store),
      new ClaudeAdapter(dependencies.store),
      new ClaudeAdapter(
        dependencies.store,
        undefined,
        readClaudeDesktopProviderSettings,
        'claude-desktop'
      ),
      new DshAdapter(dependencies.store)
    ],
    new AgentProjectMemory(dependencies.store)
  )
  registerCodingAgentsIpc(codingAgents)
  const canRestore = () => !dependencies.aiGateway.hasActiveRuns() && !codingAgents.hasActiveRuns()
  const backupService = createBackupService(dependencies.store, canRestore)
  registerBackupIpc(backupService, canRestore)
  registerMigrationIpc({
    backup: backupService,
    store: dependencies.store,
    memory,
    commands: new DeveloperCommandService(dependencies.store),
    userData: app.getPath('userData'),
    appVersion: app.getVersion(),
    schemaVersion: ToolboxStore.schemaVersion,
    onImported: () => dependencies.knowledge?.notifyDataChanged()
  })
  registerOpenCodeIpc(dependencies.opencode, codingAgents)
  const { settings, store, aiGateway, importService, passwordAi, shortcuts } = dependencies
  registerAiOutputIpc({
    gateway: aiGateway,
    passwordAi,
    duplicateKeys: () => store.duplicateKeys(),
    pickText: async () => {
      const filePath = await pickFile(['txt', 'md'])
      return filePath ? readFileSync(filePath, 'utf8') : null
    }
  })
  const assetsDir = app.getAppPath()
  const userDataDir = app.getPath('userData')

  // ---------- 应用信息 ----------
  ipcMain.handle(IPC.appInfo, () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform
  }))

  ipcMain.handle(IPC.systemNetworkAddresses, (event) => {
    if (
      !BrowserWindow.fromWebContents(event.sender) ||
      event.senderFrame !== event.sender.mainFrame
    )
      throw new Error('当前页面无权读取网络信息')
    try {
      return listLocalAddresses()
    } catch (error) {
      throw new Error('无法读取本机 IP，请稍后刷新重试', { cause: error })
    }
  })

  const publicIp = new PublicIpResolver({
    fetchImpl: (input, init) => net.fetch(input, init)
  })
  ipcMain.handle(IPC.systemNetworkPublicIp, async (event) => {
    if (
      !BrowserWindow.fromWebContents(event.sender) ||
      event.senderFrame !== event.sender.mainFrame
    )
      throw new Error('当前页面无权查询公网 IP')
    try {
      return await publicIp.get()
    } catch (error) {
      throw new Error('公网 IP 查询失败，请检查网络或代理后重试', { cause: error })
    }
  })

  // ---------- 阅读与桌面外观配置 kv ----------
  ipcMain.handle(IPC.configGet, () => store.configGet())
  ipcMain.handle(IPC.configSet, (event, patch: unknown) => {
    const validated = validateConfigPatch(patch)
    const saved = store.configSet(mergeAgentPreferences(store.configGet(), validated))
    // 只有外观配置真的变化时才重设原生标题栏，避免字体 / 模板保存也触发窗口重绘
    if (Object.hasOwn(validated, 'appearance')) {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (win) applyWindowTheme(win, readAppAppearance(saved?.appearance))
    }
    return saved
  })

  // ---------- AI 配置（多档案） ----------
  ipcMain.handle(IPC.settingsGet, () => settings.getView())

  ipcMain.handle(IPC.settingsSave, (_event, input: unknown) => {
    const body = assertObject(input, '设置内容')
    return settings.save({
      id: optionalString(body.id, '配置 ID', { maxLength: 64 }),
      name: requireString(body.name, '配置名称', { maxLength: 24 }),
      provider: requireEnum(body.provider, '供应商', AI_PROVIDER_IDS),
      baseUrl: requireString(body.baseUrl, '接口地址', { maxLength: 200 }),
      model: requireString(body.model, '模型名称', { maxLength: 80 }),
      apiKey: optionalString(body.apiKey, 'API Key', { maxLength: 512 }),
      // 不传 = 不改动已保存的勾选；[] = 清空
      selectedModels: optionalStringArray(body.selectedModels, '模型清单', {
        maxItems: 60,
        maxLength: 80
      }),
      // 不传 = 保留；空串 = 清空知识库的向量 / 重排模型
      embeddingModel: optionalModelName(body.embeddingModel, '向量模型'),
      rerankModel: optionalModelName(body.rerankModel, '重排模型'),
      modelContextLimits: validateModelContextLimits(body.modelContextLimits)
    })
  })

  ipcMain.handle(IPC.settingsRemove, (_event, id: unknown) => {
    return settings.remove(requireString(id, '配置 ID', { maxLength: 64 }))
  })

  ipcMain.handle(IPC.settingsActivate, (_event, id: unknown) => {
    return settings.activate(requireString(id, '配置 ID', { maxLength: 64 }))
  })

  ipcMain.handle(IPC.settingsModelsFetch, (_event, input: unknown) => {
    const body = assertObject(input, '模型参数')
    return settings.fetchModels({
      profileId: optionalString(body.profileId, '配置 ID', { maxLength: 64 }),
      provider: requireEnum(body.provider, '供应商', AI_PROVIDER_IDS),
      baseUrl: requireString(body.baseUrl, '接口地址', { maxLength: 200 }),
      apiKey: optionalString(body.apiKey, 'API Key', { maxLength: 512 })
    })
  })

  // ---------- AI 对话 ----------
  ipcMain.handle(IPC.conversationList, () => store.listConversations())
  ipcMain.handle(IPC.conversationCreate, () => store.createConversation())

  ipcMain.handle(IPC.conversationRename, (_event, id: unknown, title: unknown) => {
    const conversationId = requireString(id, '会话 ID')
    const safeTitle = requireString(title, '会话标题', { maxLength: 60 })
    return store.renameConversation(conversationId, safeTitle)
  })

  ipcMain.handle(IPC.conversationDelete, (_event, id: unknown) => {
    store.deleteConversation(requireString(id, '会话 ID'))
  })

  ipcMain.handle(IPC.messageList, (_event, id: unknown) => {
    return store.listMessages(requireString(id, '会话 ID'))
  })

  ipcMain.handle(IPC.chatSend, (event, request: ChatSendRequest) => {
    const body = assertObject(request, '请求内容') as unknown as ChatSendRequest
    const conversationId = requireString(body.conversationId, '会话 ID')
    const attachments = validateChatAttachments(body.attachments)
    const content = requireString(body.content, '消息内容', {
      allowEmpty: attachments.length > 0
    })
    return aiGateway.send(
      { conversationId, content, ...(attachments.length > 0 ? { attachments } : {}) },
      createChatEventSink(event.sender)
    )
  })

  ipcMain.handle(IPC.chatStop, (_event, id: unknown) => {
    aiGateway.stop(requireString(id, '会话 ID'))
  })

  ipcMain.handle(IPC.chatContext, (_event, id: unknown) => {
    return aiGateway.context(requireString(id, '会话 ID'))
  })

  ipcMain.handle(IPC.chatCompact, (event, id: unknown) => {
    return aiGateway.compact(requireString(id, '会话 ID'), createChatEventSink(event.sender))
  })

  ipcMain.handle(IPC.chatAttachmentOpen, async (_event, id: unknown) => {
    const attachment = store.getAttachmentFile(requireString(id, '附件 ID', { maxLength: 64 }))
    let stat
    try {
      stat = statSync(attachment.filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(`找不到源文件“${attachment.name}”，可能已被移动或删除`, { cause: error })
      }
      throw new Error(`无法访问源文件“${attachment.name}”，请检查文件权限`, { cause: error })
    }
    if (!stat.isFile()) throw new Error(`源文件“${attachment.name}”不是文件`)
    const error = await shell.openPath(attachment.filePath)
    if (error) throw new Error(`无法打开源文件“${attachment.name}”，请检查文件关联或权限`)
  })

  // ---------- 长期记忆 ----------
  ipcMain.handle(IPC.memoryList, (_event, query: unknown) => {
    return memory.list(validateMemoryQuery(query))
  })

  ipcMain.handle(IPC.memorySave, (_event, input: unknown) => {
    return memory.save(validateMemorySaveInput(input))
  })

  ipcMain.handle(IPC.memoryDelete, (_event, id: unknown) => {
    memory.remove(requireString(id, '记忆 ID', { maxLength: 64 }))
  })

  ipcMain.handle(IPC.memorySetStatus, (_event, input: unknown) => {
    return memory.setState(validateMemoryStateInput(input))
  })

  ipcMain.handle(IPC.memoryExport, async (event, format: unknown) => {
    const kind = validateMemoryExportFormat(format)
    const content = memory.export(kind)
    const owner = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '导出 AI 记忆',
      defaultPath: `assistant-memory-${new Date().toISOString().slice(0, 10)}.${kind === 'json' ? 'json' : 'md'}`,
      filters:
        kind === 'json'
          ? [{ name: 'JSON', extensions: ['json'] }]
          : [{ name: 'Markdown', extensions: ['md'] }]
    }
    const result = owner
      ? await dialog.showSaveDialog(owner, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    try {
      writeFileSync(result.filePath, content, 'utf8')
    } catch {
      throw new Error('写入导出文件失败，请检查目录权限')
    }
    return result.filePath
  })

  ipcMain.handle(IPC.memoryImport, async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '导入 AI 记忆',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile' as const]
    }
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    let text: string
    try {
      text = readFileSync(result.filePaths[0], 'utf8')
    } catch {
      throw new Error('读取导入文件失败，请检查文件是否可读')
    }
    return memory.import(text)
  })

  // ---------- AI 助手 Agent ----------
  ipcMain.handle(IPC.chatToolApproval, (_event, input: unknown) => {
    const body = assertObject(input, '审批内容') as unknown as AgentToolApprovalInput
    aiGateway.approveTool({
      conversationId: requireString(body.conversationId, '会话 ID'),
      callId: requireString(body.callId, '调用 ID'),
      approved: body.approved === true
    })
  })

  ipcMain.handle(IPC.agentPermissionGet, () => {
    const value = store.configGet()?.agentPermission
    return isAgentPermission(value) ? value : DEFAULT_AGENT_PERMISSION
  })

  ipcMain.handle(IPC.agentPermissionSet, (_event, permission: unknown) => {
    const value = requireEnum(permission, 'Agent 权限', AGENT_PERMISSION_MODES)
    store.configSet({ agentPermission: value })
    return value
  })

  // ---------- 小说 ----------
  ipcMain.handle(IPC.booksList, () => store.listBooks())
  ipcMain.handle(IPC.booksSearch, (_event, query: unknown) => {
    return store.listBooks(requireString(query, '搜索词', { allowEmpty: true }))
  })

  ipcMain.handle(IPC.booksImport, async () => {
    const filePath = await pickFile(['txt'])
    if (!filePath) return null
    const parsed = importService.parse(filePath)
    return store.importBook({
      title: parsed.title,
      author: '',
      chapters: parsed.chapters
    })
  })

  ipcMain.handle(IPC.booksChapters, (_event, bookId: unknown) => {
    return store.listChapters(requireString(bookId, '书籍 ID'))
  })

  ipcMain.handle(IPC.booksChapterContent, (_event, chapterId: unknown) => {
    return store.chapterContent(requireString(chapterId, '章节 ID'))
  })

  ipcMain.handle(IPC.booksProgressGet, (_event, bookId: unknown) => {
    return store.progressGet(requireString(bookId, '书籍 ID'))
  })

  ipcMain.handle(IPC.booksProgressSave, (_event, input: unknown) => {
    const body = assertObject(input, '进度数据') as unknown as ReadingProgressInput
    store.progressSave({
      bookId: requireString(body.bookId, '书籍 ID'),
      chapterIdx: requireNonNegativeInt(body.chapterIdx, '章节序号'),
      percent: requireRatio(body.percent, '阅读百分比')
    })
  })

  ipcMain.handle(IPC.booksDelete, (_event, bookId: unknown) => {
    store.deleteBook(requireString(bookId, '书籍 ID'))
  })

  ipcMain.handle(IPC.booksReorder, (_event, ids: unknown) => {
    store.reorderBooks(requireStringArray(ids, '书籍 ID 列表'))
  })

  ipcMain.handle(IPC.booksUpdateMeta, (_event, id: unknown, meta: unknown) => {
    const bookId = requireString(id, '书籍 ID')
    const body = assertObject(meta, '书籍信息')
    return store.updateBookMeta(bookId, {
      title:
        body.title === undefined ? undefined : requireString(body.title, '书名', { maxLength: 60 }),
      author:
        body.author === undefined
          ? undefined
          : requireString(body.author, '作者', { allowEmpty: true, maxLength: 30 })
    })
  })

  ipcMain.handle(IPC.booksSetCover, async (_event, id: unknown) => {
    const bookId = requireString(id, '书籍 ID')
    const source = await pickFile(['jpg', 'jpeg', 'png', 'webp'], '图片')
    if (!source) return
    const target = join(userDataDir, COVERS_DIR, `cover_${bookId}_${Date.now()}${extname(source)}`)
    mkdirSync(join(userDataDir, COVERS_DIR), { recursive: true })
    copyFileSync(source, target)
    // 库内只存文件名，绝对路径由数据层按 userData 目录还原
    store.setBookCover(bookId, basename(target))
  })

  ipcMain.handle(IPC.booksSetGroup, (_event, ids: unknown, groupId: unknown) => {
    const bookIds = requireStringArray(ids, '书籍 ID 列表')
    const target =
      groupId === null || groupId === undefined || groupId === ''
        ? null
        : requireString(groupId, '分组 ID')
    store.setBooksGroup(bookIds, target)
  })

  // ---------- 分组 ----------
  ipcMain.handle(IPC.groupsList, () => store.listGroups())
  ipcMain.handle(IPC.groupsCreate, (_event, name: unknown) => {
    return store.createGroup(requireString(name, '分组名称', { maxLength: 20 }))
  })
  ipcMain.handle(IPC.groupsRename, (_event, id: unknown, name: unknown) => {
    store.renameGroup(
      requireString(id, '分组 ID'),
      requireString(name, '分组名称', { maxLength: 20 })
    )
  })
  ipcMain.handle(IPC.groupsDelete, (_event, id: unknown) => {
    store.deleteGroup(requireString(id, '分组 ID'))
  })

  // ---------- 书签 ----------
  ipcMain.handle(IPC.bookmarksList, (_event, bookId: unknown) => {
    return store.listBookmarks(requireString(bookId, '书籍 ID'))
  })

  ipcMain.handle(IPC.bookmarksToggle, (_event, input: unknown) => {
    const body = assertObject(input, '书签') as unknown as {
      bookId: string
      chapterIdx: number
      pageIdx: number
      pageIdxRatio: number
      snippet: string
    }
    return store.toggleBookmark({
      bookId: requireString(body.bookId, '书籍 ID'),
      chapterIdx: requireNonNegativeInt(body.chapterIdx, '章节序号'),
      pageIdx: requireNonNegativeInt(body.pageIdx, '页码'),
      pageIdxRatio: requireRatio(body.pageIdxRatio, '页内比例'),
      snippet: typeof body.snippet === 'string' ? body.snippet : ''
    })
  })

  ipcMain.handle(IPC.bookmarksDelete, (_event, id: unknown) => {
    store.deleteBookmark(requireString(id, '书签 ID'))
  })

  // ---------- 阅读统计 ----------
  ipcMain.handle(IPC.statsSummary, () => store.statsSummary())

  ipcMain.handle(IPC.statsFlush, (_event, input: unknown) => {
    const body = assertObject(input, '统计数据')
    store.addStatsToday(
      requireNonNegativeInt(body.durationMs, '时长'),
      requireNonNegativeInt(body.charCount, '字数')
    )
  })

  // ---------- 密码箱 ----------
  ipcMain.handle(IPC.passwordList, () => store.listPasswords())

  ipcMain.handle(IPC.passwordSave, (_event, input: unknown) => {
    const body = assertObject(input, '密码条目') as unknown as PasswordInput & { id?: string }
    store.savePassword({
      id: body.id,
      title: requireString(body.title, '名称'),
      url: typeof body.url === 'string' ? body.url.trim() : '',
      account: typeof body.account === 'string' ? body.account.trim() : '',
      password: typeof body.password === 'string' ? body.password : '',
      remark: typeof body.remark === 'string' ? body.remark : '',
      isFavorite: body.isFavorite === true
    })
  })

  ipcMain.handle(IPC.passwordDelete, (_event, id: unknown) => {
    store.deletePassword(requireString(id, '条目 ID'))
  })

  ipcMain.handle(IPC.passwordSetFavorite, (_event, id: unknown, isFavorite: unknown) => {
    store.setPasswordFavorite(requireString(id, '条目 ID'), isFavorite === true)
  })

  ipcMain.handle(IPC.passwordImportFixed, async () => {
    const filePath = await pickFile(['txt', 'md'])
    if (!filePath) return null
    const text = readFileSync(filePath, 'utf8')
    const { entries, skipped } = parsePasswordText(text)
    const duplicates = store.duplicateKeys()
    const drafts: PasswordDraft[] = entries.map((entry) => {
      const draft: PasswordDraft = { ...entry }
      const key = `${entry.title} ${entry.account}`
      if (entry.account && duplicates.has(key)) draft.duplicate = true
      return draft
    })
    return { imported: 0, skipped, entries: drafts }
  })

  ipcMain.handle(IPC.passwordImportSave, (_event, drafts: unknown) => {
    if (!Array.isArray(drafts)) throw new Error('导入内容必须是数组')
    return store.savePasswordDrafts(drafts as PasswordDraft[])
  })

  // ---------- 记事本 ----------
  ipcMain.handle(IPC.notesList, () => store.listNotes())

  ipcMain.handle(IPC.notesSave, (_event, input: unknown) => {
    const body = assertObject(input, '笔记内容') as unknown as NoteSaveInput
    return store.saveNote({
      id: typeof body.id === 'string' && body.id ? body.id : undefined,
      title: requireString(body.title, '笔记标题', { allowEmpty: true, maxLength: 60 }),
      content: requireString(body.content, '笔记内容', { allowEmpty: true })
    })
  })

  ipcMain.handle(IPC.notesDelete, (_event, id: unknown) => {
    store.deleteNote(requireString(id, '笔记 ID'))
  })

  ipcMain.handle(IPC.notesImport, async () => {
    const filePath = await pickFile(['md', 'markdown', 'txt'], 'Markdown 文件')
    if (!filePath) return null
    const content = readFileSync(filePath, 'utf8')
    return store.saveNote({ title: basename(filePath, extname(filePath)), content })
  })

  ipcMain.handle(IPC.notesExport, async (_event, id: unknown) => {
    const noteId = requireString(id, '笔记 ID')
    const note = store.listNotes().find((item) => item.id === noteId)
    if (!note) throw new Error('笔记不存在')
    const targetPath = await saveMarkdownFile(`${note.title || '笔记'}.md`, note.content)
    return targetPath
  })

  // ---------- 背景 ----------
  ipcMain.handle(IPC.backgroundPick, async () => {
    const source = await pickFile(['jpg', 'jpeg', 'png', 'webp'], '图片')
    if (!source) return null
    const dir = join(userDataDir, BACKGROUNDS_DIR)
    mkdirSync(dir, { recursive: true })
    const target = join(dir, `bg_${Date.now()}${extname(source)}`)
    copyFileSync(source, target)
    return target
  })

  ipcMain.handle(IPC.backgroundClear, () => undefined)

  // ---------- 全局快捷键 ----------
  ipcMain.handle(IPC.systemShortcutGet, () => shortcuts.read())
  ipcMain.handle(IPC.systemShortcutSet, (_event, input: unknown) => {
    const body = assertObject(input, '快捷键配置')
    return shortcuts.set({
      enabled: body.enabled === true,
      accelerator: requireString(body.accelerator, '快捷键组合', { maxLength: 40 })
    })
  })

  // ---------- 开机自启 ----------
  const autoStartAdapter: AutoStartAdapter = {
    platform: process.platform,
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    read: (options) => app.getLoginItemSettings(options),
    write: (settings) => app.setLoginItemSettings(settings)
  }
  ipcMain.handle(IPC.systemAutoStartGet, () => readAutoStart(autoStartAdapter))
  ipcMain.handle(IPC.systemAutoStartSet, (_event, input: unknown) => {
    const body = assertObject(input, '开机自启设置')
    return setAutoStart(autoStartAdapter, requireBoolean(body.enabled, '开机自启状态'))
  })

  void assetsDir
}

function createChatEventSink(sender: Electron.WebContents): ChatEventSink {
  const send = <T>(channel: string, payload: T): void => {
    if (!sender.isDestroyed()) sender.send(channel, payload)
  }
  return {
    onDelta: (event) => send(CHAT_EVENT.delta, event),
    onCompleted: (event) => send(CHAT_EVENT.completed, event),
    onError: (event) => send(CHAT_EVENT.error, event),
    onStopped: (event) => send(CHAT_EVENT.stopped, event),
    onToolCall: (event) => send(CHAT_EVENT.toolCall, event),
    onToolResult: (event) => send(CHAT_EVENT.toolResult, event),
    onToolApprovalRequest: (event) => send(CHAT_EVENT.toolApproval, event),
    onContext: (event) => send(CHAT_EVENT.context, event),
    onCompaction: (event) => send(CHAT_EVENT.compaction, event)
  }
}

async function pickFile(extensions: string[], title = '选择文件'): Promise<string | null> {
  const window = BrowserWindow.getAllWindows()[0]
  const result = await dialog.showOpenDialog({
    title,
    properties: ['openFile'],
    filters: [{ name: '支持的文件', extensions }],
    ...(window ? { window } : {})
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

async function saveMarkdownFile(defaultName: string, content: string): Promise<string | null> {
  const window = BrowserWindow.getAllWindows()[0]
  const result = await dialog.showSaveDialog({
    title: '导出笔记',
    defaultPath: defaultName,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
    ...(window ? { window } : {})
  })
  if (result.canceled || !result.filePath) return null
  writeFileSync(result.filePath, content, 'utf8')
  return result.filePath
}
