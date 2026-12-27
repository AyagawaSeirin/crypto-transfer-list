import { expect, test, type Page } from '@playwright/test'
import { sampleWallets } from './fixtures'
import { ETH_USDT, USDC, USDT } from '../src/lib/ledger'

async function importRecords(page: Page) {
  const [a, b] = sampleWallets.map(w => w.address)
  await page.route('https://api.trongrid.io/**', async route => {
    const time = Number(new URL(route.request().url()).searchParams.get('max_timestamp'))
    const data = [1250000000, 680000000, 3200000000, 120000].map((value, i) => ({
      type: 'Transfer', transaction_id: String(i).repeat(64), block_timestamp: time - i * 1000,
      from: i === 1 ? a : b, to: i === 1 ? b : a, value: String(value),
      token_info: { address: i < 2 ? USDT : USDC, decimals: 6, symbol: i < 2 ? 'USDT' : 'USDC' },
    }))
    await route.fulfill({ json: { data, success: true, meta: {} } })
  })
  await page.goto('/')
  await page.locator('.import').click()
  await page.locator('#wallet-input').fill('主钱包 ' + a)
  await page.getByText('开始查询').click()
  await expect(page.locator('.records .count')).toHaveText('4 笔')
  await expect(page.locator('.wallet-dialog')).not.toBeVisible()
}

test('start with empty table and no remote wallet requests', async ({ page }) => {
  const requests: string[] = []
  page.on('request', r => { if (r.url().includes('api.trongrid.io')) requests.push(r.url()) })
  await page.goto('/')
  await expect(page.locator('.records .count')).toHaveText('0 笔')
  await expect(page.locator('.transactions tbody tr')).toHaveCount(0)
  await expect(page.locator('.overview')).toHaveCount(0)
  await expect(page.locator('.download')).toBeDisabled()
  await expect(page.getByText(/示例数据/)).toHaveCount(0)
  expect(requests).toEqual([])
})

test('filters, threshold, chart, detail, sort and CSV follow the selected scope', async ({ page }) => {
  await importRecords(page)
  const count = page.locator('.records .count')
  const firstTime = page.locator('.timestamp').first()
  await expect(count).toHaveText('4 笔')
  const newest = await firstTime.innerText()
  await page.locator('.sort').click()
  expect((await firstTime.innerText()) < newest).toBeTruthy()
  await page.locator('.dust label').click()
  await expect(count).toHaveText('3 笔')
  await page.getByLabel('设置小额阈值').click()
  await page.getByRole('textbox', { name: '最小转账数量' }).fill('2000')
  await page.getByText('应用', { exact: true }).click()
  await page.locator('.filter-select').nth(1).click()
  await page.getByRole('option', { name: /USDC/ }).click()
  await expect(count).toHaveText('1 笔')
  await expect(page.locator('.net-number')).toHaveText('+3,200.00')
  await page.getByRole('button', { name: '转出', exact: true }).click()
  await expect(count).toHaveText('0 笔')
  await page.getByText('清空筛选').click()
  await page.locator('.search input').fill('主钱包')
  await expect(count).toHaveText('4 笔')
  await page.locator('.transactions tbody .timestamp').first().click()
  await expect(page.locator('.details')).toContainText('代币合约')
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await page.getByText('导出 CSV').click()
  expect((await download).suggestedFilename()).toMatch(/^TronFlow-\d/)
})

test('import, query, avoid publishing wallet names, remember locally, remove and return to empty table', async ({ page }) => {
  const [one, two, outside] = sampleWallets.map(w => w.address)
  const urls: string[] = []
  await page.route('https://api.trongrid.io/**', async route => {
    const url = new URL(route.request().url())
    urls.push(url.href)
    const time = Number(url.searchParams.get('max_timestamp'))
    const event = { transaction_id: 'a'.repeat(64), token_info: { address: USDT, symbol: 'USDT', decimals: 6 },
      type: 'Transfer', from: one, to: two, value: '11000000', block_timestamp: time }
    await route.fulfill({ json: { success: true, data: url.pathname.includes(one)
      ? [event, { ...event, from: outside, to: one, value: '1230000' }] : [event], meta: {} } })
  })
  await page.goto('/')
  await page.locator('.import').click()
  await page.locator('#wallet-input').fill('wrong address')
  await expect(page.getByText('开始查询')).toBeDisabled()
  await page.locator('#wallet-input').fill('| private-name&#x20; | ' + one + ' |\n| --- | --- |\n' + two)
  await page.locator('.wallet-dialog .el-date-editor').click()
  await page.getByRole('button', { name: '近 30 天' }).click()
  await page.locator('.el-checkbox').click()
  await page.getByText('开始查询').click()
  await expect(page.locator('.records .count')).toHaveText('2 笔')
  await expect(page.locator('.notice')).toBeVisible()
  await expect(page.locator('.notice')).not.toBeVisible()
  await expect(page.locator('.net-number')).toHaveText('+1.23')
  expect(urls.length).toBe(2)
  expect(urls.join('')).not.toContain('private-name')
  const params = new URL(urls[0]).searchParams
  expect(Number(params.get('max_timestamp')) - Number(params.get('min_timestamp'))).toBeGreaterThan(28 * 86400000)
  await expect(page.locator('.hash a').first()).toHaveAttribute('href', /tronscan.org/)
  await page.locator('.filter-select').first().click()
  await page.getByRole('option', { name: /private-name/ }).click()
  await expect(page.locator('.net-number')).toHaveText('-9.77')
  await page.reload()
  await expect(page.locator('.records .count')).toHaveText('2 笔')
  await page.getByRole('button', { name: '钱包管理' }).click()
  await expect(page.locator('.wallet-row')).toHaveCount(2)
  await page.getByText('全部移除').click()
  await page.getByText('确认移除').click()
  await expect(page.locator('.first-import')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('tronflow.wallets.v1'))).toBeNull()
})

