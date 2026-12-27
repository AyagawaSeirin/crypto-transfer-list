<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { ElSelect, ElOption, ElInput, ElSwitch, ElPagination, ElDialog, ElPopover, ElTooltip } from 'element-plus'
import {
  ArrowDownLeft, ArrowUpRight, ArrowRightLeft, ArrowRight, ArrowDown, ArrowUp, Search, Download,
  RefreshCw, ChevronDown, Settings2, ExternalLink, ListFilter, Inbox, Wallet, Coins, Pin, Layers,
} from '@lucide/vue'
import { classify, csv, decimal, directions, matches, explorer, ETH_USDT, ETH_USDC, USDC, USDT, type Direction, type Row, type Transfer } from '../lib/ledger'
import { short, label, chains, chainOf, type Chain, type Wallet as WalletInfo } from '../lib/wallet'
import { formatTime, recent, type Period } from '../lib/time'
import AddressText from './AddressText.vue'
import TokenIcon from './TokenIcon.vue'

const FlowSummary = defineAsyncComponent(() => import('./FlowSummary.vue'))
const FloatingRecords = defineAsyncComponent(() => import('./FloatingRecords.vue'))
const props = defineProps<{
  records: Transfer[]; wallets: WalletInfo[]; period: Period; dark: boolean;
  loading: boolean; partial: boolean; updated: string
}>()
defineEmits<{ refresh: []; import: []; range: [period: Period] }>()
const icons = { in: ArrowDownLeft, out: ArrowUpRight, internal: ArrowRightLeft }
const direction = ref<Direction | ''>('')
const wallet = ref('')
const chain = ref<Chain | ''>('')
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
const walletOptions = computed(() => props.wallets.filter(w => !chain.value || chainOf(w.address) === chain.value))
const scoped = computed(() => props.records.filter(r =>
  (!chain.value || chainOf(r.token.address) === chain.value) &&
  (!wallet.value || r.from === wallet.value || r.to === wallet.value)))
