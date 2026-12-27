import { createBase58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'

export interface Wallet {
  name: string
  address: string
}

export const chains = ['TRC20', 'ERC20'] as const
export type Chain = typeof chains[number]

export function isEthereumAddress(text: string) {
  return /^0x[0-9a-f]{40}$/i.test(text)
}

// Canonical account and contract addresses on the two supported networks have
// disjoint formats. Derive the network so older saved TRON lists work unchanged.
export function chainOf(address: string): Chain {
  return /^0x/i.test(address) ? 'ERC20' : 'TRC20'
}

export function normalizeAddress(address: string) {
  return chainOf(address) === 'ERC20' ? address.toLowerCase() : address
}

export function restoreWallets(value: unknown): Wallet[] {
  if (!Array.isArray(value)) return []
  const wallets = new Map<string, Wallet>()
  for (const item of value) {
    if (typeof item?.address !== 'string' || typeof item.name !== 'string' || !validAddress(item.address)) continue
    const address = normalizeAddress(item.address)
    wallets.set(address, { address, name: item.name })
  }
  return [...wallets.values()]
}

const tronCodec = createBase58check(sha256)

export function validAddress(text: string) {
  if (isEthereumAddress(text)) return true
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return false
  try {
    const bytes = tronCodec.decode(text)
    return bytes.length === 21 && bytes[0] === 0x41
  } catch {
    return false
  }
}

export function parseWallets(input: string) {
  const unique = new Map<string, Wallet>()
  const invalid: number[] = []
  let duplicates = 0
  input.split(/\r\n?|\n/).forEach((raw, i) => {
    const line = raw.replace(/&(?:#x0*20|#0*32|nbsp|#160|#xa0);/gi, ' ')
      .replace(/[\u200B\uFEFF]/g, '').trim().replace(/^\||\|$/g, '').trim()
    if (!line || /^:?-{3,}:?\s*\|\s*:?-{3,}:?$/.test(line)) return
    if (/^(?:钱包名称|钱包名|名称|name)\s*[|\t,， ]\s*(?:钱包地址|地址|address)$/i.test(line)) return
    const match = /^(?:(.*?)[\s|,，]+)?(T\S{33}|0[xX][0-9a-fA-F]{40})$/.exec(line)
    if (!match || !validAddress(match[2])) {
      invalid.push(i + 1)
      return
    }
    const name = match[1]?.trim() ?? ''
    const address = normalizeAddress(match[2])
    if (unique.has(address)) duplicates++
    if (!unique.has(address) || name) unique.set(address, { name, address })
  })
  return { wallets: [...unique.values()], invalid, duplicates }
}

export function short(value: string, first = 6, last = 5) {
  return value.length <= first + last ? value : value.slice(0, first) + '...' + value.slice(-last)
}

export function label(wallet: Wallet) {
  return wallet.name || short(wallet.address)
}