test('mobile sizes and dark theme keep controls accessible', async ({ page }) => {
  await importRecords(page)
  for (const width of [320, 375, 430, 768, 1024, 1120]) {
    await page.setViewportSize({ width, height: 850 })
    await expect(page.locator('.import')).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.setViewportSize({ width: 375, height: 850 })
  await expect(page.locator('.chart')).not.toBeVisible()
  await page.getByText('查看转账趋势').click()
  await expect(page.locator('.chart')).toBeVisible()
  await page.getByRole('button', { name: '深色模式' }).click()
  await expect(page.locator('html')).toHaveClass('dark')
  await page.locator('.import').click()
  await expect(page.locator('.wallet-dialog input[type=date]')).toHaveCount(2)
  await page.locator('#wallet-input').fill(sampleWallets[1].address)
  await expect(page.getByText('开始查询')).toBeEnabled()
})

test('floating window syncs filters, shows details, copies and closes', async ({ page, context }) => {
  await importRecords(page)
  const popup = context.waitForEvent('page')
  await page.locator('.pin').click()
  const panel = await popup
  await panel.setViewportSize({ width: 355, height: 575 })
  await expect(panel.locator('.entry')).toHaveCount(4)
  await expect.poll(() => panel.evaluate(() => document.documentElement.scrollWidth)).toBe(355)
  await panel.locator('input[type=search]').fill('1250')
  await expect(page.locator('.records .count')).toHaveText('1 笔')
  await panel.locator('.entry-info').first().click()
  await expect(panel.locator('.more')).toContainText('合约')
  await panel.bringToFront()
  await expect(panel.locator('.copy-name')).toHaveCount(1)
  await panel.getByRole('button', { name: '复制接收方名称' }).click()
  await expect(panel.getByRole('status')).toHaveText('已复制接收方名称')
  await panel.locator('.amount').first().click()
  await expect(panel.getByRole('status')).toHaveText('已复制数量')
  await panel.locator('.paste').click()
  await expect(panel.getByRole('status')).toHaveText('已复制整行')
  await panel.getByText('筛选', { exact: true }).click()
  await panel.getByText('清空筛选').click()
  await expect(page.locator('.records .count')).toHaveText('4 笔')
  await panel.getByLabel('选择方向').selectOption('out')
  await expect(page.locator('.records .count')).toHaveText('1 笔')
  await panel.close()
  await expect(page.locator('.pin')).toContainText('置顶窗口')
})

test('blocked picture-in-picture falls back to a labelled ordinary popup', async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'documentPictureInPicture', { value: undefined }))
  await importRecords(page)
  const popup = context.waitForEvent('page')
  await page.locator('.pin').click()
  const panel = await popup
  await expect(panel.locator('.warning')).toContainText('普通小窗')
  await page.locator('.pin').click()
  await expect.poll(() => panel.isClosed()).toBe(true)
})

test('optional acceleration uses a request header and no persisted key', async ({ page }) => {
  const key = 'mock-test-credential'
  await page.goto('/')
  await page.locator('.speed-btn').click()
  await page.locator('#query-key').fill(key)
  await page.getByText('启用加速').click()
  await page.route('https://api.trongrid.io/**', async route => {
    expect(route.request().headers()['tron-pro-api-key']).toBe(key)
    expect(route.request().url()).not.toContain(key)
    await route.fulfill({ json: { success: true, data: [] } })
  })
  await page.locator('.import').click()
  await page.locator('#wallet-input').fill(sampleWallets[0].address)
  await page.getByText('开始查询').click()
  await expect(page.getByText('该时段暂无转账记录')).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(key)
  await page.reload()
  await expect(page.locator('.speed-btn')).toHaveText('查询加速')
})

