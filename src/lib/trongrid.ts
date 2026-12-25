import type { Transfer } from './ledger.ts'
import { bounds, type Period } from './time.ts'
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

async function fetchPage(url: URL, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined
    try {
      response = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        credentials: 'omit', referrerPolicy: 'no-referrer',
      })
    } catch {
      signal.throwIfAborted()
    }
    if (response?.ok) {
      const body = await response.json()
      if (!body.success || !Array.isArray(body.data)) throw new Error('TronGrid 返回的数据不完整')
      return { data: body.data as Event[], cursor: body.meta?.fingerprint as string | undefined }
    }
    const code = response?.status
    const limited = code === 429 || code === 403
    if (attempt >= 2 || (code && code < 500 && !limited)) {
      if (limited) throw new Error('TronGrid 请求受限，请稍后刷新')
      throw new Error(code ? 'TronGrid 请求失败（' + code + '）' : '无法连接 TronGrid，请检查网络后刷新')
    }
    const delay = Number(response?.headers.get('Retry-After'))
    await pause(delay > 0 ? delay * 1000 : (limited ? 5000 : 1000) * 2 ** attempt, signal)
  }
}

export async function loadTransfers(
  wallets: Wallet[], period: Period, signal: AbortSignal,
  progress: (progress: Progress) => void,
) {
  const { min, max } = bounds(period)
  const transfers = new Map<string, Transfer>()
  const status: Progress = { completed: 0, pages: 0, count: 0, failed: [] }
  let firstRequest = true
  for (const wallet of wallets) {
    const url = new URL('https://api.trongrid.io/v1/accounts/' + wallet.address + '/transactions/trc20')
    url.search = new URLSearchParams({
      only_confirmed: 'true', limit: '200', order_by: 'block_timestamp,desc',
      min_timestamp: String(min), max_timestamp: String(max),
    }).toString()
    const cursors = new Set<string>()
    const occurrences = new Map<string, number>()
    try {
      for (;;) {
        signal.throwIfAborted()
        if (!firstRequest) await pause(1100, signal)
        firstRequest = false
        const { data, cursor } = await fetchPage(url, signal)
        signal.throwIfAborted()
        for (const event of data) {
          const { transaction_id: hash, from, to, value, token_info: info, block_timestamp: time } = event
          if (event.type !== 'Transfer' || time < min || time > max || !info?.address ||
              (from !== wallet.address && to !== wallet.address) || !/^[a-f\d]{64}$/i.test(hash) ||
              !Number.isSafeInteger(time) || !from || !to || !/^\d+$/.test(value) ||
              info.type?.toLowerCase() === 'trc721' || !Number.isInteger(info.decimals) ||
              info.decimals < 0 || info.decimals > 255) continue

          // The account feed lacks a log index. Match equal events by occurrence across wallets,
          // while keeping repeated transfers in a single transaction.
          const key = [hash, info.address, from, to, value].join(':')
          const index = occurrences.get(key) ?? 0
          occurrences.set(key, index + 1)
          const id = key + ':' + index
          if (!transfers.has(id)) transfers.set(id, {
            id, hash, time, from, to, amount: BigInt(value),
            token: { address: info.address, symbol: info.symbol || '未知代币', decimals: info.decimals },
          })
        }
        status.pages++
        status.count = transfers.size
        progress({ ...status })
        if (!cursor || data.length === 0) break
        if (cursors.has(cursor)) throw new Error('TronGrid 重复返回同一页，请缩短查询时间范围')
        cursors.add(cursor)
        url.searchParams.set('fingerprint', cursor)
      }
    } catch (error) {
      signal.throwIfAborted()
      status.failed = [...status.failed, { wallet, message: error instanceof Error ? error.message : '查询失败' }]
    }
    status.completed++
    progress({ ...status })
  }
  return { records: [...transfers.values()].sort((a, b) => b.time - a.time), failed: status.failed }
}
