<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { ElSelect, ElOption, ElInput, ElSwitch, ElPagination, ElDialog, ElPopover, ElTooltip } from 'element-plus'
import {
  ArrowDownLeft, ArrowUpRight, ArrowRightLeft, ArrowRight, ArrowDown, ArrowUp, Search, Download,
  RefreshCw, ChevronDown, Settings2, ExternalLink, ListFilter, Inbox, Wallet, Coins, Pin,
} from '@lucide/vue'
import { classify, csv, decimal, directions, matches, USDT, type Direction, type Row, type Transfer } from '../lib/ledger'
import { short, label, type Wallet as WalletInfo } from '../lib/wallet'
import { formatTime, recent, type Period } from '../lib/time'
import AddressText from './AddressText.vue'
import FlowSummary from './FlowSummary.vue'
import TokenIcon from './TokenIcon.vue'

const FloatingRecords = defineAsyncComponent(() => import('./FloatingRecords.vue'))
const props = defineProps<{
  records: Transfer[]; wallets: WalletInfo[]; period: Period; dark: boolean;
  loading: boolean; partial: boolean; updated: string
}>()
defineEmits<{ refresh: []; import: []; range: [period: Period] }>()
const icons = { in: ArrowDownLeft, out: ArrowUpRight, internal: ArrowRightLeft }
const direction = ref<Direction | ''>('')
const wallet = ref('')
const asset = ref('')
const overviewAsset = ref('')
const search = ref('')
const hideDust = ref(false)
const cutoff = ref('1')
const draft = ref('')
const showSettings = ref(false)
const ascending = ref(false)
const page = ref(1)
const size = ref(10)
const detail = shallowRef<Row>()
const showDetail = ref(false)
const names = computed(() => new Map(props.wallets.map(w => [w.address, w.name])))
const tokens = computed(() => {
  const assets = new Map(props.records.map(r => [r.token.address, r.token]))
  if (assets.size === 0) assets.set(USDT, { address: USDT, symbol: 'USDT', decimals: 6 })
  return [...assets.values()].sort((a, b) => a.address === USDT ? -1 : b.address === USDT ? 1 : a.symbol.localeCompare(b.symbol))
})
const currentToken = computed(() => tokens.value.find(t => t.address === (asset.value || overviewAsset.value)) || tokens.value[0])
function changeOverview(address: string) {
  overviewAsset.value = address
  if (asset.value) asset.value = address
}
const rows = computed(() => classify(props.records, new Set(wallet.value ? [wallet.value] : names.value.keys()), hideDust.value ? cutoff.value : '0'))
const filtered = computed(() => {
  const term = search.value.trim()
  const result = rows.value.filter(r =>
    (!direction.value || direction.value === r.direction) && (!asset.value || r.token.address === asset.value) &&
    (!term || matches(r, term, names.value)))
  return ascending.value ? result.reverse() : result
})
const pageRows = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value))
const filterActive = computed(() => direction.value || search.value || hideDust.value || wallet.value || asset.value)
const validDraft = computed(() => /^\d+(?:\.\d+)?$/.test(draft.value) && /[1-9]/.test(draft.value))
watch([search, direction, wallet, asset, ascending, hideDust, cutoff, size, () => props.period], () => { page.value = 1 })
watch(filtered, results => { page.value = Math.min(page.value, Math.max(1, Math.ceil(results.length / size.value))) })
watch(names, map => {
  if (!map.has(wallet.value)) wallet.value = ''
  if (!map.size) { reset(); overviewAsset.value = ''; ascending.value = false }
})
watch([tokens, () => props.loading], ([list]) => {
  if (!props.loading && !list.some(t => t.address === asset.value)) asset.value = ''
})
function reset() {
  direction.value = search.value = wallet.value = asset.value = ''
  hideDust.value = false
}
function applyCutoff() {
  if (!validDraft.value) return
  cutoff.value = draft.value
  hideDust.value = true
  showSettings.value = false
}
function openDetail(row: Row) {
  detail.value = row
  showDetail.value = true
}
function exportCsv() {
  const url = URL.createObjectURL(new Blob([csv(filtered.value, props.wallets)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'TronFlow-' + (props.partial ? '部分结果-' : '') + props.period.join('_') + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <FlowSummary v-if="wallets.length" :busy="(loading || partial) && !records.length" :rows="rows" :tokens="tokens" :period="period" :token="currentToken" @change="changeOverview"/>
  <section class="panel records" :class="{unconfigured: !wallets.length}">
    <div class="records-top">
      <h2>转账记录 <span class="count">{{ filtered.length.toLocaleString() }} 笔</span></h2>
      <div class="utilities">
        <ElInput v-model="search" :disabled="!wallets.length" class="search" clearable placeholder="搜索钱包、地址、数量或哈希" aria-label="搜索钱包、地址、数量或哈希" :prefix-icon="Search" />
        <button v-if="!wallets.length" class="btn pin" disabled><Pin :size="16"/><span>置顶窗口</span></button>
        <FloatingRecords v-else v-model:search="search" v-model:wallet="wallet" v-model:asset="asset" v-model:direction="direction"
          v-model:hide-dust="hideDust" v-model:ascending="ascending" :cutoff="cutoff" :rows="filtered" :wallets="wallets"
          :tokens="tokens" :names="names" :dark="dark" :period="period" :loading="loading" :partial="partial"
          @refresh="$emit('refresh')" @range="$emit('range', $event)" @reset="reset"/>
        <button class="btn refresh" :disabled="loading || !wallets.length" :title="updated ? '上次更新 ' + updated : '刷新'" aria-label="刷新记录" @click="$emit('refresh')"><RefreshCw :size="16" :class="{ spinning: loading }"/></button>
        <button class="btn download" title="导出 CSV" aria-label="导出 CSV" :disabled="!filtered.length || loading" @click="exportCsv"><Download :size="16"/><span>导出 CSV</span></button>
      </div>
    </div>
    <div v-if="wallets.length" class="filters">
      <div class="segments">
        <button :class="{ selected: direction === '' }" @click="direction = ''">全部</button>
        <button v-for="(text, key) in directions" :key="key" :class="{selected: direction === key}" @click="direction = key">{{ text }}</button>
      </div>
      <ElSelect v-model="wallet" aria-label="按钱包筛选" class="filter-select" :suffix-icon="ChevronDown" placeholder="全部钱包" :empty-values="[null, undefined]">
        <template #prefix><Wallet :size="16"/></template>
        <ElOption label="全部钱包" value="" />
        <ElOption v-for="w in wallets" :key="w.address" :label="label(w)" :value="w.address">
          {{ label(w) }} <small v-if="w.name">{{ short(w.address, 4, 4) }}</small>
        </ElOption>
      </ElSelect>
      <ElSelect v-model="asset" aria-label="按币种筛选" class="filter-select" :suffix-icon="ChevronDown" placeholder="全部币种" :empty-values="[null, undefined]">
        <template #prefix><Coins :size="16"/></template>
        <ElOption label="全部币种" value=""/>
        <ElOption v-for="token in tokens" :key="token.address" :label="token.symbol" :value="token.address">
          {{ token.symbol }} <small>{{ short(token.address, 4, 4) }}</small>
        </ElOption>
      </ElSelect>
      <div class="dust">
        <ElSwitch v-model="hideDust" id="dust" aria-label="隐藏小额转账"/>
        <label for="dust">隐藏小额<span v-if="hideDust"> &lt; {{ cutoff }}</span></label>
        <ElPopover v-model:visible="showSettings" trigger="click" width="258" placement="bottom-end" @show="draft = cutoff">
          <template #reference><button class="icon-btn small" aria-label="设置小额阈值" title="设置小额阈值"><Settings2 :size="16"/></button></template>
          <div class="cutoff">
            <b>最小转账数量</b>
            <p>按各币种原始数量筛选，不折算汇率。</p>
            <div><ElInput v-model.trim="draft" aria-label="最小转账数量" maxlength="80" inputmode="decimal" @keydown.enter="applyCutoff"/>
            <button class="btn primary" :disabled="!validDraft" @click="applyCutoff">应用</button></div>
          </div>
        </ElPopover>
      </div>
    </div>

    <div class="table-scroll">
      <table class="transactions">
        <thead>
          <tr>
            <th :aria-sort="ascending ? 'ascending' : 'descending'"><button class="sort" @click="ascending = !ascending">交易时间<component :is="ascending ? ArrowUp : ArrowDown" :size="14"/></button></th>
            <th>方向</th><th>发送方</th><th class="arrow-cell" aria-label="转至"></th><th>接收方</th>
            <th>币种</th><th class="num">转账数量</th><th>交易哈希</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in pageRows" :key="row.id" @click="openDetail(row)">
            <td class="timestamp">{{ formatTime(row.time) }}</td>
            <td class="direction"><span :class="['badge', row.direction]"><component :is="icons[row.direction]" :size="14"/>{{ directions[row.direction] }}</span></td>
            <td class="from"><AddressText :name="names.get(row.from)" :address="row.from"/></td>
            <td class="arrow-cell"><ArrowRight :size="15"/></td>
            <td class="to"><AddressText :name="names.get(row.to)" :address="row.to"/></td>
            <td class="coin"><ElTooltip :content="row.token.address" :show-after="200">
              <span class="token-label"><TokenIcon :token="row.token"/><span>{{ row.token.symbol }}</span></span>
            </ElTooltip></td>
            <td :class="['num', row.direction]"><span>{{ row.direction === 'in' ? '+' : row.direction === 'out' ? '−' : '' }}{{ decimal(row.amount, row.token.decimals) }}</span></td>
            <td class="hash">
              <a class="hash-link mono" :href="'https://tronscan.org/#/transaction/' + row.hash" target="_blank" rel="noopener noreferrer" title="在 TRONSCAN 查看" @click.stop>{{ short(row.hash, 6, 4) }}<ExternalLink :size="13"/></a>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!wallets.length" class="empty first-import">
      <div class="empty-symbol"><Wallet :size="28"/></div>
      <strong>导入钱包，查看转账记录</strong>
      <p>支持批量粘贴 TRON 地址或带名称的两列表格</p>
      <button class="btn" @click="$emit('import')">导入钱包</button>
    </div>
    <div v-else-if="!filtered.length" class="empty">
      <RefreshCw v-if="loading" class="spinning" :size="28"/>
      <ListFilter v-else-if="filterActive" :size="30"/>
      <Inbox v-else :size="32"/>
      <strong>{{ loading ? '正在查询链上记录…' : filterActive ? '没有符合筛选条件的转账' : partial ? '查询未完成' : '该时段暂无转账记录' }}</strong>
      <button v-if="!loading && filterActive" class="btn" @click="reset">清空筛选</button>
      <button v-else-if="!loading && !partial && period[0] > recent(30)[0]" class="btn" @click="$emit('range', recent(30))">查询近 30 天</button>
    </div>
    <div v-if="filtered.length" class="table-footer">
      <span>共 {{ filtered.length }} 笔</span>
      <ElPagination v-model:current-page="page" v-model:page-size="size" :page-sizes="[10, 20, 50, 100]" :total="filtered.length" :pager-count="5" layout="sizes, prev, pager, next"/>
    </div>
  </section>
  <ElDialog v-model="showDetail" align-center width="550px" title="转账详情">
    <dl v-if="detail" class="details">
      <dt>交易时间</dt><dd>{{ formatTime(detail.time) }}</dd>
      <dt>转账数量</dt><dd>{{ directions[detail.direction] }} {{ decimal(detail.amount, detail.token.decimals) }} {{ detail.token.symbol }}</dd>
      <dt>发送方</dt><dd><AddressText :name="names.get(detail.from)" :address="detail.from" full/></dd>
      <dt>接收方</dt><dd><AddressText :name="names.get(detail.to)" :address="detail.to" full/></dd>
      <dt>代币合约</dt><dd><AddressText :address="detail.token.address" field="代币合约" full/></dd>
      <dt>交易哈希</dt><dd><AddressText :address="detail.hash" field="交易哈希" full/></dd>
    </dl>
    <template v-if="detail" #footer>
      <a class="btn primary" :href="'https://tronscan.org/#/transaction/' + detail.hash" target="_blank" rel="noopener noreferrer">在 TRONSCAN 查看 <ExternalLink :size="15"/></a>
    </template>
  </ElDialog>
</template>
