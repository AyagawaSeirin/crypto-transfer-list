import type { Transfer } from './ledger.ts'
import type { Range, RequestJson } from './request.ts'

interface Event {
  type: string
  transaction_id: string
  block_timestamp: number
  from: string
  to: string
  value: string
  token_info: { address: string; symbol?: string; decimals: number; type?: string }
}

function parseEvents(events: Event[], address: string, range: Range, occurrences: Map<string, number>) {
  const records: Transfer[] = []
  for (const event of events) {
    const { transaction_id: hash, from, to, value, token_info: info, block_timestamp: time } = event
    if (event.type !== 'Transfer' || time < range.min || time > range.max || !info?.address ||
        (from !== address && to !== address) || !/^[a-f\d]{64}$/i.test(hash) ||
        !Number.isSafeInteger(time) || !from || !to || !/^\d+$/.test(value) ||
        info.type?.toLowerCase() === 'trc721' || !Number.isInteger(info.decimals) ||
        info.decimals < 0 || info.decimals > 255) continue

    // Match the same event across wallets without merging identical logs within a transaction.
    const key = [hash, info.address, from, to, value].join(':')
    const index = occurrences.get(key) ?? 0
    occurrences.set(key, index + 1)
    records.push({
      id: key + ':' + index, hash, time, from, to, amount: BigInt(value),
      token: { address: info.address, symbol: info.symbol || '未知代币', decimals: info.decimals },
    })
  }
  return records
}

interface TronPage {
  success: boolean
  data: Event[]
  meta?: { fingerprint?: string }
}

export function tronFeed(request: RequestJson) {
  return async function* pages(address: string, range: Range) {
    const url = new URL('https://api.trongrid.io/v1/accounts/' + address + '/transactions/trc20')
    url.search = new URLSearchParams({
      only_confirmed: 'true', limit: '200', order_by: 'block_timestamp,desc',
      min_timestamp: String(range.min), max_timestamp: String(range.max),
    }).toString()
    const cursors = new Set<string>()
    const occurrences = new Map<string, number>()
    for (;;) {
      const body = await request<TronPage>(url)
      if (!body.success || !Array.isArray(body.data)) throw new Error('TronGrid 返回的数据不完整')
      yield parseEvents(body.data, address, range, occurrences)
      const cursor = body.meta?.fingerprint
      if (!cursor || !body.data.length) break
      if (cursors.has(cursor)) throw new Error('TronGrid 重复返回同一页，请缩短查询时间范围')
      cursors.add(cursor)
      url.searchParams.set('fingerprint', cursor)
    }
  }
}
