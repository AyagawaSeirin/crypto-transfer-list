<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElDialog, ElCheckbox, ElMessage } from 'element-plus'
import { ClipboardPaste, Check, ShieldCheck } from '@lucide/vue'
import { parseWallets, chainOf, type Wallet } from '../lib/wallet'
import type { Period } from '../lib/time'
import PeriodPicker from './PeriodPicker.vue'

const props = defineProps<{ existing: Wallet[]; period: Period; remember: boolean }>()
const emit = defineEmits<{ save: [wallets: Wallet[], period: Period, remember: boolean] }>()
const open = ref(false)
const edit = ref(false)
const keep = ref(false)
const input = ref('')
const range = ref<Period>(props.period)
const result = computed(() => parseWallets(input.value))
const merged = computed(() => {
  const all = new Map((edit.value ? [] : props.existing).map(w => [w.address, w]))
  let repeats = result.value.duplicates
  for (const w of result.value.wallets) {
    if (all.has(w.address)) repeats++
    if (!all.has(w.address) || w.name) all.set(w.address, w)
  }
  const wallets = [...all.values()]
  const tron = wallets.filter(w => chainOf(w.address) === 'TRC20').length
  return { wallets, repeats, tron, ethereum: wallets.length - tron }
})
function show(editing = false) {
  edit.value = editing
  keep.value = props.remember
  input.value = editing ? props.existing.map(w => [w.name, w.address].filter(Boolean).join(' | ')).join('\n') : ''
  range.value = [...props.period]
  open.value = true
}
defineExpose({ show })

async function paste() {
  try {
    const text = await navigator.clipboard.readText()
    input.value += (input.value ? '\n' : '') + text
  } catch {
    ElMessage.info('请在输入框内使用系统粘贴功能')
  }
}
function submit() {
  if (!result.value.wallets.length || result.value.invalid.length) return
  emit('save', merged.value.wallets, range.value, keep.value)
  open.value = false
}
</script>

<template>
  <ElDialog v-model="open" :title="edit ? '批量编辑钱包' : '导入钱包'" width="590px" class="wallet-dialog" align-center :close-on-click-modal="false" destroy-on-close>
    <div class="field-heading">
      <label for="wallet-input">钱包地址</label>
      <button class="text-btn" @click="paste"><ClipboardPaste :size="15"/>粘贴</button>
    </div>
    <textarea id="wallet-input" v-model="input" rows="7" spellcheck="false"
      :placeholder="'每行一个地址，可混合粘贴 TRC20 和 ERC20 地址\n\nT…\n主钱包 | T…\n收款钱包    0x…'" />
    <div class="import-info">
      <span v-if="result.invalid.length" class="negative" role="alert">
        第 {{ result.invalid.slice(0, 8).join('、') }}{{ result.invalid.length > 8 ? ' 等' : '' }} 行地址无效，请检查后重试
      </span>
      <span v-else-if="result.wallets.length" class="positive"><Check :size="15"/>已识别 {{ result.wallets.length }} 个钱包{{ merged.repeats ? '，合并 ' + merged.repeats + ' 个重复地址' : '' }}。合计 TRC20 {{ merged.tron }} 个 · ERC20 {{ merged.ethereum }} 个</span>
      <span v-else>支持空格、制表符、竖线分隔，也可直接粘贴 Markdown 表格。</span>
    </div>
    <div class="field-heading range-field"><label>查询时间</label><PeriodPicker v-model="range"/></div>
    <ElCheckbox v-model="keep">在此设备记住钱包名称和地址</ElCheckbox>
    <p class="privacy"><ShieldCheck :size="15"/>T 开头的地址由 TronGrid 查询，0x 地址统一由 Routescan 查询以太坊主网。钱包名称只保留在本地。请勿输入私钥或助记词。</p>
    <template #footer>
      <button class="btn" @click="open = false">取消</button>
      <button class="btn primary" :disabled="!result.wallets.length || !!result.invalid.length" @click="submit">{{ edit ? '保存并查询' : '开始查询' }}</button>
    </template>
  </ElDialog>
</template>
