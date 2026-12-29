<script setup>
import { ref, watch, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { supabase } from '../lib/supabase'
import { localToday, addDaysStr } from '../lib/dateRanges'
import { resolveReportPeriod, periodLabel } from '../lib/payrollPeriod'
import { loadSubconPrices, resolveSubconPrice } from '../lib/subconPricing'
import DeliveryForm from './DeliveryForm.vue'
import DeliveryCard from './DeliveryCard.vue'
import SummaryCard from './SummaryCard.vue'
import PeriodStepper from './PeriodStepper.vue'
import { Plus, } from 'lucide-vue-next'

// Routing
const router = useRouter()
const route = useRoute()

// States
const showForm = ref(false)
const isSubmitting = ref(false)
const isLoading = ref(false)
const errorMsg = ref('')
const deliveryTypeFilter = ref('all')

// Payroll period: from one stock count to the day before the next, same as Payroll
const defaultDate = localToday()
const selectedDate = ref(defaultDate)
const period = ref(null)

// Data
const products = ref([])
// Per-subcon rate index, loaded once with the products — never per row.
const subconPrices = ref({})
const formData = ref(initFormData())
const deliveries = ref([])

// URL State
const FILTERS = ['all', 'inhouse', 'subcon']
const DEFAULT_FILTER = 'all'

// Read once at setup — the refs drive all state from here on, so no route watcher.
function initFromQuery() {
  const q = route.query
  const week = Array.isArray(q.week) ? q.week[0] : q.week
  const filter = Array.isArray(q.filter) ? q.filter[0] : q.filter

  if (typeof week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(week)) {
    selectedDate.value = week
  }
  if (FILTERS.includes(filter)) deliveryTypeFilter.value = filter
}

function syncQuery() {
  const query = { ...route.query }

  if (selectedDate.value !== defaultDate) query.week = selectedDate.value
  else delete query.week

  if (deliveryTypeFilter.value === DEFAULT_FILTER) delete query.filter
  else query.filter = deliveryTypeFilter.value

  // Skip no-op navigations (Vue Router rejects duplicate locations).
  const norm = (q) => JSON.stringify(Object.keys(q).sort().map(k => [k, q[k]]))
  if (norm(query) === norm(route.query)) return
  router.replace({ query }).catch(() => {})
}

initFromQuery()

// Computed Deliveries
const filteredDeliveries = computed(() =>
  deliveries.value.filter(d => deliveryTypeFilter.value === 'all' || d.type === deliveryTypeFilter.value)
)

const totalSingleWalledDelivered = computed(() =>
  filteredDeliveries.value
    .filter(d => d.products?.category === 'Single Walled')
    .reduce((sum, d) => sum + (d.quantity || 0), 0)
)

const totalDoubleWalledDelivered = computed(() =>
  filteredDeliveries.value
    .filter(d => d.products?.category === 'Double Walled')
    .reduce((sum, d) => sum + (d.quantity || 0), 0)
)

const totalDeliveries = computed(() =>
  filteredDeliveries.value
    .filter(d => ['Single Walled', 'Double Walled'].includes(d.products?.category))
    .reduce((sum, d) => sum + (d.quantity || 0), 0)
)

const dailyCategoryTotals = computed(() => {
  const map = {}
  filteredDeliveries.value.forEach(({ delivery_date, products, quantity }) => {
    const category = products?.category
    if (!map[delivery_date]) map[delivery_date] = { single: 0, double: 0 }
    if (category === 'Single Walled') map[delivery_date].single += quantity || 0
    if (category === 'Double Walled') map[delivery_date].double += quantity || 0
  })
  return map
})


const groupedDeliveries = computed(() => {
  const map = {}

  filteredDeliveries.value.forEach(d => {
    const {
      delivery_date,
      name = 'Unknown',
      id,
      products,
      product_id,
      quantity,
      type,
      worker_id,
      subcon_id
    } = d

    if (!map[delivery_date]) map[delivery_date] = {}
    if (!map[delivery_date][name]) map[delivery_date][name] = []

    map[delivery_date][name].push({
      id,
      product: products?.name || 'Unknown',
      product_id,
      quantity: quantity || 0,
      editedQty: quantity || 0,
      editedProductId: product_id,
      type,
      worker_id,
      subcon_id
    })
  })

  return Object.entries(map)
    .sort((a, b) => new Date(b[0]) - new Date(a[0]))
    .map(([date, workers]) => ({
      date,
      workers: Object.entries(workers)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, deliveries]) => {
          const first = deliveries[0] || {}
          return {
            name,
            id: first.type === 'inhouse' ? first.worker_id : first.subcon_id,
            type: first.type,
            deliveries
          }
        })
    }))
})




// Realtime — this page owns its own week-scoped subscription so that inserts
// elsewhere refresh the SAME dataset the dashboard renders (in-house + subcon).
let channel = null
let refreshTimer = null

function scheduleRefresh() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => { refreshWeek({ silent: true }) }, 500)
}

