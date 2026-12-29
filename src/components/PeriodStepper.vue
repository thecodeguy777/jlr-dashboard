<template>
    <!-- One payroll period at a time: arrows to step, tap the dates to jump to any day -->
    <div class="flex w-full items-center gap-1 rounded-[14px] border border-white/[.12] bg-white/[.04] p-1 sm:w-auto">
        <button type="button" aria-label="Previous period" :disabled="!period" @click="step(-1)" :class="arrowClass">
            <ChevronLeft class="h-5 w-5" />
        </button>
        <div
            class="relative flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[10px] px-3 focus-within:ring-2 focus-within:ring-green-400 sm:min-w-[190px]">
            <span class="whitespace-nowrap text-[14px] font-bold text-white">{{ period ? periodLabel(period) : '…' }}</span>
            <span v-if="period" class="text-[12px] text-white/55">{{ note }}</span>
            <input type="date" :value="modelValue" aria-label="Pick a date in the payroll period"
                class="absolute inset-0 h-full w-full cursor-pointer opacity-0" @click="openPicker" @change="onPick" />
        </div>
        <button type="button" aria-label="Next period" :disabled="!canNext" @click="step(1)" :class="arrowClass">
            <ChevronRight class="h-5 w-5" />
        </button>
    </div>
</template>

<script setup>
import { computed } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { localToday, addDaysStr } from '@/lib/dateRanges'
import { periodLabel } from '@/lib/payrollPeriod'

const props = defineProps({
    modelValue: { type: String, required: true }, // any 'yyyy-MM-dd' that resolves to the period
    period: { type: Object, default: null } // from resolveReportPeriod
})
const emit = defineEmits(['update:modelValue'])

const arrowClass = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-25 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400'

const note = computed(() => `${props.period.days} days`)

// On the count day itself today already belongs to the next period, so that one
// stays reachable for entering today's deliveries.
const canNext = computed(() => !!props.period && props.period.end < localToday())

function step(dir) {
    // A period's first day is the count that closed the one before it
    emit('update:modelValue', dir < 0 ? props.period.start : addDaysStr(props.period.count, 1))
}

function onPick(event) {
    const value = event.target.value
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) emit('update:modelValue', value)
}

function openPicker(event) {
    // Desktop browsers only open the calendar from its icon, which is invisible here
    try { event.target.showPicker?.() } catch { /* not allowed here: typing still works */ }
}
</script>
