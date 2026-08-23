<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { localToday, weekRange } from '@/lib/dateRanges'
import InHouseTab from './InHouseTab.vue'
import SubcontractorTab from './SubcontractorTab.vue'
import SummaryTab from './SummaryTab.vue'

const route = useRoute()
const router = useRouter()

const tabs = ['Summary', 'In-house', 'Subcon']
const tabComponents = {
  'Summary': SummaryTab,
  'In-house': InHouseTab,
  'Subcon': SubcontractorTab
}
const activeTab = ref('Summary')

// Gross Sales functionality
const selectedSaturday = ref(localToday())
const grossSalesTotal = ref({ all: 0, inhouse: 0, subcon: 0 })
const grossCostTotal = ref({ all: 0, inhouse: 0, subcon: 0 })
const profitTotal = ref({ all: 0, inhouse: 0, subcon: 0 })
const salesView = ref('all') // 'all', 'inhouse', 'subcon'
// SummaryTab's own state, owned here so the URL can carry it.
const selectedDay = ref(localToday())
const summaryMode = ref('day') // 'day' (editable tally) or 'week' (read-only)
const loading = ref(false)
const errorMsg = ref('')
// Only true once a fetch has actually succeeded — until then the ₱ figures are
// placeholders, and rendering them as real money would be a lie.
const hasData = ref(false)

// --- Shareable URL state -----------------------------------------------------
// ?week=yyyy-MM-dd, ?view=all|inhouse|subcon, ?tab=summary|inhouse|subcon,
// ?day=yyyy-MM-dd, ?mode=day|week (the last two drive SummaryTab's tally).
// Params matching the defaults are omitted to keep URLs clean.
const SALES_VIEWS = ['all', 'inhouse', 'subcon']
const SUMMARY_MODES = ['day', 'week']
const TAB_SLUGS = { summary: 'Summary', inhouse: 'In-house', subcon: 'Subcon' }
const TAB_TO_SLUG = { 'Summary': 'summary', 'In-house': 'inhouse', 'Subcon': 'subcon' }
const DEFAULT_SALES_VIEW = 'all'
const DEFAULT_TAB = 'Summary'
const DEFAULT_MODE = 'day'
const defaultSaturday = weekRange(localToday()).saturday
const defaultDay = localToday()

// Read once at setup — the refs drive all state from here on, so no route watcher.
function initFromQuery() {
  const q = route.query
  const week = Array.isArray(q.week) ? q.week[0] : q.week
  const view = Array.isArray(q.view) ? q.view[0] : q.view
  const tab = Array.isArray(q.tab) ? q.tab[0] : q.tab
  const day = Array.isArray(q.day) ? q.day[0] : q.day
  const mode = Array.isArray(q.mode) ? q.mode[0] : q.mode

  if (typeof week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(week)) {
    selectedSaturday.value = weekRange(week).saturday
  }
  if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    selectedDay.value = day
  }
  if (SUMMARY_MODES.includes(mode)) summaryMode.value = mode
  if (SALES_VIEWS.includes(view)) salesView.value = view
  if (typeof tab === 'string' && TAB_SLUGS[tab]) activeTab.value = TAB_SLUGS[tab]
}

function syncQuery() {
  const query = { ...route.query }

  if (selectedSaturday.value === defaultSaturday) delete query.week
  else query.week = selectedSaturday.value

  if (salesView.value === DEFAULT_SALES_VIEW) delete query.view
  else query.view = salesView.value

  if (activeTab.value === DEFAULT_TAB) delete query.tab
  else query.tab = TAB_TO_SLUG[activeTab.value]

  if (selectedDay.value === defaultDay) delete query.day
  else query.day = selectedDay.value

  if (summaryMode.value === DEFAULT_MODE) delete query.mode
  else query.mode = summaryMode.value

  // Skip no-op navigations (Vue Router rejects duplicate locations).
  const norm = (q) => JSON.stringify(Object.keys(q).sort().map(k => [k, q[k]]))
  if (norm(query) === norm(route.query)) return
  router.replace({ query }).catch(() => {})
}

// The page has one date control, so SummaryTab's day has to live inside the
// week it picks: today when that falls in range, otherwise the week's first day.
function clampDayToWeek() {
  const { start, end } = weekRange(selectedSaturday.value)
  if (selectedDay.value >= start && selectedDay.value <= end) return
  const today = localToday()
  selectedDay.value = (today >= start && today <= end) ? today : start
}

initFromQuery()
// Snap before the watcher exists so the initial normalisation cannot double-fetch.
selectedSaturday.value = weekRange(selectedSaturday.value).saturday
clampDayToWeek()

const week = computed(() => weekRange(selectedSaturday.value))

