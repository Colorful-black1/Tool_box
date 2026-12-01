/**
 * 开机自启：登录 Windows 后自动打开百宝箱。
 *
 * 设计要点：
 * - **系统启动项是唯一真相源**：不额外落库，用户在任务管理器禁用后界面能如实反映；
 * - **仅打包版可用**：开发模式下 `process.execPath` 指向 electron.exe，写进启动项会变成坏条目；
 * - **写入后回读确认**：组策略或安全软件拦截时把失败原因回给界面，而不是假装成功。
 */
import type { AutoStartSetResult, AutoStartState } from '../shared/types'

/** 供测试注入的最小 Electron app 能力，避免单测直接加载 electron 模块。 */
export interface AutoStartAdapter {
  /** Node 平台标识 */
  platform: NodeJS.Platform
  /** 是否为打包后的安装版 */
  isPackaged: boolean
  /** 打包版真实可执行文件路径 */
  execPath: string
  /** 读取当前用户登录项 */
  read(options: { path: string }): {
    openAtLogin: boolean
    executableWillLaunchAtLogin?: boolean
  }
  /** 写入当前用户登录项；值名交给 Electron 使用 AppUserModelId，读取时才会一致 */
  write(settings: { openAtLogin: boolean; enabled: boolean; path: string }): void
}

/** 当前环境是否支持开机自启：目前只覆盖 Windows 安装版。 */
function isSupported(adapter: AutoStartAdapter): boolean {
  return adapter.platform === 'win32' && adapter.isPackaged
}

function unsupportedReason(adapter: AutoStartAdapter): string {
  if (adapter.platform !== 'win32') return '开机自启目前仅支持 Windows'
  return '开发模式下不可用，请在安装版中设置'
}

/** 读取系统启动项；读取失败时按未开启展示，避免把不确定状态说成已开启。 */
export function readAutoStart(adapter: AutoStartAdapter): AutoStartState {
  if (!isSupported(adapter)) {
    return { supported: false, enabled: false, blocked: false, reason: unsupportedReason(adapter) }
  }
  try {
    const settings = adapter.read({ path: adapter.execPath })
    return {
      supported: true,
      enabled: settings.openAtLogin,
      // 注册了但被任务管理器禁用时，openAtLogin 仍为 true。
      blocked: settings.openAtLogin && settings.executableWillLaunchAtLogin === false
    }
  } catch {
    return { supported: true, enabled: false, blocked: false, reason: '无法读取系统启动项' }
  }
}

/** 修改系统启动项，并重新读取确认实际生效状态。 */
export function setAutoStart(adapter: AutoStartAdapter, enabled: boolean): AutoStartSetResult {
  const before = readAutoStart(adapter)
  if (!before.supported) {
    return { ok: false, error: before.reason ?? '当前环境不支持开机自启', state: before }
  }
  try {
    adapter.write({
      openAtLogin: enabled,
      // 开启时同时恢复任务管理器的“已启用”；关闭时 openAtLogin=false 会移除注册表项。
      enabled,
      path: adapter.execPath
    })
  } catch {
    return { ok: false, error: '无法修改系统启动项，请检查安全软件或组策略', state: before }
  }
  const after = readAutoStart(adapter)
  if (after.enabled !== enabled) {
    return { ok: false, error: '系统未接受开机自启设置，请检查安全软件或组策略', state: after }
  }
  return { ok: true, state: after }
}
