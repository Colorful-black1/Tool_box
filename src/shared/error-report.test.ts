import { describe, expect, it } from 'vitest'

import {
  ERROR_REPORT_MAX_CONTENT_CHARS,
  ERROR_REPORT_MAX_SCENARIO_CHARS,
  buildErrorReport,
  errorReportFileName,
  isErrorReportFormat
} from './error-report'

const generatedAt = new Date(2026, 11, 5, 10, 30, 0)

describe('报错快照模板', () => {
  it('Markdown 保留原始报错并自动加长代码围栏', () => {
    const content = 'TypeError: `value` is undefined\n```\n  at save (app.tsx:42:7)'
    const text = buildErrorReport({
      format: 'md',
      content,
      scenario: '点击保存后出现',
      generatedAt
    })
    expect(text).toContain('# 报错快照')
    expect(text).toContain('生成时间：2026-12-05 10:30:00 (UTC')
    expect(text).toContain('## 场景描述')
    expect(text).toContain('点击保存后出现')
    expect(text).toContain('## 原始报错')
    expect(text).toContain('\n````text\n')
    expect(text).toContain(content)
    expect(text.trimEnd().endsWith('````')).toBe(true)
  })

  it('TXT 使用纯文本头部，正文保持原样', () => {
    const content = 'Error: 第一行\n  第二行'
    const text = buildErrorReport({
      format: 'txt',
      content,
      scenario: '打开页面后',
      generatedAt
    })
    expect(text.startsWith('报错快照\n生成时间：')).toBe(true)
    expect(text).toContain('场景描述：\n打开页面后')
    expect(text).toContain('-------- 原始报错 --------')
    expect(text).toContain(content)
    expect(text.endsWith(`${content}\n`)).toBe(true)
  })

  it('不写场景描述时不留下空标题', () => {
    const markdown = buildErrorReport({ format: 'md', content: 'boom', generatedAt })
    const text = buildErrorReport({ format: 'txt', content: 'boom', generatedAt })
    expect(markdown).not.toContain('## 场景描述')
    expect(text).not.toContain('场景描述：')
  })

  it('拒绝空内容、超长内容、超长场景与未知格式', () => {
    expect(() => buildErrorReport({ format: 'md', content: '   ', generatedAt })).toThrow(
      '不能为空'
    )
    expect(() =>
      buildErrorReport({
        format: 'md',
        content: 'x'.repeat(ERROR_REPORT_MAX_CONTENT_CHARS + 1),
        generatedAt
      })
    ).toThrow('报错内容过长')
    expect(() =>
      buildErrorReport({
        format: 'md',
        content: 'boom',
        scenario: 'x'.repeat(ERROR_REPORT_MAX_SCENARIO_CHARS + 1),
        generatedAt
      })
    ).toThrow('场景描述')
    expect(() => buildErrorReport({ format: 'log' as 'md', content: 'boom', generatedAt })).toThrow(
      '不支持的报错文件格式'
    )
  })

  it('文件名固定，格式判断只接受 md / txt', () => {
    expect(errorReportFileName('md')).toBe('error-report.md')
    expect(errorReportFileName('txt')).toBe('error-report.txt')
    expect(isErrorReportFormat('md')).toBe(true)
    expect(isErrorReportFormat('txt')).toBe(true)
    expect(isErrorReportFormat('log')).toBe(false)
  })
})
