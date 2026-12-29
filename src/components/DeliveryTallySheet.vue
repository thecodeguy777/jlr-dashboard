<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { supabase } from '../lib/supabase'
import { localToday, weekRange, addDaysStr } from '@/lib/dateRanges'
import { periodLabel } from '@/lib/payrollPeriod'
import { loadSubconPrices, resolveSubconPrice } from '@/lib/subconPricing'

// Two shapes, one sheet:
//   standalone (default) — Day|Week toggle, day stepper, summary cards, week
//     totals. period/day/mode may be owned by a parent (Summary.vue puts them in
//     the URL) or kept local to a tab.
//   embedded — one fixed day, no date controls at all. Several of these stack
//     up to rebuild the old per-date layout with editable grids.
const props = defineProps({
    // Payroll period { start, end, count, days } from resolveReportPeriod
    period: { type: Object, default: null },
    day: { type: String, default: () => localToday() },
    mode: { type: String, default: 'day' }, // 'day' (editable) | 'week' (read-only)
    source: { type: String, default: 'all' }, // 'all' | 'inhouse' | 'subcon'
    embedded: { type: Boolean, default: false },
    // Optional 'yyyy-MM-dd' fence for the standalone day stepper, so a shell
    // that owns the week can stop the day wandering out of it.
    dayMin: { type: String, default: '' },
    dayMax: { type: String, default: '' }
})
const emit = defineEmits(['update:day', 'update:mode', 'loaded', 'saved'])

/* --------------------------------------------------------------- scoping */
const showInhouse = computed(() => props.source !== 'subcon')
const showSubcon = computed(() => props.source !== 'inhouse')

const sourceTitle = computed(() => {
    if (props.source === 'inhouse') return 'In-house deliveries'
    if (props.source === 'subcon') return 'Subcon deliveries'
    return 'Deliveries'
})

const emptyHint = computed(() => {
    if (props.source === 'inhouse') return 'Nothing logged for this day yet — use “+ Add worker”.'
    if (props.source === 'subcon') return 'Nothing logged for this day yet — use “+ Add subcon”.'
    return 'Nothing logged for this day yet — use “+ Add worker” or “+ Add subcon”.'
})

/* ---------------------------------------------------------------- state */
// Everything below lives in setup, so every mounted sheet owns its own copy —
// stacking a dozen of them cannot cross-contaminate edits or saves.
const products = ref([])
const workers = ref([])
const subcontractors = ref([])
// Per-subcon rate index, loaded once per fetch alongside everything else. Only
// ever used to price a BRAND NEW subcon row — stored snapshots always win.
const subconPrices = ref({})

// Raw rows for the fetch window (a whole week standalone, one day embedded).
const deliveries = ref([])
const subconDeliveries = ref([])

// Day-mode edit model. Entity keys are 'in:<worker_id>' / 'sub:<subcon_id>'.
// qty: { [entityKey]: { [productId]: number } }
const qty = ref({})
// snapshot of qty as last read from / written to the DB
const snapshot = ref({})
// rowIds: { [entityKey]: { [productId]: [deliveryRowId, ...] } } — several trips a day are legal
const rowIds = ref({})
// rate actually stored on the existing rows, so edits never re-price history
const rates = ref({})

const sheetKeys = ref([])
const showWorkerPicker = ref(false)
const showSubconPicker = ref(false)
// Pending multi-select inside each picker strip — ids only, cleared on confirm/close.
const pendingWorkers = ref([])
const pendingSubcons = ref([])

const loading = ref(false)
const isSaving = ref(false)
const errorMsg = ref('')
const notice = ref('')

/* ------------------------------------------------------------ formatting */
function peso(n) {
    return '₱' + Math.round(Number(n) || 0).toLocaleString('en-US')
}

function num(n) {
    return (Number(n) || 0).toLocaleString('en-US')
}

function catColor(category) {
    if (category === 'Single Walled') return '#4ade80'
    if (category === 'Double Walled') return '#60a5fa'
    return '#9ca3af'
}

function colBarColor(category) {
    if (category === 'Single Walled') return 'rgba(74,222,128,.6)'
    if (category === 'Double Walled') return 'rgba(96,165,250,.6)'
    return 'rgba(156,163,175,.6)'
}

// 'yyyy-MM-dd' -> local Date, never UTC-shifted
function formatDay(dateStr, options) {
    const dt = new Date(String(dateStr) + 'T00:00:00')
    if (isNaN(dt.getTime())) return dateStr
    return dt.toLocaleDateString(undefined, options)
}

/* ------------------------------------------------------------ date model */
// An embedded sheet is always the editable day grid; there is no toggle.
const isDayMode = computed(() => props.embedded || props.mode === 'day')

// A parent that does not own a period leaves the anchor week to follow `day`.
const hasPeriod = computed(() => !!props.period)

// The payroll week [S-7..S-1] that CONTAINS a given day: snap day+1 forward to
// Saturday, so a Saturday lands at the start of its own week rather than the
// end of the previous one.
function weekOfDay(dateStr) {
    return weekRange(addDaysStr(dateStr, 1))
}

const range = computed(() => props.period || weekOfDay(props.day))

// Embedded sheets only ever need their own day, so that is all they ask for.
const fetchWindow = computed(() =>
    props.embedded
        ? { start: props.day, end: props.day }
        : { start: range.value.start, end: range.value.end }
)

const rangeLabel = computed(() => {
    return periodLabel(range.value)
})

