import { describe, expect, it } from 'vitest'

import {
  readUsageReportCache,
  usageReportCacheKey,
  writeUsageReportCache
} from './usage-report-cache'
import type { UsageQuery, UsageReport } from '../../../shared/agent-usage'

const base: UsageQuery = {
  from: '2026-12-01',
  to: '2026-12-03',
  offset: 0,
  sort: 'time',
  desc: true
}

const report = { scannedAt: 1, rows: [] } as unknown as UsageReport

describe('Token 统计渲染层缓存', () => {
  it('相同查询命中，refresh 不改变缓存 key', () => {
    writeUsageReportCache(base, report)
    expect(readUsageReportCache({ ...base, refresh: true })).toBe(report)
    expect(usageReportCacheKey({ ...base, refresh: true })).toBe(usageReportCacheKey(base))
  })

  it('筛选、分页、排序和单页条数不同时不会复用旧结果', () => {
    writeUsageReportCache(base, report)
    expect(readUsageReportCache({ ...base, client: 'codex' })).toBeNull()
    expect(readUsageReportCache({ ...base, project: '项目甲' })).toBeNull()
    expect(readUsageReportCache({ ...base, model: '模型甲' })).toBeNull()
    expect(readUsageReportCache({ ...base, from: '2026-11-01' })).toBeNull()
    expect(readUsageReportCache({ ...base, offset: 50 })).toBeNull()
    expect(readUsageReportCache({ ...base, limit: 500 })).toBeNull()
    expect(readUsageReportCache({ ...base, sort: 'total' })).toBeNull()
    expect(readUsageReportCache({ ...base, desc: false })).toBeNull()
  })

  it('只保留最后一次写入的结果', () => {
    const first = { scannedAt: 1, rows: [] } as unknown as UsageReport
    const second = { scannedAt: 2, rows: [] } as unknown as UsageReport
    writeUsageReportCache(base, first)
    writeUsageReportCache({ ...base, client: 'opencode' }, second)
    expect(readUsageReportCache(base)).toBeNull()
    expect(readUsageReportCache({ ...base, client: 'opencode' })).toBe(second)
  })
})