// 'yyyy-MM-dd' -> local Date, never UTC-shifted
function formatDay(dateStr, options) {
  const dt = new Date(String(dateStr) + 'T00:00:00')
  if (isNaN(dt.getTime())) return dateStr
  return dt.toLocaleDateString(undefined, options)
}

const weekLabel = computed(() =>
  formatDay(selectedSaturday.value, { month: 'short', day: 'numeric', year: 'numeric' })
)

const weekRangeLabel = computed(() => {
  const opts = { day: 'numeric', month: 'short' }
  return `${formatDay(week.value.start, opts)} – ${formatDay(week.value.end, opts)}`
})

const scopeLabel = computed(() => {
  if (salesView.value === 'inhouse') return 'In-house only'
  if (salesView.value === 'subcon') return 'Subcontractor only'
  return 'All deliveries'
})

function peso(n) {
  return '₱' + (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })
}

function sumSales(rows = [], priceMap = {}) {
  return rows.reduce((total, row) => {
    const qty = +row.quantity || 0
    const price = priceMap[row.product_id] || 0
    return total + qty * price
  }, 0)
}

function sumCosts(rows = [], type = 'inhouse') {
  return rows.reduce((total, row) => {
    const qty = +row.quantity || 0
    let costPrice = 0

    if (type === 'inhouse') {
      // For in-house deliveries, use price_per_unit from products
      costPrice = row.products?.price_per_unit || 0
    } else {
      // For subcon deliveries, use price_snapshot or subcon_price from products
      costPrice = row.price_snapshot || row.products?.subcon_price || 0
    }

    return total + qty * costPrice
  }, 0)
}

async function fetchGrossSales() {
  loading.value = true
  errorMsg.value = ''
  const { start, end } = weekRange(selectedSaturday.value)

  try {
    // Fetch client prices for sales calculation
    const { data: clientPrices, error: priceErr } = await supabase
      .from('client_product_prices')
      .select('product_id, price')

    if (priceErr) {
      console.error('Price fetch error:', priceErr)
      errorMsg.value = `Could not load client prices: ${priceErr.message}`
      return
    }

    const clientPriceMap = {}
    for (const entry of clientPrices || []) {
      if (!clientPriceMap[entry.product_id]) {
        clientPriceMap[entry.product_id] = parseFloat(entry.price)
      }
    }

    // Fetch deliveries with product cost information
    const { data: inhouse, error: inErr } = await supabase
      .from('deliveries')
      .select('product_id, quantity, delivery_date, products(price_per_unit)')
      .gte('delivery_date', start)
      .lte('delivery_date', end)

    const { data: subcon, error: subErr } = await supabase
      .from('subcon_deliveries')
      .select('product_id, quantity, delivery_date, price_snapshot, products(subcon_price)')
      .gte('delivery_date', start)
      .lte('delivery_date', end)

    if (inErr || subErr) {
      console.error('Delivery fetch error:', inErr || subErr)
      errorMsg.value = `Could not load deliveries: ${(inErr || subErr).message}`
      return
    }

    // Calculate gross sales (using client prices)
    const inhouseSales = sumSales(inhouse, clientPriceMap)
    const subconSales = sumSales(subcon, clientPriceMap)

    grossSalesTotal.value = {
      all: inhouseSales + subconSales,
      inhouse: inhouseSales,
      subcon: subconSales
    }

    // Calculate gross costs (using cost prices)
    const inhouseCosts = sumCosts(inhouse, 'inhouse')
    const subconCosts = sumCosts(subcon, 'subcon')

    grossCostTotal.value = {
      all: inhouseCosts + subconCosts,
      inhouse: inhouseCosts,
      subcon: subconCosts
    }

    // Calculate gross margin (sales - production pay)
    profitTotal.value = {
      all: grossSalesTotal.value.all - grossCostTotal.value.all,
      inhouse: grossSalesTotal.value.inhouse - grossCostTotal.value.inhouse,
      subcon: grossSalesTotal.value.subcon - grossCostTotal.value.subcon
    }

    hasData.value = true
  } catch (error) {
    console.error('Error fetching financial data:', error)
    errorMsg.value = `Could not load financial data: ${error?.message || error}`
  } finally {
    loading.value = false
  }
}

// Watchers and lifecycle
watch(selectedSaturday, async (value) => {
  // Snapping re-triggers this watcher; the snapped run is the one that fetches.
  const snapped = weekRange(value).saturday
  if (snapped !== value) {
    selectedSaturday.value = snapped
    return
  }
  clampDayToWeek()
  syncQuery()
  await fetchGrossSales()
})

