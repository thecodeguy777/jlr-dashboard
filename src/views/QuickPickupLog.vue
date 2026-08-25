<script setup>
/**
 * Quick Pickup — the no-login subcontractor pickup log (/quick-pickup).
 *
 * Warehouse staff open this page on a shared phone with no account, so the only
 * mutation an anonymous visitor gets is Undo of a batch THIS browser session
 * just recorded. Editing and deleting arbitrary rows (which feed payroll) is
 * reserved for a logged-in admin / employee_admin.
 *
 * Dates: both pickup_date and delivery_date are written from localToday(), never
 * from toISOString() — in UTC+8 a plain toISOString() before 08:00 stamps
 * yesterday and silently moves the row into the previous payroll week.
 *
 * Today's list is read by delivery_date, which is the column every other subcon
 * entry surface (Summary tally sheet, Deliveries page) writes; pickup_date is
 * written here but is not universally populated.
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { format, parseISO } from 'date-fns'
import { supabase } from '@/lib/supabase'
import { useUserStore } from '@/stores/useUserStore'
import { localToday, addDaysStr } from '@/lib/dateRanges'
import { loadSubconPrices, resolveSubconPrice } from '@/lib/subconPricing'

/* ------------------------------------------------------------------ roles */
// Safe with no session: the store starts { user: null, role: null }.
const userStore = useUserStore()
const canManage = computed(() => ['admin', 'employee_admin'].includes(userStore.role))

const today = localToday()
const todayLabel = computed(() => {
  try {
    return format(parseISO(today), 'EEE d MMM yyyy')
  } catch {
    return today
  }
})

/* ------------------------------------------------------------------- data */
const subcontractors = ref([])
const products = ref([])
// Per-subcon rate index; every rate shown or snapshotted here resolves through it.
const subconPrices = ref({})
const todayRows = ref([])
const lastProductsBySubcon = ref({})

const loading = ref(true)
const isSubmitting = ref(false)
const errorMsg = ref('')
const notice = ref('')

/* ------------------------------------------------------------------- form */
const subconId = ref(null)
const qty = ref({}) // productId -> pcs
const note = ref('')
const noteOpen = ref(false)

// Admin-only: the row ids this form is replacing (delete-then-insert on record)
const editingIds = ref([])
const editingMultiNote = ref(false)

/* ----------------------------------------------------------------- keypad */
const padProductId = ref(null)
const padBuffer = ref('')
const padKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫']

/* ------------------------------------------------- this session's own rows */
// Undo is anonymous-safe only because it is limited to ids inserted from this
// browser session. sessionStorage keeps that true across an accidental reload
// of the warehouse phone; it is scoped to `today` so a tab left open overnight
// cannot claim ownership of a new day's rows.
const SESSION_KEY = 'jlr_quick_pickup_owned'
const ownedIds = ref(new Set())

function loadOwned() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (parsed?.date !== today || !Array.isArray(parsed.ids)) {
      sessionStorage.removeItem(SESSION_KEY)
      return
    }
    ownedIds.value = new Set(parsed.ids)
  } catch {
    /* private mode / storage disabled — Undo simply won't survive a reload */
  }
}

function persistOwned() {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ date: today, ids: [...ownedIds.value] }))
  } catch {
    /* ignore */
  }
}

function rememberOwned(ids) {
  const next = new Set(ownedIds.value)
  ids.forEach(id => next.add(id))
  ownedIds.value = next
  persistOwned()
}

function forgetOwned(ids) {
  const next = new Set(ownedIds.value)
  ids.forEach(id => next.delete(id))
  ownedIds.value = next
  persistOwned()
}

/* ---------------------------------------------------------------- helpers */
const num = n => Number(n || 0).toLocaleString()
const peso = n =>
  '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function catColor(category) {
  if (category === 'Single Walled') return '#4ade80'
  if (category === 'Double Walled') return '#60a5fa'
  return 'rgba(255,255,255,.3)'
}

// The rate this subcontractor is paid for a product today: its own override if
// one is on file, otherwise the legacy global products.subcon_price. With no
// subcontractor picked yet the tiles simply show the global rate.
function rateOf(productId) {
  const product = products.value.find(p => p.id === productId)
  return resolveSubconPrice(subconPrices.value, subconId.value, productId, today, product)
}

function rateLabel(product) {
  return '₱' + rateOf(product?.id).toFixed(2)
}

function fmtTime(ms) {
  if (!ms) return ''
  try {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  } catch {
    return ''
  }
}

const prefersReducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

