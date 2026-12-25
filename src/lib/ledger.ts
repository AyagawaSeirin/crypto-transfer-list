import { formatTime, midnight, dayAfter, dateKey, type Period } from './time.ts'
import type { Wallet } from './wallet.ts'

export const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'
export const USDC = 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8'

export interface Token {
  address: string
  symbol: string
  decimals: number
}
export interface Transfer {
  id: string
  hash: string
  time: number
  from: string
  to: string
  token: Token
  amount: bigint
}
export const directions = { in: '转入', out: '转出', internal: '内部转账' }
export type Direction = keyof typeof directions
export interface Row extends Transfer { direction: Direction }

export function decimal(amount: bigint, scale: number, formatted = true): string {
  const digits = (amount < 0n ? -amount : amount).toString().padStart(scale + 1, '0')
  const whole = digits.slice(0, digits.length - scale)
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, '')
  const sign = amount < 0n ? '-' : ''
  if (!formatted) return sign + whole + (fraction ? '.' + fraction : '')
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction.padEnd(2, '0')
}

// Round the minimum up to the next representable base unit, even for zero-decimal tokens.
export function minimum(text: string, scale: number) {
  const [whole, part = ''] = text.split('.')
  const units = BigInt(whole + part.slice(0, scale).padEnd(scale, '0'))
  return units + (/[1-9]/.test(part.slice(scale)) ? 1n : 0n)
}

export function classify(records: Transfer[], addresses: Set<string>, threshold: string) {
  const rows: Row[] = []
  const cutoffs = new Map<number, bigint>()
  for (const record of records) {
    const sent = addresses.has(record.from)
    const received = addresses.has(record.to)
    if (!sent && !received) continue
    const scale = record.token.decimals
    if (!cutoffs.has(scale)) cutoffs.set(scale, minimum(threshold, scale))
    if (record.amount < cutoffs.get(scale)!) continue
    rows.push({ ...record, direction: sent ? (received ? 'internal' : 'out') : 'in' })
  }
  return rows
}

export function matches(row: Row, query: string, names: Map<string, string>) {
  return [row.from, row.to, row.hash, decimal(row.amount, row.token.decimals, false), decimal(row.amount, row.token.decimals), names.get(row.from), names.get(row.to)]
    .some(field => field?.toLowerCase().includes(query.toLowerCase()))
}

export function summarize(rows: Row[], token: Token, period: Period) {
  const start = midnight(period[0])
  const end = dayAfter(period[1])
  const days = Math.round((end - start) / 86_400_000)
  const step = Math.ceil(days / 31)
  const buckets = []
  for (let at = start; at < end;) {
    const date = new Date(at)
    const next = days === 1 ? Math.min(at + 3600000, end) : Math.min(date.setDate(date.getDate() + step), end)
    const startLabel = dateKey(new Date(at)).slice(5).replace('-', '/')
    const label = days === 1 ? formatTime(at).slice(11, 16) : startLabel
    const title = days === 1 ? formatTime(at).slice(0, 16) : dateKey(new Date(at)) +
      (step > 1 ? ' 至 ' + dateKey(new Date(next - 1)) : '')
    buckets.push({ at, next, label, title, in: 0n, out: 0n })
    at = next
  }
  const totals = { in: 0n, out: 0n }
  for (const row of rows) {
    if (row.token.address !== token.address || row.direction === 'internal') continue
    const bucket = buckets.find(b => b.at <= row.time && row.time < b.next)
    if (!bucket) continue
    bucket[row.direction] += row.amount
    totals[row.direction] += row.amount
  }
  return { ...totals, net: totals.in - totals.out, buckets }
}

export function csv(rows: Row[], wallets: Wallet[]) {
  const names = new Map(wallets.map(w => [w.address, w.name]))
  const cells = (fields: string[]) => fields.map(field => {
    const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(field) ? "'" + field : field
    return '"' + safe.replaceAll('"', '""') + '"'
  }).join(',')
  return '\uFEFF' + [
    cells(['时间（本地）', '方向', '发送方名称', '发送地址', '接收方名称', '接收地址', '币种', '数量', '合约地址', '交易哈希']),
    ...rows.map(r => cells([formatTime(r.time), directions[r.direction], names.get(r.from) || '', r.from,
      names.get(r.to) || '', r.to, r.token.symbol, decimal(r.amount, r.token.decimals, false), r.token.address, r.hash])),
  ].join('\r\n')
}

// Tab-separated for pasting directly into a sheet, with untrusted cells treated as text.
export function spreadsheetRow(row: Row, names: Map<string, string>) {
  function text(value: string) {
    const clean = value.replace(/[\r\n\t]/g, ' ')
    return /^[\s\u0000-\u001f]*[=+@-]/.test(clean) ? "'" + clean : clean
  }
  return [formatTime(row.time), directions[row.direction], names.get(row.from) || '', row.from,
    names.get(row.to) || '', row.to, row.token.symbol, decimal(row.amount, row.token.decimals, false),
    row.token.address, row.hash].map(text).join('\t')
}
