import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MigrationPreview } from '../../shared/migration'
import { IPC } from '../../shared/ipc-contract'
import { registerMigrationIpc } from './migration-ipc'

const mock = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, value?: unknown) => unknown>(),
  owner: vi.fn(),
  save: vi.fn(),
  open: vi.fn(),
  service: {
    export: vi.fn(),
    inspect: vi.fn(),
    import: vi.fn()
  },
  onImported: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => 'C:/Users/synthetic/Documents' },
  BrowserWindow: { fromWebContents: mock.owner },
  dialog: { showSaveDialog: mock.save, showOpenDialog: mock.open },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, value?: unknown) => unknown) =>
      mock.handlers.set(channel, handler)
  }
}))

vi.mock('../services/migration/service', () => ({
  MigrationService: class {
    export = mock.service.export
    inspect = mock.service.inspect
    import = mock.service.import
  }
}))

const sender = { mainFrame: {}, isDestroyed: () => false }
const event = { sender, senderFrame: sender.mainFrame }
const passphrase = '123456789012'

const preview: MigrationPreview = {
  fileName: 'migration.tbxm',
  bytes: 4,
  formatVersion: 1,
  appVersion: '0.3.0',
  schemaVersion: 9,
  createdAtMs: 1,
  categories: ['notes'],
  counts: {
    passwords: { created: 0, updated: 0, skipped: 0, failed: 0 },
    notes: { created: 1, updated: 0, skipped: 0, failed: 0 },
    todos: { created: 0, updated: 0, skipped: 0, failed: 0 },
    knowledge: { created: 0, updated: 0, skipped: 0, failed: 0 },
    commands: { created: 0, updated: 0, skipped: 0, failed: 0 },
    memory: { created: 0, updated: 0, skipped: 0, failed: 0 }
  },
  missingSourceFiles: 0,
  warnings: []
}

const directories: string[] = []

async function bundleFile(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'toolbox-migration-ipc-'))
  directories.push(directory)
  const path = join(directory, 'migration.tbxm')
  await writeFile(path, 'TBXM')
  return path
}

beforeEach(() => {
  vi.clearAllMocks()
  mock.handlers.clear()
  mock.owner.mockReturnValue({ id: 7, once: vi.fn() })
  registerMigrationIpc({
    backup: {} as never,
    store: {} as never,
    memory: {} as never,
    commands: {} as never,
    userData: 'C:/Users/synthetic/AppData',
    appVersion: '0.3.0',
    schemaVersion: 9,
    onImported: mock.onImported
  })
})

afterEach(async () => {
  await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })))
  directories.length = 0
})

describe('跨机迁移 IPC', () => {
  it('导出追加扩展名并拒绝非主窗口', async () => {
    const exportHandler = mock.handlers.get(IPC.migrationExport)!
    mock.save.mockResolvedValue({
      canceled: false,
      filePath: 'C:/Users/synthetic/Documents/package'
    })
    mock.service.export.mockResolvedValue({
      path: 'C:/Users/synthetic/Documents/package.tbxm',
      bytes: 10,
      warnings: []
    })
    await expect(
      exportHandler(event, {
        categories: ['notes'],
        passphrase,
        includeVectors: true
      })
    ).resolves.toMatchObject({ bytes: 10 })
    expect(mock.service.export).toHaveBeenCalledWith({
      targetPath: 'C:/Users/synthetic/Documents/package.tbxm',
      categories: ['notes'],
      passphrase,
      includeVectors: true
    })

    mock.save.mockResolvedValue({ canceled: true, filePath: '' })
    await expect(
      exportHandler(event, { categories: ['notes'], passphrase, includeVectors: true })
    ).resolves.toBeNull()

    mock.owner.mockReturnValue(null)
    await expect(
      exportHandler(event, { categories: ['notes'], passphrase, includeVectors: true })
    ).rejects.toThrow('无权')
  })

  it('选择包后校验令牌，预览与导入都走主进程路径', async () => {
    const path = await bundleFile()
    mock.open.mockResolvedValue({ canceled: false, filePaths: [path] })
    const choose = mock.handlers.get(IPC.migrationChooseBundle)!
    const reference = await choose(event)
    expect(reference).toMatchObject({ fileName: 'migration.tbxm', bytes: 4 })
    const token = (reference as { token: string }).token

    mock.service.inspect.mockResolvedValue(preview)
    const inspect = mock.handlers.get(IPC.migrationInspect)!
    await expect(inspect(event, { token, passphrase })).resolves.toEqual(preview)
    expect(mock.service.inspect).toHaveBeenCalledWith(path, passphrase)

    mock.service.import.mockResolvedValue({
      fileName: 'migration.tbxm',
      safetySnapshotPath: 'C:/backup',
      counts: preview.counts,
      warnings: [],
      completedAtMs: 1
    })
    const importHandler = mock.handlers.get(IPC.migrationImport)!
    await expect(
      importHandler(event, { token, passphrase, overwritePasswords: true })
    ).resolves.toMatchObject({ safetySnapshotPath: 'C:/backup' })
    expect(mock.service.import).toHaveBeenCalledWith(path, passphrase, true)
    expect(mock.onImported).toHaveBeenCalledOnce()
  })

  it('过期或未知令牌和非法入参不会调用服务', async () => {
    const path = await bundleFile()
    mock.open.mockResolvedValue({ canceled: false, filePaths: [path] })
    await mock.handlers.get(IPC.migrationChooseBundle)!(event)
    const inspect = mock.handlers.get(IPC.migrationInspect)!
    await expect(inspect(event, { token: 'unknown', passphrase })).rejects.toThrow('引用已失效')
    await expect(inspect(event, { token: 'unknown', passphrase: 'short' })).rejects.toThrow('12 位')
    expect(mock.service.inspect).not.toHaveBeenCalled()
  })
})
