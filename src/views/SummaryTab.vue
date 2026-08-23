<script setup>
import { ref, computed } from 'vue'
import ProductPieChart from '../components/ProductPieChart.vue'
import LineChart from '../components/LineChart.vue'
import DeliveryTallySheet from '../components/DeliveryTallySheet.vue'
import { localToday, weekRange, addDaysStr } from '@/lib/dateRanges'

// week / day / mode are owned by Summary.vue so the URL can carry them; this
// view just passes them through to the shared tally sheet.
const props = defineProps({
    week: { type: String, default: () => localToday() },
    day: { type: String, default: () => localToday() },
    mode: { type: String, default: 'day' } // 'day' (editable) | 'week' (read-only)
})
const emit = defineEmits(['update:day', 'update:mode'])

// The shell owns the week, so Day mode may only roam inside it.
const weekBounds = computed(() => weekRange(props.week))

// The tally owns the network trip. It hands the anchor week's raw rows back on
// every successful fetch, so the charts below are fed by that same fetch rather
// than running one of their own.
const weekData = ref(null)

function onTallyLoaded(payload) {
    weekData.value = payload
}

// 'yyyy-MM-dd' -> local Date, never UTC-shifted
function formatDay(dateStr, options) {
    const dt = new Date(String(dateStr) + 'T00:00:00')
    if (isNaN(dt.getTime())) return dateStr
    return dt.toLocaleDateString(undefined, options)
}

const rangeLabel = computed(() => {
    if (!weekData.value) return ''
    const opts = { day: 'numeric', month: 'short' }
    return `${formatDay(weekData.value.range.start, opts)} – ${formatDay(weekData.value.range.end, opts)}`
})

const hasWeekRows = computed(() =>
    !!weekData.value &&
    (weekData.value.deliveries.length > 0 || weekData.value.subconDeliveries.length > 0)
)

/* ---------------------------------------------------------------- charts */
// Both charts describe the anchor WEEK, and are fed by the same fetch — no
// independent date filtering.
const deliverySourcePie = computed(() => {
    if (!weekData.value) return { labels: [], datasets: [{ data: [] }] }

    const totals = {}
    for (const d of [...weekData.value.deliveries, ...weekData.value.subconDeliveries]) {
        totals[d.product_id] = (totals[d.product_id] || 0) + (Number(d.quantity) || 0)
    }

    const shown = weekData.value.products
        .map(p => ({ name: p.name, total: totals[p.id] || 0 }))
        .filter(p => p.total > 0)

    return {
        labels: shown.map(p => p.name),
        datasets: [{ data: shown.map(p => p.total) }]
    }
})

const deliveryTrendLine = computed(() => {
    if (!weekData.value) return { labels: [], datasets: [] }

    const { start } = weekData.value.range
    const days = []
    for (let i = 0; i < 7; i++) days.push(addDaysStr(start, i))

    const inHouseMap = {}
    const subconMap = {}
    for (const key of days) {
        inHouseMap[key] = 0
        subconMap[key] = 0
    }

    for (const d of weekData.value.deliveries) {
        if (inHouseMap[d.delivery_date] !== undefined) inHouseMap[d.delivery_date] += Number(d.quantity) || 0
    }
    for (const d of weekData.value.subconDeliveries) {
        if (subconMap[d.delivery_date] !== undefined) subconMap[d.delivery_date] += Number(d.quantity) || 0
    }

    const inHouseData = days.map(d => inHouseMap[d])
    const subconData = days.map(d => subconMap[d])
    const totalData = days.map((d, i) => inHouseData[i] + subconData[i])

    return {
        labels: days.map(d => formatDay(d, { weekday: 'short', month: 'short', day: 'numeric' })),
        datasets: [
            {
                label: 'Total Deliveries',
                data: totalData,
                borderColor: 'rgba(255, 255, 255, 0.7)',
                backgroundColor: 'transparent',
                tension: 0.5,
                borderWidth: 3,
                borderCapStyle: 'round'
            },
            {
                label: 'In-house',
                data: inHouseData,
                borderColor: 'rgba(59, 130, 246, 1)',
                backgroundColor: 'transparent',
                tension: 0.5,
                borderWidth: 3,
                borderCapStyle: 'round'
            },
            {
                label: 'Subcontractor',
                data: subconData,
                borderColor: 'rgba(34, 197, 94, 1)',
                backgroundColor: 'transparent',
                tension: 0.5,
                borderWidth: 3,
                borderCapStyle: 'round'
            }
        ]
    }
})
</script>

<template>
    <div class="text-white space-y-8 xl:space-y-10">
        <!-- ============================================================ -->
        <!-- Delivery tally sheet                                         -->
        <!-- ============================================================ -->
        <DeliveryTallySheet source="all" :week="props.week" :day="props.day" :mode="props.mode"
            :day-min="weekBounds.start" :day-max="weekBounds.end"
            @update:day="emit('update:day', $event)" @update:mode="emit('update:mode', $event)"
            @loaded="onTallyLoaded" />

        <!-- Charts for the anchor week, fed by the same fetch -->
        <template v-if="hasWeekRows">
            <div class="rounded-2xl bg-white/5 p-6 xl:p-8">
                <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35] mb-2">
                    Week {{ rangeLabel }}
                </div>
                <ProductPieChart :data="deliverySourcePie" />
            </div>
            <div class="rounded-2xl bg-white/5 p-6 xl:p-8">
                <LineChart :data="deliveryTrendLine" />
            </div>
        </template>
    </div>
</template>
