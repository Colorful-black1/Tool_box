import { useMemo, useState } from 'react'
import type { JSX } from 'react'

import {
  ERROR_REPORT_FORMATS,
  ERROR_REPORT_FORMAT_LABELS,
  ERROR_REPORT_MAX_SCENARIO_CHARS,
  buildErrorReport
} from '@shared/error-report'
import type { ErrorReportFormat } from '@shared/error-report'
import { CopyButton, Workbench } from '../workbench'

interface GeneratedReport {
  format: ErrorReportFormat
  fileName: string
  filePath: string
}

interface Status {
  kind: 'success' | 'error'
  text: string
}

/** 报错快照：粘贴控制台错误，生成固定文件并放进 Windows 文件剪贴板。 */
export function ErrorReportPanel(): JSX.Element {
  const [content, setContent] = useState('')
  const [scenario, setScenario] = useState('')
  const [format, setFormat] = useState<ErrorReportFormat>('md')
  const [busy, setBusy] = useState(false)
  const [generated, setGenerated] = useState<GeneratedReport | null>(null)
  const [status, setStatus] = useState<Status | null>(null)

  const preview = useMemo(() => {
    if (!content.trim()) return { text: '', error: '' }
    try {
      return { text: buildErrorReport({ format, content, scenario }), error: '' }
    } catch (error) {
      return {
        text: '',
        error: error instanceof Error ? error.message : '生成预览失败'
      }
    }
  }, [content, format, scenario])

  const resetGenerated = (): void => {
    setGenerated(null)
    setStatus(null)
  }

  const changeContent = (value: string): void => {
    setContent(value)
    resetGenerated()
  }

  const changeScenario = (value: string): void => {
    setScenario(value)
    resetGenerated()
  }

  const changeFormat = (next: ErrorReportFormat): void => {
    if (next === format) return
    setFormat(next)
    resetGenerated()
  }

  const generate = async (): Promise<void> => {
    if (busy || !preview.text || preview.error) return
    const bridge = window.toolbox?.errorReport
    if (!bridge) {
      setStatus({ kind: 'error', text: '桌面桥接未就绪，请使用最新桌面应用' })
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      const result = await bridge.create({ format, content: preview.text })
      setGenerated({ format, fileName: result.fileName, filePath: result.filePath })
      setStatus(
        result.copied
          ? {
              kind: 'success',
              text: `已生成并复制 ${result.fileName}，切到 Agent 输入框按 Ctrl+V 即可`
            }
          : {
              kind: 'error',
              text: `已生成 ${result.fileName}，但复制文件失败；请点「打开所在文件夹」手动拖入`
            }
      )
    } catch (error) {
      setStatus({
        kind: 'error',
        text: error instanceof Error ? error.message : '生成报错文件失败，请稍后重试'
      })
    } finally {
      setBusy(false)
    }
  }

  const reveal = async (): Promise<void> => {
    if (!generated) return
    const bridge = window.toolbox?.errorReport
    if (!bridge) {
      setStatus({ kind: 'error', text: '桌面桥接未就绪，请使用最新桌面应用' })
      return
    }
    try {
      await bridge.reveal(generated.format)
    } catch (error) {
      setStatus({
        kind: 'error',
        text: error instanceof Error ? error.message : '无法打开所在文件夹，请重试'
      })
    }
  }

  return (
    <div className="tool-stack">
      <div className="tool-controls">
        <div className="tool-segment" role="group" aria-label="文件格式">
          {ERROR_REPORT_FORMATS.map((item) => (
            <button
              key={item}
              type="button"
              className={`tool-segment-item${item === format ? ' active' : ''}`}
              aria-pressed={item === format}
              onClick={() => changeFormat(item)}
            >
              {ERROR_REPORT_FORMAT_LABELS[item]}
            </button>
          ))}
        </div>
        <span className="field-hint">正文按原样写入；再次生成会覆盖同名文件</span>
      </div>

      <label className="tool-path-field">
        <span className="field-label">场景描述（可选）</span>
        <textarea
          className="field-input field-textarea error-report-scenario"
          aria-label="场景描述"
          maxLength={ERROR_REPORT_MAX_SCENARIO_CHARS}
          rows={2}
          placeholder="例如：点击保存后，浏览器控制台连续报错"
          value={scenario}
          onChange={(event) => changeScenario(event.target.value)}
        />
      </label>

      <Workbench
        inputLabel="控制台报错"
        outputLabel="文件预览"
        value={content}
        onChange={changeContent}
        output={preview.text}
        error={preview.error}
        placeholder="粘贴浏览器控制台或终端里的报错信息"
      />

      <div className="tool-result-actions">
        <div className="tool-controls">
          <button
            type="button"
            className="btn-gold"
            disabled={busy || !preview.text || Boolean(preview.error)}
            onClick={() => void generate()}
          >
            {busy ? '生成中…' : '生成并复制文件'}
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={!generated}
            onClick={() => void reveal()}
          >
            打开所在文件夹
          </button>
          <CopyButton text={generated?.filePath ?? ''} label="复制路径" />
        </div>
        {status ? (
          <div
            className={`status-banner${status.kind === 'success' ? ' success-banner' : ''}`}
            role={status.kind === 'success' ? 'status' : 'alert'}
          >
            <span>{status.text}</span>
          </div>
        ) : null}
        {generated ? (
          <p className="field-hint error-report-path" title={generated.filePath}>
            {generated.filePath}
          </p>
        ) : null}
      </div>
    </div>
  )
}
