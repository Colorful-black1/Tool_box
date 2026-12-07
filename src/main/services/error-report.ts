import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import {
  ERROR_REPORT_DIR_NAME,
  ERROR_REPORT_MAX_FILE_CHARS,
  errorReportFileName,
  isErrorReportFormat
} from '../../shared/error-report'
import type {
  ErrorReportCreateInput,
  ErrorReportCreateResult,
  ErrorReportFormat
} from '../../shared/error-report'

const POWERSHELL = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
)
const COPY_SCRIPT = `$ErrorActionPreference = 'Stop'
Set-Clipboard -LiteralPath $env:TOOLBOX_ERROR_REPORT_PATH`
const runFile = promisify(execFile)

/**
 * 把生成的文件放进 Windows 文件剪贴板，而不是复制文本内容。
 * 路径经环境变量传入，不拼接进 PowerShell 命令。
 */
export async function copyFileToClipboard(filePath: string): Promise<void> {
  await runFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-STA', '-Command', COPY_SCRIPT], {
    env: { ...process.env, TOOLBOX_ERROR_REPORT_PATH: filePath },
    timeout: 10_000,
    windowsHide: true,
    maxBuffer: 64 * 1024
  })
}

/** 报错快照只写应用数据目录下的固定文件，不接受渲染层提供路径。 */
export class ErrorReportService {
  constructor(
    private readonly userDataDir: string,
    private readonly copyFile: (filePath: string) => Promise<void> = copyFileToClipboard
  ) {}

  get directory(): string {
    return join(this.userDataDir, ERROR_REPORT_DIR_NAME)
  }

  async create(input: ErrorReportCreateInput): Promise<ErrorReportCreateResult> {
    if (!isErrorReportFormat(input.format)) throw new Error('不支持的报错文件格式')
    if (!input.content.trim()) throw new Error('报错内容不能为空')
    if (input.content.length > ERROR_REPORT_MAX_FILE_CHARS) {
      throw new Error(`报错内容长度不能超过 ${ERROR_REPORT_MAX_FILE_CHARS} 字符`)
    }
    const directory = this.directory
    try {
      await mkdir(directory, { recursive: true })
    } catch {
      throw new Error('无法创建报错文件目录，请检查应用数据目录权限')
    }
    const fileName = errorReportFileName(input.format)
    const filePath = join(directory, fileName)
    const tempPath = join(directory, `.${fileName}.${randomUUID()}.tmp`)
    try {
      await writeFile(tempPath, input.content, { encoding: 'utf8', mode: 0o600 })
      // 先写临时文件再改名，避免 Agent 在写入过程中读到半份内容。
      await rename(tempPath, filePath)
    } catch {
      await rm(tempPath, { force: true }).catch(() => {
        /* 临时文件清理失败不覆盖原始错误；下次写入会使用新的临时名。 */
      })
      throw new Error('写入报错文件失败，请检查应用数据目录权限或关闭占用该文件的程序')
    }
    let copied = true
    try {
      await this.copyFile(filePath)
    } catch {
      // 文件已经写入，复制失败只影响「直接粘贴」，交给界面回退到打开文件夹。
      copied = false
    }
    return { filePath, fileName, copied }
  }

  /** 只按固定格式取回已生成的文件，不接受任意路径。 */
  async requirePath(format: ErrorReportFormat): Promise<string> {
    if (!isErrorReportFormat(format)) throw new Error('不支持的报错文件格式')
    const filePath = join(this.directory, errorReportFileName(format))
    try {
      const info = await stat(filePath)
      if (!info.isFile()) throw new Error('not a regular file')
      return filePath
    } catch {
      throw new Error('报错文件尚未生成')
    }
  }
}
