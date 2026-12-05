import type { JSX } from 'react'

interface RefreshProgressProps {
  /** 是否正在刷新 */
  active: boolean
  /** 读屏用的说明，例如「正在刷新开源热榜」 */
  label: string
  /** 当前展示旧数据时的补充说明 */
  valuetext?: string
}

/**
 * 刷新期间的不定量进度条。
 *
 * 必须放在 `position: relative` 的标题 / 面板容器内：组件自身绝对定位，
 * 不占布局高度，避免刷新开始和结束时页面上下跳动。
 */
export function RefreshProgress({
  active,
  label,
  valuetext
}: RefreshProgressProps): JSX.Element | null {
  if (!active) return null
  return (
    <span
      className="refresh-progress"
      role="progressbar"
      aria-label={label}
      aria-valuetext={valuetext}
    />
  )
}
