<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, onMounted, onUnmounted, watch } from 'vue'
import { ElConfigProvider, ElDialog, ElMessage, ElMessageBox, ElTooltip } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn.mjs'
import { Moon, Sun, CircleHelp, Plus, SquarePen, Trash2, Wallet, TriangleAlert, X, Info, RefreshCw } from '@lucide/vue'
import { label, validAddress, type Wallet as WalletInfo } from './lib/wallet'
import { loadTransfers, type Progress } from './lib/trongrid'
import { formatTime, recent, type Period } from './lib/time'
import { sampleTransfers, sampleWallets } from './lib/demo'
import type { Transfer } from './lib/ledger'
import AddressText from './components/AddressText.vue'
import PeriodPicker from './components/PeriodPicker.vue'
import WalletImport from './components/WalletImport.vue'
import Records from './components/Records.vue'

const storageKey = 'tronflow.wallets.v1'
function readWallets(): WalletInfo[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) || '[]')
    return Array.isArray(list) ? list.filter(w => w && typeof w.name === 'string' && validAddress(w.address)) : []
  } catch { return [] }
}
const wallets = ref(readWallets())
const remember = ref(wallets.value.length > 0)
const period = ref<Period>(recent(7))
const demo = computed(() => wallets.value.length === 0)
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
async function query() {
  cancel()
  stopped.value = false
  errors.value = []
  updated.value = ''
  if (demo.value) {
    records.value = sampleTransfers(period.value)
    return
  }
  records.value = []
  progress.value = { completed: 0, count: 0, pages: 0, failed: [] }
  const request = new AbortController()
  controller = request
  try {
    const result = await loadTransfers(wallets.value, period.value, request.signal, status => { progress.value = status })
    if (request.signal.aborted) return
    records.value = result.records
    errors.value = result.failed
    updated.value = formatTime(Date.now())
  } catch {
    if (!request.signal.aborted) stopped.value = true
  } finally {
    if (controller === request) {
      progress.value = undefined
      controller = undefined
    }
  }
}
onMounted(query)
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
    await ElMessageBox.confirm(wallet ? '确定从列表移除“' + label(wallet) + '”吗？' : '确定清空所有钱包并返回示例吗？',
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
          <span class="network" title="TRON 主网">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#ed3037" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true"><path d="m2 2 15 2.9 5 4-12 13.2L2 2Zm0 0 11 8 9-1.1M10 22.1 13 10l4-5.1"/></svg>
            TRC20
          </span>
          <span class="divider"></span>
          <button class="icon-btn" aria-label="使用帮助" title="使用帮助" @click="help = true"><CircleHelp :size="20"/></button>
          <button class="icon-btn" :aria-label="dark ? '浅色模式' : '深色模式'" :title="dark ? '浅色模式' : '深色模式'" @click="dark = !dark"><Sun v-if="dark" :size="20"/><Moon v-else :size="20"/></button>
        </div>
      </div>
    </header>
    <main class="container">
      <div class="heading">
        <div class="title-wrap">
          <h1>{{ managing ? '钱包管理' : '资金概览' }}</h1>
          <ElTooltip v-if="!managing && demo" content="当前展示模拟转账。点击导入钱包，查询真实链上记录。" placement="bottom" popper-class="explain">
            <button class="demo" @click="importer?.show()">示例数据 <Info :size="13"/></button>
          </ElTooltip>
          <span v-else class="count">{{ wallets.length }} 个钱包</span>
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
          <p>每行粘贴一个地址，或同时粘贴钱包名称和地址。</p>
          <button class="btn primary" @click="importer?.show()">导入钱包</button>
        </div>
        <template v-else>
          <div class="manage-info">
            <span>{{ remember ? '钱包保存在此浏览器中' : '钱包仅在当前页面有效，刷新页面后清除' }}</span>
            <button class="text-btn negative" @click="remove()"><Trash2 :size="15"/>全部移除</button>
          </div>
          <div v-for="w in wallets" :key="w.address" class="wallet-row">
            <b>{{ w.name || '未命名钱包' }}</b><AddressText :address="w.address" full/>
            <button class="icon-btn" title="移除钱包" aria-label="移除钱包" @click="remove(w)"><Trash2 :size="16"/></button>
          </div>
        </template>
      </section>
      <div v-show="!managing">
        <div v-if="progress" role="status" class="notice">
          <RefreshCw :size="16" class="spinning"/>
          <span>正在查询 {{ Math.min(progress.completed + 1, wallets.length) }}/{{ wallets.length }} 个钱包，已读取 {{ progress.pages }} 页、{{ progress.count }} 笔转账</span>
          <button class="text-btn" @click="cancel"><X :size="15"/>取消</button>
        </div>
        <div v-else-if="errors.length || stopped" role="alert" class="notice warning">
          <TriangleAlert :size="17"/>
          <div v-if="stopped">查询已中止，尚无完整结果。</div>
          <details v-else>
            <summary>{{ errors.length }} 个钱包未查完，结果可能不完整。{{ errors[0].message }}</summary>
            <p v-for="error in errors" :key="error.wallet.address">{{ label(error.wallet) }} · {{ error.message }}</p>
          </details>
          <button class="text-btn" @click="query">重新查询</button>
        </div>
        <Records :key="String(demo)" :records="records" :wallets="demo ? sampleWallets : wallets"
          :period="period" :loading="!!progress" :partial="!!errors.length || stopped" :demo="demo" :updated="updated"
          @refresh="query" @import="importer?.show()" @extend="period = recent(30); query()"/>
        <footer>{{ demo ? '当前为示例数据，导入钱包后查看真实转账' : '数据来自 TronGrid · 仅显示已确认的 TRC20 转账' }}<span v-if="updated"> · 更新于 {{ updated }}</span></footer>
      </div>
    </main>
    <WalletImport ref="importer" :period="period" :existing="wallets" :remember="remember" @save="save"/>
    <ElDialog v-model="help" title="使用帮助" width="535px" align-center>
      <div class="help">
        <h3>如何查询钱包？</h3>
        <p>点击「导入钱包」，每行粘贴一个 TRON 地址，或粘贴名称和地址两列。支持 Markdown 表格。选择日期后点击「开始查询」。多次导入会合并地址，可在「钱包管理」修改或移除。</p>
        <h3>如何查看收支？</h3>
        <p>按设备本地时间查询已确认的 TRC20 转账。概览按单个代币合约统计，跟随钱包和小额筛选。所选钱包之间的转账归为内部转账，不计入收支。搜索及方向筛选只影响明细和导出。</p>
        <h3>如何核对交易？</h3>
        <p>点击记录可查看完整地址和代币合约，点击真实交易哈希可打开 TRONSCAN。相同符号可能对应不同代币，请核对合约。数据由 TronGrid 提供，可能有延迟或限流。点击刷新可重新获取。</p>
        <h3>数据保存在哪里？</h3>
        <p>查询时浏览器向 TronGrid 发送地址和时间范围，钱包名仅在本地使用。默认关闭页面后清除，勾选记住钱包后会保存在此浏览器，下次打开自动查询。无需连接钱包或提供私钥。</p>
      </div>
    </ElDialog>
  </ElConfigProvider>
</template>