const priority = [USDT, ETH_USDT, USDC, ETH_USDC]
const tokens = computed(() => {
  const assets = new Map(scoped.value.map(r => [r.token.address, r.token]))
  if (!assets.size) {
    const source = chain.value || chainOf(wallet.value || walletOptions.value[0]?.address || '')
    const address = source === 'ERC20' ? ETH_USDT : USDT
    assets.set(address, { address, symbol: 'USDT', decimals: 6 })
  }
  const rank = (address: string) => priority.includes(address) ? priority.indexOf(address) : priority.length
  return [...assets.values()].sort((a, b) => rank(a.address) - rank(b.address) || a.symbol.localeCompare(b.symbol))
})
const currentToken = computed(() => tokens.value.find(t => t.address === (asset.value || overviewAsset.value)) || tokens.value[0])
function changeOverview(address: string) {
  overviewAsset.value = address
  if (asset.value) asset.value = address
}
const rows = computed(() => classify(scoped.value, new Set(wallet.value ? [wallet.value] : names.value.keys()), hideDust.value ? cutoff.value : '0'))
const filtered = computed(() => {
  const term = search.value.trim()
  const result = rows.value.filter(r =>
    (!direction.value || direction.value === r.direction) && (!asset.value || r.token.address === asset.value) &&
    (!term || matches(r, term, names.value)))
  return ascending.value ? result.reverse() : result
})
const pageRows = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value))
const filterActive = computed(() => chain.value || direction.value || search.value || hideDust.value || wallet.value || asset.value)
const validDraft = computed(() => /^\d+(?:\.\d+)?$/.test(draft.value) && /[1-9]/.test(draft.value))
watch([chain, search, direction, wallet, asset, ascending, hideDust, cutoff, size, () => props.period], () => { page.value = 1 })
watch(filtered, results => { page.value = Math.min(page.value, Math.max(1, Math.ceil(results.length / size.value))) })
watch(chain, value => {
  if (value && wallet.value && chainOf(wallet.value) !== value) wallet.value = ''
  if (value && asset.value && chainOf(asset.value) !== value) asset.value = ''
})
watch(names, map => {
  if (chain.value && !walletOptions.value.length) chain.value = ''
  if (!map.has(wallet.value)) wallet.value = ''
  if (!map.size) { reset(); overviewAsset.value = ''; ascending.value = false }
})
watch([tokens, () => props.loading], ([list]) => {
  if (!props.loading && !list.some(t => t.address === asset.value)) asset.value = ''
})
function reset() {
  chain.value = direction.value = search.value = wallet.value = asset.value = overviewAsset.value = ''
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
  <FlowSummary v-if="wallets.length" :busy="(loading || partial) && !scoped.length" :rows="rows" :tokens="tokens" :period="period" :token="currentToken" @change="changeOverview"/>
  <section class="panel records" :class="{unconfigured: !wallets.length}">
    <div class="records-top">
      <h2>转账记录 <span class="count">{{ filtered.length.toLocaleString() }} 笔</span></h2>
      <div class="utilities">
        <ElInput v-model="search" :disabled="!wallets.length" class="search" clearable placeholder="搜钱包、地址、数量或哈希" aria-label="搜索钱包、地址、数量或哈希" :prefix-icon="Search" />
        <button v-if="!wallets.length" class="btn pin" disabled><Pin :size="16"/><span>置顶窗口</span></button>
        <FloatingRecords v-else v-model:chain="chain" v-model:search="search" v-model:wallet="wallet" v-model:asset="asset" v-model:direction="direction"
          v-model:hide-dust="hideDust" v-model:ascending="ascending" :cutoff="cutoff" :rows="filtered" :wallets="walletOptions"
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
      <ElSelect v-model="chain" aria-label="按链筛选" class="chain-select" :suffix-icon="ChevronDown" placeholder="全部链" :empty-values="[null, undefined]">
        <template #prefix><Layers :size="16"/></template>
        <ElOption label="全部链" value=""/>
        <ElOption v-for="network in chains" :key="network" :label="network" :value="network"/>
      </ElSelect>
      <ElSelect v-model="wallet" filterable aria-label="按钱包筛选" class="filter-select" :suffix-icon="ChevronDown" placeholder="全部钱包" :empty-values="[null, undefined]">
        <template #prefix><Wallet :size="16"/></template>
        <ElOption label="全部钱包" value="" />
        <ElOption v-for="w in walletOptions" :key="w.address" :label="label(w)" :value="w.address">
          {{ label(w) }} <small>{{ chainOf(w.address) }} {{ w.name ? short(w.address, 4, 4) : '' }}</small>
        </ElOption>
      </ElSelect>
      <ElSelect v-model="asset" filterable aria-label="按币种筛选" class="filter-select asset-filter" :suffix-icon="ChevronDown" placeholder="全部币种" :empty-values="[null, undefined]">
        <template #prefix><Coins :size="16"/></template>
        <ElOption label="全部币种" value=""/>
        <ElOption v-for="token in tokens" :key="token.address" :label="chain ? token.symbol : token.symbol + ' · ' + chainOf(token.address)" :value="token.address">
          {{ token.symbol }} · {{ chainOf(token.address) }} <small>{{ short(token.address, 4, 4) }}</small>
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
            <th>币种 / 链</th><th class="num">转账数量</th><th>交易哈希</th>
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
              <span class="token-label"><TokenIcon :token="row.token"/><span class="coin-name"><b>{{ row.token.symbol }}</b><small>{{ chainOf(row.token.address) }}</small></span></span>
            </ElTooltip></td>
            <td :class="['num', row.direction]"><span>{{ row.direction === 'in' ? '+' : row.direction === 'out' ? '−' : '' }}{{ decimal(row.amount, row.token.decimals) }}</span></td>
            <td class="hash">
              <a class="hash-link mono" :href="explorer(row.hash).url" target="_blank" rel="noopener noreferrer" :title="'在 ' + explorer(row.hash).name + ' 查看'" @click.stop>{{ short(row.hash, 6, 4) }}<ExternalLink :size="13"/></a>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!wallets.length" class="empty first-import">
      <div class="empty-symbol"><Wallet :size="28"/></div>
      <strong>导入钱包，查看转账记录</strong>
      <p>支持 TRC20、ERC20 地址混合导入，可带钱包名称</p>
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
      <dt>网络</dt><dd>{{ chainOf(detail.token.address) === 'ERC20' ? 'Ethereum · ERC20' : 'TRON · TRC20' }}</dd>
      <dt>转账数量</dt><dd>{{ directions[detail.direction] }} {{ decimal(detail.amount, detail.token.decimals) }} {{ detail.token.symbol }}</dd>
      <dt>发送方</dt><dd><AddressText :name="names.get(detail.from)" :address="detail.from" full/></dd>
      <dt>接收方</dt><dd><AddressText :name="names.get(detail.to)" :address="detail.to" full/></dd>
      <dt>代币合约</dt><dd><AddressText :address="detail.token.address" field="代币合约" full/></dd>
      <dt>交易哈希</dt><dd><AddressText :address="detail.hash" field="交易哈希" full/></dd>
    </dl>
    <template v-if="detail" #footer>
      <a class="btn primary" :href="explorer(detail.hash).url" target="_blank" rel="noopener noreferrer">在 {{ explorer(detail.hash).name }} 查看 <ExternalLink :size="15"/></a>
    </template>
  </ElDialog>
</template>
