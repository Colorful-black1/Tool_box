import { describe, expect, it } from 'vitest'

import { readAutoStart, setAutoStart } from './auto-start'
import type { AutoStartAdapter } from './auto-start'

interface AdapterOptions {
  platform?: NodeJS.Platform
  isPackaged?: boolean
  registered?: boolean
  blocked?: boolean
  rejectRead?: boolean
  rejectWrite?: boolean
  /** true 时写入被静默吞掉，用于模拟组策略拦截 */
  ignoreWrite?: boolean
}

function createAdapter(options: AdapterOptions = {}): {
  adapter: AutoStartAdapter
  state: { registered: boolean; blocked: boolean }
  writes: Array<Parameters<AutoStartAdapter['write']>[0]>
} {
  const state = { registered: options.registered ?? false, blocked: options.blocked ?? false }
  const writes: Array<Parameters<AutoStartAdapter['write']>[0]> = []
  return {
    state,
    writes,
    adapter: {
      platform: options.platform ?? 'win32',
      isPackaged: options.isPackaged ?? true,
      execPath: 'C:\\Apps\\toolbox.exe',
      read: () => {
        if (options.rejectRead) throw new Error('registry denied')
        return {
          openAtLogin: state.registered,
          executableWillLaunchAtLogin: state.registered && !state.blocked
        }
      },
      write: (settings) => {
        if (options.rejectWrite) throw new Error('registry denied')
        writes.push(settings)
        if (options.ignoreWrite) return
        state.registered = settings.openAtLogin
        state.blocked = false
      }
    }
  }
}

describe('开机自启', () => {
  it('仅 Windows 打包版可用，开发模式与非 Windows 返回原因', () => {
    const dev = createAdapter({ isPackaged: false })
    expect(readAutoStart(dev.adapter)).toEqual({
      supported: false,
      enabled: false,
      blocked: false,
      reason: '开发模式下不可用，请在安装版中设置'
    })
    expect(setAutoStart(dev.adapter, true)).toMatchObject({ ok: false })
    expect(dev.writes).toEqual([])

    const linux = createAdapter({ platform: 'linux' })
    expect(readAutoStart(linux.adapter)).toEqual({
      supported: false,
      enabled: false,
      blocked: false,
      reason: '开机自启目前仅支持 Windows'
    })
  })

  it('读取系统启动项，并区分被任务管理器禁用的情况', () => {
    expect(readAutoStart(createAdapter({ registered: true }).adapter)).toEqual({
      supported: true,
      enabled: true,
      blocked: false
    })
    expect(readAutoStart(createAdapter({ registered: true, blocked: true }).adapter)).toEqual({
      supported: true,
      enabled: true,
      blocked: true
    })
    expect(readAutoStart(createAdapter({ rejectRead: true }).adapter)).toEqual({
      supported: true,
      enabled: false,
      blocked: false,
      reason: '无法读取系统启动项'
    })
  })

  it('开启与关闭都会写入真实可执行文件路径，并回读确认', () => {
    const fake = createAdapter()
    const opened = setAutoStart(fake.adapter, true)
    expect(opened).toEqual({ ok: true, state: { supported: true, enabled: true, blocked: false } })
    expect(fake.writes.at(-1)).toEqual({
      openAtLogin: true,
      enabled: true,
      path: 'C:\\Apps\\toolbox.exe'
    })

    const closed = setAutoStart(fake.adapter, false)
    expect(closed).toEqual({ ok: true, state: { supported: true, enabled: false, blocked: false } })
    expect(fake.writes.at(-1)).toMatchObject({ openAtLogin: false, enabled: false })
  })

  it('写入异常或系统未接受时返回失败原因并保留实际状态', () => {
    const rejected = createAdapter({ rejectWrite: true })
    expect(setAutoStart(rejected.adapter, true)).toEqual({
      ok: false,
      error: '无法修改系统启动项，请检查安全软件或组策略',
      state: { supported: true, enabled: false, blocked: false }
    })

    const ignored = createAdapter({ ignoreWrite: true })
    expect(setAutoStart(ignored.adapter, true)).toEqual({
      ok: false,
      error: '系统未接受开机自启设置，请检查安全软件或组策略',
      state: { supported: true, enabled: false, blocked: false }
    })
  })
})
