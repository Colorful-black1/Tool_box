/* global window:readonly, document:readonly */
const assert = require('node:assert/strict')

module.exports = async function verifyAiWorld({ page, app, check, capture }) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const table = () => page.getByRole('table', { name: 'AI 模型列表' })

  await check('AI 情报分类包含开源热榜与 AI 模型世界', async () => {
    const group = button('AI 情报')
    if ((await group.getAttribute('aria-expanded')) === 'false') await group.click()
    const aiWorld = button('AI 模型世界')
    const trending = button('开源热榜')
    await aiWorld.waitFor()
    await trending.waitFor()
    assert.equal(await aiWorld.isVisible(), true)
    assert.equal(await trending.isVisible(), true)
  })

  await check('AI 模型世界显示今日格局、模型列表与详情抽屉', async () => {
    await button('AI 模型世界').click()
    await page.getByRole('heading', { name: '模型格局', level: 2 }).waitFor()
    assert.equal(await page.locator('.ai-world-champion').count(), 8)
    await page.getByText('Claude Fable 5.2', { exact: true }).first().waitFor()
    await page.getByText('GPT-6 Astra', { exact: true }).first().waitFor()
    await table().waitFor()
    await table().getByText('DeepSeek V4 Flash', { exact: true }).waitFor()
    await page.locator('.viewport').evaluate((node) => {
      node.scrollTop = 0
    })
    await capture('ai-world-page')

    // 验收窗口没有系统标题栏；补一条同等高度的自绘栏，验证抽屉不会钻到它下面。
    await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')
      if (!shell) return
      const bar = document.createElement('div')
      bar.id = 'verify-titlebar'
      bar.className = 'window-titlebar'
      bar.textContent = 'Tool_box · AI Companion'
      shell.parentElement?.insertBefore(bar, shell)
    })
    await table().getByRole('button', { name: 'DeepSeek V4 Flash', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'DeepSeek V4 Flash' })
    await dialog.waitFor()
    await dialog.getByText('编程', { exact: true }).waitFor()
    const titlebarLayout = await page.evaluate(() => {
      const bar = document.querySelector('#verify-titlebar')
      const backdrop = document.querySelector('.ai-world-detail-backdrop')
      const detail = document.querySelector('.ai-world-detail')
      if (!bar || !backdrop || !detail) return null
      return {
        barBottom: Math.round(bar.getBoundingClientRect().bottom),
        backdropTop: Math.round(backdrop.getBoundingClientRect().top),
        detailTop: Math.round(detail.getBoundingClientRect().top)
      }
    })
    assert.ok(titlebarLayout)
    assert.equal(titlebarLayout.backdropTop, titlebarLayout.barBottom)
    assert.equal(titlebarLayout.detailTop, titlebarLayout.barBottom)
    await dialog.getByRole('button', { name: '来源', exact: true }).first().click()
    assert.ok((await page.evaluate(() => window.uiVerification.aiWorldOpenCount())) >= 1)
    await capture('ai-world-detail-titlebar')
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await page.evaluate(() => document.querySelector('#verify-titlebar')?.remove())
  })

  await check('AI 模型世界刷新期间显示进度条', async () => {
    await page.evaluate(() => window.uiVerification.aiWorldDelay(5000))
    const hero = page.locator('.ai-world-hero').first()
    await hero.getByRole('button', { name: '刷新', exact: true }).click()
    const bar = hero.getByRole('progressbar', { name: '正在刷新 AI 模型世界' })
    await bar.waitFor()
    const heroBox = await hero.boundingBox()
    const barBox = await bar.boundingBox()
    assert.ok(heroBox && barBox)
    assert.ok(barBox.y >= heroBox.y)
    assert.ok(barBox.y + barBox.height <= heroBox.y + heroBox.height)
    assert.ok(barBox.y > heroBox.y + heroBox.height - 8)
    assert.equal(await hero.getByRole('button', { name: '刷新中…', exact: true }).count(), 1)
    await capture('ai-world-refreshing')
    await page.evaluate(() => window.uiVerification.aiWorldDelay(0))
    await bar.waitFor({ state: 'detached' })
  })

  await check('AI 模型世界支持 F5 刷新当前榜单', async () => {
    const hero = page.locator('.ai-world-hero').first()
    const refreshButton = hero.getByRole('button', { name: '刷新', exact: true })
    assert.equal(await refreshButton.getAttribute('aria-keyshortcuts'), 'F5')
    await page.evaluate(() => window.uiVerification.aiWorldDelay(5000))
    await page.keyboard.press('F5')
    const bar = hero.getByRole('progressbar', { name: '正在刷新 AI 模型世界' })
    await bar.waitFor()
    assert.equal(await hero.getByRole('button', { name: '刷新中…', exact: true }).count(), 1)
    await capture('ai-world-f5-refreshing')
    await page.evaluate(() => window.uiVerification.aiWorldDelay(0))
    await bar.waitFor({ state: 'detached' })
  })

  await check('最新发布显示最近一周模型并按日期倒序', async () => {
    const recent = page.locator('.ai-world-recent')
    await recent.waitFor()
    const text = await recent.innerText()
    assert.match(text, /近 7 天/)
    assert.match(text, /2 个模型/)
    const items = recent.locator('.ai-world-recent-item')
    assert.equal(await items.count(), 2)
    assert.match(await items.nth(0).innerText(), /Hy4 flash/)
    assert.match(await items.nth(1).innerText(), /Qwen4 Max/)
    await page.locator('.viewport').evaluate((node) => {
      node.scrollTop = 0
    })
    await capture('ai-world-recent')
  })

  await check('模型列表支持跳转到指定页', async () => {
    await table().waitFor()
    const jump = page.getByRole('textbox', { name: '跳转页码' })
    await jump.fill('2')
    await button('跳转').click()
    await table().getByText('Filler 26', { exact: true }).waitFor()
    assert.equal(await table().getByText('Claude Fable 5.2', { exact: true }).count(), 0)
    await capture('ai-world-page-jump')

    await jump.fill('1')
    await jump.press('Enter')
    await table().getByText('Claude Fable 5.2', { exact: true }).waitFor()
  })

  await check('能力-价格前沿显示 ECI × 价格点、前沿线与详情入口', async () => {
    await page.getByRole('button', { name: '能力-价格前沿', exact: true }).click()
    await page.getByRole('img', { name: 'AI 模型能力-价格前沿图' }).waitFor()
    assert.ok((await page.locator('.ai-world-frontier-dot').count()) > 0)
    assert.ok((await page.locator('.ai-world-frontier-dot.is-frontier').count()) > 0)
    await page.locator('.ai-world-frontier-card').scrollIntoViewIfNeeded()
    const allDots = await page.locator('.ai-world-frontier-dot').count()
    await page.getByRole('button', { name: '国内', exact: true }).click()
    await page.waitForFunction((expectedAll) => {
      const dots = document.querySelectorAll('.ai-world-frontier-dot')
      return dots.length > 0 && dots.length < expectedAll
    }, allDots)
    assert.ok((await page.locator('.ai-world-frontier-dot').count()) < allDots)
    assert.equal(
      await page.getByRole('button', { name: '国内', exact: true }).getAttribute('aria-pressed'),
      'true'
    )
    await capture('ai-world-frontier-east')
    await page.getByRole('button', { name: '全部', exact: true }).click()
    await page.locator('.ai-world-frontier-dot.is-frontier').first().hover()
    const tooltip = page.locator('.ai-world-frontier-tooltip')
    await tooltip.waitFor()
    assert.match(await tooltip.innerText(), /ECI/)
    await capture('ai-world-frontier-hover')
    await page.mouse.move(0, 0)
    await capture('ai-world-frontier')

    const locator = page.getByRole('combobox', { name: '在图中搜索模型' })
    await locator.fill('Qwen3.8 Max')
    await page.getByRole('option', { name: /Qwen3\.8 Max/ }).click()
    await page.locator('.ai-world-frontier-dot.is-pinned').waitFor()
    assert.match(await page.locator('.ai-world-frontier-located').innerText(), /综合排名 #4 \/ 35/)
    await capture('ai-world-frontier-locate')
    await button('清除定位').click()
    assert.equal(await page.locator('.ai-world-frontier-dot.is-pinned').count(), 0)

    await page.locator('.ai-world-frontier-model').first().click()
    const dialog = page.getByRole('dialog').first()
    await dialog.waitFor()
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()

    await page.getByRole('button', { name: '列表', exact: true }).click()
    await table().waitFor()
  })

  await check('筛选、搜索与空状态不会把未参赛当成 0', async () => {
    const search = page.getByRole('textbox', { name: '搜索 AI 模型' })
    await search.fill('Claude')
    await table().getByText('Claude Fable 5.2', { exact: true }).waitFor()
    await page.waitForFunction(() => {
      const table = document.querySelector('table[aria-label="AI 模型列表"]')
      return table && !table.textContent?.includes('Qwen3.8 Max')
    })
    assert.equal(await table().getByText('Qwen3.8 Max', { exact: true }).count(), 0)

    await search.fill('')
    await search.fill('GPT Image 2')
    await table().getByText('未参赛', { exact: true }).first().waitFor()
    await search.fill('')

    await page.getByRole('button', { name: '地区筛选' }).click()
    await page.getByRole('option', { name: '国内', exact: true }).click()
    await table().getByText('DeepSeek V4 Flash', { exact: true }).waitFor()
    await table().getByText('Qwen3.8 Max', { exact: true }).waitFor()
    await page.waitForFunction(() => {
      const table = document.querySelector('table[aria-label="AI 模型列表"]')
      return table && !table.textContent?.includes('Claude Fable 5.2')
    })
    assert.equal(await table().getByText('Claude Fable 5.2', { exact: true }).count(), 0)

    await page.getByRole('button', { name: '地区筛选' }).click()
    await page.getByRole('option', { name: '全部地区', exact: true }).click()
    await search.fill('没有任何这个模型')
    await page.getByText('没有匹配的模型', { exact: false }).waitFor()
    await search.fill('')
  })

  await check('刷新失败保留旧数据并提示，数据来源弹层可打开白名单链接', async () => {
    await page.evaluate(() => window.uiVerification.failNextAiWorld())
    await button('刷新').click()
    await page.getByRole('alert').filter({ hasText: 'AI 模型数据更新失败' }).waitFor()
    await page.getByText('Claude Fable 5.2', { exact: true }).first().waitFor()

    await button('数据来源').click()
    const sources = page.getByRole('dialog', { name: '数据来源与许可' })
    await sources.waitFor()
    const before = await page.evaluate(() => window.uiVerification.aiWorldOpenCount())
    await sources.getByRole('button', { name: '打开', exact: true }).first().click()
    assert.equal(await page.evaluate(() => window.uiVerification.aiWorldOpenCount()), before + 1)
    await capture('ai-world-sources')
    await sources.getByRole('button', { name: '关闭', exact: true }).click()
    await page.getByRole('alert').getByRole('button', { name: '关闭', exact: true }).click()
  })

  await check('窄窗口下模型列表和详情不撑宽页面', async () => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1024, 680)
    )
    await button('AI 模型世界').click()
    await page.getByRole('heading', { name: '模型格局', level: 2 }).waitFor()
    await page.locator('.viewport').evaluate((node) => {
      node.scrollTop = 0
    })
    assert.equal(
      await page.locator('.viewport').evaluate((node) => node.scrollWidth > node.clientWidth),
      false
    )
    await capture('ai-world-page-1024')
    await table().getByRole('button', { name: 'Claude Fable 5.2', exact: true }).click()
    await page.getByRole('dialog', { name: 'Claude Fable 5.2' }).waitFor()
    assert.equal(
      await page.locator('.viewport').evaluate((node) => node.scrollWidth > node.clientWidth),
      false
    )
    await capture('ai-world-detail-1024')
    await page
      .getByRole('dialog', { name: 'Claude Fable 5.2' })
      .getByRole('button', { name: '关闭', exact: true })
      .click()

    await page.getByRole('button', { name: '能力-价格前沿', exact: true }).click()
    await page.getByRole('img', { name: 'AI 模型能力-价格前沿图' }).waitFor()
    assert.equal(
      await page.locator('.viewport').evaluate((node) => node.scrollWidth > node.clientWidth),
      false
    )
    await page.locator('.ai-world-frontier-card').scrollIntoViewIfNeeded()
    await capture('ai-world-frontier-1024')
    await page.getByRole('button', { name: '列表', exact: true }).click()
    await table().waitFor()

    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1280, 820)
    )
  })
}