watch(salesView, syncQuery)
watch(activeTab, syncQuery)
watch(selectedDay, syncQuery)
watch(summaryMode, syncQuery)

// The shell owns the week for every tab. SummaryTab additionally gets the
// day/mode it drives through the URL, v-model-ish.
const tabBindings = computed(() => {
  if (activeTab.value !== 'Summary') return { week: selectedSaturday.value }
  return {
    week: selectedSaturday.value,
    day: selectedDay.value,
    mode: summaryMode.value,
    'onUpdate:day': (value) => { selectedDay.value = value },
    'onUpdate:mode': (value) => { summaryMode.value = value }
  }
})

const tabAccent = {
  'Summary': {
    on: 'bg-[rgba(74,222,128,.14)] border-[rgba(74,222,128,.45)] text-[#86efac]',
    ring: 'focus-visible:ring-green-400'
  },
  'In-house': {
    on: 'bg-[rgba(96,165,250,.14)] border-[rgba(96,165,250,.45)] text-[#93c5fd]',
    ring: 'focus-visible:ring-blue-400'
  },
  'Subcon': {
    on: 'bg-[rgba(192,132,252,.14)] border-[rgba(192,132,252,.45)] text-[#d8b4fe]',
    ring: 'focus-visible:ring-purple-400'
  }
}

onMounted(fetchGrossSales)
</script>

