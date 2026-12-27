<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ArrowDown, ArrowUp, ArrowRight, Check, ChevronDown, Copy, ExternalLink, Pin, PinOff, RefreshCw, Search, SlidersHorizontal } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import { decimal, directions, explorer, spreadsheetRow, type Direction, type Row, type Token } from '../lib/ledger'
import { short, label, chains, chainOf, type Chain, type Wallet } from '../lib/wallet'
import { dateKey, formatTime, type Period } from '../lib/time'
import styles from './floating.css?inline'

interface PictureInPicture {
  requestWindow(options: {width: number; height: number}): Promise<Window>
}
const props = defineProps<{
  rows: Row[]; wallets: Wallet[]; names: Map<string, string>; tokens: Token[]
  dark: boolean; period: Period; loading: boolean; partial: boolean; cutoff: string
}>()
const emit = defineEmits<{ refresh: []; range: [range: Period]; reset: [] }>()
const chain = defineModel<Chain | ''>('chain', { required: true })
const search = defineModel<string>('search', { required: true })
const direction = defineModel<Direction | ''>('direction', { required: true })
const wallet = defineModel<string>('wallet', { required: true })
const asset = defineModel<string>('asset', { required: true })
const hideDust = defineModel<boolean>('hideDust', { required: true })
const ascending = defineModel<boolean>('ascending', { required: true })

const target = shallowRef<HTMLElement>()
const pinned = ref(false)
const showFilters = ref(false)
const draft = ref<Period>([...props.period])
const limit = ref(50)
const expanded = ref('')
const copied = ref('')
const lastRow = ref('')
const error = ref('')
const active = computed(() => Boolean(chain.value || wallet.value || asset.value || direction.value || hideDust.value))
const visible = computed(() => props.rows.slice(0, limit.value))
let popup: Window | undefined
let clearCopy: number | undefined
let opening = false
function close() {
  const current = popup
  popup = undefined
  target.value = undefined
  if (current && !current.closed) current.close()
}
async function toggle() {
  if (opening) return
  if (target.value) return close()
  opening = true
  try {
    const api = (window as Window & { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture
    let child: Window | null = null
    if (api) {
      try { child = await api.requestWindow({ width: 520, height: 570 }) } catch { /* try an ordinary popup below */ }
    }
    pinned.value = !!child
    child ??= window.open('', '_blank', 'popup,width=520,height=570')
    if (!child) {
      ElMessage.warning('小窗被浏览器拦截，请允许弹窗后重试。')
      return
    }
    popup = child
    const doc = child.document
    doc.title = 'TronFlow · 转账记录'
    doc.documentElement.lang = 'zh-CN'
    const sheet = doc.createElement('style')
    sheet.textContent = styles
    doc.head.append(sheet)
    target.value = doc.body
    showFilters.value = false
    limit.value = 50
    expanded.value = ''
    child.addEventListener('pagehide', () => {
      if (popup === child) {
        popup = undefined
        target.value = undefined
      }
    }, { once: true })
  } finally { opening = false }
}
window.addEventListener('pagehide', close)
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', close)
  window.clearTimeout(clearCopy)
  close()
})
watch(() => props.period, period => { draft.value = [...period] })
watch([chain, search, direction, wallet, asset, ascending, hideDust, () => props.period], () => {
  limit.value = 50
  expanded.value = ''
  popup?.scrollTo(0, 0)
})
function changeRange() {
  if (draft.value[0] && draft.value[1] && draft.value[0] <= draft.value[1] && draft.value[1] <= dateKey(new Date())) {
    emit('range', [...draft.value])
    showFilters.value = false
  }
}
async function copy(row: Row, value: string, field: string) {
  const win = popup
  if (!win) return
  window.clearTimeout(clearCopy)
  error.value = ''
  copied.value = ''
  try {
    await win.navigator.clipboard.writeText(value)
    copied.value = field
    lastRow.value = row.id
  } catch {
    error.value = '复制失败，请选中文字手动复制'
  }
  clearCopy = window.setTimeout(() => { copied.value = error.value = '' }, 1800)
}
</script>

