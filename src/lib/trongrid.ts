import type { Transfer } from './ledger.ts'
import { bounds, midnight, type Period } from './time.ts'
import type { Wallet } from './wallet.ts'

interface Event {
  type: string
  transaction_id: string
  block_timestamp: number
  from: string
  to: string
  value: string
  token_info: { address: string; symbol?: string; decimals: number; type?: string }
}

export interface Progress {
  completed: number
  pages: number
  failed: { wallet: Wallet; message: string }[]
  count: number
  reused: number
  waiting: boolean
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

type Range = { min: number; max: number }
interface Snapshot extends Range { records: Transfer[] }
interface QueryOptions {
  apiKey?: string
  refresh?: boolean
}
const timeOrder = (a: Transfer, b: Transfer) => b.time - a.time || a.id.localeCompare(b.id)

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

// Each successful wallet scan covers one contiguous interval. Re-read recent minutes
// on refresh to include transfers that were awaiting confirmation or indexing.
function plan(cached: Snapshot | undefined, range: Range, refresh: boolean) {
  const { min, max } = range
  if (cached && cached.min <= min && cached.max >= min) {
    if (!refresh && cached.max >= max) return { existing: cached, pending: undefined }
    if (max >= cached.max && cached.max - min > 300000 && max > Date.now() - 300000) {
      const cutoff = cached.max - 300000
      return { existing: { ...cached, max: cutoff - 1 }, pending: { min: cutoff, max } }
    }
  }
  if (!refresh && cached && min < cached.min && max >= cached.min && max <= cached.max) {
    return { existing: cached, pending: { min, max: cached.min - 1 } }
  }
  return { existing: undefined, pending: range }
}

export function createTransferLoader() {
  const cache = new Map<string, Snapshot>()
  // Space request starts, not completions. Also share the cooldown across cancelled scans.
  let nextSlot = 0
  let resumeAt = 0
  return async function loadTransfers(
    wallets: Wallet[], period: Period, signal: AbortSignal,
    progress: (progress: Progress, records?: Transfer[]) => void,
    { apiKey = '', refresh = false }: QueryOptions = {},
  ) {
    signal.throwIfAborted()
    const selected = new Set(wallets.map(w => w.address))
    for (const key of cache.keys()) if (!selected.has(key)) cache.delete(key)
    const range = bounds(period)
    // Treat an unchanged "through today" query as the same snapshot for one minute.
    // An explicit refresh always asks the provider for the latest data.
    if (!refresh && range.max > Date.now() - 60_000) {
      let end = 0
      for (const entry of cache.values()) end = Math.max(end, entry.max)
      if (end >= midnight(period[1]) && end <= range.max && range.max - end < 60_000) range.max = end
    }
    const all = new Map<string, Transfer>()
    const status: Progress = { completed: 0, pages: 0, count: 0, reused: 0, waiting: false, failed: [] }
    let interval = apiKey ? 250 : 1030
    let published = 0
    let blocked = ''
    function notify() {
      signal.throwIfAborted()
      status.count = all.size
      const changed = published !== all.size
      published = all.size
      progress({ ...status }, changed ? [...all.values()].sort(timeOrder) : undefined)
    }
    async function reserve() {
      while (true) {
        signal.throwIfAborted()
        if (blocked) throw new Error(blocked)
        const now = Date.now()
        const delay = Math.max(nextSlot, resumeAt) - now
        if (delay <= 0) {
          nextSlot = now + interval
          if (status.waiting) { status.waiting = false; notify() }
          return
        }
        await pause(delay, signal)
      }
    }
    async function fetchPage(url: URL) {
      for (let attempt = 0; ; attempt++) {
        await reserve()
        signal.throwIfAborted()
        let response: Response | undefined
        try {
          response = await fetch(url, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
            credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
            headers: apiKey ? { 'TRON-PRO-API-KEY': apiKey } : {},
          })
        } catch { signal.throwIfAborted() }
        if (response?.ok) {
          const body = await response.json()
          if (!body.success || !Array.isArray(body.data)) throw new Error('TronGrid 返回的数据不完整')
          return { data: body.data as Event[], cursor: body.meta?.fingerprint as string | undefined }
        }
        const code = response?.status
        if (apiKey && (code === 401 || code === 403)) {
          blocked = 'TronGrid 拒绝了请求，请检查 API Key 和额度，或关闭加速后重试'
          throw new Error(blocked)
        }
        const limited = code === 429 || code === 403
        if (limited) {
          const seconds = Number(response?.headers.get('Retry-After'))
          const delay = seconds > 0 ? seconds * 1000 : 5200 * 2 ** attempt
          if (attempt >= 2) {
            blocked = 'TronGrid 持续限流，请稍后重试'
            throw new Error(blocked)
          }
          resumeAt = Math.max(resumeAt, Date.now() + delay)
          interval = Math.min(1600, Math.ceil(interval * 1.4))
          status.waiting = true
          notify()
        }
        if (attempt >= 2 || (code && code < 500 && !limited)) {
          throw new Error(code ? 'TronGrid 请求失败（' + code + '）' : '无法连接 TronGrid，请检查网络后刷新')
        }
        if (!limited) await pause(800 * 2 ** attempt, signal)
      }
    }

    const queue: { wallet: Wallet; pending: Range; records: Transfer[] }[] = []
    for (const wallet of wallets) {
      const { existing, pending } = plan(cache.get(wallet.address), range, refresh)
      const records = existing?.records.filter(r => r.time >= range.min && r.time <= Math.min(range.max, existing.max)) ?? []
      for (const r of records) all.set(r.id, r)
      if (pending) {
        if (refresh) cache.delete(wallet.address)
        queue.push({ wallet, pending, records })
      } else { status.reused++; status.completed++ }
    }
    if (all.size || status.reused) notify()

    let index = 0
    async function worker() {
      while (index < queue.length) {
        signal.throwIfAborted()
        if (blocked) {
          const skipped = queue.slice(index).map(item => ({ wallet: item.wallet, message: blocked }))
          index = queue.length
          status.failed = status.failed.concat(skipped)
          status.completed += skipped.length
          notify()
          return
        }
        const { wallet, pending, records } = queue[index++]
        const url = new URL('https://api.trongrid.io/v1/accounts/' + wallet.address + '/transactions/trc20')
        url.search = new URLSearchParams({
          only_confirmed: 'true', limit: '200', order_by: 'block_timestamp,desc',
          min_timestamp: String(pending.min), max_timestamp: String(pending.max),
        }).toString()
        const cursors = new Set<string>()
        const occurrences = new Map<string, number>()
        try {
          for (;;) {
            const { data, cursor } = await fetchPage(url)
            signal.throwIfAborted()
            const additions = parseEvents(data, wallet.address, pending, occurrences)
            records.push(...additions)
            for (const r of additions) all.set(r.id, r)
            status.pages++
            if (!cursor || data.length === 0) break
            if (cursors.has(cursor)) throw new Error('TronGrid 重复返回同一页，请缩短查询时间范围')
            cursors.add(cursor)
            url.searchParams.set('fingerprint', cursor)
            notify()
          }
          cache.set(wallet.address, { ...range, records })
        } catch (error) {
          signal.throwIfAborted()
          status.failed = [...status.failed, { wallet, message: error instanceof Error ? error.message : '查询失败' }]
        }
        status.completed++
        notify()
      }
    }
    await Promise.all(Array.from({ length: Math.min(queue.length, apiKey ? 4 : 3) }, worker))
    return { records: [...all.values()].sort(timeOrder), failed: status.failed, reused: status.reused, until: range.max }
  }
}
