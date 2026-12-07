/**
 * 报错快照：把控制台文本包成可直接交给 Agent 的本地文件。
 *
 * 正文原样保留；Markdown 只额外加标题、场景描述和代码围栏，
 * TXT 只额外加标题和分隔线。这里不做脱敏，也不改写报错内容。
 */

export const ERROR_REPORT_DIR_NAME = 'error-reports'

/** 渲染层粘贴区上限，与开发者工具的既有输入上限保持一致。 */
export const ERROR_REPORT_MAX_CONTENT_CHARS = 200_000
/** 场景描述会写进文件头，限制为短说明。 */
export const ERROR_REPORT_MAX_SCENARIO_CHARS = 2_000
/** 主进程接收的是已排版文件，比正文上限略宽。 */
export const ERROR_REPORT_MAX_FILE_CHARS = 250_000

export const ERROR_REPORT_FORMATS = ['md', 'txt'] as const
export type ErrorReportFormat = (typeof ERROR_REPORT_FORMATS)[number]

export const ERROR_REPORT_FORMAT_LABELS: Record<ErrorReportFormat, string> = {
  md: 'Markdown',
  txt: 'TXT'
}

export interface ErrorReportBuildInput {
  format: ErrorReportFormat
  content: string
  /** 可选的自然语言场景说明，会写进文件头。 */
  scenario?: string
  /** 测试可传固定时间；正常调用使用当前时间。 */
  generatedAt?: Date
}

export interface ErrorReportCreateInput {
  format: ErrorReportFormat
  /** 已排版好的完整文件内容。 */
  content: string
}

export interface ErrorReportCreateResult {
  filePath: string
  fileName: string
  /** 文件已写入但系统剪贴板复制失败时为 false。 */
  copied: boolean
}

export function isErrorReportFormat(value: unknown): value is ErrorReportFormat {
  return typeof value === 'string' && ERROR_REPORT_FORMATS.includes(value as ErrorReportFormat)
}

export function errorReportFileName(format: ErrorReportFormat): string {
  return `error-report.${format}`
}

/** 生成交给 Agent 的完整文件内容。 */
export function buildErrorReport(input: ErrorReportBuildInput): string {
  if (!isErrorReportFormat(input.format)) throw new Error('不支持的报错文件格式')
  if (!input.content.trim()) throw new Error('报错内容不能为空')
  if (input.content.length > ERROR_REPORT_MAX_CONTENT_CHARS) {
    throw new Error(
      `报错内容过长，最多支持 ${ERROR_REPORT_MAX_CONTENT_CHARS.toLocaleString('en-US')} 字符`
    )
  }
  const scenario = input.scenario?.trim() ?? ''
  if (scenario.length > ERROR_REPORT_MAX_SCENARIO_CHARS) {
    throw new Error(`场景描述最多支持 ${ERROR_REPORT_MAX_SCENARIO_CHARS} 字符`)
  }
  const generatedAt = formatGeneratedAt(input.generatedAt ?? new Date())
  return input.format === 'md'
    ? buildMarkdown(input.content, scenario, generatedAt)
    : buildText(input.content, scenario, generatedAt)
}

function buildMarkdown(content: string, scenario: string, generatedAt: string): string {
  const body = content.endsWith('\n') ? content : `${content}\n`
  const fence = fenceFor(content)
  const lines = ['# 报错快照', '', `生成时间：${generatedAt}`, '']
  if (scenario) lines.push('## 场景描述', '', scenario, '')
  lines.push('## 原始报错', '', `${fence}text`, `${body}${fence}`, '')
  return lines.join('\n')
}

function buildText(content: string, scenario: string, generatedAt: string): string {
  const body = content.endsWith('\n') ? content : `${content}\n`
  const lines = ['报错快照', `生成时间：${generatedAt}`]
  if (scenario) lines.push('', '场景描述：', scenario)
  lines.push('', '-------- 原始报错 --------', '', body)
  return lines.join('\n')
}

/** 围栏至少比正文中最长的反引号串多一个，避免正文提前闭合代码块。 */
function fenceFor(content: string): string {
  let longest = 0
  for (const match of content.matchAll(/`+/g)) longest = Math.max(longest, match[0].length)
  return '`'.repeat(Math.max(3, longest + 1))
}

/** 使用本地时间并带上时区偏移，便于对照日志里的时间戳。 */
function formatGeneratedAt(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new Error('生成时间无效')
  const pad = (value: number): string => String(value).padStart(2, '0')
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const absolute = Math.abs(offsetMinutes)
  const stamp = [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  ].join(' ')
  return `${stamp} (UTC${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)})`
}
