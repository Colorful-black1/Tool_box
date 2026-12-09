import { useState } from 'react'
import type { JSX } from 'react'

import {
  MIGRATION_CATEGORIES,
  MIGRATION_CATEGORY_HINTS,
  MIGRATION_CATEGORY_LABELS,
  MIGRATION_PASSPHRASE_MIN
} from '@shared/migration'
import type {
  MigrationBundleReference,
  MigrationCategory,
  MigrationExportResult,
  MigrationImportResult,
  MigrationPreview
} from '@shared/migration'
import { useAppStore } from '../../stores/app-store'

const DEFAULT_CATEGORIES = [...MIGRATION_CATEGORIES]

interface StatusMessage {
  kind: 'success' | 'error'
  text: string
}

function errorText(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !error.message) return fallback
  return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

/** 跨机迁移与快照分离：迁移包只做一次性合并，不替换目标已有数据。 */
export function MigrationSettings(): JSX.Element {
  const [mode, setMode] = useState<'idle' | 'export' | 'import'>('idle')
  const [selected, setSelected] = useState<MigrationCategory[]>(DEFAULT_CATEGORIES)
  const [includeVectors, setIncludeVectors] = useState(true)
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [bundle, setBundle] = useState<MigrationBundleReference | null>(null)
  const [preview, setPreview] = useState<MigrationPreview | null>(null)
  const [overwritePasswords, setOverwritePasswords] = useState(false)
  const [exportResult, setExportResult] = useState<MigrationExportResult | null>(null)
  const [importResult, setImportResult] = useState<MigrationImportResult | null>(null)
  const [message, setMessage] = useState<StatusMessage | null>(null)
  const [busy, setBusy] = useState(false)
  const bridge = window.toolbox?.migration

  const resetResult = (): void => {
    setExportResult(null)
    setImportResult(null)
    setPreview(null)
    setMessage(null)
  }

  const changePassphrase = (value: string): void => {
    setPassphrase(value)
    if (mode === 'import') setPreview(null)
    setImportResult(null)
    setExportResult(null)
  }

  const toggleCategory = (category: MigrationCategory): void => {
    setSelected((current) =>
      current.includes(category)
        ? current.filter((item) => item !== category)
        : [...current, category]
    )
  }

  const beginExport = (): void => {
    resetResult()
    setBundle(null)
    setPassphrase('')
    setConfirm('')
    setMode('export')
  }

  const beginImport = async (): Promise<void> => {
    if (!bridge || busy) return
    setMode('import')
    setBundle(null)
    setPreview(null)
    setImportResult(null)
    setExportResult(null)
    setMessage(null)
    setPassphrase('')
    setOverwritePasswords(false)
    try {
      const choice = await bridge.chooseBundle()
      if (!choice) {
        setMode('idle')
        return
      }
      setBundle(choice)
    } catch (error) {
      setMessage({ kind: 'error', text: errorText(error, '无法选择迁移包') })
    }
  }

  const validatePassphrase = (withConfirm: boolean): boolean => {
    if (passphrase.trim().length < MIGRATION_PASSPHRASE_MIN) {
      setMessage({
        kind: 'error',
        text: `迁移口令至少需要 ${MIGRATION_PASSPHRASE_MIN} 位`
      })
      return false
    }
    if (withConfirm && passphrase !== confirm) {
      setMessage({ kind: 'error', text: '两次输入的迁移口令不一致' })
      return false
    }
    return true
  }

  const exportBundle = async (): Promise<void> => {
    if (!bridge || busy) return
    if (useAppStore.getState().hasUnsavedChanges) {
      setMessage({ kind: 'error', text: '请先保存或放弃当前编辑，再导出迁移包。' })
      return
    }
    if (selected.length === 0) {
      setMessage({ kind: 'error', text: '请至少选择一个迁移类别' })
      return
    }
    if (!validatePassphrase(true)) return
    setBusy(true)
    setMessage(null)
    setExportResult(null)
    try {
      const result = await bridge.exportBundle({
        categories: selected,
        passphrase,
        includeVectors
      })
      if (!result) return
      setExportResult(result)
      setPassphrase('')
      setConfirm('')
      setMessage({ kind: 'success', text: '迁移包已生成，请妥善保管口令。' })
    } catch (error) {
      setMessage({ kind: 'error', text: errorText(error, '生成迁移包失败') })
    } finally {
      setBusy(false)
    }
  }

  const inspectBundle = async (): Promise<void> => {
    if (!bridge || !bundle || busy) return
    if (!validatePassphrase(false)) return
    setBusy(true)
    setMessage(null)
    setPreview(null)
    setImportResult(null)
    try {
      const result = await bridge.inspect({ token: bundle.token, passphrase })
      setPreview(result)
    } catch (error) {
      setMessage({ kind: 'error', text: errorText(error, '读取迁移包失败') })
    } finally {
      setBusy(false)
    }
  }

  const importBundle = async (): Promise<void> => {
    if (!bridge || !bundle || !preview || busy) return
    if (useAppStore.getState().hasUnsavedChanges) {
      setMessage({ kind: 'error', text: '请先保存或放弃当前编辑，再合并导入。' })
      return
    }
    if (!validatePassphrase(false)) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await bridge.importBundle({
        token: bundle.token,
        passphrase,
        overwritePasswords
      })
      setImportResult(result)
      setMode('idle')
      setBundle(null)
      setPreview(null)
      setPassphrase('')
      setMessage({ kind: 'success', text: '合并导入完成。' })
    } catch (error) {
      setMessage({ kind: 'error', text: errorText(error, '合并导入失败') })
    } finally {
      setBusy(false)
    }
  }

  const renderCounts = (counts: MigrationPreview['counts']): JSX.Element => {
    const visible = MIGRATION_CATEGORIES.filter(
      (category) =>
        counts[category].created +
          counts[category].updated +
          counts[category].skipped +
          counts[category].failed >
        0
    )
    if (visible.length === 0) return <p className="field-hint">没有需要合并的数据。</p>
    return (
      <ul>
        {visible.map((category) => {
          const item = counts[category]
          return (
            <li key={category}>
              <strong>{MIGRATION_CATEGORY_LABELS[category]}</strong>
              <span>
                新建 {item.created} · 更新 {item.updated} · 跳过 {item.skipped}
                {item.failed > 0 ? ` · 失败 ${item.failed}` : ''}
              </span>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <section className="glass settings-card" aria-label="跨机迁移" aria-busy={busy}>
      <div className="sec-head">
        <h2 className="sec-title">跨机迁移</h2>
      </div>
      <p className="field-hint">
        把另一台电脑的密码箱、记事本、待办、资料库、命令速查和 AI
        记忆合并到本机。迁移包全程加密，不包含 AI 配置、API Key、阅读器或对话记录。
      </p>
      <p className="status-banner">
        迁移包使用独立口令加密，口令丢失无法恢复。导入默认合并到当前数据，不覆盖已有条目；导入前自动生成本机安全快照。迁移包含密码箱与资料原文，即使加密也请勿上传网盘或发给他人。
      </p>
      {!bridge ? <p className="status-banner">桌面桥接未就绪，请重启桌面应用。</p> : null}
      <div className="capability-actions">
        <button
          type="button"
          className="btn-ghost"
          disabled={!bridge || busy}
          onClick={beginExport}
        >
          导出迁移包
        </button>
        <button
          type="button"
          className="btn-ghost"
          disabled={!bridge || busy}
          onClick={() => void beginImport()}
        >
          导入迁移包
        </button>
      </div>

      {busy ? <p role="status">正在处理迁移包，请勿关闭应用…</p> : null}
      {message ? (
        <p
          role={message.kind === 'success' ? 'status' : 'alert'}
          className={`status-banner${message.kind === 'success' ? ' success-banner' : ''}`}
        >
          {message.text}
        </p>
      ) : null}

      {mode === 'export' ? (
        <div className="migration-panel">
          <p className="field-label">迁移类别</p>
          <div className="migration-grid">
            {MIGRATION_CATEGORIES.map((category) => (
              <label className="migration-option" key={category}>
                <input
                  type="checkbox"
                  checked={selected.includes(category)}
                  onChange={() => toggleCategory(category)}
                />
                <span>
                  <strong>{MIGRATION_CATEGORY_LABELS[category]}</strong>
                  <small>{MIGRATION_CATEGORY_HINTS[category]}</small>
                </span>
              </label>
            ))}
          </div>
          <label className="migration-option">
            <input
              type="checkbox"
              checked={includeVectors}
              onChange={(event) => setIncludeVectors(event.target.checked)}
            />
            <span>
              <strong>资料库包含向量</strong>
              <small>体积更大，但导入后无需重新调用模型即可语义检索。</small>
            </span>
          </label>
          <div className="migration-fields">
            <label className="migration-field">
              <span className="field-label">迁移口令</span>
              <input
                className="field-input"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                placeholder={`至少 ${MIGRATION_PASSPHRASE_MIN} 位`}
                value={passphrase}
                onChange={(event) => changePassphrase(event.target.value)}
              />
            </label>
            <label className="migration-field">
              <span className="field-label">确认口令</span>
              <input
                className="field-input"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                placeholder="再次输入"
                value={confirm}
                onChange={(event) => {
                  setConfirm(event.target.value)
                  setMessage(null)
                }}
              />
            </label>
          </div>
          <p className="field-hint">
            口令只保存在本次操作的内存里，不会写入迁移包或日志；请自行记录，丢失后无法找回。
          </p>
          <div className="migration-actions">
            <button
              type="button"
              className="btn-gold"
              disabled={busy}
              onClick={() => void exportBundle()}
            >
              {busy ? '生成中…' : '生成迁移包'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={busy}
              onClick={() => {
                setMode('idle')
                setPassphrase('')
                setConfirm('')
              }}
            >
              取消
            </button>
          </div>
          {exportResult ? (
            <div className="migration-preview">
              <p className="migration-file">
                <span>{exportResult.path}</span>
                <span>{formatBytes(exportResult.bytes)}</span>
              </p>
              {exportResult.warnings.length > 0 ? (
                <ul className="migration-warnings">
                  {exportResult.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === 'import' ? (
        <div className="migration-panel">
          {!bundle ? (
            <p className="field-hint">请先在系统文件选择框中选择迁移包。</p>
          ) : (
            <>
              <p className="migration-file">
                <span>{bundle.fileName}</span>
                <span>{formatBytes(bundle.bytes)}</span>
              </p>
              {!preview ? (
                <>
                  <div className="migration-fields">
                    <label className="migration-field">
                      <span className="field-label">迁移口令</span>
                      <input
                        className="field-input"
                        type="password"
                        autoComplete="off"
                        maxLength={128}
                        placeholder="输入导出时设置的口令"
                        value={passphrase}
                        onChange={(event) => changePassphrase(event.target.value)}
                      />
                    </label>
                  </div>
                  <div className="migration-actions">
                    <button
                      type="button"
                      className="btn-gold"
                      disabled={busy}
                      onClick={() => void inspectBundle()}
                    >
                      {busy ? '读取中…' : '读取预览'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={busy}
                      onClick={() => {
                        setMode('idle')
                        setBundle(null)
                        setPassphrase('')
                      }}
                    >
                      取消
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="migration-preview">
                    <p className="field-label">导入预览</p>
                    <p className="field-hint">
                      来源 {preview.appVersion} · schema v{preview.schemaVersion} · 格式 v
                      {preview.formatVersion}
                    </p>
                    {renderCounts(preview.counts)}
                    {preview.warnings.length > 0 ? (
                      <ul className="migration-warnings">
                        {preview.warnings.map((warning) => (
                          <li key={warning}>{warning}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <label className="migration-option">
                    <input
                      type="checkbox"
                      checked={overwritePasswords}
                      onChange={(event) => setOverwritePasswords(event.target.checked)}
                    />
                    <span>
                      <strong>同名账号用迁移包覆盖</strong>
                      <small>仅影响「标题 + 账号」相同且迁移包更新时间较新的密码条目。</small>
                    </span>
                  </label>
                  <div className="migration-actions">
                    <button
                      type="button"
                      className="btn-gold"
                      disabled={busy}
                      onClick={() => void importBundle()}
                    >
                      {busy ? '导入中…' : '开始合并导入'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={busy}
                      onClick={() => void beginImport()}
                    >
                      重新选择
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      ) : null}

      {importResult ? (
        <div className="migration-preview">
          <p className="field-label">导入结果</p>
          {renderCounts(importResult.counts)}
          <p className="field-hint">
            前置安全快照：<span className="text-file-path">{importResult.safetySnapshotPath}</span>
          </p>
          <p className="field-hint">如需回退，可在「从快照恢复」中选择该目录。</p>
          {importResult.warnings.length > 0 ? (
            <ul className="migration-warnings">
              {importResult.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <p className="field-hint">切换到对应页面即可看到合并后的数据。</p>
        </div>
      ) : null}
    </section>
  )
}