test('names and raw addresses have independent clipboard actions in list, detail and wallet manager', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value: string) => { document.body.dataset.lastCopy = value } },
    })
  })
  await importRecords(page)
  const copied = async (expected: string) => expect(page.locator('body')).toHaveAttribute('data-last-copy', expected)
  const nameButton = 'button[aria-label="复制钱包名称"]'
  const addressButton = 'button[aria-label="复制钱包地址"]'
  const rows = page.locator('.transactions tbody tr')
  await rows.first().locator(nameButton).click()
  await copied('主钱包')
  await rows.first().locator('.to ' + addressButton).click()
  await copied(sampleWallets[0].address)
  await expect(page.locator('.details')).not.toBeVisible()
  for (const i of [0, 1]) {
    await rows.nth(i).locator('.timestamp').click()
    const detail = page.locator('.details')
    await expect(detail.locator(nameButton)).toHaveCount(1)
    await detail.locator(nameButton).click()
    await copied('主钱包')
    await detail.locator(addressButton).nth(1 - i).click()
    await copied(sampleWallets[0].address)
    await page.keyboard.press('Escape')
    await expect(detail).not.toBeVisible()
  }
  await page.getByRole('button', { name: '钱包管理' }).click()
  await page.locator('.wallet-row ' + nameButton).click()
  await copied('主钱包')
  await page.locator('.wallet-row ' + addressButton).click()
  await copied(sampleWallets[0].address)
})

test('mixed import, chain filter, same-symbol totals, explorer links, PiP sync and remembered wallets', async ({ page, context }) => {
  const [tron, peer] = sampleWallets.map(w => w.address)
  const eth = '0x' + 'aB'.repeat(20)
  const ethHash = '0x' + 'f'.repeat(64)
  const time = Math.floor(Date.now() / 1000) - 60
  const requests: string[] = []
  await page.route('https://api.trongrid.io/**', async route => {
    requests.push(route.request().url())
    await route.fulfill({ json: { success: true, data: [{
      type: 'Transfer', transaction_id: '1'.repeat(64), from: tron, to: peer, value: '8750000',
      block_timestamp: (time - 60) * 1000, token_info: { symbol: 'USDT', decimals: 6, address: USDT },
    }] } })
  })
  await page.route('https://api.routescan.io/**', async route => {
    requests.push(route.request().url())
    const params = new URL(route.request().url()).searchParams
    const result = params.get('module') === 'block' ? '1234' : [{
      blockNumber: '1234', timeStamp: String(time), hash: ethHash, from: '0x' + '9'.repeat(40),
      to: eth, value: '12250000', contractAddress: ETH_USDT, tokenDecimal: '6', tokenSymbol: 'USDT',
    }]
    await route.fulfill({ json: { status: '1', result } })
  })
  await page.goto('/')
  await page.locator('.import').click()
  await page.locator('#wallet-input').fill('收款一 | ' + tron + '\n收款二\t' + eth + '\n' + eth.toLowerCase())
  await expect(page.locator('.import-info')).toContainText('TRC20 1 个 · ERC20 1 个')
  await page.locator('.el-checkbox').click()
  await page.getByText('开始查询').click()
  await expect(page.locator('.records .count')).toHaveText('2 笔')
  await expect(page.locator('.coin-name small')).toHaveText(['ERC20', 'TRC20'])
  await expect(page.locator('.net-number')).toHaveText('-8.75')
  await page.locator('.chain-select').click()
  await page.getByRole('option', { name: 'ERC20', exact: true }).click()
  await expect(page.locator('.records .count')).toHaveText('1 笔')
  await expect(page.locator('.net-number')).toHaveText('+12.25')
  await expect(page.locator('.hash-link')).toHaveAttribute('href', 'https://etherscan.io/tx/' + ethHash)
  await page.locator('.timestamp').click()
  await expect(page.locator('.details')).toContainText('Ethereum · ERC20')
  await expect(page.getByRole('button', { name: '复制钱包名称', exact: true }).last()).toBeVisible()
  await page.keyboard.press('Escape')
  const popup = context.waitForEvent('page')
  await page.locator('.pin').click()
  const panel = await popup
  await panel.setViewportSize({ width: 375, height: 550 })
  await panel.getByText('筛选', { exact: true }).click()
  await expect(panel.getByLabel('选择链')).toHaveValue('ERC20')
  await expect(panel.locator('.amount small')).toContainText('USDT · ERC20')
  await panel.getByLabel('选择链').selectOption('TRC20')
  await expect(page.locator('.hash-link')).toHaveAttribute('href', /tronscan.org/)
  await expect(page.locator('.net-number')).toHaveText('-8.75')
  await panel.getByLabel('选择链').selectOption('')
  await expect(page.locator('.records .count')).toHaveText('2 笔')
  expect(requests).toHaveLength(4)
  await panel.close()
  await page.reload()
  await expect(page.locator('.records .count')).toHaveText('2 笔')
  await page.getByRole('button', { name: '钱包管理' }).click()
  await expect(page.locator('.wallet-row .network')).toHaveText(['TRC20', 'ERC20'])
})