const rootEl = ref(null)
function scrollToForm() {
  rootEl.value?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

/* -------------------------------------------------------------- computeds */
// Repo-wide product order: Single Walled, then Double Walled, then the rest.
const sortedProducts = computed(() => {
  const categoryRank = { 'Single Walled': 0, 'Double Walled': 1 }
  return [...products.value].sort((a, b) => {
    const rankA = categoryRank[a.category] ?? 2
    const rankB = categoryRank[b.category] ?? 2
    if (rankA !== rankB) return rankA - rankB
    return String(a.name || '').localeCompare(String(b.name || ''))
  })
})

const selectedSubcon = computed(
  () => subcontractors.value.find(s => s.id === subconId.value) || null
)

const lines = computed(() =>
  sortedProducts.value
    .filter(p => (qty.value[p.id] || 0) > 0)
    .map(p => {
      const pcs = qty.value[p.id] || 0
      const rate = rateOf(p.id)
      return { id: p.id, name: p.name, category: p.category, qty: pcs, rate, amount: pcs * rate }
    })
)

const totalPcs = computed(() => lines.value.reduce((s, l) => s + l.qty, 0))
const totalValue = computed(() => lines.value.reduce((s, l) => s + l.amount, 0))
const isReady = computed(() => !!subconId.value && lines.value.length > 0)
const isEditing = computed(() => editingIds.value.length > 0)

const footerLabel = computed(() => {
  if (!subconId.value) return 'No subcontractor yet'
  if (!lines.value.length) return 'No products yet'
  return `${num(totalPcs.value)} pcs from ${selectedSubcon.value?.name || '—'}`
})

function chipSub(subcon) {
  if (subcon.id === subconId.value) return 'Selected'
  const names = lastProductsBySubcon.value[subcon.id]
  if (!names || !names.length) return 'No recent pickup'
  return 'Last: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : '')
}

/* ---------------------------------------------------------------- batches */
// Rows carry no batch id, so a "pickup" is reconstructed as: same subcontractor,
// with each row created within BATCH_WINDOW_MS of the previous row in the batch.
// Two minutes comfortably covers one multi-product insert (including the tally
// sheet's sequential per-product inserts) without gluing together two genuinely
// separate pickups from the same subcon.
const BATCH_WINDOW_MS = 2 * 60 * 1000

function rowTime(row) {
  const t = Date.parse(row?.created_at || '')
  return Number.isFinite(t) ? t : 0
}

const batches = computed(() => {
  const sorted = [...todayRows.value].sort(
    (a, b) => rowTime(b) - rowTime(a) || String(b.id).localeCompare(String(a.id))
  )

  const out = []
  const open = {} // subcon_id -> the batch still accepting older rows

  for (const row of sorted) {
    const key = row.subcon_id ?? 'unknown'
    const t = rowTime(row)
    let batch = open[key]
    if (!batch || batch.earliestTs - t > BATCH_WINDOW_MS) {
      batch = {
        key: `${key}::${row.id}`,
        subconId: row.subcon_id,
        subconName: row.subcontractors?.name || 'Unknown',
        rows: [],
        earliestTs: t
      }
      open[key] = batch
      out.push(batch)
    }
    batch.rows.push(row)
    batch.earliestTs = t
  }

  return out.map(decorateBatch)
})

function decorateBatch(batch) {
  const items = []
  const byProduct = new Map()

  for (const row of batch.rows) {
    const pcs = Number(row.quantity) || 0
    const rate = Number(row.price_snapshot ?? row.products?.subcon_price) || 0
    const existing = byProduct.get(row.product_id)
    if (existing) {
      existing.qty += pcs
      existing.amount += pcs * rate
    } else {
      const item = {
        productId: row.product_id,
        name: row.products?.name || 'Unknown product',
        category: row.products?.category || '',
        qty: pcs,
        amount: pcs * rate
      }
      byProduct.set(row.product_id, item)
      items.push(item)
    }
  }

  const notes = [...new Set(batch.rows.map(r => String(r.notes || '').trim()).filter(Boolean))]
  const ids = batch.rows.map(r => r.id)
  const owned = ids.filter(id => ownedIds.value.has(id))

  return {
    ...batch,
    items,
    ids,
    owned,
    fresh: owned.length > 0,
    note: notes[0] || '',
    multiNote: notes.length > 1,
    pcs: items.reduce((s, i) => s + i.qty, 0),
    value: items.reduce((s, i) => s + i.amount, 0),
    time: fmtTime(batch.earliestTs)
  }
}

const recordedValue = computed(() => batches.value.reduce((s, b) => s + b.value, 0))
const recordedCount = computed(() => batches.value.length)

/* ----------------------------------------------------------------- keypad */
const padProduct = computed(() => products.value.find(p => p.id === padProductId.value) || null)

// Empty buffer shows the line's current qty; typing replaces it.
const padValue = computed(() => {
  if (padBuffer.value === '') return qty.value[padProductId.value] || 0
  return parseInt(padBuffer.value, 10) || 0
})

function padKeyStyle(key) {
  if (key === '⌫') return { background: 'rgba(248,113,113,.1)', color: '#fca5a5' }
  if (key === '00' || key === '0') return { background: 'rgba(255,255,255,.03)', color: '#fff' }
  return { background: 'rgba(255,255,255,.05)', color: '#fff' }
}

function openPad(productId) {
  padProductId.value = productId
  padBuffer.value = ''
}

function closePad() {
  padProductId.value = null
  padBuffer.value = ''
}

function pressKey(key) {
  if (key === '⌫') {
    const base = padBuffer.value === '' ? String(padValue.value) : padBuffer.value
    padBuffer.value = base.slice(0, -1)
    return
  }
  padBuffer.value = (padBuffer.value + key).replace(/^0+(?=\d)/, '').slice(0, 6)
}

function quickAdd(increment) {
  padBuffer.value = String(padValue.value + increment)
}

function padDone() {
  const id = padProductId.value
  if (id !== null && id !== undefined) {
    if (padValue.value > 0) setQty(id, padValue.value)
    else removeLine(id)
  }
  closePad()
}

function setQty(productId, value) {
  qty.value = { ...qty.value, [productId]: value }
}

function removeLine(productId) {
  const next = { ...qty.value }
  delete next[productId]
  qty.value = next
  if (padProductId.value === productId) closePad()
}

function selectSubcon(id) {
  subconId.value = subconId.value === id ? null : id
  closePad()
}

function onKeydown(event) {
  if (event.key === 'Escape' && padProductId.value !== null) closePad()
}

/* ------------------------------------------------------------------- form */
function resetForm() {
  subconId.value = null
  qty.value = {}
  note.value = ''
  noteOpen.value = false
  editingIds.value = []
  editingMultiNote.value = false
  closePad()
}

function cancelEdit() {
  resetForm()
  notice.value = ''
}

function loadIntoForm(batch, ids) {
  const wanted = new Set(ids)
  const rows = batch.rows.filter(r => wanted.has(r.id))
  const next = {}
  for (const row of rows) {
    next[row.product_id] = (next[row.product_id] || 0) + (Number(row.quantity) || 0)
  }
  subconId.value = batch.subconId
  qty.value = next
  note.value = batch.note || ''
  noteOpen.value = !!batch.note
  closePad()
  scrollToForm()
}

/* ------------------------------------------------------------------- data */
async function fetchOptions() {
  const [productRes, subconRes, priceIndex] = await Promise.all([
    supabase.from('products').select('id, name, category, subcon_price').order('name'),
    supabase.from('subcontractors').select('id, name').order('name'),
    loadSubconPrices()
  ])

  if (productRes.error) throw productRes.error
  if (subconRes.error) throw subconRes.error

  products.value = productRes.data || []
  subcontractors.value = subconRes.data || []
  subconPrices.value = priceIndex
}

async function fetchToday() {
  const { data, error } = await supabase
    .from('subcon_deliveries')
    .select(
      'id, subcon_id, product_id, quantity, notes, created_at, delivery_date, price_snapshot,' +
        ' products(id, name, category, subcon_price), subcontractors(id, name)'
    )
    .eq('delivery_date', today)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  if (error) throw error
  todayRows.value = data || []
}

// One extra query powers every chip's "Last: …" sub-line.
async function fetchLastPickups() {
  const since = addDaysStr(today, -30)
  const { data, error } = await supabase
    .from('subcon_deliveries')
    .select('subcon_id, delivery_date, products(name)')
    .gte('delivery_date', since)
    .lte('delivery_date', today)
    .order('delivery_date', { ascending: false })
    .limit(2000)

  if (error) {
    // Purely decorative — never block entry on it.
    console.warn('[QuickPickup] last-pickup hints unavailable:', error.message)
    return
  }

  const latest = {}
  for (const row of data || []) {
    if (!row.subcon_id) continue
    const current = latest[row.subcon_id]
    if (!current || String(row.delivery_date) > current.date) {
      latest[row.subcon_id] = { date: String(row.delivery_date), names: [] }
    }
    const bucket = latest[row.subcon_id]
    if (bucket.date !== String(row.delivery_date)) continue
    const name = row.products?.name
    if (name && !bucket.names.includes(name)) bucket.names.push(name)
  }

  lastProductsBySubcon.value = Object.fromEntries(
    Object.entries(latest).map(([id, v]) => [id, v.names])
  )
}

/* ---------------------------------------------------------------- actions */
async function record() {
  if (!isReady.value || isSubmitting.value) return

  isSubmitting.value = true
  errorMsg.value = ''
  notice.value = ''

  const replacing = [...editingIds.value]
  const wasEditing = replacing.length > 0
  let oldRowsRemoved = false

  try {
    const stamp = new Date().toISOString()
    const payload = lines.value.map(line => ({
      subcon_id: subconId.value,
      product_id: line.id,
      quantity: line.qty,
      pickup_date: today,
      delivery_date: today,
      price_snapshot: line.rate,
      notes: note.value.trim() || '',
      created_at: stamp
    }))

    if (wasEditing) {
      const { error: deleteError } = await supabase
        .from('subcon_deliveries')
        .delete()
        .in('id', replacing)
      if (deleteError) throw deleteError
      oldRowsRemoved = true
      forgetOwned(replacing)
      todayRows.value = todayRows.value.filter(r => !replacing.includes(r.id))
    }

    const { data, error } = await supabase.from('subcon_deliveries').insert(payload).select('id')
    if (error) throw error

    const insertedIds = (data || []).map(r => r.id)
    rememberOwned(insertedIds)

    // Optimistic prepend so the batch appears instantly on a slow phone; the
    // refetch below reconciles it with what the DB actually stored.
    const subcon = selectedSubcon.value
    todayRows.value = [
      ...payload.map((row, i) => ({
        ...row,
        id: insertedIds[i],
        products: products.value.find(p => p.id === row.product_id) || null,
        subcontractors: subcon ? { id: subcon.id, name: subcon.name } : null
      })),
      ...todayRows.value
    ]

    const subconName = subcon?.name || 'subcontractor'
    resetForm()
    notice.value = wasEditing
      ? `Pickup for ${subconName} updated.`
      : `Pickup for ${subconName} recorded.`

    await fetchToday()
  } catch (err) {
    console.error('[QuickPickup] record failed:', err)
    if (oldRowsRemoved) {
      // The old rows are already gone; the replacement insert is what failed.
      // The form still holds everything, so pressing Record again re-saves it.
      errorMsg.value =
        'The old rows were removed but the new ones could not be saved. Everything is still in the form — press Record again.'
      editingIds.value = []
      editingMultiNote.value = false
    } else {
      errorMsg.value = wasEditing
        ? 'Could not save the changes. The recorded pickup is unchanged — please try again.'
        : 'Could not record the pickup. Please try again.'
      if (wasEditing) editingIds.value = replacing
    }
  } finally {
    isSubmitting.value = false
  }
}

// Anonymous-safe: only ever touches ids inserted by this browser session.
async function undoBatch(batch) {
  if (isSubmitting.value) return
  const ids = batch.owned
  if (!ids.length) return

  isSubmitting.value = true
  errorMsg.value = ''
  notice.value = ''

  try {
    const { error } = await supabase.from('subcon_deliveries').delete().in('id', ids)
    if (error) throw error

    forgetOwned(ids)
    todayRows.value = todayRows.value.filter(r => !ids.includes(r.id))
    editingIds.value = []
    editingMultiNote.value = false
    loadIntoForm(batch, ids)
    notice.value = 'Undone — the pickup is back in the form for correction.'

    await fetchToday()
  } catch (err) {
    console.error('[QuickPickup] undo failed:', err)
    errorMsg.value = 'Could not undo that pickup. It is still recorded — please try again.'
  } finally {
    isSubmitting.value = false
  }
}

/* ------------------------------------------ admin-only batch management */
function editBatch(batch) {
  if (!canManage.value) return
  errorMsg.value = ''
  notice.value = ''
  loadIntoForm(batch, batch.ids)
  editingIds.value = [...batch.ids]
  editingMultiNote.value = batch.multiNote
}

async function deleteBatch(batch) {
  if (!canManage.value || isSubmitting.value) return
  if (!confirm(`Delete this pickup — ${batch.pcs} pcs for ${batch.subconName}? This cannot be undone.`)) {
    return
  }

  isSubmitting.value = true
  errorMsg.value = ''
  notice.value = ''

  try {
    const { error } = await supabase.from('subcon_deliveries').delete().in('id', batch.ids)
    if (error) throw error

    forgetOwned(batch.ids)
    if (editingIds.value.some(id => batch.ids.includes(id))) resetForm()
    todayRows.value = todayRows.value.filter(r => !batch.ids.includes(r.id))
    notice.value = `Pickup for ${batch.subconName} deleted.`

    await fetchToday()
  } catch (err) {
    console.error('[QuickPickup] delete failed:', err)
    errorMsg.value = 'Could not delete that pickup. Please try again.'
  } finally {
    isSubmitting.value = false
  }
}

/* ------------------------------------------------------------------- init */
onMounted(async () => {
  loadOwned()
  window.addEventListener('keydown', onKeydown)
  try {
    await fetchOptions()
    await Promise.all([fetchToday(), fetchLastPickups()])
  } catch (err) {
    console.error('[QuickPickup] load failed:', err)
    errorMsg.value = 'Could not load the page. Check the connection and refresh.'
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="rootEl" class="qp min-h-screen flex flex-col text-white"
    :style="{ marginBottom: userStore.user ? 'calc(-4rem - env(safe-area-inset-bottom))' : '0' }">
    <!-- ================================================================ -->
    <!-- Sticky header                                                    -->
    <!-- ================================================================ -->
    <header class="qp-header sticky top-0 z-30 px-[18px] py-3.5 flex items-center justify-between gap-4">
      <div class="flex flex-col gap-[3px] min-w-0">
        <div class="text-[10.5px] tracking-[.16em] uppercase font-semibold text-white/35">JLR · Subcon</div>
        <h1 class="text-[19px] font-bold tracking-[-.01em] leading-tight">Quick Pickup</h1>
      </div>
      <div class="flex flex-col items-end gap-[3px] shrink-0">
        <div class="mono text-[13px] font-semibold text-white/75 whitespace-nowrap">{{ todayLabel }}</div>
        <div class="text-[11px] font-semibold text-white/35 whitespace-nowrap">
          {{ recordedCount }} {{ recordedCount === 1 ? 'pickup' : 'pickups' }} logged
        </div>
      </div>
    </header>

    <p v-if="loading" class="px-[18px] py-10 text-sm italic text-white/40">Loading…</p>

    <!-- ================================================================ -->
    <!-- Main — entry flow + recorded today                               -->
    <!-- ================================================================ -->
    <main v-else class="flex-1 flex flex-wrap items-start gap-[18px] px-[18px] pt-[18px]"
      :style="{ paddingBottom: userStore.user ? 'calc(10.5rem + env(safe-area-inset-bottom))' : 'calc(7rem + env(safe-area-inset-bottom))' }">
      <!-- ============================ ENTRY ============================ -->
      <section class="flex-[1_1_340px] min-w-0 flex flex-col gap-[18px]">
        <!-- Step 1 — subcontractor -->
        <div class="flex flex-col gap-3">
          <div class="flex items-center gap-2.5">
            <span class="qp-step" :class="{ 'is-done': !!subconId }">1</span>
            <h2 class="text-[15px] font-semibold">Who are you picking up from?</h2>
          </div>

          <div class="qp-chip-grid">
            <button v-for="s in subcontractors" :key="s.id" type="button" @click="selectSubcon(s.id)"
              :aria-pressed="s.id === subconId" class="qp-chip" :class="{ 'is-on': s.id === subconId }">
              <span class="text-[13.5px] font-semibold leading-tight truncate w-full text-left">{{ s.name }}</span>
              <span class="text-[10.5px] font-medium leading-tight truncate w-full text-left qp-chip-sub">
                {{ chipSub(s) }}
              </span>
            </button>
            <p v-if="!subcontractors.length" class="text-[13px] italic text-white/30">
              No subcontractors set up yet.
            </p>
          </div>
        </div>

        <!-- Step 2 — products -->
        <div v-if="subconId" class="qp-fade flex flex-col gap-3">
          <div class="flex items-center gap-2.5">
            <span class="qp-step" :class="{ 'is-done': lines.length > 0 }">2</span>
            <h2 class="text-[15px] font-semibold">What did you pick up?</h2>
          </div>

          <div class="qp-tile-grid">
            <button v-for="p in sortedProducts" :key="p.id" type="button" @click="openPad(p.id)"
              :aria-pressed="(qty[p.id] || 0) > 0"
              :aria-label="`${p.name}, ${qty[p.id] || 0} pieces, ${rateLabel(p)} each`" class="qp-tile"
              :class="{ 'is-on': (qty[p.id] || 0) > 0, 'is-pad': padProductId === p.id }">
              <span class="flex items-center justify-between gap-1.5 w-full">
                <span class="text-[12.5px] font-semibold text-white/75 truncate">{{ p.name }}</span>
                <span class="w-1.5 h-1.5 rounded-full flex-none" :style="{ background: catColor(p.category) }"></span>
              </span>
              <span class="flex items-end justify-between gap-1.5 w-full">
                <span class="mono text-[22px] font-bold tracking-[-.02em] leading-none"
                  :style="{ color: (qty[p.id] || 0) > 0 ? '#fff' : 'rgba(255,255,255,.2)' }">
                  {{ (qty[p.id] || 0) > 0 ? num(qty[p.id]) : '–' }}
                </span>
                <span class="mono text-[10px] font-semibold text-white/30 pb-0.5">{{ rateLabel(p) }}</span>
              </span>
            </button>
          </div>
        </div>

        <!-- This pickup -->
        <div v-if="lines.length" class="qp-fade qp-card flex flex-col gap-2.5 p-3.5">
          <div class="flex items-center justify-between gap-2">
            <div class="text-[11px] tracking-[.12em] uppercase font-semibold text-white/35">This pickup</div>
            <button v-if="isEditing" type="button" @click="cancelEdit" class="qp-mini">Cancel edit</button>
          </div>

          <p v-if="isEditing" class="text-[11.5px] leading-snug text-amber-300/90">
            Editing a recorded pickup — saving replaces those rows.
            <template v-if="editingMultiNote">
              Heads up: this pickup has different notes on separate lines and they will be replaced by the single
              note below.
            </template>
          </p>

          <div v-for="line in lines" :key="line.id" class="flex items-center gap-2.5">
            <span class="w-1.5 h-1.5 rounded-full flex-none" :style="{ background: catColor(line.category) }"></span>
            <span class="text-[13.5px] text-white/80 min-w-0 flex-1 truncate">{{ line.name }}</span>
            <button type="button" @click="openPad(line.id)" class="qp-qty mono"
              :aria-label="`Change quantity for ${line.name}`">
              {{ num(line.qty) }} pcs
            </button>
            <span class="mono text-[13.5px] font-semibold text-[#4ade80] w-[76px] text-right shrink-0">
              {{ peso(line.amount) }}
            </span>
            <button type="button" @click="removeLine(line.id)" class="qp-x" :aria-label="`Remove ${line.name}`">
              ✕
            </button>
          </div>

          <div class="pt-1">
            <button type="button" @click="noteOpen = !noteOpen" :aria-expanded="noteOpen" class="qp-mini">
              {{ noteOpen ? 'Hide note' : '+ Add a note' }}
            </button>
            <textarea v-if="noteOpen" v-model="note" rows="2" class="qp-note mt-2.5"
              placeholder="e.g. 2 boxes damaged, replaced on site"></textarea>
          </div>
        </div>

        <!-- Empty state -->
        <div v-if="!subconId" class="qp-empty">
          <div class="text-[14px] font-semibold text-white/60">Pick a subcontractor to start</div>
          <p class="text-[12.5px] leading-relaxed text-white/35">
            Tap a name above, then tap each product you handed over and type the pieces.
          </p>
        </div>

        <p v-if="errorMsg" class="text-[12.5px] text-red-400" role="alert">{{ errorMsg }}</p>
        <p v-if="notice" class="text-[12.5px] text-[#86efac]" role="status" aria-live="polite">{{ notice }}</p>
      </section>

      <!-- ======================= RECORDED TODAY ======================== -->
      <section class="flex-[1_1_300px] min-w-0 flex flex-col gap-3">
        <div class="flex items-baseline justify-between gap-3">
          <h2 class="text-[15px] font-semibold">Recorded today</h2>
          <span class="mono text-[12.5px] font-semibold text-white/45">{{ peso(recordedValue) }} total</span>
        </div>

        <div v-if="!batches.length" class="qp-empty">
          <div class="text-[13px] italic text-white/30">Nothing recorded yet today.</div>
        </div>

        <div v-for="batch in batches" :key="batch.key" class="qp-card flex flex-col gap-2.5 p-3.5"
          :class="{ 'is-fresh': batch.fresh }">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-baseline gap-2 min-w-0">
              <span class="text-[13.5px] font-semibold truncate">{{ batch.subconName }}</span>
              <span class="mono text-[11px] text-white/35 shrink-0">{{ batch.time }}</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button v-if="batch.fresh" type="button" @click="undoBatch(batch)" :disabled="isSubmitting"
                class="qp-mini qp-mini-undo">Undo</button>
              <template v-if="canManage">
                <button type="button" @click="editBatch(batch)" :disabled="isSubmitting" class="qp-mini">Edit</button>
                <button type="button" @click="deleteBatch(batch)" :disabled="isSubmitting"
                  class="qp-mini qp-mini-danger">Delete</button>
              </template>
            </div>
          </div>

          <div class="flex flex-wrap gap-1.5">
            <span v-for="item in batch.items" :key="item.productId" class="qp-item-chip">
              {{ item.name }} <span class="mono font-semibold text-white/80">{{ num(item.qty) }}</span>
            </span>
          </div>

          <p v-if="batch.note" class="text-[11.5px] italic leading-snug text-white/45">{{ batch.note }}</p>

          <div class="flex items-center justify-between gap-2 mt-0.5 pt-2.5 border-t border-white/[.07]">
            <span class="mono text-[11.5px] text-white/40">{{ num(batch.pcs) }} pcs</span>
            <span class="mono text-[13px] font-semibold text-[#4ade80]">{{ peso(batch.value) }}</span>
          </div>
        </div>
      </section>
    </main>

    <!-- ================================================================ -->
    <!-- Sticky footer bar                                                -->
    <!-- ================================================================ -->
    <div v-if="!loading" class="qp-footer sticky bottom-0 z-30 flex items-center gap-3 px-[18px] pt-4"
      :style="{ paddingBottom: userStore.user ? 'calc(4rem + env(safe-area-inset-bottom) + 14px)' : 'calc(env(safe-area-inset-bottom) + 14px)' }">
      <div class="flex flex-col gap-0.5 flex-1 min-w-0">
        <div class="text-[11px] font-semibold tracking-[.1em] uppercase truncate"
          :style="{ color: isReady ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.25)' }">
          {{ footerLabel }}
        </div>
        <div class="mono text-[25px] font-bold tracking-[-.02em] leading-tight"
          :style="{ color: isReady ? '#fff' : 'rgba(255,255,255,.25)' }">
          {{ peso(totalValue) }}
        </div>
      </div>
      <button type="button" @click="record" :disabled="!isReady || isSubmitting" class="qp-record">
        {{ isSubmitting ? 'Saving…' : (isEditing ? 'Save changes' : 'Record pickup') }}
      </button>
    </div>

    <!-- ================================================================ -->
    <!-- Keypad bottom sheet                                              -->
    <!-- ================================================================ -->
    <template v-if="padProduct">
      <div class="fixed inset-0 z-[60] bg-black/60" @click="closePad"></div>
      <div class="qp-sheet fixed inset-x-0 bottom-0 z-[70] mx-auto w-full max-w-[440px] flex flex-col gap-3.5 px-[18px] pt-4"
        role="dialog" aria-modal="true" :aria-label="`Enter pieces for ${padProduct.name}`">
        <div class="flex items-center justify-between gap-2.5">
          <div class="flex flex-col gap-0.5 min-w-0">
            <div class="text-[17px] font-bold truncate">{{ padProduct.name }}</div>
            <div class="text-[11.5px] text-white/40 truncate">
              {{ rateLabel(padProduct) }} / pc · {{ selectedSubcon?.name || 'No subcontractor' }}
            </div>
          </div>
          <button type="button" @click="closePad" class="qp-close">Close</button>
        </div>

        <div class="flex items-end justify-between gap-3 px-3.5 py-3 rounded-2xl qp-live">
          <div class="flex items-baseline gap-1.5">
            <div class="mono text-[40px] font-bold tracking-[-.03em] leading-none">{{ num(padValue) }}</div>
            <div class="text-[13px] font-semibold text-white/40">pcs</div>
          </div>
          <div class="mono text-base font-bold text-[#4ade80]">
            {{ peso(padValue * rateOf(padProduct.id)) }}
          </div>
        </div>

        <div class="flex gap-2">
          <button v-for="inc in [100, 250, 500, 1000]" :key="inc" type="button" @click="quickAdd(inc)"
            class="qp-quick mono">+{{ inc }}</button>
        </div>

        <div class="grid grid-cols-3 gap-2">
          <button v-for="k in padKeys" :key="k" type="button" @click="pressKey(k)" class="qp-key mono"
            :style="padKeyStyle(k)">{{ k }}</button>
        </div>

        <button type="button" @click="padDone" class="qp-pad-done" :class="{ 'is-remove': padValue <= 0 }">
          {{ padValue > 0 ? `Save ${num(padValue)} pcs` : 'Remove from pickup' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Page shell — IBM Plex is scoped to this view (same approach as
   AdminDashboard.vue / DriverTracking.vue) so no other page shifts. */
.qp {
  background: #07090b;
  font-family: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  -webkit-font-smoothing: antialiased;
  padding-bottom: env(safe-area-inset-bottom);
}

.mono {
  font-family: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
}

.qp-header {
  background: rgba(7, 9, 11, .92);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid rgba(255, 255, 255, .08);
}

.qp-card {
  background: rgba(255, 255, 255, .035);
  border: 1px solid rgba(255, 255, 255, .08);
  border-radius: 16px;
}

.qp-card.is-fresh {
  background: rgba(74, 222, 128, .08);
  border-color: rgba(74, 222, 128, .28);
}

.qp-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 22px 18px;
  border-radius: 16px;
  border: 1px dashed rgba(255, 255, 255, .14);
  background: rgba(255, 255, 255, .02);
}

/* Step badges --------------------------------------------------------------- */
.qp-step {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 19px;
  height: 19px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  background: rgba(255, 255, 255, .08);
  color: rgba(255, 255, 255, .5);
}

.qp-step.is-done {
  background: rgba(74, 222, 128, .18);
  color: #86efac;
}

/* Step 1 — subcontractor chips --------------------------------------------- */
.qp-chip-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 9px;
}

.qp-chip {
  display: flex;
  flex-direction: column;
  gap: 3px;
  align-items: flex-start;
  justify-content: center;
  min-height: 56px;
  padding: 9px 12px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, .14);
  background: transparent;
  color: rgba(255, 255, 255, .72);
  cursor: pointer;
  text-align: left;
  overflow: hidden;
}

.qp-chip-sub {
  color: rgba(255, 255, 255, .3);
}

.qp-chip.is-on {
  border-color: #4ade80;
  background: rgba(74, 222, 128, .14);
  color: #fff;
}

.qp-chip.is-on .qp-chip-sub {
  color: #86efac;
}

/* Step 2 — product tiles ---------------------------------------------------- */
.qp-tile-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 9px;
}

.qp-tile {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: stretch;
  height: 92px;
  padding: 10px 11px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, .08);
  background: rgba(255, 255, 255, .03);
  cursor: pointer;
  text-align: left;
  overflow: hidden;
}

.qp-tile.is-on {
  background: rgba(74, 222, 128, .07);
  border-color: rgba(74, 222, 128, .3);
}

.qp-tile.is-pad {
  background: rgba(74, 222, 128, .16);
  border-color: #4ade80;
}

/* This pickup --------------------------------------------------------------- */
.qp-qty {
  flex: none;
  min-width: 68px;
  min-height: 34px;
  padding: 6px 10px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, .12);
  background: rgba(255, 255, 255, .05);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.qp-x {
  flex: none;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: rgba(255, 255, 255, .35);
  font-size: 13px;
  cursor: pointer;
}

.qp-x:hover {
  background: rgba(248, 113, 113, .12);
  color: #fca5a5;
}

.qp-mini {
  min-height: 32px;
  padding: 6px 11px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, .12);
  background: rgba(255, 255, 255, .04);
  color: rgba(255, 255, 255, .65);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.qp-mini:disabled {
  opacity: .45;
  cursor: default;
}

.qp-mini-undo {
  border-color: rgba(74, 222, 128, .35);
  background: rgba(74, 222, 128, .14);
  color: #86efac;
}

.qp-mini-danger {
  border-color: rgba(248, 113, 113, .3);
  background: rgba(248, 113, 113, .1);
  color: #fca5a5;
}

.qp-note {
  width: 100%;
  min-height: 60px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, .12);
  background: rgba(255, 255, 255, .04);
  color: #fff;
  font-size: 13px;
  font-family: inherit;
  resize: vertical;
  outline: none;
}