// Lifecycle
onMounted(async () => {
  if (route.query.action === 'new') {
    handleNewEntry()
    const query = { ...route.query }
    delete query.action
    router.replace({ path: route.path, query }).catch(() => {})
  }
  const [{ data }, priceIndex] = await Promise.all([
    supabase.from('products').select('*'),
    loadSubconPrices()
  ])
  products.value = data || []
  subconPrices.value = priceIndex
  await refreshWeek()

  channel = supabase
    .channel('delivery-dashboard')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'subcon_deliveries' }, scheduleRefresh)
    .subscribe()
})

onUnmounted(() => {
  clearTimeout(refreshTimer)
  if (channel) {
    supabase.removeChannel(channel)
    channel = null
  }
})

watch(selectedDate, async () => {
  syncQuery()
  await refreshWeek()
})

watch(deliveryTypeFilter, syncQuery)

// Utilities
function formatDateHeading(dateStr) {
  const d = new Date(dateStr + 'T00:00:00')
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function initFormData() {
  return {
    source: 'inhouse',
    worker_id: '',
    subcon_id: '',
    product_id: '',
    quantity: 0,
    delivery_date: localToday(),
    notes: ''
  }
}

// Data Fetching
let latestLoad = 0

async function refreshWeek(options = {}) {
  // Stepping quickly starts several loads; only the last one may fill the page.
  const load = ++latestLoad
  // Realtime-driven refreshes pass { silent: true } so bursts never flash a spinner.
  const silent = options?.silent === true
  if (!silent) isLoading.value = true
  try {
    const next = await resolveReportPeriod(supabase, selectedDate.value)
    await fetchDeliveriesForPeriod(next, load)
  } catch (error) {
    console.error('Error resolving the payroll period:', error)
    if (load === latestLoad) errorMsg.value = 'Could not load this period. Check the connection and retry.'
  } finally {
    // A silent refresh may have replaced a visible one, so the last load always clears it.
    if (load === latestLoad) isLoading.value = false
  }
}

async function fetchDeliveriesForPeriod(next, load) {
  const { start, end } = next
  const [inhouseResult, subconResult] = await Promise.all([
    supabase.from('deliveries').select('*, workers(*), products(*)').gte('delivery_date', start).lte('delivery_date', end),
    supabase.from('subcon_deliveries').select('*, subcontractors(*), products(*)').gte('delivery_date', start).lte('delivery_date', end)
  ])

  if (load !== latestLoad) return
  period.value = next

  const failed = []
  if (inhouseResult.error) {
    console.error('Error fetching in-house deliveries:', inhouseResult.error)
    failed.push('in-house deliveries')
  }
  if (subconResult.error) {
    console.error('Error fetching subcon deliveries:', subconResult.error)
    failed.push('subcontractor deliveries')
  }
  errorMsg.value = failed.length ? `Failed to load ${failed.join(' and ')}. Totals may be incomplete.` : ''

  deliveries.value = [
    ...(inhouseResult.data || []).map(d => ({ ...d, type: 'inhouse', name: d.workers?.name || 'Unknown' })),
    ...(subconResult.data || []).map(d => ({ ...d, type: 'subcon', name: d.subcontractors?.name || 'Unknown' }))
  ]
}

// Form Logic
function handleNewEntry() {
  formData.value = initFormData()
  showForm.value = true
  nextTick(() => document.querySelector('#delivery-form')?.scrollIntoView({ behavior: 'smooth' }))
}

function resetForm() {
  formData.value = initFormData()
  showForm.value = false
}

async function handleSubmit(delivery) {
  if (isSubmitting.value) return
  isSubmitting.value = true

  try {
    let snapshotPrice = delivery.price_snapshot

    if (delivery.source === 'subcon') {
      // This subcontractor's own rate for the delivery date, falling back to the
      // global products.subcon_price. Resolved from the index loaded on mount —
      // no per-row query.
      snapshotPrice = resolveSubconPrice(
        subconPrices.value,
        delivery.subcon_id,
        delivery.product_id,
        delivery.delivery_date,
        products.value.find(p => p.id === delivery.product_id)
      )
    }

    const payload = {
      product_id: delivery.product_id,
      quantity: delivery.quantity,
      price_snapshot: snapshotPrice,
      notes: delivery.notes || ''
    }

    const error = delivery.source === 'inhouse'
      ? (await supabase.from('deliveries').insert({ ...payload, worker_id: delivery.worker_id, delivery_date: delivery.delivery_date, status: 'delivered' })).error
      : (await supabase.from('subcon_deliveries').insert({ ...payload, subcon_id: delivery.subcon_id, delivery_date: delivery.delivery_date })).error

    if (error) {
      console.error('Submit error:', error.message)
      alert('Failed to save delivery: ' + error.message)
      return
    }

    // Show the period the delivery went into, or it would look like it was not saved.
    const { start, end } = period.value || {}
    const date = delivery.delivery_date
    if (start && (date < start || date > end)) selectedDate.value = addDaysStr(date, 1)
    else await refreshWeek()
    resetForm()
  } finally {
    isSubmitting.value = false
  }
}


async function handleDelete(id) {
  const delivery = deliveries.value.find(d => d.id === id)
  if (!delivery) return
  if (!confirm('Delete this delivery? This cannot be undone.')) return
  const table = delivery.type === 'subcon' ? 'subcon_deliveries' : 'deliveries'
  const { error } = await supabase.from(table).delete().eq('id', id)
  if (error) {
    console.error('Delete failed:', error)
    alert('Failed to delete delivery: ' + error.message)
    return
  }
  await refreshWeek()
}
</script>



<template>
  <div class="touch-targets flex flex-col text-white font-sans pb-20">

    <!-- Summary Cards -->
    <div class="grid grid-cols-3 gap-2 sm:gap-4 p-6 pb-4">
      <SummaryCard title="Single-Walled" :value="totalSingleWalledDelivered" color="blue" />
      <SummaryCard title="Double-Walled" :value="totalDoubleWalledDelivered" color="purple" />
      <SummaryCard title="Total" :value="totalDeliveries" color="green" icon="📊" />
    </div>

    <!-- Fetch Error Banner -->
    <div v-if="errorMsg"
      class="mx-6 mb-2 bg-red-900/40 border border-red-500/40 rounded-xl p-4 flex items-center justify-between gap-4">
      <p class="text-sm text-red-300">{{ errorMsg }}</p>
      <button @click="refreshWeek()"
        class="text-xs font-bold text-red-200 bg-red-500/20 hover:bg-red-500/30 px-3 py-2 rounded-lg transition whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
        Retry
      </button>
    </div>

    <!-- Date Picker and Filter -->
    <div class="px-6 pb-4 sm:flex">
      <PeriodStepper v-model="selectedDate" :period="period" />
    </div>

    <!-- Filter Buttons -->
    <div class="flex gap-2 px-6 mb-4">
      <button @click="deliveryTypeFilter = 'all'"
        :class="['min-h-[44px] px-4 py-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400', deliveryTypeFilter === 'all' ? 'bg-green-600 text-white font-semibold' : 'bg-gray-800 text-gray-300']">All</button>
      <button @click="deliveryTypeFilter = 'inhouse'"
        :class="['min-h-[44px] px-4 py-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400', deliveryTypeFilter === 'inhouse' ? 'bg-blue-600 text-white font-semibold' : 'bg-gray-800 text-gray-300']">In-House</button>
      <button @click="deliveryTypeFilter = 'subcon'"
        :class="['min-h-[44px] px-4 py-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400', deliveryTypeFilter === 'subcon' ? 'bg-purple-600 text-white font-semibold' : 'bg-gray-800 text-gray-300']">Subcon</button>
    </div>

    <!-- No Deliveries Message -->
    <div v-if="!isLoading && Array.isArray(groupedDeliveries) && groupedDeliveries.length === 0"
      class="text-center text-gray-400 italic mt-8">
      No deliveries for {{ period ? periodLabel(period) : 'this period' }}.
    </div>

    <!-- Main Section -->
    <div class="flex flex-col lg:flex-row flex-1">

      <!-- Delivery Form Panel -->
      <transition enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
        enter-from-class="opacity-0 motion-safe:translate-x-10" enter-to-class="opacity-100 motion-safe:translate-x-0"
        leave-active-class="transition duration-200 ease-in motion-reduce:transition-none"
        leave-from-class="opacity-100 motion-safe:translate-x-0" leave-to-class="opacity-0 motion-safe:translate-x-10">
        <DeliveryForm v-if="showForm" class="w-full lg:w-1/3 bg-gray-800 p-6 overflow-y-auto" :form-data="formData"
          :is-submitting="isSubmitting" @submit="handleSubmit" @cancel-edit="resetForm" />
      </transition>

      <!-- Delivery Groups -->
      <div class="flex-1 p-6 space-y-8" :aria-busy="isLoading">
        <!-- Loading State -->
        <div v-if="isLoading" class="flex flex-col items-center justify-center py-12 space-y-4">
          <div class="animate-spin text-4xl">🔄</div>
          <p class="text-white/60">Loading deliveries...</p>
        </div>

        <template v-else>
          <div v-for="group in groupedDeliveries" :key="group.date" class="space-y-6">
            <div class="flex justify-between items-center text-sm text-gray-400">
              <span>{{ formatDateHeading(group.date) }}</span>
              <span class="text-base text-gray-200 italic">
                Single: {{ dailyCategoryTotals[group.date]?.single || 0 }} pcs,
                Double: {{ dailyCategoryTotals[group.date]?.double || 0 }} pcs
              </span>
            </div>

            <DeliveryCard v-for="worker in group.workers" :key="group.date + '-' + worker.name" :worker="worker"
              :date="group.date" :products="products" :subcon-prices="subconPrices" :on-refresh="refreshWeek"
              @delete="handleDelete"
              @update:deliveries="newDeliveries => worker.deliveries = newDeliveries" />
          </div>
        </template>
      </div>
    </div>

    <!-- Floating Action Button -->
    <button @click="handleNewEntry"
      class="fixed right-6 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 z-40 flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold px-6 py-3 rounded-full shadow-lg transition duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
      <Plus class="w-5 h-5 text-white" />
      <span class="text-sm sm:text-base">Add Delivery</span>
    </button>
  </div>
</template>
