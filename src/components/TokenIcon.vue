<script setup lang="ts">
import { ETH_USDC, ETH_USDT, USDC, USDT, type Token } from '../lib/ledger'
defineProps<{ token: Token }>()
</script>

<template>
  <svg v-if="token.address === USDT || token.address === ETH_USDT" class="token-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#26A17B"/>
    <path d="M5.8 5.7h12.4v2.9h-4.6v10h-3.2v-10H5.8z" fill="#fff"/>
    <ellipse cx="12" cy="11.65" rx="8.05" ry="1.65" stroke="#fff" fill="none" stroke-width=".85"/>
    <path d="M10.4 9.2h3.2v2.1h-3.2z" fill="white"/>
  </svg>
  <svg v-else-if="token.address === USDC || token.address === ETH_USDC" class="token-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#2775CA"/>
    <path d="M8.4 4.6a8.2 8.2 0 0 0 0 14.8m7.2 0a8.2 8.2 0 0 0 0-14.8M12 6v1.6m0 8.8V18m2.8-8c-.4-3.2-5.7-3.1-5.7-.2 0 3.2 5.9 1.1 5.9 4.4 0 2.8-5.6 3.1-6 .1" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
  </svg>
  <span v-else class="token-icon unknown">{{ token.symbol.slice(0, 1) }}</span>
</template>
