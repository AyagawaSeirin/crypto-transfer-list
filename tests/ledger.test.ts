import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseWallets, validAddress } from '../src/lib/wallet.ts'
import { sampleWallets } from './fixtures.ts'
import { classify, csv, decimal, matches, minimum, spreadsheetRow, summarize, USDT } from '../src/lib/ledger.ts'
import { bounds, midnight, recent, type Period } from '../src/lib/time.ts'
import { createTransferLoader } from '../src/lib/transfers.ts'

const [a, b, c] = sampleWallets.map(w => w.address)
const period: Period = ['2025-02-28', '2025-03-02']
const token = { address: USDT, symbol: 'USDT', decimals: 6 }
const row = { from: a, to: b, token, amount: 1_000_000n, time: midnight(period[0]), hash: 'a'.repeat(64), id: '1' }

test('import a Markdown table with a real first row, padding, alignment and duplicate bare addresses', () => {
  const input = [
    '| account@email.example&#x20;&#x20;   | ' + a + ' |',
    '| :---------------- | ---------------: |',
    '| 收款 01      | ' + b + ' |',
    c, a, '', '---',
  ]
  const parsed = parseWallets(input.join('\r\n'))
  assert.deepEqual(parsed.wallets, [
    { name: 'account@email.example', address: a }, { name: '收款 01', address: b }, { name: '', address: c },
  ])
  assert.equal(parsed.duplicates, 1)
  assert.deepEqual(parsed.invalid, [7])
})

test('recognize tab/space columns and reject bad checksums', () => {
  assert.ok(!validAddress(a.slice(0, -1) + (a.endsWith('1') ? '2' : '1')))
  const parsed = parseWallets(['名称\t地址', 'test name\t' + a, '名称   ' + b, c].join('\n'))
  assert.equal(parsed.wallets.length, 3)
  assert.equal(parsed.wallets[0].name, 'test name')
  assert.deepEqual(parsed.invalid, [])
})

test('exact token units and thresholds without floating-point rounding', () => {
  assert.equal(decimal(123456789012345678901234567890n, 6), '123,456,789,012,345,678,901,234.56789')
  assert.equal(decimal(-1n, 18), '-0.000000000000000001')
  assert.equal(decimal(50n, 0), '50.00')
  assert.equal(minimum('0.99', 0), 1n)
  assert.equal(minimum('1.0000001', 6), 1000001n)
  assert.equal(classify([row], new Set([a]), '1.0').length, 1)
  assert.equal(classify([row], new Set([a]), '1.001').length, 0)
})

test('direction depends on wallet scope and net flow excludes internal and unrelated tokens', () => {
  const rows = classify([row, { ...row, from: c, amount: 333333n }, { ...row, to: c },
    { ...row, to: c, token: { ...token, address: c } }], new Set([a, b]), '0')
  assert.deepEqual(rows.map(r => r.direction), ['internal', 'in', 'out', 'out'])
  const sums = summarize(rows, token, period)
  assert.equal(sums.net, -666667n)
  assert.equal(sums.buckets.length, 3)
  assert.equal(sums.buckets[0].in, 333333n)
  assert.equal(classify([row], new Set([a]), '0')[0].direction, 'out')
  assert.equal(classify([row], new Set([b]), '0')[0].direction, 'in')
  assert.ok(matches(rows[0], 'TEST', new Map([[a, 'test']])))
})

test('dates include both local calendar boundaries and stop at query time', () => {
  assert.deepEqual(recent(3, new Date('2025-03-02T13:00:00')), period)
  const now = midnight(period[1]) + 1000
  assert.equal(bounds(period, now).max, now)
  assert.deepEqual(bounds(period), { min: midnight('2025-02-28'), max: midnight('2025-03-03') - 1 })
})

test('CSV escapes quotes, formulas and preserves precise decimal strings', () => {
  const data = csv([{ ...row, amount: 1n, direction: 'out' }], [{ address: a, name: '=test("123")' }])
  assert.ok(data.includes("'=test("))
  assert.ok(data.includes('""123""'))
  assert.ok(data.includes('"0.000001"'))
})

test('TronGrid keeps filters across pages, ignores approvals and counts identical logs per transaction', async t => {
  const event = { transaction_id: row.hash, from: a, to: b, token_info: token, value: '1000000', block_timestamp: row.time, type: 'Transfer' }
  const seen: URL[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    seen.push(new URL(url))
    const first = url.pathname.includes(a) && !url.searchParams.has('fingerprint')
    return Response.json({
      data: first ? [event, { ...event, type: 'Approval' }, { ...event, block_timestamp: row.time - 1 }] :
        url.pathname.includes(a) ? [event] : [event, event],
      meta: first ? { fingerprint: 'second' } : {}, success: true,
    })
  })
  const result = await createTransferLoader()(sampleWallets.slice(0, 2), period, new AbortController().signal, () => {})
  assert.equal(seen.length, 3)
  assert.deepEqual(result.failed, [])
  assert.equal(result.records.length, 2)
  seen.sort((x, y) => Number(y.pathname.includes(a)) - Number(x.pathname.includes(a)))
  assert.equal(seen[1].searchParams.get('fingerprint'), 'second')
  seen[1].searchParams.delete('fingerprint')
  assert.equal(seen[0].href, seen[1].href)
  assert.equal(seen[0].searchParams.get('only_confirmed'), 'true')
  assert.equal(seen[0].searchParams.get('min_timestamp'), String(row.time))
  assert.equal(seen[2].searchParams.get('fingerprint'), null)
})

