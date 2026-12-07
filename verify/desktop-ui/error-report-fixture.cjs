/** 报错快照的隔离验收桥接：只记录调用，不写文件和系统剪贴板。 */
module.exports = function createErrorReportFixture() {
  const creates = []
  const reveals = []
  let failNext = false

  return {
    bridge: {
      create: async (input) => {
        creates.push(input)
        if (failNext) {
          failNext = false
          throw new Error('合成写入失败')
        }
        const format = input.format === 'txt' ? 'txt' : 'md'
        return {
          filePath: `C:\\synthetic-user-data\\error-reports\\error-report.${format}`,
          fileName: `error-report.${format}`,
          copied: true
        }
      },
      reveal: async (format) => {
        reveals.push(format)
      }
    },
    controls: {
      errorReportCreates: () => creates.slice(),
      errorReportReveals: () => reveals.slice(),
      failNextErrorReport: () => {
        failNext = true
      }
    }
  }
}
