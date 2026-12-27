import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseWallets, restoreWallets, chainOf, validAddress } from '../src/lib/wallet.ts'
import { classify, csv, ETH_USDT, explorer, spreadsheetRow, USDT } from '../src/lib/ledger.ts'
import { createTransferLoader } from '../src/lib/transfers.ts'
import { ethereumFeed } from '../src/lib/routescan.ts'
import { midnight, type Period } from '../src/lib/time.ts'
import { sampleWallets } from './fixtures.ts'

const tron = sampleWallets[0].address
const a = '0x' + 'ab'.repeat(20)
const b = '0x' + 'cd'.repeat(20)
const ethHash = '0x' + 'a'.repeat(64)
const period: Period = ['2026-01-13', '2026-01-15']
const min = midnight(period[0])
const ethEvent = {
  blockNumber: '110', timeStamp: String(min / 1000), from: a.toUpperCase(), to: b, contractAddress: ETH_USDT,
  value: '900719925474099312345', tokenDecimal: '6', tokenSymbol: 'USDT', hash: ethHash,
}
const tronResponse = { success: true, data: [{
  block_timestamp: min + 1000, from: sampleWallets[1].address, to: tron, transaction_id: 'a'.repeat(64),
  type: 'Transfer', token_info: { symbol: 'USDT', address: USDT, decimals: 6 }, value: '1',
}] }
function block(url: URL) {
  return url.searchParams.get('timestamp') === String(min / 1000) ? '100' : '120'
}

test('mixed imports normalize Ethereum case, retain TRON case and read legacy saved wallets', () => {
  const data = parseWallets([
    '| 钱包名称 | 地址 |', '| --- | --- |', '| 波场 | ' + tron + ' |',
    '以太坊 A\t' + a.toUpperCase(), a, b, '0x1234', a + '9', '0x' + 'g'.repeat(40),
  ].join('\n'))
  assert.deepEqual(data.wallets, [{ name: '波场', address: tron }, { name: '以太坊 A', address: a }, { name: '', address: b }])
  assert.equal(data.duplicates, 1)
  assert.deepEqual(data.invalid, [7, 8, 9])
  assert.equal(validAddress(tron.toLowerCase()), false)
  assert.deepEqual(data.wallets.map(w => chainOf(w.address)), ['TRC20', 'ERC20', 'ERC20'])
  assert.deepEqual(restoreWallets([sampleWallets[0], { name: 'ETH', address: a.toUpperCase() }, null]),
    [sampleWallets[0], { name: 'ETH', address: a }])
})

test('mix chains, share block lookups, keep API key and addresses separate, sort and deduplicate across ETH wallets', async t => {
  const calls: { url: URL; key: string | null }[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    calls.push({ url: new URL(url), key: new Headers(init.headers).get('TRON-PRO-API-KEY') })
    if (url.hostname === 'api.trongrid.io') return Response.json(tronResponse)
    if (url.searchParams.get('module') === 'block') return Response.json({ status: '1', result: block(url) })
    const before = { ...ethEvent, timeStamp: String(min / 1000 - 1) }
    return Response.json({ status: '1', result: [ethEvent, ethEvent, before] })
  })
  const wallets = parseWallets(['TR wallet ' + tron, 'ETH wallet ' + a, b].join('\n')).wallets
  const scan = createTransferLoader()
  const result = await scan(wallets, period, new AbortController().signal, () => {}, { apiKey: 'test-key' })
  assert.deepEqual(result.failed, [])
  const ethCalls = calls.filter(c => c.url.hostname === 'api.routescan.io')
  assert.equal(ethCalls.length, 4)
  assert.ok(ethCalls.every(c => !c.key && !c.url.href.includes(tron) && c.url.pathname.includes('/evm/1/')))
  assert.equal(calls.filter(c => c.url.hostname === 'api.trongrid.io' && c.key === 'test-key').length, 1)
  assert.ok(calls.every(c => !c.url.href.includes('wallet') && !c.url.href.includes('test-key')))
  const accounts = ethCalls.filter(c => c.url.searchParams.get('action') === 'tokentx')
  assert.ok(accounts.every(c => c.url.searchParams.get('startblock') === '100' && c.url.searchParams.get('endblock') === '120'))
  assert.deepEqual(accounts.map(c => c.url.searchParams.get('address')).sort(), [a, b])
  const rows = classify(result.records, new Set(wallets.map(w => w.address)), '0')
  assert.deepEqual(rows.map(r => r.direction), ['in', 'internal', 'internal'])
  assert.equal(rows[1].amount, 900719925474099312345n)
  assert.equal(explorer(rows[1].hash).url, 'https://etherscan.io/tx/' + ethHash)
  assert.deepEqual(csv(rows, wallets).split('\r\n').map(line => line.split(',').at(-1)), ['"链"', '"TRC20"', '"ERC20"', '"ERC20"'])
  assert.equal(spreadsheetRow(rows[1], new Map()).split('\t').at(-1), 'ERC20')
  assert.equal((await scan(wallets, period, new AbortController().signal, () => {})).reused, 3)
  assert.equal(calls.length, 5)
})

test('ETH pagination replays a split block once, including blocks larger than a page', async () => {
  const entries = [120, ...Array(512).fill(110), 105].map((number, i) => ({ ...ethEvent, blockNumber: String(number), value: String(i) }))
  const feed = ethereumFeed(async <T>(url: URL) => {
    const p = url.searchParams
    if (p.get('module') === 'block') return { status: '1', result: block(url) } as T
    const page = Number(p.get('page'))
    const size = Number(p.get('offset'))
    const data = entries.filter(e => Number(e.blockNumber) >= Number(p.get('startblock')) && Number(e.blockNumber) <= Number(p.get('endblock')))
    return { status: '1', result: data.slice((page - 1) * size, page * size) } as T
  })
  const amounts = []
  for await (const records of feed(a, { min, max: min + 10000 })) amounts.push(...records.map(r => r.amount))
  assert.deepEqual(amounts, entries.map(e => BigInt(e.value)))
})

test('Ethereum API failure returns partial TRON results without caching the failed wallet', async t => {
  let fail = true
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.hostname === 'api.trongrid.io') return Response.json(tronResponse)
    if (fail) return Response.json({ status: '0', message: 'NOTOK', result: 'invalid' })
    return Response.json({ status: '1', result: url.searchParams.get('module') === 'block' ? block(url) : [] })
  })
  const scan = createTransferLoader()
  const wallets = parseWallets(tron + '\n' + a).wallets
  const first = await scan(wallets, period, new AbortController().signal, () => {})
  assert.equal(first.failed[0].wallet.address, a)
  assert.equal(first.records.length, 1)
  fail = false
  const retry = await scan(wallets, period, new AbortController().signal, () => {})
  assert.equal(retry.reused, 1)
  assert.deepEqual(retry.failed, [])
})

test('unknown token precision leaves valid transfers visible and flags the wallet as incomplete', async () => {
  const feed = ethereumFeed(async <T>(url: URL) => {
    if (url.searchParams.get('module') === 'block') return { status: '1', result: block(url) } as T
    return { status: '1', result: [{ ...ethEvent, tokenDecimal: '' }, ethEvent] } as T
  })
  const pages = feed(a, { min, max: min + 10000 })
  const first = await pages.next()
  assert.ok(!first.done && first.value.length === 1)
  await assert.rejects(pages.next(), /1 笔记录/)
})