<template>
  <button class="btn pin" :aria-pressed="!!target" @click="toggle"
    :title="target ? '关闭小窗' : '在桌面上方查看转账记录'">
    <PinOff v-if="target" :size="16"/><Pin v-else :size="16"/>
    <span>{{ target ? '关闭小窗' : '置顶窗口' }}</span>
  </button>
  <Teleport v-if="target" :to="target">
    <div class="float-app" :class="{ night: dark }">
      <header>
        <div class="bar">
          <strong>转账记录</strong><span>{{ rows.length }} 笔</span>
          <button class="dates" title="更改时间范围" @click="showFilters = !showFilters">{{ period[0].slice(5) }} 至 {{ period[1].slice(5) }} <ChevronDown :size="13"/></button>
          <button aria-label="刷新记录" :disabled="loading" @click="emit('refresh')"><RefreshCw :size="15" :class="{ spin: loading }"/></button>
        </div>
        <div v-if="!pinned" class="warning">当前为普通小窗。请使用支持文档画中画的桌面浏览器置顶。</div>
        <div class="tools">
          <label><Search :size="15"/><input v-model="search" type="search" placeholder="搜索钱包、地址、数量或哈希" /></label>
          <button :class="{ active: showFilters || active }" @click="showFilters = !showFilters"><SlidersHorizontal :size="14"/>筛选</button>
          <button :title="ascending ? '按最新时间排序' : '按最早时间排序'" @click="ascending = !ascending">时间<ArrowUp v-if="ascending" :size="14"/><ArrowDown v-else :size="14"/></button>
        </div>
        <div v-if="showFilters" class="drawer">
          <form @submit.prevent="changeRange">
            <input aria-label="开始日期" type="date" v-model="draft[0]" required :max="draft[1]" />
            <input aria-label="结束日期" type="date" v-model="draft[1]" required :min="draft[0]" :max="dateKey(new Date())" />
            <button>查询</button>
          </form>
          <div class="dropdowns">
            <select v-model="chain" aria-label="选择链">
              <option value="">全部链</option>
              <option v-for="network in chains" :key="network" :value="network">{{ network }}</option>
            </select>
            <select v-model="wallet" aria-label="选择钱包">
              <option value="">全部钱包</option>
              <option v-for="w in wallets" :key="w.address" :value="w.address">{{ label(w) }} · {{ chainOf(w.address) }}</option>
            </select>
            <select v-model="asset" aria-label="选择币种">
              <option value="">全部币种</option>
              <option v-for="t in tokens" :key="t.address" :value="t.address">{{ t.symbol }} · {{ chainOf(t.address) }} · {{ short(t.address, 4, 4) }}</option>
            </select>
            <select v-model="direction" aria-label="选择方向">
              <option value="">全部方向</option>
              <option v-for="(text,key) in directions" :key="key" :value="key">{{ text }}</option>
            </select>
          </div>
          <div class="options">
            <label><input v-model="hideDust" type="checkbox" />隐藏小额 &lt; {{ cutoff }}</label>
            <button @click="emit('reset')">清空筛选</button>
          </div>
        </div>
        <p v-if="loading || partial" class="warning">{{ loading ? '查询中，记录将持续更新' : '查询未完成，当前为部分结果' }}</p>
      </header>
      <section v-if="!rows.length" class="blank">
        {{ loading ? '正在查询…' : '暂无符合条件的转账' }}
        <button v-if="active || search" @click="emit('reset')">清空筛选</button>
      </section>
      <article v-for="row in visible" :key="row.id" :class="{ picked: lastRow === row.id, expanded: expanded === row.id }">
        <div class="entry">
          <button class="entry-info" :aria-expanded="expanded === row.id" @click="expanded = expanded === row.id ? '' : row.id">
            <span class="info"><b :class="row.direction">{{ directions[row.direction] }}</b><time>{{ formatTime(row.time) }}</time><ChevronDown :size="13"/></span>
            <span class="pair"><span :title="[names.get(row.from), row.from].filter(Boolean).join(' · ')">{{ names.get(row.from) || short(row.from, 5, 4) }}</span><ArrowRight :size="13"/><span :title="[names.get(row.to), row.to].filter(Boolean).join(' · ')">{{ names.get(row.to) || short(row.to, 5, 4) }}</span></span>
          </button>
          <button :class="['amount', row.direction]" title="复制转账数量（不含方向和千位分隔符）" @click="copy(row, decimal(row.amount, row.token.decimals, false), '数量')">
            <strong>{{ row.direction === 'in' ? '+' : row.direction === 'out' ? '−' : '' }}{{ decimal(row.amount, row.token.decimals) }}</strong>
            <small><span>{{ row.token.symbol }} · {{ chainOf(row.token.address) }}</span> <Check v-if="lastRow === row.id && copied === '数量'" :size="13"/><Copy v-else :size="12"/></small>
          </button>
        </div>
        <div class="more" v-if="expanded === row.id">
          <template v-for="[field, value] in [['发送方',row.from],['接收方',row.to],['合约',row.token.address],['哈希',row.hash]]" :key="field">
            <button v-if="(field === '发送方' || field === '接收方') && names.get(value)" class="copy-name"
              :aria-label="'复制' + field + '名称'" :title="'复制' + field + '名称'" @click="copy(row, names.get(value)!, field + '名称')">
              <span>{{ field }}名称</span><b>{{ names.get(value) }}</b><Copy :size="13"/>
            </button>
            <button :aria-label="'复制' + field + (field === '哈希' ? '' : '地址')" @click="copy(row, value, field)">
              <span>{{ field }}</span><code>{{ value }}</code><Copy :size="13"/>
            </button>
          </template>
          <div class="options">
            <a :href="explorer(row.hash).url" target="_blank" rel="noopener noreferrer">{{ explorer(row.hash).name }} <ExternalLink :size="13"/></a>
            <button class="paste" @click="copy(row, spreadsheetRow(row, names), '整行')"><Copy :size="14"/>复制整行到 Excel</button>
          </div>
        </div>
      </article>
      <button v-if="limit < rows.length" class="next" @click="limit += 50">显示更多</button>
      <footer>点击数量复制数值 · 点击记录展开详情</footer>
      <div class="toast" role="status" v-if="copied || error">{{ error || '已复制' + copied }}</div>
    </div>
  </Teleport>
</template>
