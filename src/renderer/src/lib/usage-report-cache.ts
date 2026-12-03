import type { UsageQuery, UsageReport } from '../../../shared/agent-usage'

/**
 * Token 统计的渲染层缓存。
 *
 * 页面切换会卸载组件，主进程的磁盘缓存在刷新期间又不会先返回旧结果；
 * 这里保留本次运行最后一次成功的报告，让重新进入页面时立即有内容可看。
 */
interface CachedUsageReport {
  key: string
  report: UsageReport
}

let cached: CachedUsageReport | null = null

/** 只把决定结果内容的字段放进 key；refresh 不改变结果含义。 */
export function usageReportCacheKey(query: UsageQuery): string {
  return [
    query.client ?? '',
    query.project ?? '',
    query.model ?? '',
    query.from ?? '',
    query.to ?? '',
    query.offset ?? 0,
    query.limit ?? 0,
    query.sort ?? 'time',
    query.desc ?? true
  ].join('\u0000')
}

/** 条件不一致时返回 null，避免把旧筛选的数字显示在新筛选下。 */
export function readUsageReportCache(query: UsageQuery): UsageReport | null {
  if (!cached) return null
  return cached.key === usageReportCacheKey(query) ? cached.report : null
}

/** 只保留最后一份结果，内存占用随下一次查询替换而回收。 */
export function writeUsageReportCache(query: UsageQuery, report: UsageReport): void {
  cached = { key: usageReportCacheKey(query), report }
}
