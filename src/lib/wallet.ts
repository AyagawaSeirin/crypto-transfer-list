import { createBase58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'

export interface Wallet {
  name: string
  address: string
}

const tronCodec = createBase58check(sha256)

export function validAddress(text: string) {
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
    const match = /^(?:(.*?)[\s|,，]+)?(T\S{33})$/.exec(line)
    if (!match || !validAddress(match[2])) {
      invalid.push(i + 1)
      return
    }
    const name = match[1]?.trim() ?? ''
    const address = match[2]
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
