<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElDialog } from 'element-plus'
import { Zap } from '@lucide/vue'

const key = defineModel<string>({ required: true })
const open = ref(false)
const input = ref('')
const valid = computed(() => /^[a-zA-Z0-9_-]{12,128}$/.test(input.value) && !/^(0x)?[a-f0-9]{64}$/i.test(input.value))
function apply(value: string) {
  key.value = value
  input.value = ''
  open.value = false
}
</script>

<template>
  <button class="speed-btn" :class="{ enabled: key }" :title="key ? '已启用查询加速' : '查询加速'" aria-label="查询加速" @click="open = true">
    <Zap :size="17"/><span>{{ key ? '加速已开启' : '查询加速' }}</span>
  </button>
  <ElDialog v-model="open" title="TRC20 批量查询加速" width="466px" align-center destroy-on-close @closed="input = ''">
    <div class="help">
      <p>仅适用于 TRON 主网。默认使用公共额度，每秒约查一页。钱包较多时，可使用自己的 <a href="https://www.trongrid.io/" target="_blank" rel="noopener noreferrer">TronGrid API Key</a> 提高请求频率。实际速度取决于可用额度。</p>
      <label for="query-key">{{ key ? '替换当前 API Key' : 'TronGrid API Key（选填）' }}</label>
      <input id="query-key" v-model.trim="input" type="password" autocomplete="off" spellcheck="false" placeholder="仅填写 TronGrid API Key" @keydown.enter="valid && apply(input)" />
      <p class="key-note">仅保留在当前页面内存中，随查询发给 TronGrid。刷新或关闭页面后清除。请勿输入钱包私钥或助记词。</p>
    </div>
    <template #footer>
      <button v-if="key" class="btn" @click="apply('')">关闭加速</button>
      <button v-else class="btn" @click="open = false">取消</button>
      <button class="btn primary" :disabled="!valid" @click="apply(input)">启用加速</button>
    </template>
  </ElDialog>
</template>
