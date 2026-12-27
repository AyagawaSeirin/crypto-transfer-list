import type { Transfer } from './ledger.ts'
import { bounds, midnight, type Period } from './time.ts'
import { chains, chainOf, type Chain, type Wallet } from './wallet.ts'
import { createClient, type Budget, type Range } from './request.ts'
import { tronFeed } from './trongrid.ts'
import { ethereumFeed } from './routescan.ts'

export interface Progress {
  completed: number
  pages: number
  failed: { wallet: Wallet; message: string }[]
  count: number
  reused: number
  waiting: boolean
}

interface Snapshot extends Range { records: Transfer[] }
interface QueryOptions {
  apiKey?: string
  refresh?: boolean
}
const timeOrder = (a: Transfer, b: Transfer) => b.time - a.time || a.id.localeCompare(b.id)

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
  const budgets: Record<Chain, Budget> = {
    TRC20: { nextSlot: 0, resumeAt: 0 },
    ERC20: { nextSlot: 0, resumeAt: 0 },
  }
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
    let published = 0
    const paused = new Set<Chain>()
    function notify() {
      signal.throwIfAborted()
      status.count = all.size
      const changed = published !== all.size
      published = all.size
      progress({ ...status }, changed ? [...all.values()].sort(timeOrder) : undefined)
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

    async function run(chain: Chain) {
      const jobs = queue.filter(job => chainOf(job.wallet.address) === chain)
      if (!jobs.length) return
      const tron = chain === 'TRC20'
      const client = createClient(chain, budgets[chain], signal, waiting => {
        if (paused.has(chain) === waiting) return
        if (waiting) paused.add(chain)
        else paused.delete(chain)
        status.waiting = paused.size > 0
        notify()
      }, tron ? apiKey : '')
      const pages = tron ? tronFeed(client.request) : ethereumFeed(client.request)
      let index = 0
      async function worker() {
        while (index < jobs.length) {
          signal.throwIfAborted()
          const blocked = client.blocked()
          if (blocked) {
            const skipped = jobs.slice(index).map(item => ({ wallet: item.wallet, message: blocked }))
            index = jobs.length
            status.failed = status.failed.concat(skipped)
            status.completed += skipped.length
            notify()
            return
          }
          const { wallet, pending, records } = jobs[index++]
          try {
            for await (const additions of pages(wallet.address, pending)) {
              signal.throwIfAborted()
              records.push(...additions)
              for (const r of additions) all.set(r.id, r)
              status.pages++
              notify()
            }
            signal.throwIfAborted()
            cache.set(wallet.address, { ...range, records })
          } catch (error) {
            signal.throwIfAborted()
            status.failed = [...status.failed, { wallet, message: error instanceof Error ? error.message : '查询失败' }]
          }
          status.completed++
          notify()
        }
      }
      const concurrency = tron && apiKey ? 4 : 3
      await Promise.all(Array.from({ length: Math.min(jobs.length, concurrency) }, worker))
    }
    await Promise.all(chains.map(run))
    return { records: [...all.values()].sort(timeOrder), failed: status.failed, reused: status.reused, until: range.max }
  }
}
