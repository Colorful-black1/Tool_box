const assert = require('node:assert/strict')
const openSettings = require('./settings-nav.cjs')

/**
 * 开机自启验收：验收环境是未打包的 Electron，不能真的写宿主机的启动项，
 * 因此这里只检查入口存在、默认关闭且明确禁用，真实注册行为由单测覆盖。
 */
module.exports = async function verifyAutoStart({ page, app, check, capture }) {
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1280, 820)
  )
  await openSettings(page, '桌面与关于')
  const toggle = page.getByRole('switch', { name: '开机自启', exact: true })

  await check('开机自启入口在开发模式禁用并说明原因', async () => {
    await toggle.waitFor()
    assert.equal(await toggle.isDisabled(), true)
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    const hint = page
      .locator('.settings-shortcut-row')
      .filter({ has: toggle })
      .locator('.field-hint')
    assert.match(await hint.innerText(), /开发模式|安装版/)
    await capture('auto-start-disabled')
  })
}
