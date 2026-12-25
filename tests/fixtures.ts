import { createBase58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'

const codec = createBase58check(sha256)
function bytes(n: number) {
  return sha256(new TextEncoder().encode('TronFlow sample ' + n))
}
function address(n: number) {
  return codec.encode(Uint8Array.of(0x41, ...bytes(n).slice(0, 20)))
}
export const sampleWallets = ['主钱包', '运营钱包', '收款钱包'].map((name, i) => ({ name, address: address(i) }))
