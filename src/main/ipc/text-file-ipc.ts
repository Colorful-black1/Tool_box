import { app, ipcMain, shell } from 'electron'

import { TEXT_FILE_FORMATS } from '../../shared/text-file'
import type { TextFileFormat } from '../../shared/text-file'
import { IPC } from '../../shared/ipc-contract'
import { TextFileService } from '../services/text-file'
import { requireCapabilityOwner } from './clipboard-ipc'
import { requireEnum, validateTextFileCreateInput } from './validation'

/** 文本转文件只允许受管窗口主 frame 写入和打开固定文件。 */
export function registerTextFileIpc(): void {
  const service = new TextFileService(app.getPath('userData'))
  ipcMain.handle(IPC.toolsTextFileCreate, (event, input: unknown) => {
    requireCapabilityOwner(event)
    return service.create(validateTextFileCreateInput(input))
  })
  ipcMain.handle(IPC.toolsTextFileReveal, async (event, format: unknown) => {
    requireCapabilityOwner(event)
    const value: TextFileFormat = requireEnum(format, '文本文件格式', TEXT_FILE_FORMATS)
    shell.showItemInFolder(await service.requirePath(value))
  })
}
