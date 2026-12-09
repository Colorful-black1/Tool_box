import { randomUUID } from 'node:crypto'
import { basename, extname, join } from 'node:path'
import { stat } from 'node:fs/promises'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'

import { MIGRATION_FILE_EXTENSION, MIGRATION_MAX_BUNDLE_BYTES } from '../../shared/migration'
import type { MigrationBundleReference } from '../../shared/migration'
import { IPC } from '../../shared/ipc-contract'
import type { BackupService } from '../services/backup/backup-service'
import type { ToolboxStore } from '../services/chat-store/chat-store'
import type { DeveloperCommandService } from '../services/developer-command-service'
import type { MemoryService } from '../services/memory/memory-service'
import { MigrationService } from '../services/migration/service'
import { requireCapabilityOwner } from './clipboard-ipc'
import {
  validateMigrationExportInput,
  validateMigrationImportInput,
  validateMigrationInspectInput
} from './validation'

interface MigrationIpcOptions {
  backup: BackupService
  store: ToolboxStore
  memory: MemoryService
  commands: DeveloperCommandService
  userData: string
  appVersion: string
  schemaVersion: number
  onImported?: () => void
}

interface BundleChoice {
  token: string
  path: string
  fileName: string
  bytes: number
  expires: number
}

export function registerMigrationIpc(options: MigrationIpcOptions): void {
  const service = new MigrationService({
    store: options.store,
    memory: options.memory,
    commands: options.commands,
    backup: options.backup,
    userData: options.userData,
    appVersion: options.appVersion,
    schemaVersion: options.schemaVersion
  })
  const choices = new Map<number, BundleChoice>()
  const watched = new Set<number>()

  const watch = (owner: BrowserWindow): void => {
    if (watched.has(owner.id)) return
    watched.add(owner.id)
    owner.once('closed', () => {
      choices.delete(owner.id)
      watched.delete(owner.id)
    })
  }

  const requireChoice = (ownerId: number, token: string): BundleChoice => {
    const choice = choices.get(ownerId)
    if (!choice || choice.token !== token || choice.expires < Date.now())
      throw new Error('迁移包引用已失效，请重新选择文件')
    return choice
  }

  ipcMain.handle(IPC.migrationExport, async (event, value: unknown) => {
    const owner = requireCapabilityOwner(event)
    const input = validateMigrationExportInput(value)
    const date = new Date().toISOString().slice(0, 10)
    const result = await dialog.showSaveDialog(owner, {
      title: '导出跨机迁移包',
      defaultPath: join(
        app.getPath('documents'),
        `Tool_box-迁移包-${date}.${MIGRATION_FILE_EXTENSION}`
      ),
      filters: [{ name: 'ToolBox 迁移包', extensions: [MIGRATION_FILE_EXTENSION] }]
    })
    if (result.canceled || !result.filePath || event.sender.isDestroyed()) return null
    const targetPath = result.filePath.toLowerCase().endsWith(`.${MIGRATION_FILE_EXTENSION}`)
      ? result.filePath
      : `${result.filePath}.${MIGRATION_FILE_EXTENSION}`
    return service.export({ targetPath, ...input })
  })

  ipcMain.handle(
    IPC.migrationChooseBundle,
    async (event): Promise<MigrationBundleReference | null> => {
      const owner = requireCapabilityOwner(event)
      const result = await dialog.showOpenDialog(owner, {
        title: '选择跨机迁移包',
        filters: [{ name: 'ToolBox 迁移包', extensions: [MIGRATION_FILE_EXTENSION] }],
        properties: ['openFile']
      })
      if (result.canceled || !result.filePaths[0] || event.sender.isDestroyed()) return null
      const path = result.filePaths[0]
      const info = await stat(path)
      if (!info.isFile() || info.size <= 0) throw new Error('迁移包不是有效文件')
      if (info.size > MIGRATION_MAX_BUNDLE_BYTES) throw new Error('迁移包超过大小上限')
      const token = randomUUID()
      const choice: BundleChoice = {
        token,
        path,
        fileName: basename(path),
        bytes: info.size,
        expires: Date.now() + 30 * 60_000
      }
      choices.set(owner.id, choice)
      watch(owner)
      return { token, fileName: choice.fileName, bytes: choice.bytes }
    }
  )

  ipcMain.handle(IPC.migrationInspect, async (event, value: unknown) => {
    const owner = requireCapabilityOwner(event)
    const input = validateMigrationInspectInput(value)
    const choice = requireChoice(owner.id, input.token)
    if (extname(choice.path).toLowerCase() !== `.${MIGRATION_FILE_EXTENSION}`)
      throw new Error('请选择 .tbxm 迁移包')
    return service.inspect(choice.path, input.passphrase)
  })

  ipcMain.handle(IPC.migrationImport, async (event, value: unknown) => {
    const owner = requireCapabilityOwner(event)
    const input = validateMigrationImportInput(value)
    const choice = requireChoice(owner.id, input.token)
    if (extname(choice.path).toLowerCase() !== `.${MIGRATION_FILE_EXTENSION}`)
      throw new Error('请选择 .tbxm 迁移包')
    const result = await service.import(choice.path, input.passphrase, input.overwritePasswords)
    options.onImported?.()
    return result
  })
}
