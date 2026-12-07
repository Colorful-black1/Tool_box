/**
 * 文本转文件：把任意文本包成可直接交给 Agent 的本地文件。
 *
 * 正文原样保留；Markdown 只额外加标题、备注和代码围栏，
 * TXT 只额外加标题和分隔线。这里不做脱敏，也不改写文本内容。
 */

export const TEXT_FILE_DIR_NAME = 'text-files'

/** 渲染层粘贴区上限，与开发者工具的既有输入上限保持一致。 */
export const TEXT_FILE_MAX_CONTENT_CHARS = 200_000
/** 备注会写进文件头，限制为短说明。 */
export const TEXT_FILE_MAX_NOTE_CHARS = 2_000
/** 主进程接收的是已排版文件，比正文上限略宽。 */
export const TEXT_FILE_MAX_FILE_CHARS = 250_000

export const TEXT_FILE_FORMATS = ['md', 'txt'] as const
export type TextFileFormat = (typeof TEXT_FILE_FORMATS)[number]

export const TEXT_FILE_FORMAT_LABELS: Record<TextFileFormat, string> = {
  md: 'Markdown',
  txt: 'TXT'
}

export interface TextFileBuildInput {
  format: TextFileFormat
  content: string
  /** 可选的自然语言备注，会写进文件头。 */
  note?: string
  /** 测试可传固定时间；正常调用使用当前时间。 */
  generatedAt?: Date
}

export interface TextFileCreateInput {
  format: TextFileFormat
  /** 已排版好的完整文件内容。 */
  content: string
}

export interface TextFileCreateResult {
  filePath: string
  fileName: string
  /** 文件已写入但系统剪贴板复制失败时为 false。 */
  copied: boolean
}

export function isTextFileFormat(value: unknown): value is TextFileFormat {
  return typeof value === 'string' && TEXT_FILE_FORMATS.includes(value as TextFileFormat)
}

export function textFileName(format: TextFileFormat): string {
  return `text-file.${format}`
}

/** 生成交给 Agent 的完整文件内容。 */
export function buildTextFile(input: TextFileBuildInput): string {
  if (!isTextFileFormat(input.format)) throw new Error('不支持的文本文件格式')
  if (!input.content.trim()) throw new Error('文本内容不能为空')
  if (input.content.length > TEXT_FILE_MAX_CONTENT_CHARS) {
    throw new Error(
      `文本内容过长，最多支持 ${TEXT_FILE_MAX_CONTENT_CHARS.toLocaleString('en-US')} 字符`
    )
  }
  const note = input.note?.trim() ?? ''
  if (note.length > TEXT_FILE_MAX_NOTE_CHARS) {
    throw new Error(`备注最多支持 ${TEXT_FILE_MAX_NOTE_CHARS} 字符`)
  }
  const generatedAt = formatGeneratedAt(input.generatedAt ?? new Date())
  return input.format === 'md'
    ? buildMarkdown(input.content, note, generatedAt)
    : buildText(input.content, note, generatedAt)
}

function buildMarkdown(content: string, note: string, generatedAt: string): string {
  const body = content.endsWith('\n') ? content : `${content}\n`
  const fence = fenceFor(content)
  const lines = ['# 文本文件', '', `生成时间：${generatedAt}`, '']
  if (note) lines.push('## 备注', '', note, '')
  lines.push('## 文本内容', '', `${fence}text`, `${body}${fence}`, '')
  return lines.join('\n')
}

function buildText(content: string, note: string, generatedAt: string): string {
  const body = content.endsWith('\n') ? content : `${content}\n`
  const lines = ['文本文件', `生成时间：${generatedAt}`]
  if (note) lines.push('', '备注：', note)
  lines.push('', '-------- 文本内容 --------', '', body)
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
