<script setup lang="ts">
import { ClipboardType, Copy } from '@lucide/vue'
import { ElMessage } from 'element-plus'

const props = defineProps<{ value: string; field: string; compactName?: boolean }>()

async function copy() {
  try {
    await navigator.clipboard.writeText(props.value)
    ElMessage.success('已复制' + props.field)
  } catch {
    ElMessage.info('请手动复制' + props.field)
  }
}
</script>

<template>
  <button class="copy" :title="'复制' + field" :aria-label="'复制' + field" @click.stop="copy">
    <ClipboardType v-if="compactName" :size="15"/><Copy v-else :size="14"/>
  </button>
</template>