<template>
  <div class="px-6 pt-6 pb-24 space-y-6 xl:space-y-8 text-white">
    <!-- ============================================================ -->
    <!-- Page header — the ONE date control for all three tabs        -->
    <!-- ============================================================ -->
    <div
      class="rounded-[20px] border border-white/[.12] bg-[#0d1214] px-[22px] py-[18px] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="min-w-0">
        <h1 class="text-[22px] font-black tracking-[-.02em]">Summary</h1>
        <p class="text-xs text-white/40">
          Week of {{ weekRangeLabel }} · week ending {{ weekLabel }}
        </p>
      </div>
      <div class="flex items-center gap-2.5">
        <label for="summary-week" class="text-[13px] font-bold text-white/55 whitespace-nowrap">
          Week ending
        </label>
        <input id="summary-week" type="date" v-model="selectedSaturday"
          class="bg-white/[.04] border border-white/[.14] text-white/80 text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] outline-none focus-visible:ring-2 focus-visible:ring-green-400" />
      </div>
    </div>

    <!-- Fetch Error Banner -->
    <div v-if="errorMsg"
      class="rounded-[20px] border border-red-500/40 bg-red-900/30 px-[22px] py-4 flex items-center justify-between gap-4">
      <p class="text-sm text-red-300">{{ errorMsg }}</p>
      <button @click="fetchGrossSales"
        class="text-xs font-bold text-red-200 bg-red-500/20 hover:bg-red-500/30 px-3 rounded-lg transition whitespace-nowrap min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
        Retry
      </button>
    </div>

    <!-- ============================================================ -->
    <!-- Financials                                                   -->
    <!-- ============================================================ -->
    <div class="rounded-[20px] border border-white/[.12] bg-[#0b0f11] overflow-hidden" :aria-busy="loading">
      <div
        class="px-[22px] py-[15px] border-b border-white/[.07] bg-[#0d1214] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-[15px] font-black tracking-[-.01em]">Gross sales</div>
          <div class="text-xs text-white/40">{{ scopeLabel }} · week ending {{ weekLabel }}</div>
        </div>
        <div class="flex gap-2">
          <button v-for="type in ['all', 'inhouse', 'subcon']" :key="type" @click="salesView = type"
            :aria-pressed="salesView === type" :class="[
              'rounded-full border px-4 min-h-[44px] text-[13px] font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400',
              salesView === type
                ? 'bg-[rgba(74,222,128,.14)] border-[rgba(74,222,128,.45)] text-[#86efac]'
                : 'bg-white/[.04] border-white/[.14] text-white/60 hover:bg-white/[.08]'
            ]">
            {{ type === 'all' ? 'All' : type === 'inhouse' ? 'In-House' : 'Subcon' }}
          </button>
        </div>
      </div>

      <!-- KPI cards -->
      <div class="px-[22px] py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="px-[15px] py-[13px] rounded-[14px] bg-white/[.03] border border-white/[.07] flex flex-col gap-1">
          <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">Sales</div>
          <div class="text-2xl font-black tracking-[-.02em] tabular-nums"
            :class="hasData && !loading ? 'text-[#93c5fd]' : 'text-white/30'">
            <span v-if="loading">Loading…</span>
            <span v-else-if="!hasData">—</span>
            <span v-else>{{ peso(grossSalesTotal[salesView]) }}</span>
          </div>
          <div class="text-[11px] text-white/[.35]">At client prices</div>
        </div>

        <div class="px-[15px] py-[13px] rounded-[14px] bg-white/[.03] border border-white/[.07] flex flex-col gap-1">
          <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">Cost</div>
          <div class="text-2xl font-black tracking-[-.02em] tabular-nums"
            :class="hasData && !loading ? 'text-[#fca5a5]' : 'text-white/30'">
            <span v-if="loading">Loading…</span>
            <span v-else-if="!hasData">—</span>
            <span v-else>{{ peso(grossCostTotal[salesView]) }}</span>
          </div>
          <div class="text-[11px] text-white/[.35]">Production pay</div>
        </div>

        <div
          class="lg:col-span-2 px-[15px] py-[13px] rounded-[14px] bg-[rgba(74,222,128,.08)] border border-[rgba(74,222,128,.22)] flex flex-col gap-1">
          <div class="text-[11px] font-bold tracking-[.1em] uppercase text-[rgba(134,239,172,.6)]">
            Gross Margin (product level)
          </div>
          <div class="text-[32px] leading-tight font-black tracking-[-.02em] tabular-nums" :class="[
            hasData && !loading ? (profitTotal[salesView] >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]') : 'text-white/30'
          ]">
            <span v-if="loading">Loading…</span>
            <span v-else-if="!hasData">—</span>
            <span v-else>
              {{ profitTotal[salesView] >= 0 ? '+' : '' }}{{ peso(profitTotal[salesView]) }}
            </span>
          </div>
          <div class="text-[11px] text-white/[.35]">
            Sales at client prices − production pay. Full P&amp;L is on the Admin panel.
          </div>
        </div>
      </div>

      <!-- Financial Breakdown -->
      <div v-if="salesView === 'all' && hasData"
        class="px-[22px] pb-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-white/[.07] pt-4">
        <div class="rounded-[14px] bg-white/[.03] border border-white/[.07] p-4">
          <h3 class="text-[11px] font-bold tracking-[.1em] uppercase text-[#93c5fd] mb-3">In-house</h3>
          <div class="space-y-2 text-sm">
            <div class="flex justify-between">
              <span class="text-white/50">Sales</span>
              <span class="text-[#93c5fd] font-bold tabular-nums">{{ peso(grossSalesTotal.inhouse) }}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-white/50">Cost</span>
              <span class="text-[#fca5a5] font-bold tabular-nums">{{ peso(grossCostTotal.inhouse) }}</span>
            </div>
            <div class="flex justify-between pt-2 border-t border-white/[.07]">
              <span class="text-white font-bold">Margin</span>
              <span class="font-black tabular-nums"
                :class="profitTotal.inhouse >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'">
                {{ profitTotal.inhouse >= 0 ? '+' : '' }}{{ peso(profitTotal.inhouse) }}
              </span>
            </div>
          </div>
        </div>

        <div class="rounded-[14px] bg-white/[.03] border border-white/[.07] p-4">
          <h3 class="text-[11px] font-bold tracking-[.1em] uppercase text-[#d8b4fe] mb-3">Subcontractor</h3>
          <div class="space-y-2 text-sm">
            <div class="flex justify-between">
              <span class="text-white/50">Sales</span>
              <span class="text-[#93c5fd] font-bold tabular-nums">{{ peso(grossSalesTotal.subcon) }}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-white/50">Cost</span>
              <span class="text-[#fca5a5] font-bold tabular-nums">{{ peso(grossCostTotal.subcon) }}</span>
            </div>
            <div class="flex justify-between pt-2 border-t border-white/[.07]">
              <span class="text-white font-bold">Margin</span>
              <span class="font-black tabular-nums"
                :class="profitTotal.subcon >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'">
                {{ profitTotal.subcon >= 0 ? '+' : '' }}{{ peso(profitTotal.subcon) }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Tabs -->
    <div class="flex flex-wrap gap-2">
      <button v-for="tab in tabs" :key="tab" @click="activeTab = tab"
        :aria-current="activeTab === tab ? 'page' : undefined" :class="[
          'flex-1 sm:flex-none rounded-full border px-5 min-h-[44px] text-[13px] font-bold transition focus:outline-none focus-visible:ring-2',
          tabAccent[tab].ring,
          activeTab === tab ? tabAccent[tab].on : 'bg-white/[.04] border-white/[.14] text-white/60 hover:bg-white/[.08]'
        ]">
        {{ tab }}
      </button>
    </div>

    <!-- Tab Contents -->
    <div>
      <KeepAlive>
        <component :is="tabComponents[activeTab]" v-bind="tabBindings" />
      </KeepAlive>
    </div>
  </div>
</template>
