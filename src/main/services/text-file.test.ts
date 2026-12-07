import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TEXT_FILE_DIR_NAME, textFileName } from '../../shared/text-file'
import { TextFileService } from './text-file'

const directories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'toolbox-text-file-'))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })))
  directories.length = 0
})

describe('文本转文件服务', () => {
  it('写入固定文件并覆盖上一份，同时把文件交给剪贴板', async () => {
    const directory = await temporaryDirectory()
    const copy = vi.fn(async () => {})
    const service = new TextFileService(directory, copy)
    const first = await service.create({ format: 'md', content: '# 第一份' })
    expect(first).toEqual({
      filePath: join(directory, TEXT_FILE_DIR_NAME, textFileName('md')),
      fileName: 'text-file.md',
      copied: true
    })
    expect(await readFile(first.filePath, 'utf8')).toBe('# 第一份')
    const second = await service.create({ format: 'md', content: '# 第二份' })
    expect(second.filePath).toBe(first.filePath)
    expect(await readFile(second.filePath, 'utf8')).toBe('# 第二份')
    expect(copy).toHaveBeenCalledTimes(2)
    expect(copy).toHaveBeenLastCalledWith(second.filePath)
  })

  it('剪贴板复制失败时保留文件，并允许后续手动打开', async () => {
    const directory = await temporaryDirectory()
    const service = new TextFileService(directory, async () => {
      throw new Error('clipboard busy')
    })
    const result = await service.create({ format: 'txt', content: '文本内容' })
    expect(result.copied).toBe(false)
    expect(await readFile(result.filePath, 'utf8')).toBe('文本内容')
    await expect(service.requirePath('txt')).resolves.toBe(result.filePath)
  })

  it('尚未生成时拒绝打开，未知格式不会拼出路径', async () => {
    const directory = await temporaryDirectory()
    const service = new TextFileService(directory, async () => {})
    await expect(service.requirePath('md')).rejects.toThrow('尚未生成')
    await expect(service.requirePath('log' as 'md')).rejects.toThrow('不支持的文本文件格式')
    await expect(service.create({ format: 'md', content: '   ' })).rejects.toThrow('不能为空')
  })
})
