<script setup lang="ts">
import type { Chain } from '../lib/wallet'
defineProps<{ chain: Chain }>()
</script>

<template>
  <span class="network" :title="chain === 'TRC20' ? 'TRON 主网' : '以太坊主网'">
    <svg v-if="chain === 'TRC20'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ed3037" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true">
      <path d="m2 2 15 2.9 5 4-12 13.2L2 2Zm0 0 11 8 9-1.1M10 22.1 13 10l4-5.1"/>
    </svg>
    <svg v-else width="16" height="19" viewBox="0 0 16 24" aria-hidden="true">
      <path fill="#8b9ff2" d="M8 0 1 12l7 4zM1 13.5 8 24v-6.3z"/>
      <path fill="#4e68cc" d="m8 0 7 12-7 4zM15 13.5 8 24v-6.3z"/>
      <path fill="#32469e" opacity=".6" d="M1 12 8 9l7 3-7 4z"/>
    </svg>
    {{ chain }}
  </span>
</template>
