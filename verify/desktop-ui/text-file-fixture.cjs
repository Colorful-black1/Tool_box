/** 文本转文件的隔离验收桥接：只记录调用，不写文件和系统剪贴板。 */
module.exports = function createTextFileFixture() {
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
          filePath: `C:\\synthetic-user-data\\text-files\\text-file.${format}`,
          fileName: `text-file.${format}`,
          copied: true
        }
      },
      reveal: async (format) => {
        reveals.push(format)
      }
    },
    controls: {
      textFileCreates: () => creates.slice(),
      textFileReveals: () => reveals.slice(),
      failNextTextFile: () => {
        failNext = true
      }
    }
  }
}
