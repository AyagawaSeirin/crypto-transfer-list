<script setup lang="ts">
import { defineAsyncComponent, ref, shallowRef, useTemplateRef, onMounted, onUnmounted, watch } from 'vue'
import { ElConfigProvider, ElDialog, ElMessage, ElMessageBox } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn.mjs'
import { Moon, Sun, CircleHelp, Plus, SquarePen, Trash2, Wallet, TriangleAlert, X, RefreshCw } from '@lucide/vue'
import { label, chainOf, restoreWallets, type Wallet as WalletInfo } from './lib/wallet'
import { createTransferLoader, type Progress } from './lib/transfers'
import { formatTime, recent, type Period } from './lib/time'
import ChainLabel from './components/ChainLabel.vue'
import CopyButton from './components/CopyButton.vue'
import type { Transfer } from './lib/ledger'
import AddressText from './components/AddressText.vue'
import PeriodPicker from './components/PeriodPicker.vue'
import WalletImport from './components/WalletImport.vue'
import Records from './components/Records.vue'

const QuerySpeed = defineAsyncComponent(() => import('./components/QuerySpeed.vue'))
const storageKey = 'tronflow.wallets.v1'
function readWallets(): WalletInfo[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) || '[]')
    return restoreWallets(list)
  } catch { return [] }
}
const wallets = ref(readWallets())
const remember = ref(wallets.value.length > 0)
const period = ref<Period>(recent(7))
const apiKey = ref('')
const loadTransfers = createTransferLoader()
const reused = ref(0)
const records = shallowRef<Transfer[]>([])
const managing = ref(false)
const help = ref(false)
const dark = ref(false)
try { dark.value = localStorage.getItem('tronflow.theme') === 'dark' } catch { /* Storage is optional. */ }
watch(dark, enabled => {
  document.documentElement.classList.toggle('dark', enabled)
  try { localStorage.setItem('tronflow.theme', enabled ? 'dark' : 'light') } catch { /* session-only */ }
}, { immediate: true })
const importer = useTemplateRef('importer')
const progress = shallowRef<Progress>()
const errors = ref<Progress['failed']>([])
const stopped = ref(false)
const updated = ref('')
let controller: AbortController | undefined
function cancel() {
  controller?.abort()
  controller = undefined
  progress.value = undefined
  stopped.value = true
}
onUnmounted(cancel)
async function query(refresh = false) {
  cancel()
  stopped.value = false
  errors.value = []
  updated.value = ''
  reused.value = 0
  records.value = []
  if (wallets.value.length) progress.value = { completed: 0, count: 0, pages: 0, failed: [], reused: 0, waiting: false }
  const request = new AbortController()
  controller = request
  try {
    const result = await loadTransfers(wallets.value, period.value, request.signal, (status, rows) => {
      if (request.signal.aborted) return
      progress.value = status
      if (rows) records.value = rows
    }, { apiKey: apiKey.value, refresh })
    if (request.signal.aborted) return
    records.value = result.records
    errors.value = result.failed
    reused.value = result.reused
    if (wallets.value.length) updated.value = formatTime(Math.min(Date.now(), result.until))
  } catch {
    if (!request.signal.aborted) stopped.value = true
  } finally {
    if (controller === request) {
      progress.value = undefined
      controller = undefined
    }
  }
}
onMounted(() => query())
watch(apiKey, () => {
  if (progress.value || errors.value.length || stopped.value) query()
})
function save(list: WalletInfo[], range: Period, keep: boolean) {
  wallets.value = list
  remember.value = keep && !!list.length
  try {
    if (remember.value) localStorage.setItem(storageKey, JSON.stringify(list))
    else localStorage.removeItem(storageKey)
  } catch {
    remember.value = false
    ElMessage.warning('无法更新浏览器存储，请检查本地存储权限')
  }
  period.value = range
  managing.value = false
  query()
}
async function remove(wallet?: WalletInfo) {
  try {
    await ElMessageBox.confirm(wallet ? '确定从列表移除“' + label(wallet) + '”吗？' : '确定清空所有钱包和当前查询记录吗？',
      '移除钱包', { confirmButtonText: '确认移除', cancelButtonText: '取消', type: 'warning' })
  } catch { return }
  save(wallet ? wallets.value.filter(w => w.address !== wallet.address) : [], period.value, remember.value)
  managing.value = wallets.value.length > 0
}
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <header class="topbar">
      <div class="container bar-content">
        <button class="brand" @click="managing = false"><img src="/mark.svg" alt="" width="35" height="35"/>TronFlow</button>
        <nav>
          <button :class="{current: !managing}" @click="managing = false">交易总览</button>
          <button :class="{current: managing}" @click="managing = true">钱包管理</button>
        </nav>
        <div class="header-actions">
          <div class="networks"><ChainLabel chain="TRC20"/><ChainLabel chain="ERC20"/></div>
          <span class="divider"></span>
          <QuerySpeed v-model="apiKey"/>
          <button class="icon-btn" aria-label="使用帮助" title="使用帮助" @click="help = true"><CircleHelp :size="20"/></button>
          <button class="icon-btn" :aria-label="dark ? '浅色模式' : '深色模式'" :title="dark ? '浅色模式' : '深色模式'" @click="dark = !dark"><Sun v-if="dark" :size="20"/><Moon v-else :size="20"/></button>
        </div>
      </div>
    </header>
    <main class="container">
      <div class="heading">
        <div class="title-wrap">
          <h1>{{ managing ? '钱包管理' : wallets.length ? '资金概览' : '交易总览' }}</h1>
          <span class="count">{{ wallets.length }} 个钱包</span>
        </div>
        <div class="heading-actions">
          <PeriodPicker v-if="!managing" :model-value="period" @update:model-value="range => { period = range; query() }"/>
          <button v-else-if="wallets.length" class="btn" @click="importer?.show(true)"><SquarePen :size="16"/>批量编辑</button>
          <button class="btn primary import" @click="importer?.show()"><Plus :size="18" :stroke-width="2.3"/>导入钱包</button>
        </div>
      </div>
      <section v-show="managing" class="panel manage">
        <div v-if="!wallets.length" class="empty">
          <Wallet :size="36"/><strong>还没有导入钱包</strong>
          <p>每行粘贴一个地址，支持 TRC20 和 ERC20 混合导入。</p>
          <button class="btn primary" @click="importer?.show()">导入钱包</button>
        </div>
        <template v-else>
          <div class="manage-info">
            <span>{{ remember ? '钱包保存在此浏览器中' : '钱包仅在当前页面有效，刷新页面后清除' }}</span>
            <button class="text-btn negative" @click="remove()"><Trash2 :size="15"/>全部移除</button>
          </div>
          <div v-for="w in wallets" :key="w.address" class="wallet-row">
            <b class="name-line"><span>{{ w.name || '未命名钱包' }}</span><CopyButton v-if="w.name" :value="w.name" field="钱包名称"/></b>
            <ChainLabel :chain="chainOf(w.address)"/><AddressText :address="w.address" full/>
            <button class="icon-btn" title="移除钱包" aria-label="移除钱包" @click="remove(w)"><Trash2 :size="16"/></button>
          </div>
        </template>
      </section>
      <div v-show="!managing">
        <div v-if="progress" role="status" class="notice">
          <RefreshCw :size="16" class="spinning"/>
          <div class="progress-text">
            <span>{{ progress.waiting ? '接口限流，稍后自动重试' : '查询中' }} · 已完成 {{ progress.completed }}/{{ wallets.length }} 个钱包 · {{ progress.count }} 笔转账</span>
            <progress :value="progress.completed" :max="wallets.length"></progress>
          </div>
          <button class="text-btn" @click="cancel"><X :size="15"/>取消</button>
        </div>
        <div v-else-if="errors.length || stopped" role="alert" class="notice warning">
          <TriangleAlert :size="17"/>
          <div v-if="stopped">查询已停止，已保留收到的记录。</div>
          <details v-else>
            <summary>{{ errors.length }} 个钱包未查完，结果可能不完整。{{ errors[0].message }}</summary>
            <p v-for="error in errors" :key="error.wallet.address">{{ chainOf(error.wallet.address) }} · {{ label(error.wallet) }} · {{ error.message }}</p>
          </details>
          <button class="text-btn" @click="query()">继续查询</button>
        </div>
        <Records :records="records" :wallets="wallets" :dark="dark"
          :period="period" :loading="!!progress" :partial="!!errors.length || stopped" :updated="updated"
          @refresh="query(true)" @import="importer?.show()" @range="range => { period = range; query() }"/>
        <footer>TRON · TronGrid　/　Ethereum · Routescan<span v-if="updated"> · 查询截至 {{ updated }}</span><span v-if="reused"> · 已复用 {{ reused }} 个钱包的查询结果</span></footer>
      </div>
    </main>
    <WalletImport ref="importer" :period="period" :existing="wallets" :remember="remember" @save="save"/>
    <ElDialog v-model="help" title="使用帮助" width="535px" align-center>
      <div class="help">
        <h3>如何查询钱包？</h3>
        <p>点击「导入钱包」，每行粘贴一个地址，或粘贴名称和地址两列，支持 Markdown 表格。T 开头的地址查询 TRON 主网 TRC20，0x 加 40 位十六进制的地址统一查询以太坊主网 ERC20。仅凭地址无法区分其他 EVM 网络。选择日期后点击「开始查询」。多次导入会合并地址，可在「钱包管理」修改或移除。</p>
        <h3>如何查看收支？</h3>
        <p>按设备本地时间查询两条链的代币转账。选择链可同时筛选概览和明细。概览按单个代币合约统计，不同链的同名代币单独显示。所选钱包之间的转账归为内部转账，不计入收支。搜索及方向筛选只影响明细和导出。</p>
        <h3>如何核对交易？</h3>
        <p>点击记录可查看完整地址和代币合约，点击交易哈希可打开 TRONSCAN 或 Etherscan。相同符号可能对应不同代币，请核对合约。数据由 TronGrid 和 Routescan 提供，可能有延迟或限流。点击刷新可重新获取。</p>
        <h3>如何置顶查账？</h3>
        <p>在「转账记录」点击「置顶窗口」。保留主页面，切换到 Excel 后即可对照记录。点击数量可复制数值，展开记录可复制整行。不支持画中画的浏览器会打开普通小窗。</p>
        <h3>如何加快查询？</h3>
        <p>每页查完即显示。切换日期会复用本页已查过的范围，点击刷新可获取最新数据。可在「查询加速」临时使用自己的 TronGrid API Key 加速 TRC20 查询。</p>
        <h3>数据保存在哪里？</h3>
        <p>查询时浏览器按链向 TronGrid 或 Routescan 发送对应的地址和时间范围。钱包名只在本地使用，TronGrid API Key 仅发给 TronGrid。默认关闭页面后清除，勾选记住钱包后会保存在此浏览器，下次打开自动查询。无需连接钱包或提供私钥。</p>
      </div>
    </ElDialog>
  </ElConfigProvider>
</template>