test('failed requests and cancellation are distinguishable from empty histories', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 400 }))
  const controller = new AbortController()
  const result = await createTransferLoader()(sampleWallets.slice(0, 1), period, controller.signal, () => {})
  assert.equal(result.failed[0].wallet.address, a)
  controller.abort()
  await assert.rejects(createTransferLoader()(sampleWallets, period, controller.signal, () => {}), { name: 'AbortError' })
})

test('stream each page, reuse completed ranges, and prune removed wallets', async t => {
  const scan = createTransferLoader()
  const signal = new AbortController().signal
  const calls: URL[] = []
  const streamed: number[] = []
  const wallets = sampleWallets.slice(0, 1)
  const rowEvent = { transaction_id: row.hash, from: a, to: b, token_info: token, value: '20', block_timestamp: row.time, type: 'Transfer' }
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    calls.push(new URL(url))
    const first = !url.searchParams.has('fingerprint')
    return Response.json({ success: true, data: [first ? rowEvent : { ...rowEvent, value: '30' }],
      meta: first ? { fingerprint: 'second' } : {} })
  })
  const options = { apiKey: 'unit-test-key' }
  const result = await scan(wallets, period, signal, (_, rows) => { if (rows) streamed.push(rows.length) }, options)
  assert.deepEqual(streamed, [1, 2])
  assert.equal(result.records.length, 2)
  const subset = await scan(wallets, [period[0], period[0]], signal, () => {}, options)
  assert.equal(subset.reused, 1)
  assert.equal(subset.records.length, 2)
  assert.equal(calls.length, 2)
  await scan([], period, signal, () => {}, options)
  await scan(wallets, period, signal, () => {}, options)
  assert.equal(calls.length, 4)
})

test('refresh only rescans the unconfirmed tail and replaces its records without duplicates', async t => {
  const scan = createTransferLoader()
  const urls: URL[] = []
  const now = Date.now()
  const event = { transaction_id: row.hash, from: a, to: b, token_info: token, value: '11', block_timestamp: now - 10000, type: 'Transfer' }
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    urls.push(new URL(url))
    const data = urls.length === 1 ? [event, { ...event, value: '23', block_timestamp: now - 3600000 }] : [event, { ...event, value: '25' }]
    return Response.json({ success: true, data, meta: {} })
  })
  const wallets = sampleWallets.slice(0, 1)
  const signal = new AbortController().signal
  const first = await scan(wallets, recent(7), signal, () => {}, { apiKey: 'unit-test-key' })
  const refresh = await scan(wallets, recent(7), signal, () => {}, { apiKey: 'unit-test-key', refresh: true })
  assert.equal(Number(urls[1].searchParams.get('min_timestamp')), first.until - 300000)
  assert.deepEqual(refresh.records.map(r => r.amount).sort(), [11n, 23n, 25n])
})

test('cancelling a batch keeps completed wallets reusable and never caches incomplete scans', async t => {
  const scan = createTransferLoader()
  const controller = new AbortController()
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    calls.push(url.pathname)
    return Response.json({ data: [], success: true })
  })
  const options = { apiKey: 'unit-test-key' }
  await assert.rejects(scan(sampleWallets, period, controller.signal, status => {
    if (status.completed === 1) controller.abort()
  }, options), { name: 'AbortError' })
  const next = await scan(sampleWallets, period, new AbortController().signal, () => {}, options)
  assert.equal(next.reused, 1)
  assert.equal(calls.length, 3)
})

test('spreadsheet copy preserves existing columns and includes the network and sanitizes formula-like wallet names', () => {
  const values = spreadsheetRow({ ...row, direction: 'out' }, new Map([[a, '=name\t123\n']])).split('\t')
  assert.equal(values.length, 11)
  assert.equal(values[10], 'TRC20')
  assert.equal(values[2], "'=name 123 ")
  assert.equal(values[7], '1')
})

test('rate limit responses pause requests and retry without silently losing the wallet', async t => {
  const scan = createTransferLoader()
  const calls: number[] = []
  const waiting: boolean[] = []
  t.mock.method(globalThis, 'fetch', async () => {
    calls.push(Date.now())
    if (calls.length === 1) return new Response('', { status: 429, headers: { 'Retry-After': '1' } })
    return Response.json({ data: [], success: true })
  })
  const result = await scan(sampleWallets.slice(0, 2), period, new AbortController().signal, status => waiting.push(status.waiting), { apiKey: 'unit-test-key' })
  assert.deepEqual(result.failed, [])
  assert.equal(calls.length, 3)
  assert.ok(calls[1] - calls[0] >= 1000)
  assert.ok(waiting.includes(true) && !waiting.at(-1))
})
