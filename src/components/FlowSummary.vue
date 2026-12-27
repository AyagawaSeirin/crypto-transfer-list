<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Info } from '@lucide/vue'
import { ElSelect, ElOption, ElTooltip } from 'element-plus'
import { decimal, summarize, type Row, type Token } from '../lib/ledger'
import { short, chainOf } from '../lib/wallet'
import type { Period } from '../lib/time'
import FlowChart from './FlowChart.vue'
import TokenIcon from './TokenIcon.vue'

const props = defineProps<{ busy: boolean; rows: Row[]; tokens: Token[]; period: Period; token: Token }>()
const emit = defineEmits<{ change: [address: string] }>()
const expanded = ref(false)
const stats = computed(() => summarize(props.rows, props.token, props.period))
const netText = computed(() => (stats.value.net > 0n ? '+' : '') + decimal(stats.value.net, props.token.decimals))
</script>

<template>
  <div class="panel overview" :class="{ expanded }">
    <section class="totals">
      <div class="net-title">
        <span>净流入</span>
        <ElTooltip content="所选钱包的转入总额减去转出总额，排除内部转账。按日期、链、钱包和小额筛选统计。" placement="top" popper-class="explain">
          <Info :size="15" tabindex="0" />
        </ElTooltip>
        <ElSelect v-if="tokens.length > 1" filterable class="asset-picker" aria-label="概览币种" :model-value="token.address" :suffix-icon="ChevronDown" @change="emit('change', $event)">
          <template #prefix><TokenIcon :token="token"/></template>
          <ElOption v-for="asset in tokens" :key="asset.address" :value="asset.address" :label="asset.symbol + ' · ' + chainOf(asset.address)">
            {{ asset.symbol }} · {{ chainOf(asset.address) }} <small>{{ short(asset.address, 4, 4) }}</small>
          </ElOption>
        </ElSelect>
        <span v-else class="single-token"><TokenIcon :token="token"/>{{ token.symbol }} · {{ chainOf(token.address) }}</span>
      </div>
      <div class="net-number" :class="{ long: netText.length > 13 }">{{ busy ? '—' : netText }}</div>
      <div class="total-row">
        <span class="round-icon income"><ArrowDownLeft :size="17" /></span>
        <span>转入总额</span><strong>{{ busy ? '—' : decimal(stats.in, token.decimals) }}</strong>
      </div>
      <div class="total-row">
        <span class="round-icon expense"><ArrowUpRight :size="17"/></span>
        <span>转出总额</span><strong>{{ busy ? '—' : decimal(stats.out, token.decimals) }}</strong>
      </div>
    </section>
    <button class="toggle-chart" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起趋势' : '查看转账趋势' }} <ChevronDown :size="15"/></button>
    <FlowChart :stats="stats" :token="token"/>
  </div>
</template>
