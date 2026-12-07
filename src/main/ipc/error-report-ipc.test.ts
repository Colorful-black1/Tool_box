import { beforeEach, describe, expect, it, vi } from 'vitest'

import { IPC } from '../../shared/ipc-contract'
import { ERROR_REPORT_MAX_FILE_CHARS } from '../../shared/error-report'
import { registerErrorReportIpc } from './error-report-ipc'

const mock = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, value?: unknown) => unknown>(),
  owner: vi.fn(),
  create: vi.fn(),
  requirePath: vi.fn(),
  show: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '/synthetic-user-data' },
  BrowserWindow: { fromWebContents: mock.owner },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, value?: unknown) => unknown) =>
      mock.handlers.set(channel, handler)
  },
  shell: { showItemInFolder: mock.show }
}))

vi.mock('../services/error-report', () => ({
  ErrorReportService: class {
    create = mock.create
    requirePath = mock.requirePath
  }
}))

const sender = { mainFrame: {} }
const event = { sender, senderFrame: sender.mainFrame }

beforeEach(() => {
  vi.clearAllMocks()
  mock.handlers.clear()
  mock.owner.mockReturnValue({})
  mock.create.mockResolvedValue({
    filePath: '/synthetic-user-data/error-reports/error-report.md',
    fileName: 'error-report.md',
    copied: true
  })
  mock.requirePath.mockResolvedValue('/synthetic-user-data/error-reports/error-report.txt')
  registerErrorReportIpc()
})

describe('报错快照 IPC 边界', () => {
  it('拒绝非主窗口和子 frame，外部输入不进入文件服务', () => {
    mock.owner.mockReturnValue(null)
    const create = mock.handlers.get(IPC.toolsErrorReportCreate)!
    expect(() => create(event, { format: 'md', content: 'boom' })).toThrow('无权')
    mock.owner.mockReturnValue({})
    expect(() => create({ sender, senderFrame: {} }, { format: 'md', content: 'boom' })).toThrow(
      '无权'
    )
    expect(mock.create).not.toHaveBeenCalled()
  })

  it('只接受 md / txt，保留正文空白，忽略渲染层附带的路径', async () => {
    const create = mock.handlers.get(IPC.toolsErrorReportCreate)!
    expect(() => create(event, { format: 'log', content: 'boom' })).toThrow('格式')
    expect(() => create(event, { format: 'md', content: '   ' })).toThrow('不能为空')
    expect(() =>
      create(event, { format: 'md', content: 'x'.repeat(ERROR_REPORT_MAX_FILE_CHARS + 1) })
    ).toThrow('长度')
    expect(mock.create).not.toHaveBeenCalled()
    await create(event, {
      format: 'md',
      content: '  Error line\n\n',
      filePath: 'C:\\outside\\report.md'
    })
    expect(mock.create).toHaveBeenCalledWith({
      format: 'md',
      content: '  Error line\n\n'
    })
  })

  it('打开文件夹只接受固定格式，不能传入任意路径', async () => {
    const reveal = mock.handlers.get(IPC.toolsErrorReportReveal)!
    await expect(reveal(event, 'log')).rejects.toThrow('格式')
    await expect(reveal(event, 'C:\\outside\\report.md')).rejects.toThrow('格式')
    expect(mock.requirePath).not.toHaveBeenCalled()
    await reveal(event, 'txt')
    expect(mock.requirePath).toHaveBeenCalledWith('txt')
    expect(mock.show).toHaveBeenCalledWith('/synthetic-user-data/error-reports/error-report.txt')
  })
})