const dayLabel = computed(() =>
    formatDay(props.day, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
)

// Compact heading for a stacked day section, e.g. "Sat, Aug 22".
const embeddedDateLabel = computed(() =>
    formatDay(props.day, { weekday: 'short', month: 'short', day: 'numeric' })
)

// In Week mode the day stepper is still the only way to move the anchor week
// when the parent does not own one. An embedded sheet never shows it.
const showDayControls = computed(() =>
    !props.embedded && (props.mode === 'day' || !hasPeriod.value)
)

// Unique per instance: several sheets can be on the page at once.
const dayInputId = 'tally-day-' + Math.random().toString(36).slice(2, 8)

function setMode(next) {
    if (next !== props.mode) emit('update:mode', next)
}

function inDayBounds(value) {
    if (props.dayMin && value < props.dayMin) return false
    if (props.dayMax && value > props.dayMax) return false
    return true
}

const canStepBack = computed(() => inDayBounds(addDaysStr(props.day, -1)))
const canStepForward = computed(() => inDayBounds(addDaysStr(props.day, 1)))

function shiftDay(delta) {
    const next = addDaysStr(props.day, delta)
    if (!inDayBounds(next)) return
    emit('update:day', next)
}

function onDayInput(event) {
    const value = event.target.value
    if (/^\d{4}-\d{2}-\d{2}$/.test(value) && inDayBounds(value)) emit('update:day', value)
}

/* ----------------------------------------------------------------- fetch */
// One network trip per fetch window. Standalone Day mode reuses the week's rows,
// which also makes the "week to date" figure free.
// A fresh object each time: a shared literal would alias `[]` across instances.
const emptyResult = () => ({ data: [], error: null })

async function fetchRange() {
    loading.value = true
    errorMsg.value = ''
    notice.value = ''
    const { start, end } = fetchWindow.value
    // Stepping quickly starts several loads; a late one must not fill another period.
    const isStale = () => fetchWindow.value.start !== start || fetchWindow.value.end !== end

    try {
        const [prodRes, workerRes, subRes, inRes, subDelRes, priceIndex] = await Promise.all([
            supabase
                .from('products')
                .select('id, name, category, price_per_unit, subcon_price'),
            showInhouse.value
                ? supabase
                    .from('workers')
                    .select('id, name')
                    .eq('is_active', true)
                    .order('name')
                : Promise.resolve(emptyResult()),
            showSubcon.value
                ? supabase
                    .from('subcontractors')
                    .select('id, name')
                    .order('name')
                : Promise.resolve(emptyResult()),
            showInhouse.value
                ? supabase
                    .from('deliveries')
                    .select('id, worker_id, product_id, quantity, delivery_date, price_snapshot, workers(name), products(id, name, category, price_per_unit)')
                    .gte('delivery_date', start)
                    .lte('delivery_date', end)
                : Promise.resolve(emptyResult()),
            showSubcon.value
                ? supabase
                    .from('subcon_deliveries')
                    .select('id, subcon_id, product_id, quantity, delivery_date, price_snapshot, subcontractors(name), products(id, name, category, subcon_price)')
                    .gte('delivery_date', start)
                    .lte('delivery_date', end)
                : Promise.resolve(emptyResult()),
            showSubcon.value ? loadSubconPrices() : Promise.resolve({})
        ])

        if (isStale()) return

        const err = prodRes.error || workerRes.error || subRes.error || inRes.error || subDelRes.error
        if (err) {
            console.error('Delivery tally fetch error:', err)
            errorMsg.value = `Could not load deliveries: ${err.message}`
            return
        }

        // Column order: Single wall first, then Double wall, then the rest,
        // alphabetical within each group.
        const categoryRank = { 'Single Walled': 0, 'Double Walled': 1 }
        products.value = (prodRes.data || []).slice().sort((a, b) => {
            const rankA = categoryRank[a.category] ?? 2
            const rankB = categoryRank[b.category] ?? 2
            if (rankA !== rankB) return rankA - rankB
            return String(a.name).localeCompare(String(b.name))
        })
        workers.value = workerRes.data || []
        subcontractors.value = subRes.data || []
        subconPrices.value = priceIndex || {}
        deliveries.value = inRes.data || []
        subconDeliveries.value = subDelRes.data || []

        rebuildDayModel()

        // Hand the rows back so a parent can draw charts from the very same
        // fetch instead of running one of its own.
        emit('loaded', {
            products: products.value,
            deliveries: deliveries.value,
            subconDeliveries: subconDeliveries.value,
            range: range.value
        })
    } catch (error) {
        console.error('Delivery tally fetch error:', error)
        if (!isStale()) errorMsg.value = `Could not load deliveries: ${error?.message || error}`
    } finally {
        if (!isStale()) loading.value = false
    }
}

onMounted(fetchRange)
// A new fetch window is the only thing that needs the network.
watch(() => `${fetchWindow.value.start}|${fetchWindow.value.end}`, fetchRange)
watch(() => props.source, fetchRange)
// Moving inside an already-fetched week only re-slices what we already have.
watch(() => props.day, rebuildDayModel)
watch(() => props.mode, rebuildDayModel)

/* -------------------------------------------------------------- qty model */
function normQty(map) {
    const out = {}
    for (const key in (map || {})) {
        const v = Number(map[key]) || 0
        if (v > 0) out[key] = v
    }
    return out
}

function sameQty(a, b) {
    const na = normQty(a)
    const nb = normQty(b)
    const ka = Object.keys(na)
    if (ka.length !== Object.keys(nb).length) return false
    return ka.every(k => na[k] === nb[k])
}

function entityKey(type, id) {
    return `${type}:${id}`
}

function keyType(key) {
    return String(key).slice(0, String(key).indexOf(':'))
}

function keyId(key) {
    return String(key).slice(String(key).indexOf(':') + 1)
}

// Names come from the master lists first, then from whatever the rows joined in
// (so an inactive worker with deliveries still shows a name, not a UUID).
const entityNames = computed(() => {
    const names = {}
    for (const w of workers.value) names[entityKey('in', w.id)] = w.name
    for (const s of subcontractors.value) names[entityKey('sub', s.id)] = s.name
    for (const d of deliveries.value) {
        if (d.worker_id && d.workers?.name) names[entityKey('in', d.worker_id)] = d.workers.name
    }
    for (const d of subconDeliveries.value) {
        if (d.subcon_id && d.subcontractors?.name) names[entityKey('sub', d.subcon_id)] = d.subcontractors.name
    }
    return names
})

function entityName(key) {
    return entityNames.value[key] || 'Unknown'
}

function sortKeys(keys) {
    return [...keys].sort((a, b) => {
        const rank = (k) => (keyType(k) === 'in' ? 0 : 1)
        if (rank(a) !== rank(b)) return rank(a) - rank(b)
        return String(entityName(a)).localeCompare(String(entityName(b)))
    })
}

// Rebuilds the editable day sheet out of the already-fetched rows.
function rebuildDayModel() {
    const nextQty = {}
    const nextRows = {}
    const nextRates = {}

    const add = (key, productId, rowId, quantity, price) => {
        if (!nextQty[key]) { nextQty[key] = {}; nextRows[key] = {}; nextRates[key] = {} }
        nextQty[key][productId] = (nextQty[key][productId] || 0) + (Number(quantity) || 0)
        if (!nextRows[key][productId]) nextRows[key][productId] = []
        nextRows[key][productId].push(rowId)
        // first row wins: that is the row an edit will update, so its rate is the one in force
        if (nextRates[key][productId] === undefined) nextRates[key][productId] = Number(price) || 0
    }

    for (const d of deliveries.value) {
        if (d.delivery_date !== props.day || !d.worker_id) continue
        add(entityKey('in', d.worker_id), d.product_id, d.id, d.quantity,
            d.price_snapshot ?? d.products?.price_per_unit)
    }
    for (const d of subconDeliveries.value) {
        if (d.delivery_date !== props.day || !d.subcon_id) continue
        add(entityKey('sub', d.subcon_id), d.product_id, d.id, d.quantity,
            d.price_snapshot ?? d.products?.subcon_price)
    }

    qty.value = nextQty
    rowIds.value = nextRows
    rates.value = nextRates
    snapshot.value = Object.fromEntries(
        Object.keys(nextQty).map(key => [key, normQty(nextQty[key])])
    )
    sheetKeys.value = sortKeys(Object.keys(nextQty).filter(k => Object.keys(normQty(nextQty[k])).length > 0))
    closeWorkerPicker()
    closeSubconPicker()
}

function getQty(key, productId) {
    return Number(qty.value[key]?.[productId]) || 0
}

function setQty(key, productId, value) {
    if (!qty.value[key]) qty.value[key] = {}
    const n = Math.max(0, Math.floor(Number(value) || 0))
    if (n > 0) qty.value[key][productId] = n
    else delete qty.value[key][productId]
}

function onCellInput(key, productId, raw) {
    setQty(key, productId, parseInt(String(raw).replace(/\D/g, ''), 10) || 0)
}

function cellValue(key, productId) {
    const v = getQty(key, productId)
    return v > 0 ? String(v) : ''
}

function cellStyle(key, productId) {
    const on = getQty(key, productId) > 0
    return {
        color: on ? '#fff' : 'rgba(255,255,255,.3)',
        background: on ? 'rgba(74,222,128,.07)' : 'rgba(255,255,255,.03)',
        borderColor: on ? 'rgba(74,222,128,.25)' : 'rgba(255,255,255,.07)'
    }
}

function rateFor(key, productId) {
    // A stored rate is the row's own price_snapshot — it always wins, so editing
    // a saved cell never re-prices it. Only an empty cell falls through here,
    // where the rate previewed is the one a new insert would snapshot.
    const stored = rates.value[key]?.[productId]
    if (stored !== undefined) return stored
    const product = products.value.find(p => p.id === productId)
    if (!product) return 0
    if (keyType(key) === 'in') return Number(product.price_per_unit) || 0
    return resolveSubconPrice(subconPrices.value, keyId(key), productId, props.day, product)
}

function entityPcs(key) {
    return products.value.reduce((sum, p) => sum + getQty(key, p.id), 0)
}

function entityValue(key) {
    return products.value.reduce((sum, p) => sum + getQty(key, p.id) * rateFor(key, p.id), 0)
}

// 'saved' = memory and DB agree and there is something there
function entityStatus(key) {
    const cur = normQty(qty.value[key])
    const snap = normQty(snapshot.value[key])
    const hasCur = Object.keys(cur).length > 0
    if (!hasCur && !Object.keys(snap).length) return 'empty'
    if (hasCur && sameQty(cur, snap)) return 'saved'
    return 'unsaved'
}

function statusLabel(key) {
    const status = entityStatus(key)
    if (status === 'saved') return '✓ saved'
    return entityPcs(key) > 0 ? 'unsaved' : 'empty'
}

function statusColor(key) {
    const status = entityStatus(key)
    if (status === 'saved') return 'rgba(74,222,128,.75)'
    return entityPcs(key) > 0 ? '#fbbf24' : 'rgba(255,255,255,.25)'
}

const anyDirty = computed(() => sheetKeys.value.some(k => entityStatus(k) !== 'saved' && entityPcs(k) > 0))

// Includes cells cleared to zero, which the sheet shows as blank but the DB
// still has to be told about (deletes).
const hasPendingWrites = computed(() =>
    Object.keys(qty.value).some(k => entityStatus(k) === 'unsaved') ||
    Object.keys(snapshot.value).some(k => entityStatus(k) === 'unsaved')
)

/* ----------------------------------------------------------- day totals */
const dayRows = computed(() => sortKeys(sheetKeys.value))

function dayProductTotal(productId) {
    return sheetKeys.value.reduce((sum, key) => sum + getQty(key, productId), 0)
}

function dayCategoryPcs(category) {
    return products.value
        .filter(p => p.category === category)
        .reduce((sum, p) => sum + dayProductTotal(p.id), 0)
}

const dayGrandPcs = computed(() => sheetKeys.value.reduce((sum, k) => sum + entityPcs(k), 0))
const dayGrandValue = computed(() => sheetKeys.value.reduce((sum, k) => sum + entityValue(k), 0))

/* ------------------------------------------------- week (read-only) rows */
function buildRows(records, idKey, nameOf, type, unitPrice) {
    const map = new Map()

    for (const r of records) {
        const id = r[idKey]
        const key = id ?? `∅${nameOf(r) || ''}`
        let row = map.get(key)
        if (!row) {
            row = { key: `${type}:${key}`, name: nameOf(r) || 'Unknown', type, qty: {}, pcs: 0, value: 0 }
            map.set(key, row)
        }
        const quantity = Number(r.quantity) || 0
        row.qty[r.product_id] = (row.qty[r.product_id] || 0) + quantity
        row.pcs += quantity
        row.value += quantity * unitPrice(r)
    }

    return [...map.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

const weekRows = computed(() => [
    ...buildRows(
        deliveries.value,
        'worker_id',
        r => r.workers?.name,
        'inhouse',
        r => Number(r.price_snapshot ?? r.products?.price_per_unit) || 0
    ),
    ...buildRows(
        subconDeliveries.value,
        'subcon_id',
        r => r.subcontractors?.name,
        'subcon',
        r => Number(r.price_snapshot ?? r.products?.subcon_price) || 0
    )
])

function weekProductTotal(productId) {
    return weekRows.value.reduce((sum, row) => sum + (row.qty[productId] || 0), 0)
}

function weekCategoryPcs(category) {
    return products.value
        .filter(p => p.category === category)
        .reduce((sum, p) => sum + weekProductTotal(p.id), 0)
}

const weekGrandPcs = computed(() => weekRows.value.reduce((sum, row) => sum + row.pcs, 0))
const weekGrandValue = computed(() => weekRows.value.reduce((sum, row) => sum + row.value, 0))

/* ------------------------------------------------------ mode-aware facade */
const gridCols = computed(
    () => `150px repeat(${products.value.length}, 72px) 74px minmax(100px, 1fr)`
)

const singlePcs = computed(() => (isDayMode.value ? dayCategoryPcs('Single Walled') : weekCategoryPcs('Single Walled')))
const doublePcs = computed(() => (isDayMode.value ? dayCategoryPcs('Double Walled') : weekCategoryPcs('Double Walled')))
const grandPcs = computed(() => (isDayMode.value ? dayGrandPcs.value : weekGrandPcs.value))
const grandValue = computed(() => (isDayMode.value ? dayGrandValue.value : weekGrandValue.value))

// Anything that is neither single nor double wall, for the compact totals line.
const miscPcs = computed(() => Math.max(0, grandPcs.value - singlePcs.value - doublePcs.value))

const rowCount = computed(() => (isDayMode.value ? dayRows.value.length : weekRows.value.length))

const offSheetWorkers = computed(() =>
    workers.value.filter(w => !sheetKeys.value.includes(entityKey('in', w.id)))
)
const offSheetSubcons = computed(() =>
    subcontractors.value.filter(s => !sheetKeys.value.includes(entityKey('sub', s.id)))
)

/* ------------------------------------------------------------- pickers */
// Each strip is a multi-select: tap to stage, then confirm to add them all.
function toggleWorkerPicker() {
    if (showWorkerPicker.value) { closeWorkerPicker(); return }
    showWorkerPicker.value = true
    closeSubconPicker()
}

function toggleSubconPicker() {
    if (showSubconPicker.value) { closeSubconPicker(); return }
    showSubconPicker.value = true
    closeWorkerPicker()
}

function closeWorkerPicker() {
    showWorkerPicker.value = false
    pendingWorkers.value = []
}

function closeSubconPicker() {
    showSubconPicker.value = false
    pendingSubcons.value = []
}

function togglePendingWorker(id) {
    pendingWorkers.value = pendingWorkers.value.includes(id)
        ? pendingWorkers.value.filter(x => x !== id)
        : [...pendingWorkers.value, id]
}

function togglePendingSubcon(id) {
    pendingSubcons.value = pendingSubcons.value.includes(id)
        ? pendingSubcons.value.filter(x => x !== id)
        : [...pendingSubcons.value, id]
}

function selectAllWorkers() {
    pendingWorkers.value = offSheetWorkers.value.map(w => w.id)
}

function selectAllSubcons() {
    pendingSubcons.value = offSheetSubcons.value.map(s => s.id)
}

function confirmWorkers() {
    if (!pendingWorkers.value.length) return
    addManyToSheet('in', pendingWorkers.value)
    closeWorkerPicker()
}

function confirmSubcons() {
    if (!pendingSubcons.value.length) return
    addManyToSheet('sub', pendingSubcons.value)
    closeSubconPicker()
}

// Any change of scope invalidates a staged selection.
watch(() => props.day, () => { pendingWorkers.value = []; pendingSubcons.value = [] })
watch(() => props.mode, () => { pendingWorkers.value = []; pendingSubcons.value = [] })
watch(() => props.source, () => { pendingWorkers.value = []; pendingSubcons.value = [] })

/* ------------------------------------------------------------- sheet ops */
function addManyToSheet(type, ids) {
    const added = []
    for (const id of ids) {
        const key = entityKey(type, id)
        if (!qty.value[key]) qty.value[key] = {}
        if (!sheetKeys.value.includes(key) && !added.includes(key)) added.push(key)
    }
    if (added.length) sheetKeys.value = sortKeys([...sheetKeys.value, ...added])
}

function removeFromSheet(key) {
    // Only drops a row that has nothing saved behind it; saved rows are removed
    // by clearing their cells and pressing Save all.
    if (entityStatus(key) === 'saved' || Object.keys(rowIds.value[key] || {}).length) return
    delete qty.value[key]
    delete snapshot.value[key]
    sheetKeys.value = sheetKeys.value.filter(k => k !== key)
}

/* ------------------------------------------------------------------ save */
// "The cell is the day's total": one row per entity+product survives a save.
async function persistEntity(key) {
    const type = keyType(key)
    const id = keyId(key)
    const table = type === 'in' ? 'deliveries' : 'subcon_deliveries'
    const cur = normQty(qty.value[key])
    const snap = normQty(snapshot.value[key])
    if (!rowIds.value[key]) rowIds.value[key] = {}
    if (!rates.value[key]) rates.value[key] = {}
    const ids = rowIds.value[key]

    for (const product of products.value) {
        const pid = product.id
        const target = cur[pid] || 0
        const existing = ids[pid] || []

        if (target > 0 && existing.length === 0) {
            // New row only: subcon rates resolve per subcontractor for THIS day.
            const price = type === 'in'
                ? Number(product.price_per_unit) || 0
                : resolveSubconPrice(subconPrices.value, id, pid, props.day, product)
            const payload = type === 'in'
                ? {
                    worker_id: id,
                    product_id: pid,
                    quantity: target,
                    delivery_date: props.day,
                    price_snapshot: price,
                    status: 'delivered',
                    notes: ''
                }
                : {
                    subcon_id: id,
                    product_id: pid,
                    quantity: target,
                    delivery_date: props.day,
                    price_snapshot: price,
                    notes: ''
                }
            const { data, error } = await supabase.from(table).insert(payload).select('id').single()
            if (error) throw error
            ids[pid] = [data.id]
            rates.value[key][pid] = price
        } else if (target > 0 && existing.length && target !== (snap[pid] || 0)) {
            // keep the first row (and its stored price), fold the rest into it
            const { error } = await supabase.from(table).update({ quantity: target }).eq('id', existing[0])
            if (error) throw error
            if (existing.length > 1) {
                const { error: delErr } = await supabase.from(table).delete().in('id', existing.slice(1))
                if (delErr) throw delErr
                ids[pid] = [existing[0]]
            }
        } else if (target === 0 && existing.length) {
            const { error } = await supabase.from(table).delete().in('id', existing)
            if (error) throw error
            delete ids[pid]
            delete rates.value[key][pid]
        }
    }

    snapshot.value[key] = { ...cur }
}

async function saveAll() {
    if (isSaving.value) return
    isSaving.value = true
    errorMsg.value = ''
    notice.value = ''
    const touched = new Set([...Object.keys(qty.value), ...Object.keys(snapshot.value)])
    try {
        for (const key of touched) {
            if (entityStatus(key) !== 'unsaved') continue
            await persistEntity(key)
        }
        // Re-read so the totals and the row ids reflect what is actually in the
        // DB now (this also drops rows cleared to nothing).
        await fetchRange()
        notice.value = 'Saved.'
        emit('saved')
    } catch (err) {
        console.error('Failed to save deliveries:', err)
        errorMsg.value = err?.message || 'Could not save. Please try again.'
    } finally {
        isSaving.value = false
    }
}
</script>

<template>
    <div class="flex flex-col rounded-[20px] border border-white/[.12] bg-[#0b0f11] overflow-hidden"
        :aria-busy="loading">
        <!-- ==================== HEADER — embedded (fixed day) ==================== -->
        <div v-if="props.embedded"
            class="px-[22px] py-[15px] flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/[.07] bg-[#0d1214]">
            <div class="flex flex-col gap-[3px] min-w-0">
                <div class="text-[16px] font-black tracking-[-.01em]">{{ embeddedDateLabel }}</div>
                <div class="text-xs text-white/45 tabular-nums">
                    Single: {{ num(singlePcs) }} pcs · Double: {{ num(doublePcs) }} pcs ·
                    Misc: {{ num(miscPcs) }} pcs · <span class="text-[#86efac] font-bold">{{ peso(grandValue) }}</span>
                </div>
                <p v-if="notice" class="text-xs text-amber-300">{{ notice }}</p>
            </div>

            <div class="flex flex-wrap gap-2.5 items-center">
                <button v-if="showInhouse" @click="toggleWorkerPicker" :aria-expanded="showWorkerPicker"
                    class="border border-[rgba(74,222,128,.35)] bg-[rgba(74,222,128,.12)] text-[#86efac] text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] hover:bg-[rgba(74,222,128,.18)] focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
                    + Add worker
                </button>
                <button v-if="showSubcon" @click="toggleSubconPicker" :aria-expanded="showSubconPicker"
                    class="border border-[rgba(192,132,252,.35)] bg-[rgba(192,132,252,.12)] text-[#d8b4fe] text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] hover:bg-[rgba(192,132,252,.18)] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400">
                    + Add subcon
                </button>
                <div class="text-[12.5px] font-bold" :style="{ color: anyDirty ? '#fbbf24' : 'rgba(74,222,128,.8)' }">
                    {{ anyDirty ? 'Unsaved changes' : 'All saved' }}
                </div>
                <button @click="saveAll" :disabled="isSaving || !hasPendingWrites"
                    class="rounded-xl bg-[#16a34a] text-white text-sm font-black px-[18px] min-h-[44px] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-300">
                    {{ isSaving ? 'Saving…' : 'Save all' }}
                </button>
            </div>
        </div>

        <!-- ==================== HEADER — standalone ==================== -->
        <div v-else
            class="px-[22px] py-[18px] flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[.07] bg-[#0d1214]">
            <div class="flex flex-col gap-[3px] min-w-0">
                <div class="text-[18px] font-black tracking-[-.01em]">
                    <template v-if="isDayMode">{{ sourceTitle }} — {{ dayLabel }}</template>
                    <template v-else>{{ sourceTitle }} — {{ rangeLabel }}</template>
                </div>
                <div class="text-xs text-white/40">
                    <template v-if="isDayMode">
                        {{ rangeLabel }} · each cell is that day's total
                    </template>
                    <template v-else>
                        Read-only tally
                    </template>
                    · {{ rowCount }} {{ rowCount === 1 ? 'row' : 'rows' }}
                </div>
            </div>

            <div class="flex flex-wrap gap-2.5 items-center">
                <!-- Day | Week -->
                <div class="flex rounded-[11px] border border-white/[.14] overflow-hidden">
                    <button v-for="m in ['day', 'week']" :key="m" @click="setMode(m)" :aria-pressed="props.mode === m"
                        class="text-[13px] font-bold px-3.5 min-h-[44px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400"
                        :class="props.mode === m
                            ? 'bg-[rgba(74,222,128,.14)] text-[#86efac]'
                            : 'bg-white/[.04] text-white/60 hover:bg-white/[.08]'">
                        {{ m === 'day' ? 'Day' : 'Period' }}
                    </button>
                </div>

                <!-- Day controls -->
                <div v-if="showDayControls" class="flex gap-1.5 items-center">
                    <button @click="shiftDay(-1)" :disabled="!canStepBack" title="Previous day"
                        aria-label="Previous day"
                        class="border border-white/[.14] bg-white/[.04] text-white/80 text-[15px] font-bold rounded-[11px] min-w-[44px] min-h-[44px] hover:bg-white/[.08] disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
                        ‹
                    </button>
                    <label :for="dayInputId" class="sr-only">Delivery day</label>
                    <input :id="dayInputId" type="date" :value="props.day" :min="props.dayMin || undefined"
                        :max="props.dayMax || undefined" @change="onDayInput"
                        class="bg-white/[.04] border border-white/[.14] text-white/80 text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] outline-none focus-visible:ring-2 focus-visible:ring-green-400" />
                    <button @click="shiftDay(1)" :disabled="!canStepForward" title="Next day" aria-label="Next day"
                        class="border border-white/[.14] bg-white/[.04] text-white/80 text-[15px] font-bold rounded-[11px] min-w-[44px] min-h-[44px] hover:bg-white/[.08] disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
                        ›
                    </button>
                </div>

                <!-- Pickers -->
                <template v-if="isDayMode">
                    <button v-if="showInhouse" @click="toggleWorkerPicker" :aria-expanded="showWorkerPicker"
                        class="border border-[rgba(74,222,128,.35)] bg-[rgba(74,222,128,.12)] text-[#86efac] text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] hover:bg-[rgba(74,222,128,.18)] focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
                        + Add worker
                    </button>
                    <button v-if="showSubcon" @click="toggleSubconPicker" :aria-expanded="showSubconPicker"
                        class="border border-[rgba(192,132,252,.35)] bg-[rgba(192,132,252,.12)] text-[#d8b4fe] text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] hover:bg-[rgba(192,132,252,.18)] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400">
                        + Add subcon
                    </button>
                </template>
            </div>
        </div>

        <!-- Worker picker strip (multi-select) -->
        <div v-if="isDayMode && showInhouse && showWorkerPicker"
            class="px-[22px] py-3.5 border-b border-white/[.07] bg-[rgba(74,222,128,.04)] flex items-center gap-2.5 flex-wrap">
            <div class="text-xs font-bold text-white/45">Workers not on the sheet:</div>
            <button v-for="w in offSheetWorkers" :key="w.id" @click="togglePendingWorker(w.id)"
                :aria-pressed="pendingWorkers.includes(w.id)"
                class="border text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400"
                :class="pendingWorkers.includes(w.id)
                    ? 'bg-[rgba(74,222,128,.14)] border-[#4ade80] text-white'
                    : 'border-white/[.14] bg-white/[.04] text-white/80 hover:bg-white/[.08]'">
                <span v-if="pendingWorkers.includes(w.id)">✓ </span>{{ w.name }}
            </button>
            <div v-if="!offSheetWorkers.length" class="text-[13px] italic text-white/30">
                Everyone is already on the sheet.
            </div>
            <div class="ml-auto flex items-center gap-2.5">
                <button v-if="offSheetWorkers.length" @click="selectAllWorkers"
                    class="text-[13px] font-bold text-white/55 hover:text-white underline px-2 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400 rounded-lg">
                    Select all
                </button>
                <button v-if="offSheetWorkers.length" @click="confirmWorkers" :disabled="!pendingWorkers.length"
                    class="rounded-[11px] bg-[#16a34a] text-white text-[13px] font-black px-3.5 min-h-[44px] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-300">
                    Add {{ pendingWorkers.length }} {{ pendingWorkers.length === 1 ? 'worker' : 'workers' }}
                </button>
                <button @click="closeWorkerPicker" title="Close" aria-label="Close worker picker"
                    class="flex-none p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[.06]">
                    <X class="w-4 h-4" />
                </button>
            </div>
        </div>

        <!-- Subcon picker strip (multi-select) -->
        <div v-if="isDayMode && showSubcon && showSubconPicker"
            class="px-[22px] py-3.5 border-b border-white/[.07] bg-[rgba(192,132,252,.05)] flex items-center gap-2.5 flex-wrap">
            <div class="text-xs font-bold text-white/45">Subcontractors not on the sheet:</div>
            <button v-for="s in offSheetSubcons" :key="s.id" @click="togglePendingSubcon(s.id)"
                :aria-pressed="pendingSubcons.includes(s.id)"
                class="border text-[13px] font-bold rounded-[11px] px-3.5 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
                :class="pendingSubcons.includes(s.id)
                    ? 'bg-[rgba(74,222,128,.14)] border-[#4ade80] text-white'
                    : 'border-white/[.14] bg-white/[.04] text-white/80 hover:bg-white/[.08]'">
                <span v-if="pendingSubcons.includes(s.id)">✓ </span>{{ s.name }}
            </button>
            <div v-if="!offSheetSubcons.length" class="text-[13px] italic text-white/30">
                Every subcontractor is already on the sheet.
            </div>
            <div class="ml-auto flex items-center gap-2.5">
                <button v-if="offSheetSubcons.length" @click="selectAllSubcons"
                    class="text-[13px] font-bold text-white/55 hover:text-white underline px-2 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 rounded-lg">
                    Select all
                </button>
                <button v-if="offSheetSubcons.length" @click="confirmSubcons" :disabled="!pendingSubcons.length"
                    class="rounded-[11px] bg-[#16a34a] text-white text-[13px] font-black px-3.5 min-h-[44px] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-300">
                    Add {{ pendingSubcons.length }} {{ pendingSubcons.length === 1 ? 'subcon' : 'subcons' }}
                </button>
                <button @click="closeSubconPicker" title="Close" aria-label="Close subcontractor picker"
                    class="flex-none p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[.06]">
                    <X class="w-4 h-4" />
                </button>
            </div>
        </div>

        <!-- Error banner -->
        <div v-if="errorMsg"
            class="px-[22px] py-3.5 border-b border-white/[.07] bg-red-900/30 flex items-center justify-between gap-4">
            <p class="text-sm text-red-300">{{ errorMsg }}</p>
            <button @click="fetchRange"
                class="text-xs font-bold text-red-200 bg-red-500/20 hover:bg-red-500/30 px-3 py-2 rounded-lg transition whitespace-nowrap min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
                Retry
            </button>
        </div>

        <!-- Summary cards (standalone only) -->
        <div v-if="!props.embedded" class="px-[22px] py-4 flex gap-3 border-b border-white/[.07]">
            <div
                class="flex-1 px-[15px] py-[13px] rounded-[14px] bg-white/[.04] border border-white/[.07] flex flex-col gap-1">
                <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">Single wall</div>
                <div class="text-2xl font-black text-[#4ade80] tracking-[-.02em] tabular-nums">
                    {{ num(singlePcs) }} <span class="text-[13px] text-white/[.35]">pcs</span>
                </div>
            </div>
            <div
                class="flex-1 px-[15px] py-[13px] rounded-[14px] bg-white/[.04] border border-white/[.07] flex flex-col gap-1">
                <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">Double wall</div>
                <div class="text-2xl font-black text-[#60a5fa] tracking-[-.02em] tabular-nums">
                    {{ num(doublePcs) }} <span class="text-[13px] text-white/[.35]">pcs</span>
                </div>
            </div>
            <div
                class="flex-[1.2] px-[15px] py-[13px] rounded-[14px] bg-[rgba(74,222,128,.08)] border border-[rgba(74,222,128,.22)] flex flex-col gap-1">
                <div class="text-[11px] font-bold tracking-[.1em] uppercase text-[rgba(134,239,172,.6)]">
                    {{ isDayMode ? 'Delivery value today' : 'Delivery value' }}
                </div>
                <div class="text-2xl font-black text-white tracking-[-.02em] tabular-nums">{{ peso(grandValue) }}
                </div>
                <div v-if="isDayMode" class="text-[11px] font-bold text-white/[.35] tabular-nums">
                    Period to date {{ peso(weekGrandValue) }} · {{ num(weekGrandPcs) }} pcs
                </div>
            </div>
        </div>

        <!-- Loading -->
        <div v-if="loading" class="px-[22px] py-12 flex flex-col items-center gap-3">
            <div class="animate-spin rounded-full h-10 w-10 border-b-2 border-[#4ade80]"></div>
            <div class="text-white/40 text-sm italic">Loading deliveries…</div>
        </div>

        <!-- ==================== DAY SHEET (editable) ==================== -->
        <div v-else-if="isDayMode" class="overflow-x-auto">
            <!-- Column header -->
            <div class="grid items-center px-[22px] h-11 border-b border-white/10 bg-white/[.02] min-w-max"
                :style="{ gridTemplateColumns: gridCols }">
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40">Delivered by</div>
                <div v-for="p in products" :key="p.id" class="flex flex-col items-center gap-[3px]">
                    <div class="text-[11.5px] font-bold text-white/[.65] truncate max-w-full px-1">{{ p.name }}
                    </div>
                    <div class="w-3.5 h-0.5 rounded-sm" :style="{ background: colBarColor(p.category) }"></div>
                </div>
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40 text-center">Pcs</div>
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40 text-right">Value</div>
            </div>

            <!-- Entity rows -->
            <div v-for="key in dayRows" :key="key"
                class="group grid items-center px-[22px] h-[62px] border-b border-white/[.06] min-w-max"
                :style="{ gridTemplateColumns: gridCols }">
                <div class="flex items-center gap-1.5 pr-2 min-w-0">
                    <div class="flex flex-col gap-[3px] min-w-0 flex-1">
                        <div class="text-sm font-bold text-white truncate">{{ entityName(key) }}</div>
                        <div class="flex items-center gap-1.5">
                            <span class="text-[10.5px] font-bold"
                                :style="{ color: keyType(key) === 'sub' ? '#c084fc' : 'rgba(255,255,255,.35)' }">
                                {{ keyType(key) === 'sub' ? 'Subcon' : 'In-house' }}
                            </span>
                            <span class="text-[10.5px] font-bold" :style="{ color: statusColor(key) }">
                                {{ statusLabel(key) }}
                            </span>
                        </div>
                    </div>
                    <button v-if="entityStatus(key) === 'empty'" @click="removeFromSheet(key)"
                        title="Take this row off the sheet" aria-label="Take this row off the sheet"
                        class="flex-none p-1 rounded-md text-white/25 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 hover:text-red-400 hover:bg-white/[.06] focus:opacity-100">
                        <X class="w-3.5 h-3.5" />
                    </button>
                </div>
                <div v-for="p in products" :key="p.id" class="px-1">
                    <input type="text" inputmode="numeric" placeholder="·" :value="cellValue(key, p.id)"
                        @input="onCellInput(key, p.id, $event.target.value)"
                        :aria-label="`${entityName(key)} — ${p.name}`"
                        class="w-full box-border h-11 text-center text-[14.5px] font-bold tabular-nums rounded-[9px] border outline-none focus:border-[#4ade80] focus:bg-[rgba(74,222,128,.1)] placeholder:text-white/[.18]"
                        :style="cellStyle(key, p.id)" />
                </div>
                <div class="text-sm font-bold text-white/60 text-center tabular-nums">
                    {{ entityPcs(key) > 0 ? num(entityPcs(key)) : '–' }}
                </div>
                <div class="text-[15px] font-black text-right tabular-nums"
                    :style="{ color: keyType(key) === 'sub' ? '#c084fc' : '#4ade80' }">
                    {{ peso(entityValue(key)) }}
                </div>
            </div>

            <div v-if="!dayRows.length && !errorMsg"
                class="px-[22px] py-10 text-center text-white/30 italic text-sm">
                {{ emptyHint }}
            </div>

            <!-- Product totals -->
            <div v-if="dayRows.length" class="grid items-center px-[22px] h-[50px] bg-white/[.03] min-w-max"
                :style="{ gridTemplateColumns: gridCols }">
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40">Product total</div>
                <div v-for="p in products" :key="p.id" class="text-[13px] font-bold text-center tabular-nums"
                    :style="{ color: dayProductTotal(p.id) > 0 ? catColor(p.category) : 'rgba(255,255,255,.2)' }">
                    {{ dayProductTotal(p.id) > 0 ? num(dayProductTotal(p.id)) : '–' }}
                </div>
                <div class="text-[13.5px] font-black text-white text-center tabular-nums">{{ num(dayGrandPcs) }}
                </div>
                <div class="text-[15px] font-black text-[#4ade80] text-right tabular-nums">{{ peso(dayGrandValue) }}
                </div>
            </div>
        </div>

        <!-- ==================== WEEK SHEET (read-only) ==================== -->
        <div v-else class="overflow-x-auto">
            <!-- Column header -->
            <div class="grid items-center px-[22px] h-11 border-b border-white/10 bg-white/[.02] min-w-max"
                :style="{ gridTemplateColumns: gridCols }">
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40">Delivered by</div>
                <div v-for="p in products" :key="p.id" class="flex flex-col items-center gap-[3px]">
                    <div class="text-[11.5px] font-bold text-white/[.65] truncate max-w-full px-1">{{ p.name }}
                    </div>
                    <div class="w-3.5 h-0.5 rounded-sm" :style="{ background: colBarColor(p.category) }"></div>
                </div>
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40 text-center">Pcs</div>
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40 text-right">Value</div>
            </div>

            <!-- Entity rows: in-house workers first, then subcontractors -->
            <div v-for="row in weekRows" :key="row.key"
                class="grid items-center px-[22px] h-[54px] border-b border-white/[.06] min-w-max"
                :style="{ gridTemplateColumns: gridCols }">
                <div class="flex flex-col gap-[3px] pr-2 min-w-0">
                    <div class="text-sm font-bold text-white truncate">{{ row.name }}</div>
                    <div class="text-[10.5px] font-bold"
                        :style="{ color: row.type === 'subcon' ? '#c084fc' : 'rgba(255,255,255,.35)' }">
                        {{ row.type === 'subcon' ? 'Subcon' : 'In-house' }}
                    </div>
                </div>
                <div v-for="p in products" :key="p.id" class="px-1 text-center text-[14.5px] font-bold tabular-nums"
                    :style="{ color: (row.qty[p.id] || 0) > 0 ? '#fff' : 'rgba(255,255,255,.2)' }">
                    {{ (row.qty[p.id] || 0) > 0 ? num(row.qty[p.id]) : '–' }}
                </div>
                <div class="text-sm font-bold text-white/60 text-center tabular-nums">
                    {{ row.pcs > 0 ? num(row.pcs) : '–' }}
                </div>
                <div class="text-[15px] font-black text-right tabular-nums"
                    :style="{ color: row.type === 'subcon' ? '#c084fc' : '#4ade80' }">
                    {{ peso(row.value) }}
                </div>
            </div>

            <div v-if="!weekRows.length && !errorMsg"
                class="px-[22px] py-10 text-center text-white/30 italic text-sm">
                No deliveries in this period.
            </div>

            <!-- Product totals -->
            <div v-if="weekRows.length" class="grid items-center px-[22px] h-[50px] bg-white/[.03] min-w-max"
                :style="{ gridTemplateColumns: gridCols }">
                <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40">Product total</div>
                <div v-for="p in products" :key="p.id" class="text-[13px] font-bold text-center tabular-nums"
                    :style="{ color: weekProductTotal(p.id) > 0 ? catColor(p.category) : 'rgba(255,255,255,.2)' }">
                    {{ weekProductTotal(p.id) > 0 ? num(weekProductTotal(p.id)) : '–' }}
                </div>
                <div class="text-[13.5px] font-black text-white text-center tabular-nums">{{ num(weekGrandPcs) }}
                </div>
                <div class="text-[15px] font-black text-[#4ade80] text-right tabular-nums">{{ peso(weekGrandValue)
                    }}</div>
            </div>
        </div>

        <!-- Bottom bar (standalone only — embedded puts Save in its header) -->
        <div v-if="!props.embedded"
            class="px-[22px] py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-white/[.07] bg-[#0d1214]">
            <div class="min-w-0">
                <div class="text-[12.5px] text-white/45">
                    <template v-if="isDayMode">
                        Prices are snapshotted when a delivery is first saved. A cell is the day's total — saving
                        folds multiple trips into one row.
                    </template>
                    <template v-else>
                        Value uses each delivery's snapshotted rate — in-house at worker rates, subcon at subcon
                        rates.
                    </template>
                </div>
                <p v-if="notice" class="text-xs text-amber-300 mt-1">{{ notice }}</p>
            </div>
            <div v-if="isDayMode" class="flex gap-2.5 items-center shrink-0">
                <div class="text-[12.5px] font-bold"
                    :style="{ color: anyDirty ? '#fbbf24' : 'rgba(74,222,128,.8)' }">
                    {{ anyDirty ? 'Unsaved changes' : 'All saved' }}
                </div>
                <button @click="saveAll" :disabled="isSaving || !hasPendingWrites"
                    class="rounded-xl bg-[#16a34a] text-white text-sm font-black px-[22px] min-h-[46px] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-300">
                    {{ isSaving ? 'Saving…' : 'Save all' }}
                </button>
            </div>
        </div>
    </div>
</template>
