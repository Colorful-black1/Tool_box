import { describe, expect, it } from 'vitest'

import {
  TEXT_FILE_MAX_CONTENT_CHARS,
  TEXT_FILE_MAX_NOTE_CHARS,
  buildTextFile,
  isTextFileFormat,
  textFileName
} from './text-file'

const generatedAt = new Date(2026, 11, 5, 10, 30, 0)

describe('文本转文件模板', () => {
  it('Markdown 保留原始文本并自动加长代码围栏', () => {
    const content = 'TypeError: `value` is undefined\n```\n  at save (app.tsx:42:7)'
    const text = buildTextFile({
      format: 'md',
      content,
      note: '点击保存后出现',
      generatedAt
    })
    expect(text).toContain('# 文本文件')
    expect(text).toContain('生成时间：2026-12-05 10:30:00 (UTC')
    expect(text).toContain('## 备注')
    expect(text).toContain('点击保存后出现')
    expect(text).toContain('## 文本内容')
    expect(text).toContain('\n````text\n')
    expect(text).toContain(content)
    expect(text.trimEnd().endsWith('````')).toBe(true)
  })

  it('TXT 使用纯文本头部，正文保持原样', () => {
    const content = 'Error: 第一行\n  第二行'
    const text = buildTextFile({
      format: 'txt',
      content,
      note: '打开页面后',
      generatedAt
    })
    expect(text.startsWith('文本文件\n生成时间：')).toBe(true)
    expect(text).toContain('备注：\n打开页面后')
    expect(text).toContain('-------- 文本内容 --------')
    expect(text).toContain(content)
    expect(text.endsWith(`${content}\n`)).toBe(true)
  })

  it('不写备注时不留下空标题', () => {
    const markdown = buildTextFile({ format: 'md', content: 'boom', generatedAt })
    const text = buildTextFile({ format: 'txt', content: 'boom', generatedAt })
    expect(markdown).not.toContain('## 备注')
    expect(text).not.toContain('备注：')
  })

  it('拒绝空内容、超长内容、超长备注与未知格式', () => {
    expect(() => buildTextFile({ format: 'md', content: '   ', generatedAt })).toThrow('不能为空')
    expect(() =>
      buildTextFile({
        format: 'md',
        content: 'x'.repeat(TEXT_FILE_MAX_CONTENT_CHARS + 1),
        generatedAt
      })
    ).toThrow('文本内容过长')
    expect(() =>
      buildTextFile({
        format: 'md',
        content: 'boom',
        note: 'x'.repeat(TEXT_FILE_MAX_NOTE_CHARS + 1),
        generatedAt
      })
    ).toThrow('备注')
    expect(() => buildTextFile({ format: 'log' as 'md', content: 'boom', generatedAt })).toThrow(
      '不支持的文本文件格式'
    )
  })

  it('文件名固定，格式判断只接受 md / txt', () => {
    expect(textFileName('md')).toBe('text-file.md')
    expect(textFileName('txt')).toBe('text-file.txt')
    expect(isTextFileFormat('md')).toBe(true)
    expect(isTextFileFormat('txt')).toBe(true)
    expect(isTextFileFormat('log')).toBe(false)
  })
})
