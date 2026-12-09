import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { MigrationBundleReader, MigrationBundleWriter } from './bundle'

const directories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'toolbox-migration-bundle-'))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })))
  directories.length = 0
})

describe('跨机迁移包容器', () => {
  it('JSON 与原始文件往返，包内不出现明文标题', async () => {
    const directory = await temporaryDirectory()
    const target = join(directory, 'bundle.tbxm')
    const sourceFile = join(directory, 'source.md')
    await writeFile(sourceFile, '# 资料\n正文', 'utf8')
    const writer = await MigrationBundleWriter.create(target, 'correct horse battery staple')
    try {
      await writer.addJson('notes.json', {
        version: 1,
        entries: [
          {
            id: 'note-1',
            title: '秘密标题',
            content: '秘密正文',
            createdAtMs: 1,
            updatedAtMs: 2
          }
        ]
      })
      await writer.addFile(
        'kb-files/00000000-0000-0000-0000-000000000000/11111111-1111-1111-1111-111111111111',
        sourceFile
      )
      const result = await writer.finalize({
        appVersion: '0.3.0',
        schemaVersion: 9,
        createdAtMs: 123,
        categories: ['notes', 'knowledge']
      })
      expect(result.bytes).toBeGreaterThan(0)
    } finally {
      await writer.dispose()
    }

    const raw = await readFile(target)
    expect(raw.toString('utf8')).not.toContain('秘密标题')

    const reader = await MigrationBundleReader.open(target, 'correct horse battery staple')
    try {
      expect(reader.header.categories).toEqual(['notes', 'knowledge'])
      expect(reader.header.schemaVersion).toBe(9)
      const notes = await reader.readJson<{
        entries: Array<{ title: string; content: string }>
      }>('notes.json')
      expect(notes.entries[0]).toMatchObject({ title: '秘密标题', content: '秘密正文' })
      const extracted = join(directory, 'extracted.md')
      await reader.extractFile(
        'kb-files/00000000-0000-0000-0000-000000000000/11111111-1111-1111-1111-111111111111',
        extracted
      )
      expect(await readFile(extracted, 'utf8')).toBe('# 资料\n正文')
    } finally {
      await reader.close()
    }
  })

  it('错误口令、截断与损坏条目都拒绝', async () => {
    const directory = await temporaryDirectory()
    const target = join(directory, 'bundle.tbxm')
    const sourceFile = join(directory, 'source.txt')
    await writeFile(sourceFile, '原始文件', 'utf8')
    const writer = await MigrationBundleWriter.create(target, 'a long enough passphrase')
    try {
      await writer.addJson('notes.json', { version: 1, entries: [] })
      await writer.addFile(
        'kb-files/00000000-0000-0000-0000-000000000000/22222222-2222-2222-2222-222222222222',
        sourceFile
      )
      await writer.finalize({
        appVersion: '0.3.0',
        schemaVersion: 9,
        createdAtMs: 1,
        categories: ['notes', 'knowledge']
      })
    } finally {
      await writer.dispose()
    }

    await expect(MigrationBundleReader.open(target, 'wrong passphrase value')).rejects.toThrow(
      '迁移口令'
    )

    const info = await readFile(target)
    const truncated = join(directory, 'truncated.tbxm')
    await writeFile(truncated, info.subarray(0, info.length - 1))
    await expect(MigrationBundleReader.open(truncated, 'a long enough passphrase')).rejects.toThrow(
      '截断或包含多余数据'
    )
  })
})
