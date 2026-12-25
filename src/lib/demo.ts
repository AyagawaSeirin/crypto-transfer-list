import { createBase58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import { USDC, USDT, type Transfer } from './ledger.ts'
import { bounds, type Period } from './time.ts'

const codec = createBase58check(sha256)
function bytes(n: number) {
  return sha256(new TextEncoder().encode('TronFlow sample ' + n))
}
function address(n: number) {
  return codec.encode(Uint8Array.of(0x41, ...bytes(n).slice(0, 20)))
}
export const sampleWallets = ['主钱包', '运营钱包', '收款钱包'].map((name, i) => ({ name, address: address(i) }))
const tether = { address: USDT, symbol: 'USDT', decimals: 6 }
const circle = { address: USDC, symbol: 'USDC', decimals: 6 }

// Fixed, simulated data for the last 30 local calendar days. Never submitted to the API.
export function sampleTransfers(period: Period, now = new Date()): Transfer[] {
  const { min, max } = bounds(period, now.getTime())
  const result: Transfer[] = []
  const incoming = [7450.5, 5210, 2850, 6640, 3540, 4720, 2150]
  const outgoing = [2630, 1380, 3780, 2410, 1050, 1970, 1440]
  for (let ago = 0; ago < 30; ago++) {
    const date = new Date(now)
    date.setDate(now.getDate() - ago)
    const start = date.setHours(0, 0, 0, 0)
    const duration = ago ? 86400000 : now.getTime() - start
    const income = incoming[ago % 7] + Math.floor(ago / 7) * 725
    const expense = outgoing[ago % 7] + Math.floor(ago / 7) * 335
    const counterparty = 10 + ago * 8
    const entries = [
      [counterparty, 0, 1250], [1, counterparty + 1, 680],
      [counterparty + 2, 2, 3200], [counterparty + 3, 0, income - 1250],
      [0, 1, 500], [0, counterparty + 4, expense - 680], [counterparty + 5, 2, 0.12],
    ]
    entries.forEach(([from, to, amount], i) => {
      const time = Math.floor(start + duration * ([.945, .858, .79, .672, .612, .489, .26][i] - (ago % 4) * .017))
      if (time < min || time > max) return
      const id = String(ago * 7 + i)
      const hash = Array.from(bytes(500 + Number(id)), n => n.toString(16).padStart(2, '0')).join('')
      result.push({
        id, hash, time, from: address(from), to: address(to), amount: BigInt(Math.round(amount * 1e6)),
        token: i === 2 || i === 6 ? circle : tether,
      })
    })
  }
  return result
}
