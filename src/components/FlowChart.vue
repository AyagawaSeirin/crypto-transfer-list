<script setup lang="ts">
import { computed, ref, useTemplateRef, onMounted, onUnmounted } from 'vue'
import { decimal, type summarize, type Token } from '../lib/ledger'

const props = defineProps<{ stats: ReturnType<typeof summarize>; token: Token }>()
const host = useTemplateRef('host')
const width = ref(680)
const hover = ref<number | null>(null)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width })
  observer.observe(host.value!)
})
onUnmounted(() => observer?.disconnect())

const axes = computed(() => {
  const points = props.stats.buckets.map(b => ({
    ...b,
    income: Number(decimal(b.in, props.token.decimals, false)),
    expense: Number(decimal(b.out, props.token.decimals, false)),
  }))
  const peak = Math.max(...points.flatMap(b => [b.income, b.expense])) || 4
  const power = 10 ** Math.floor(Math.log10(peak / 4))
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * power * 4 >= peak)! * power
  const labels = Array.from({ length: 5 }, (_, i) => {
    const n = (4 - i) * step
    if (n === 0) return '0'
    if (n < .001 || n >= 1e12) return n.toExponential(2)
    return n.toLocaleString('en-US', {
      maximumSignificantDigits: 5, notation: n >= 100000 ? 'compact' : 'standard',
    })
  })
  const left = Math.max(...labels.map(label => label.length)) * 7.3 + 16
  const space = Math.max(1, width.value - left - 19)
  const stride = space / (points.length - 1)
  const skip = Math.max(1, Math.ceil(51 / stride))
  const coordinates = points.map((b, i) => ({
    ...b, x: left + i * stride, yIn: 151 - b.income / step * 35, yOut: 151 - b.expense / step * 35,
    visible: i === points.length - 1 || (i % skip === 0 && points.length - i - 1 >= skip),
  }))
  return { left, labels, coordinates, stride }
})

function curve(key: 'yIn' | 'yOut') {
  const { coordinates, stride } = axes.value
  return coordinates.map((p, i) => {
    if (!i) return 'M' + p.x + ',' + p[key]
    const prev = coordinates[i - 1]
    const dx = stride * .41
    return 'C' + (prev.x + dx) + ',' + prev[key] + ' ' + (p.x - dx) + ',' + p[key] + ' ' + p.x + ',' + p[key]
  }).join(' ')
}
const series = computed(() => (['yIn', 'yOut'] as const).map(key => {
  const line = curve(key)
  return { line, area: line + ' L' + (axes.value.coordinates.at(-1)!.x) + ' 151 H' + axes.value.left + ' Z', key,
    color: key === 'yIn' ? 'var(--green)' : 'var(--red)' }
}))

function move(e: PointerEvent) {
  const { coordinates, left, stride } = axes.value
  const at = Math.round((e.clientX - host.value!.getBoundingClientRect().left - left) / stride)
  hover.value = Math.max(0, Math.min(at, coordinates.length - 1))
}
const active = computed(() => hover.value === null ? null : axes.value.coordinates[hover.value])
</script>

<template>
  <section class="chart">
    <div class="chart-title">
      <h3>转账趋势</h3>
      <div class="legend"><span class="income-dot">转入</span><span class="expense-dot">转出</span></div>
    </div>
    <div ref="host" class="plot" @pointermove="move" @pointerdown="move" @pointerleave="hover = null">
      <svg :width="width" height="184" :viewBox="'0 0 ' + width + ' 184'" role="img" :aria-label="token.symbol + ' 转入和转出趋势'">
        <defs>
          <linearGradient v-for="s in series" :id="s.key" :key="s.key" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" :stop-color="s.color" stop-opacity=".15"/>
            <stop offset="100%" :stop-color="s.color" stop-opacity=".007"/>
          </linearGradient>
        </defs>
        <g v-for="(label, i) in axes.labels" :key="i" :transform="'translate(0 ' + (11 + i*35) + ')'">
          <text :x="axes.left - 13" y="4" text-anchor="end">{{ label }}</text>
          <line :x1="axes.left" :x2="width - 19" stroke="var(--grid)" :stroke-dasharray="i === 4 ? '0' : '4 4'" />
        </g>
        <g v-for="p in axes.coordinates" :key="p.at">
          <text v-if="p.visible" :x="p.x" y="177" text-anchor="middle">{{ p.label }}</text>
        </g>
        <line v-if="active" :x1="active.x" y1="11" :x2="active.x" y2="151" stroke="var(--muted)" stroke-dasharray="3 3"/>
        <g v-for="s in series" :key="s.key">
          <path :d="s.area" :fill="'url(#' + s.key + ')'"/>
          <path :d="s.line" :stroke="s.color" stroke-width="2.5" stroke-linecap="round" fill="none"/>
          <template v-for="p in axes.coordinates" :key="p.at">
            <circle v-if="active === p || (axes.stride > 48 && p[s.key] < 151)" :cx="p.x" :cy="p[s.key]" :r="active === p ? 4.5 : 3" fill="var(--surface)" :stroke="s.color" stroke-width="2"/>
          </template>
        </g>
      </svg>
      <div v-if="active" class="chart-tooltip" :style="active.x > width/2 ? {right: width - active.x + 8 + 'px'} : {left: active.x + 8 + 'px'}">
        <b>{{ active.title }}</b>
        <span class="income-dot">转入 {{ decimal(active.in, token.decimals) }}</span>
        <span class="expense-dot">转出 {{ decimal(active.out, token.decimals) }}</span>
      </div>
    </div>
  </section>
</template>
