import { useMemo, useState } from 'react'
import type { JSX } from 'react'

import {
  TEXT_FILE_FORMATS,
  TEXT_FILE_FORMAT_LABELS,
  TEXT_FILE_MAX_NOTE_CHARS,
  buildTextFile
} from '@shared/text-file'
import type { TextFileFormat } from '@shared/text-file'
import { CopyButton, Workbench } from '../workbench'

interface GeneratedFile {
  format: TextFileFormat
  fileName: string
  filePath: string
}

interface Status {
  kind: 'success' | 'error'
  text: string
}

/** 文本转文件：粘贴任意文本，生成固定文件并放进 Windows 文件剪贴板。 */
export function TextFilePanel(): JSX.Element {
  const [content, setContent] = useState('')
  const [note, setNote] = useState('')
  const [format, setFormat] = useState<TextFileFormat>('md')
  const [busy, setBusy] = useState(false)
  const [generated, setGenerated] = useState<GeneratedFile | null>(null)
  const [status, setStatus] = useState<Status | null>(null)

  const preview = useMemo(() => {
    if (!content.trim()) return { text: '', error: '' }
    try {
      return { text: buildTextFile({ format, content, note }), error: '' }
    } catch (error) {
      return {
        text: '',
        error: error instanceof Error ? error.message : '生成预览失败'
      }
    }
  }, [content, format, note])

  const resetGenerated = (): void => {
    setGenerated(null)
    setStatus(null)
  }

  const changeContent = (value: string): void => {
    setContent(value)
    resetGenerated()
  }

  const changeNote = (value: string): void => {
    setNote(value)
    resetGenerated()
  }

  const changeFormat = (next: TextFileFormat): void => {
    if (next === format) return
    setFormat(next)
    resetGenerated()
  }

  const generate = async (): Promise<void> => {
    if (busy || !preview.text || preview.error) return
    const bridge = window.toolbox?.textFile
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
        text: error instanceof Error ? error.message : '生成文本文件失败，请稍后重试'
      })
    } finally {
      setBusy(false)
    }
  }

  const reveal = async (): Promise<void> => {
    if (!generated) return
    const bridge = window.toolbox?.textFile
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
          {TEXT_FILE_FORMATS.map((item) => (
            <button
              key={item}
              type="button"
              className={`tool-segment-item${item === format ? ' active' : ''}`}
              aria-pressed={item === format}
              onClick={() => changeFormat(item)}
            >
              {TEXT_FILE_FORMAT_LABELS[item]}
            </button>
          ))}
        </div>
        <span className="field-hint">正文按原样写入；再次生成会覆盖同名文件</span>
      </div>

      <label className="tool-path-field">
        <span className="field-label">备注（可选）</span>
        <textarea
          className="field-input field-textarea text-file-note"
          aria-label="备注"
          maxLength={TEXT_FILE_MAX_NOTE_CHARS}
          rows={2}
          placeholder="例如：给 Agent 的补充说明，或这段文本的来源"
          value={note}
          onChange={(event) => changeNote(event.target.value)}
        />
      </label>

      <Workbench
        inputLabel="文本内容"
        outputLabel="文件预览"
        value={content}
        onChange={changeContent}
        output={preview.text}
        error={preview.error}
        placeholder="粘贴任意文本，例如 Prompt、需求说明、日志或报错"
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
          <p className="field-hint text-file-path" title={generated.filePath}>
            {generated.filePath}
          </p>
        ) : null}
      </div>
    </div>
  )
}
