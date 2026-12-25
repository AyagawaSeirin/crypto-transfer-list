<script setup lang="ts">
import { Copy } from '@lucide/vue'
import { ElMessage, ElTooltip } from 'element-plus'
import { short } from '../lib/wallet'
const props = defineProps<{ address: string; name?: string; full?: boolean }>()
async function copy() {
  try {
    await navigator.clipboard.writeText(props.address)
    ElMessage.success('已复制到剪贴板')
  } catch {
    ElMessage.info('请手动复制完整内容')
  }
}
</script>

<template>
  <span class="address-wrap" :class="{ expanded: full }">
    <ElTooltip :content="address" :disabled="full" :show-after="250" placement="top" popper-class="address-tip">
      <span :class="{ mono: full || !name }">{{ full ? address : (name || short(address)) }}</span>
    </ElTooltip>
    <button class="copy" :aria-label="'复制 ' + address" @click.stop="copy"><Copy :size="14"/></button>
  </span>
</template>
