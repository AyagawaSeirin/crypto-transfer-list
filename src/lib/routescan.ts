import { isEthereumAddress } from './wallet.ts'
import type { Transfer } from './ledger.ts'
import type { Range, RequestJson } from './request.ts'

interface Result<T> {
  status: string
  message: string
  result: T
}

interface EthEvent {
  blockNumber: string
  timeStamp: string
  hash: string
  from: string
  to: string
  contractAddress: string
  tokenSymbol?: string
  tokenDecimal: string
  value: string
}

const pageSize = 500
const firstEthereumBlockTime = 1438269973

function endpoint(params: Record<string, string>) {
  const url = new URL('https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api')
  url.search = new URLSearchParams(params).toString()
  return url
}

function parseEvents(events: EthEvent[], address: string, range: Range, occurrences: Map<string, number>) {
  const records: Transfer[] = []
  let skipped = 0
  for (const e of events) {
    const time = Number(e.timeStamp) * 1000
    if (time < range.min || time > range.max) continue
    const decimals = Number(e.tokenDecimal)
    if (!Number.isSafeInteger(time) || !/^0x[a-f\d]{64}$/i.test(e.hash) ||
        !isEthereumAddress(e.from) || !isEthereumAddress(e.to) || !isEthereumAddress(e.contractAddress) ||
        !/^\d+$/.test(e.value) || !/^\d{1,3}$/.test(e.tokenDecimal) || decimals > 255) {
      skipped++
      continue
    }
    const from = e.from.toLowerCase()
    const to = e.to.toLowerCase()
    if (from !== address && to !== address) continue
    const hash = e.hash.toLowerCase()
    const contract = e.contractAddress.toLowerCase()
    const key = [hash, contract, from, to, e.value].join(':')
    const index = occurrences.get(key) ?? 0
    occurrences.set(key, index + 1)
    records.push({
      id: key + ':' + index, hash, time, from, to, amount: BigInt(e.value),
      token: { address: contract, symbol: String(e.tokenSymbol || '未知代币'), decimals },
    })
  }
  return { records, skipped }
}

// Account transfers are indexed by block range. Share timestamp lookups for all
// wallets in this scan, and pin the upper block so the result cannot shift mid-page.
export function ethereumFeed(request: RequestJson) {
  const lookups = new Map<number, Promise<number>>()
  function blockAt(ms: number) {
    const timestamp = Math.floor(ms / 1000)
    if (timestamp <= firstEthereumBlockTime) return Promise.resolve(0)
    let lookup = lookups.get(timestamp)
    if (!lookup) {
      lookup = request<Result<string>>(endpoint({
        module: 'block', action: 'getblocknobytime', timestamp: String(timestamp), closest: 'before',
      })).then(body => {
        if (body.status !== '1' || !/^\d+$/.test(body.result) || !Number.isSafeInteger(Number(body.result))) {
          throw new Error('Routescan 无法定位以太坊区块，请稍后重试')
        }
        return Number(body.result)
      })
      lookups.set(timestamp, lookup)
    }
    return lookup
  }

  async function list(address: string, start: number, end: number, page: number) {
    const body = await request<Result<EthEvent[]>>(endpoint({
      module: 'account', action: 'tokentx', address, sort: 'desc', startblock: String(start),
      endblock: String(end), page: String(page), offset: String(pageSize),
    }))
    if (body.status === '0' && /no transactions found/i.test(body.message) && Array.isArray(body.result) && !body.result.length) return []
    if (body.status !== '1' || !Array.isArray(body.result)) throw new Error('Routescan 查询失败，请稍后重试')
    let previous = end
    for (const row of body.result) {
      const number = Number(row.blockNumber)
      if (!Number.isSafeInteger(number) || number > previous || number < start) {
        throw new Error('Routescan 返回的区块范围异常，请缩短查询范围')
      }
      previous = number
    }
    return body.result
  }

  return async function* pages(address: string, range: Range) {
    const [start, last] = await Promise.all([blockAt(range.min), blockAt(range.max)])
    const occurrences = new Map<string, number>()
    let incomplete = 0
    function collect(data: EthEvent[]) {
      const { records, skipped } = parseEvents(data, address, range, occurrences)
      incomplete += skipped
      return records
    }
    if (start > last) throw new Error('Routescan 返回的区块范围异常，请稍后重试')
    let end = last
    while (end >= start) {
      const events = await list(address, start, end, 1)
      if (events.length < pageSize) {
        yield collect(events)
        break
      }
      // The last block might be split across pages. Read it again in full instead
      // of skipping logs or relying on deep offset pagination.
      const tail = Number(events.at(-1)!.blockNumber)
      const complete = events.filter(e => Number(e.blockNumber) > tail)
      if (complete.length) {
        yield collect(complete)
        end = tail
      } else {
        yield collect(events)
        for (let page = 2; ; page++) {
          const rest = await list(address, tail, tail, page)
          yield collect(rest)
          if (rest.length < pageSize) break
        }
        end = tail - 1
      }
    }
    if (incomplete) throw new Error('Routescan 有 ' + incomplete + ' 笔记录缺少必要信息或代币精度，已跳过')
  }
}
