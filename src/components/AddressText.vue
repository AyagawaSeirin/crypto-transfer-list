<script setup lang="ts">
import { ElTooltip } from 'element-plus'
import { short } from '../lib/wallet'
import CopyButton from './CopyButton.vue'
defineProps<{ address: string; name?: string; full?: boolean; field?: string }>()
</script>

<template>
  <span v-if="full && name" class="name-line">
    <span>{{ name }}</span><CopyButton :value="name" field="钱包名称"/>
  </span>
  <span class="address-wrap" :class="{ expanded: full, named: name && !full }">
    <ElTooltip :content="name ? name + ' · ' + address : address" :disabled="full" :show-after="250" placement="top" popper-class="address-tip">
      <span :class="{ mono: full || !name }">{{ full ? address : (name || short(address)) }}</span>
    </ElTooltip>
    <CopyButton v-if="name && !full" :value="name" field="钱包名称" compact-name/>
    <CopyButton :value="address" :field="field || '钱包地址'"/>
  </span>
</template>
