import { app, ipcMain, shell } from 'electron'

import { ERROR_REPORT_FORMATS } from '../../shared/error-report'
import type { ErrorReportFormat } from '../../shared/error-report'
import { IPC } from '../../shared/ipc-contract'
import { ErrorReportService } from '../services/error-report'
import { requireCapabilityOwner } from './clipboard-ipc'
import { requireEnum, validateErrorReportCreateInput } from './validation'

/** 报错快照只允许受管窗口主 frame 写入和打开固定文件。 */
export function registerErrorReportIpc(): void {
  const service = new ErrorReportService(app.getPath('userData'))
  ipcMain.handle(IPC.toolsErrorReportCreate, (event, input: unknown) => {
    requireCapabilityOwner(event)
    return service.create(validateErrorReportCreateInput(input))
  })
  ipcMain.handle(IPC.toolsErrorReportReveal, async (event, format: unknown) => {
    requireCapabilityOwner(event)
    const value: ErrorReportFormat = requireEnum(format, '报错文件格式', ERROR_REPORT_FORMATS)
    shell.showItemInFolder(await service.requirePath(value))
  })
}
