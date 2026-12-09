import { useRef, useState } from 'react'
import type { FormEvent, JSX } from 'react'
import { createPortal } from 'react-dom'

import { MEMORY_KINDS, MEMORY_KIND_LABELS, MEMORY_LIMITS } from '@shared/types'
import type { MemoryItemView, MemoryKind } from '@shared/types'
import { useModalFocus } from '../lib/use-modal-focus'
import { useOverlayEscape } from '../lib/use-overlay-dismiss'
import { Dropdown } from './dropdown'
import { CloseIcon } from './icons'

interface MemoryCaptureDialogProps {
  content: string
  onClose(): void
  onSaved(item: MemoryItemView): void
}

const errorText = (error: unknown, fallback: string): string => {
  if (!(error instanceof Error) || !error.message) return fallback
  return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

/** 从消息正文生成一个可编辑的默认标题；用户保存前可以改。 */
function defaultTitle(content: string): string {
  const firstLine = content
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
  if (!firstLine) return '来自对话的记忆'
  return firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine
}

/**
 * 消息操作「记住这条」：把当前消息预填成长期记忆草稿，
 * 用户确认后直接写入设置页的 AI 记忆，不依赖模型自动提取。
 */
export function MemoryCaptureDialog({
  content,
  onClose,
  onSaved
}: MemoryCaptureDialogProps): JSX.Element {
  const panel = useRef<HTMLDivElement>(null)
  const [kind, setKind] = useState<MemoryKind>('preference')
  const [title, setTitle] = useState(() => defaultTitle(content))
  const [body, setBody] = useState(() => content.trim().slice(0, MEMORY_LIMITS.body))
  const [tags, setTags] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useModalFocus(panel)
  useOverlayEscape(onClose, !busy)

  const close = (): void => {
    if (!busy) onClose()
  }

  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (busy || !window.toolbox) return
    const nextTitle = title.trim()
    const nextBody = body.trim()
    if (!nextTitle || !nextBody) {
      setError('标题和正文都不能为空')
      return
    }
    const nextTags = tags
      .split(/[,，、\n]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
    if (nextTags.length > MEMORY_LIMITS.tags) {
      setError(`标签最多 ${MEMORY_LIMITS.tags} 个`)
      return
    }
    if (nextTags.some((tag) => tag.length > MEMORY_LIMITS.tag)) {
      setError(`单个标签不能超过 ${MEMORY_LIMITS.tag} 字`)
      return
    }

    setBusy(true)
    setError('')
    try {
      const item = await window.toolbox.memory.save({
        kind,
        title: nextTitle,
        body: nextBody,
        tags: nextTags,
        pinned: false
      })
      onSaved(item)
    } catch (cause) {
      setError(errorText(cause, '保存记忆失败'))
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="usage-sheet-backdrop command-editor-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        className="glass command-editor memory-capture-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="memory-capture-title"
        ref={panel}
      >
        <div className="command-editor-head">
          <h2 id="memory-capture-title">记住这条</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭记忆编辑"
            disabled={busy}
            onClick={close}
          >
            <CloseIcon />
          </button>
        </div>

        <form
          className="memory-editor memory-editor-embedded"
          onSubmit={(event) => void save(event)}
        >
          <div className="memory-editor-grid">
            <div>
              <label className="field-label" htmlFor="memory-capture-kind">
                类型 · KIND
              </label>
              <Dropdown
                id="memory-capture-kind"
                triggerClassName="dropdown-field"
                value={kind}
                ariaLabel="记忆类型"
                options={MEMORY_KINDS.map((value) => ({
                  value,
                  label: MEMORY_KIND_LABELS[value]
                }))}
                onChange={(value) => setKind(value as MemoryKind)}
              />
              <p className="field-hint">
                长期记忆 · 所有对话可用，可在设置 → AI 记忆里编辑或删除。
              </p>
            </div>

            <div className="memory-editor-wide">
              <label className="field-label" htmlFor="memory-capture-title-input">
                标题 · TITLE
              </label>
              <input
                id="memory-capture-title-input"
                className="field-input"
                type="text"
                value={title}
                maxLength={MEMORY_LIMITS.title}
                data-autofocus
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>

            <div className="memory-editor-wide">
              <label className="field-label" htmlFor="memory-capture-body">
                内容 · CONTENT
              </label>
              <textarea
                id="memory-capture-body"
                className="field-input field-textarea"
                value={body}
                maxLength={MEMORY_LIMITS.body}
                rows={6}
                onChange={(event) => setBody(event.target.value)}
              />
              <p className="field-hint">
                {body.length} / {MEMORY_LIMITS.body}
              </p>
            </div>

            <div className="memory-editor-wide">
              <label className="field-label" htmlFor="memory-capture-tags">
                标签 · TAGS
              </label>
              <input
                id="memory-capture-tags"
                className="field-input"
                type="text"
                value={tags}
                maxLength={200}
                placeholder="用逗号分隔，例如：回答风格、发布流程"
                onChange={(event) => setTags(event.target.value)}
              />
            </div>
          </div>

          {error ? (
            <div className="status-banner" role="alert">
              {error}
            </div>
          ) : null}

          <div className="settings-actions">
            <button type="submit" className="btn-gold" disabled={busy}>
              {busy ? '保存中' : '保存记忆'}
            </button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={close}>
              取消
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  )
}
