import type { Chain } from './wallet.ts'

export type Range = { min: number; max: number }
export type RequestJson = <T>(url: URL) => Promise<T>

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

export interface Budget {
  nextSlot: number
  resumeAt: number
}

// Keep independent budgets across scans. A cooldown on one network should not
// stall the other network, and a key must never travel to the wrong origin.
export function createClient(
  chain: Chain, budget: Budget, signal: AbortSignal, onWait: (waiting: boolean) => void, apiKey = '',
) {
  const tron = chain === 'TRC20'
  const origin = tron ? 'https://api.trongrid.io' : 'https://api.routescan.io'
  const provider = tron ? 'TronGrid' : 'Routescan'
  const key = tron ? apiKey : ''
  let interval = tron ? (key ? 250 : 1030) : 520
  let blocked = ''

  async function reserve() {
    while (true) {
      signal.throwIfAborted()
      if (blocked) throw new Error(blocked)
      const now = Date.now()
      const delay = Math.max(budget.nextSlot, budget.resumeAt) - now
      if (delay <= 0) {
        budget.nextSlot = now + interval
        onWait(false)
        return
      }
      await pause(delay, signal)
    }
  }

  async function request<T>(url: URL): Promise<T> {
    if (url.origin !== origin) throw new Error('数据源地址不匹配')
    for (let attempt = 0; ; attempt++) {
      await reserve()
      signal.throwIfAborted()
      let response: Response | undefined
      try {
        response = await fetch(url, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
          credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
          headers: key ? { 'TRON-PRO-API-KEY': key } : {},
        })
      } catch { signal.throwIfAborted() }
      if (response?.ok) return response.json()
      const code = response?.status
      if (key && (code === 401 || code === 403)) {
        blocked = 'TronGrid 拒绝了请求，请检查 API Key 和额度，或关闭加速后重试'
        throw new Error(blocked)
      }
      const limited = code === 429 || (tron && code === 403)
      if (limited) {
        const seconds = Number(response?.headers.get('Retry-After'))
        const delay = seconds > 0 ? seconds * 1000 : (tron ? 5200 : 1500) * 2 ** attempt
        if (attempt >= 2) {
          blocked = provider + ' 持续限流，请稍后重试'
          throw new Error(blocked)
        }
        budget.resumeAt = Math.max(budget.resumeAt, Date.now() + delay)
        interval = Math.min(1600, Math.ceil(interval * 1.4))
        onWait(true)
      }
      if (attempt >= 2 || (code && code < 500 && !limited)) {
        throw new Error(code ? provider + ' 请求失败（' + code + '）' : '无法连接 ' + provider + '，请检查网络后刷新')
      }
      if (!limited) await pause(800 * 2 ** attempt, signal)
    }
  }
  return { request, blocked: () => blocked }
}
