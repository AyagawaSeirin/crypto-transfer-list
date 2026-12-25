<script setup lang="ts">
import { CalendarDays, ChevronDown } from '@lucide/vue'
import { h } from 'vue'
import { ElDatePicker } from 'element-plus'
import { recent, dateKey, midnight, type Period } from '../lib/time'
const calendarIcon = { render: () => h(CalendarDays) }
const period = defineModel<Period>({ required: true })
const shortcuts = [
  { text: '今天', value: () => recent(1).map(midnight) },
  { text: '近 7 天', value: () => recent(7).map(midnight) },
  { text: '近 30 天', value: () => recent(30).map(midnight) },
  { text: '近 90 天', value: () => recent(90).map(midnight) },
]
function setMobileDate(event: Event, side: 0 | 1) {
  const input = event.target as HTMLInputElement
  const next: Period = [...period.value]
  next[side] = input.value
  if (!input.value || input.value > dateKey(new Date()) || next[1] < next[0]) {
    input.value = period.value[side]
    return
  }
  period.value = next
}
</script>

<template>
  <div class="date-range">
    <ElDatePicker
      v-model="period" type="daterange" value-format="YYYY-MM-DD" range-separator="—"
      :shortcuts="shortcuts" :disabled-date="(d: Date) => d.getTime() > Date.now()"
      :clearable="false" :editable="false" :prefix-icon="calendarIcon"
      start-placeholder="开始日期" end-placeholder="结束日期"
    />
    <ChevronDown class="picker-down" :size="15"/>
  </div>
  <div class="date-mobile">
    <CalendarDays :size="16" />
    <input type="date" aria-label="开始日期" :value="period[0]" :max="period[1]" @change="setMobileDate($event, 0)" />
    <span>至</span>
    <input type="date" aria-label="结束日期" :value="period[1]" :min="period[0]" :max="dateKey(new Date())" @change="setMobileDate($event, 1)" />
  </div>
</template>