.qp-note::placeholder {
  color: rgba(255, 255, 255, .25);
}

/* Recorded today ------------------------------------------------------------ */
.qp-item-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 9px;
  border-radius: 8px;
  background: rgba(255, 255, 255, .05);
  color: rgba(255, 255, 255, .6);
  font-size: 11.5px;
  font-weight: 500;
}

/* Sticky footer ------------------------------------------------------------- */
.qp-footer {
  background: linear-gradient(180deg, rgba(7, 9, 11, 0) 0%, #07090b 26%);
  padding-bottom: calc(20px + env(safe-area-inset-bottom));
}

.qp-record {
  flex: none;
  min-height: 52px;
  padding: 15px 20px;
  border: none;
  border-radius: 16px;
  background: #16a34a;
  color: #fff;
  font-size: 14.5px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}

.qp-record:disabled {
  background: rgba(255, 255, 255, .06);
  color: rgba(255, 255, 255, .3);
  cursor: default;
}

/* Keypad sheet -------------------------------------------------------------- */
.qp-sheet {
  background: #12181b;
  border-top: 1px solid rgba(255, 255, 255, .12);
  border-radius: 20px 20px 0 0;
  box-shadow: 0 -20px 60px rgba(0, 0, 0, .55);
  padding-bottom: calc(22px + env(safe-area-inset-bottom));
}

.qp-live {
  background: rgba(74, 222, 128, .08);
  border: 1px solid rgba(74, 222, 128, .22);
}

.qp-close {
  flex: none;
  min-height: 40px;
  padding: 9px 13px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, .12);
  background: transparent;
  color: rgba(255, 255, 255, .5);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.qp-quick {
  flex: 1;
  min-height: 44px;
  padding: 11px 4px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, .12);
  background: rgba(255, 255, 255, .04);
  color: rgba(255, 255, 255, .75);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.qp-key {
  height: 54px;
  border: 1px solid rgba(255, 255, 255, .08);
  border-radius: 14px;
  font-size: 21px;
  font-weight: 600;
  cursor: pointer;
}

.qp-pad-done {
  min-height: 54px;
  padding: 16px;
  border: none;
  border-radius: 16px;
  background: #16a34a;
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
}

.qp-pad-done.is-remove {
  background: rgba(248, 113, 113, .14);
  color: #fca5a5;
}

/* Focus + motion ------------------------------------------------------------ */
.qp :is(button, a, textarea, input):focus-visible {
  outline: 2px solid #4ade80;
  outline-offset: -2px;
  border-radius: 10px;
}

.qp :is(button, a) {
  transition: background-color .15s ease, color .15s ease, border-color .15s ease, opacity .15s ease;
}

@media (prefers-reduced-motion: no-preference) {
  .qp-fade {
    animation: fadeIn .2s ease-out;
  }

  .qp-sheet {
    animation: sheetUp .2s ease-out;
  }
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes sheetUp {
  from {
    transform: translateY(100%);
  }

  to {
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .qp * {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}
</style>
