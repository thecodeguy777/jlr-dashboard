<template>
    <div class="touch-targets text-white">
        <!-- ============================================================ -->
        <!-- 1a — PHONE ENTRY                                             -->
        <!-- ============================================================ -->
        <!-- bleeds past PayrollTabs' p-6 so the header/rail run edge to edge -->
        <div class="md:hidden -mx-6 -mt-6">
            <!-- Header -->
            <div class="px-[18px] pt-5 pb-3.5 flex flex-col gap-3 border-b border-white/[.07] bg-[#0d1214]">
                <div class="flex items-center justify-between gap-3">
                    <div class="flex flex-col gap-[3px] min-w-0">
                        <div class="text-[19px] font-black tracking-[-.01em] leading-tight">Bodega Stock</div>
                        <div class="text-xs text-white/40">Counted {{ weekLabel }}</div>
                    </div>
                    <input type="date" v-model="selectedDate"
                        class="shrink-0 bg-[rgba(74,222,128,.12)] border border-[rgba(74,222,128,.3)] text-[#86efac] text-[11px] font-bold px-2.5 py-1.5 rounded-full outline-none" />
                </div>
                <div class="flex items-center gap-2">
                    <div class="flex-1 h-[5px] rounded-full bg-white/[.08] overflow-hidden">
                        <div class="h-full rounded-full bg-[#4ade80] transition-[width] duration-300"
                            :style="{ width: progressPct + '%' }"></div>
                    </div>
                    <div class="text-[11.5px] font-bold text-white/50 whitespace-nowrap">{{ loggedLabel }}</div>
                </div>
            </div>

            <!-- Worker chip rail -->
            <div class="noscroll flex gap-2 px-[18px] py-3.5 overflow-x-auto border-b border-white/[.07]">
                <button v-for="w in workers" :key="w.id" @click="selectWorker(w.id)"
                    class="flex-none flex flex-col gap-[3px] items-start px-[13px] py-[9px] rounded-[14px] border min-h-[48px]"
                    :style="chipStyle(w.id)">
                    <div class="text-[13.5px] font-bold whitespace-nowrap" :style="{ color: chipNameColor(w.id) }">
                        {{ w.name }}
                    </div>
                    <div class="text-[10.5px] font-bold whitespace-nowrap" :style="{ color: chipSubColor(w.id) }">
                        {{ chipSub(w.id) }}
                    </div>
                </button>
            </div>

            <div v-if="loading" class="text-white/40 text-sm italic px-[18px] py-8">Loading data…</div>

            <template v-else-if="activeWorker">
                <div class="px-[18px] pt-4 pb-[160px]">
                    <div class="flex items-baseline justify-between mb-3">
                        <div class="text-[15px] font-black">{{ activeWorker.name }}</div>
                        <div class="text-[11.5px] text-white/[.35]">Tap a product to enter pieces</div>
                    </div>

                    <!-- Product tiles -->
                    <div class="grid grid-cols-3 gap-[9px]">
                        <button v-for="p in products" :key="p.id" @click="openPad(p.id)"
                            class="flex flex-col justify-between items-stretch h-[92px] px-[11px] py-2.5 rounded-2xl border text-left"
                            :style="tileStyle(p)">
                            <div class="flex items-center justify-between gap-1">
                                <div class="text-[12.5px] font-bold text-white/75 truncate">{{ p.name }}</div>
                                <div class="w-1.5 h-1.5 rounded-full flex-none"
                                    :style="{ background: catColor(p.category) }"></div>
                            </div>
                            <div class="flex items-end justify-between gap-1">
                                <div class="text-[22px] font-black tracking-[-.02em] leading-none"
                                    :style="{ color: getQty(activeWorkerId, p.id) > 0 ? '#fff' : 'rgba(255,255,255,.2)' }">
                                    {{ getQty(activeWorkerId, p.id) > 0 ? num(getQty(activeWorkerId, p.id)) : '–' }}
                                </div>
                                <div class="text-[10px] font-bold text-white/30 pb-0.5">{{ rateLabel(p) }}</div>
                            </div>
                        </button>
                    </div>

                    <!-- This worker -->
                    <div
                        class="mt-[18px] flex flex-col gap-[9px] p-3.5 rounded-2xl bg-white/[.03] border border-white/[.07]">
                        <div class="text-[11px] tracking-[.12em] uppercase font-bold text-white/[.35]">This worker</div>
                        <div v-for="line in activeLines" :key="line.id" class="flex items-center justify-between gap-2.5">
                            <div class="text-[13.5px] text-white/80 min-w-0 truncate">
                                {{ line.name }} <span class="text-white/[.35]">× {{ num(line.qty) }}</span>
                            </div>
                            <div class="text-[13.5px] font-bold text-[#4ade80] shrink-0">{{ peso(line.amount) }}</div>
                        </div>
                        <div v-if="!activeLines.length" class="text-[13px] italic text-white/30">Nothing logged yet.</div>
                    </div>

                    <p v-if="errorMsg" class="mt-3 text-xs text-red-400">{{ errorMsg }}</p>
                    <p v-if="notice" class="mt-3 text-xs text-amber-300">{{ notice }}</p>
                </div>
            </template>

            <!-- Sticky footer -->
            <div v-if="activeWorker"
                class="sticky z-30 px-[18px] pt-3.5 pb-5 flex items-center gap-3"
                style="bottom: calc(4rem + env(safe-area-inset-bottom)); background:linear-gradient(180deg,rgba(11,15,17,0) 0%,#0b0f11 26%)">
                <div class="flex flex-col gap-0.5 flex-1 min-w-0">
                    <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">
                        Value of count · {{ num(workerPcs(activeWorkerId)) }} pcs
                    </div>
                    <div class="text-[25px] font-black tracking-[-.02em] text-white leading-tight">
                        {{ peso(workerPayout(activeWorkerId)) }}
                    </div>
                </div>
                <button @click="saveWorkerAndAdvance" :disabled="isSaving"
                    class="flex-none rounded-2xl bg-[#16a34a] text-white text-[14.5px] font-black px-5 py-[15px] min-h-[52px] whitespace-nowrap disabled:opacity-50">
                    {{ isSaving ? 'Saving…' : (workerStatus(activeWorkerId) === 'saved' ? 'Saved ✓' : 'Save worker') }}
                </button>
            </div>
        </div>

        <!-- ============================================================ -->
        <!-- 1b — TALLY SHEET (desktop)                                   -->
        <!-- ============================================================ -->
        <div class="hidden md:flex flex-col rounded-[20px] border border-white/[.12] bg-[#0b0f11] overflow-hidden">
            <!-- Header -->
            <div
                class="px-[22px] py-[18px] flex items-center justify-between gap-5 border-b border-white/[.07] bg-[#0d1214]">
                <div class="flex flex-col gap-[3px]">
                    <div class="text-[18px] font-black tracking-[-.01em]">
                        Bodega Stock — counted {{ weekLabel }}
                    </div>
                    <div class="text-xs text-white/40">
                        {{ loggedLabel }} · unsaved changes are kept until you press Save all
                    </div>
                </div>
                <div class="flex gap-2.5 items-center">
                    <input type="date" v-model="selectedDate"
                        class="bg-white/[.04] border border-white/[.14] text-white/80 text-[13px] font-bold rounded-[11px] px-3.5 py-2.5 outline-none" />
                    <button @click="copyLastWeek" :disabled="isSaving || loading"
                        class="border border-white/[.14] bg-white/[.04] text-white/80 text-[13px] font-bold rounded-[11px] px-3.5 py-2.5 hover:bg-white/[.08] disabled:opacity-40">
                        Copy last count
                    </button>
                    <button @click="showPicker = !showPicker"
                        class="border border-[rgba(74,222,128,.35)] bg-[rgba(74,222,128,.12)] text-[#86efac] text-[13px] font-bold rounded-[11px] px-3.5 py-2.5 hover:bg-[rgba(74,222,128,.18)]">
                        + Add worker
                    </button>
                </div>
            </div>

            <!-- Picker strip -->
            <div v-if="showPicker"
                class="px-[22px] py-3.5 border-b border-white/[.07] bg-[rgba(74,222,128,.04)] flex items-center gap-2.5 flex-wrap">
                <div class="text-xs font-bold text-white/45">Not on the sheet yet:</div>
                <button v-for="w in offSheetWorkers" :key="w.id" @click="togglePending(w.id)"
                    :class="[
                        'text-[13px] font-bold rounded-full px-3.5 py-2 min-h-[44px] border',
                        pendingAdd.includes(w.id)
                            ? 'bg-[rgba(74,222,128,.14)] border-[#4ade80] text-white'
                            : 'bg-white/[.05] border-white/[.14] text-white hover:border-[rgba(74,222,128,.5)]'
                    ]">
                    <span v-if="pendingAdd.includes(w.id)">✓ </span>{{ w.name }}
                </button>
                <div v-if="!offSheetWorkers.length" class="text-[13px] italic text-white/30">
                    Everyone is already on the sheet.
                </div>
                <div class="ml-auto flex items-center gap-2.5">
                    <button v-if="offSheetWorkers.length" @click="pendingAdd = offSheetWorkers.map(w => w.id)"
                        class="text-[12px] font-bold text-white/45 hover:text-white min-h-[44px]">
                        Select all
                    </button>
                    <button v-if="offSheetWorkers.length" @click="confirmPendingAdd" :disabled="!pendingAdd.length"
                        class="rounded-[11px] bg-[#16a34a] text-white text-[13px] font-bold px-3.5 py-2.5 min-h-[44px] disabled:opacity-40">
                        Add {{ pendingAdd.length || '' }} worker{{ pendingAdd.length === 1 ? '' : 's' }}
                    </button>
                    <button @click="closePicker" title="Close"
                        class="flex-none p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[.06]">
                        <X class="w-4 h-4" />
                    </button>
                </div>
            </div>

            <!-- Summary cards -->
            <div class="px-[22px] py-4 flex gap-3 border-b border-white/[.07]">
                <div
                    class="flex-1 px-[15px] py-[13px] rounded-[14px] bg-white/[.04] border border-white/[.07] flex flex-col gap-1">
                    <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">Single wall</div>
                    <div class="text-2xl font-black text-[#4ade80] tracking-[-.02em]">
                        {{ num(singlePcs) }} <span class="text-[13px] text-white/[.35]">pcs</span>
                    </div>
                </div>
                <div
                    class="flex-1 px-[15px] py-[13px] rounded-[14px] bg-white/[.04] border border-white/[.07] flex flex-col gap-1">
                    <div class="text-[11px] font-bold tracking-[.1em] uppercase text-white/[.35]">Double wall</div>
                    <div class="text-2xl font-black text-[#60a5fa] tracking-[-.02em]">
                        {{ num(doublePcs) }} <span class="text-[13px] text-white/[.35]">pcs</span>
                    </div>
                </div>
                <div
                    class="flex-[1.2] px-[15px] py-[13px] rounded-[14px] bg-[rgba(74,222,128,.08)] border border-[rgba(74,222,128,.22)] flex flex-col gap-1">
                    <div class="text-[11px] font-bold tracking-[.1em] uppercase text-[rgba(134,239,172,.6)]">
                        Value of this count
                    </div>
                    <div class="text-2xl font-black text-white tracking-[-.02em]">{{ peso(grandPeso) }}</div>
                </div>
            </div>

            <div v-if="loading" class="px-[22px] py-10 text-white/40 text-sm italic">Loading data…</div>

            <!-- Sheet -->
            <div v-else class="overflow-x-auto">
                <!-- Column header -->
                <div class="grid items-center px-[22px] h-11 border-b border-white/10 bg-white/[.02] min-w-max"
                    :style="{ gridTemplateColumns: gridCols }">
                    <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40">Worker</div>
                    <div v-for="p in products" :key="p.id" class="flex flex-col items-center gap-[3px]">
                        <div class="text-[11.5px] font-bold text-white/[.65] truncate max-w-full px-1">{{ p.name }}</div>
                        <div class="w-3.5 h-0.5 rounded-sm" :style="{ background: colBarColor(p.category) }"></div>
                    </div>
                    <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40 text-center">Pcs</div>
                    <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40 text-right">Value</div>
                </div>

                <!-- Worker rows -->
                <div v-for="wid in sheetWorkerIds" :key="wid"
                    class="group grid items-center px-[22px] h-[58px] border-b border-white/[.06] min-w-max"
                    :style="{ gridTemplateColumns: gridCols }">
                    <!-- inline remove confirmation, so no native dialog -->
                    <div v-if="pendingRemoveId === wid" class="flex flex-col gap-[3px] pr-2 min-w-0">
                        <div class="text-[10.5px] font-bold text-amber-300">Remove row?</div>
                        <div class="flex gap-2.5">
                            <button @click="removeRow(wid)" :disabled="isSaving"
                                class="text-[10.5px] font-bold text-red-400 hover:text-red-300 disabled:opacity-40">
                                Remove
                            </button>
                            <button @click="pendingRemoveId = null"
                                class="text-[10.5px] font-bold text-white/40 hover:text-white/70">
                                Cancel
                            </button>
                        </div>
                    </div>
                    <div v-else class="flex items-center gap-1.5 pr-2 min-w-0">
                        <div class="flex flex-col gap-[3px] min-w-0 flex-1">
                            <div class="text-sm font-bold text-white truncate">{{ workerName(wid) }}</div>
                            <div class="text-[10.5px] font-bold" :style="{ color: statusColor(wid) }">
                                {{ statusLabel(wid) }}
                            </div>
                        </div>
                        <button @click="pendingRemoveId = wid" title="Remove this worker from the sheet"
                            class="flex-none p-1 rounded-md text-white/25 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 hover:text-red-400 hover:bg-white/[.06] focus:opacity-100">
                            <X class="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <div v-for="p in products" :key="p.id" class="px-1">
                        <input type="text" inputmode="numeric" placeholder="·" :value="cellValue(wid, p.id)"
                            @input="onCellInput(wid, p.id, $event.target.value)"
                            class="w-full box-border h-[38px] text-center text-[14.5px] font-bold rounded-[9px] border outline-none focus:border-[#4ade80] focus:bg-[rgba(74,222,128,.1)] placeholder:text-white/[.18]"
                            :style="cellStyle(wid, p.id)" />
                    </div>
                    <div class="text-sm font-bold text-white/60 text-center">
                        {{ workerPcs(wid) > 0 ? num(workerPcs(wid)) : '–' }}
                    </div>
                    <div class="text-[15px] font-black text-[#4ade80] text-right">{{ peso(workerPayout(wid)) }}</div>
                </div>

                <div v-if="!sheetWorkerIds.length" class="px-[22px] py-10 text-center text-white/30 italic text-sm">
                    No workers on the sheet yet — use “+ Add worker”.
                </div>

                <!-- Product totals -->
                <div v-if="sheetWorkerIds.length" class="grid items-center px-[22px] h-[50px] bg-white/[.03] min-w-max"
                    :style="{ gridTemplateColumns: gridCols }">
                    <div class="text-[11px] font-bold tracking-[.08em] uppercase text-white/40">Product total</div>
                    <div v-for="p in products" :key="p.id" class="text-[13px] font-bold text-center"
                        :style="{ color: productTotal(p.id) > 0 ? catColor(p.category) : 'rgba(255,255,255,.2)' }">
                        {{ productTotal(p.id) > 0 ? num(productTotal(p.id)) : '–' }}
                    </div>
                    <div class="text-[13.5px] font-black text-white text-center">{{ num(grandPcs) }}</div>
                    <div class="text-[15px] font-black text-[#4ade80] text-right">{{ peso(grandPeso) }}</div>
                </div>
            </div>

            <!-- Bottom bar -->
            <div
                class="px-[22px] py-4 flex items-center justify-between gap-5 border-t border-white/[.07] bg-[#0d1214]">
                <div class="min-w-0">
                    <div class="text-[12.5px] text-white/45">
                        Rates are snapshotted on save, so later price changes never move an old payroll.
                    </div>
                    <p v-if="errorMsg" class="text-xs text-red-400 mt-1">{{ errorMsg }}</p>
                    <p v-if="notice" class="text-xs text-amber-300 mt-1">{{ notice }}</p>
                </div>
                <div class="flex gap-2.5 items-center shrink-0">
                    <div class="text-[12.5px] font-bold"
                        :style="{ color: anyDirty ? '#fbbf24' : 'rgba(74,222,128,.8)' }">
                        {{ anyDirty ? 'Unsaved changes' : 'All saved' }}
                    </div>
                    <button @click="saveAll" :disabled="isSaving || !hasPendingWrites"
                        class="rounded-xl bg-[#16a34a] text-white text-sm font-black px-[22px] py-[13px] min-h-[46px] disabled:opacity-40">
                        {{ isSaving ? 'Saving…' : 'Save all' }}
                    </button>
                </div>
            </div>
        </div>

        <!-- ============================================================ -->
        <!-- Bottom-sheet numeric keypad (mobile)                         -->
        <!-- ============================================================ -->
        <template v-if="padProduct">
            <div class="md:hidden fixed inset-0 z-[60] bg-black/60" @click="closePad"></div>
            <div
                class="md:hidden fixed inset-x-0 bottom-0 z-[70] sheet-up flex flex-col gap-3.5 bg-[#12181b] border-t border-white/[.12] rounded-t-[24px] px-[18px] pt-4 pb-[calc(22px+env(safe-area-inset-bottom))] shadow-[0_-20px_60px_rgba(0,0,0,.55)]">
                <div class="flex items-center justify-between gap-2.5">
                    <div class="flex flex-col gap-0.5 min-w-0">
                        <div class="text-[17px] font-black truncate">{{ padProduct.name }}</div>
                        <div class="text-[11.5px] text-white/40">
                            {{ rateLabel(padProduct) }} / pc · {{ catLabel(padProduct.category) }}
                        </div>
                    </div>
                    <button @click="closePad"
                        class="flex-none border border-white/[.12] bg-transparent text-white/50 text-[13px] font-bold rounded-xl px-[13px] py-[9px]">
                        Close
                    </button>
                </div>

                <div
                    class="flex items-end justify-between gap-3 px-3.5 py-3 rounded-2xl bg-[rgba(74,222,128,.08)] border border-[rgba(74,222,128,.22)]">
                    <div class="flex items-baseline gap-1.5">
                        <div class="text-[40px] font-black tracking-[-.03em] leading-none text-white">
                            {{ num(padValue) }}
                        </div>
                        <div class="text-[13px] font-bold text-white/40">pcs</div>
                    </div>
                    <div class="text-base font-black text-[#4ade80]">
                        {{ peso(padValue * (Number(padProduct.price_per_unit) || 0)) }}
                    </div>
                </div>

                <div class="flex gap-2">
                    <button v-for="inc in [100, 250, 500, 1000]" :key="inc" @click="quickAdd(inc)"
                        class="flex-1 border border-white/[.12] bg-white/[.04] text-white/75 text-[13px] font-bold rounded-xl py-[11px] min-h-[44px]">
                        +{{ inc }}
                    </button>
                </div>

                <div class="grid grid-cols-3 gap-2">
                    <button v-for="k in padKeys" :key="k" @click="pressKey(k)"
                        class="border border-white/[.08] text-[21px] font-bold rounded-[14px] h-[54px]"
                        :style="padKeyStyle(k)">
                        {{ k }}
                    </button>
                </div>

                <button @click="commitPad"
                    class="rounded-2xl bg-[#16a34a] text-white text-[15px] font-black py-4 min-h-[54px]">
                    Save &amp; pick next product
                </button>
            </div>
        </template>
    </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { format, parseISO } from 'date-fns'
import { X } from 'lucide-vue-next'
import { supabase } from '@/lib/supabase'
import { latestCountBefore } from '@/lib/payrollPeriod'

/* ---------------------------------------------------------------- state */
const products = ref([])
const workers = ref([])
const selectedDate = ref(format(new Date(), 'yyyy-MM-dd'))

// qty: { [workerId]: { [productId]: number } }
const qty = ref({})
// snapshot of qty as last written to / read from the DB
const snapshot = ref({})
// rowIds: { [workerId]: { [productId]: bodega_stock.id } }
const rowIds = ref({})

const sheetWorkerIds = ref([])
const activeWorkerId = ref(null)
const showPicker = ref(false)
const pendingRemoveId = ref(null)

const loading = ref(false)
const isSaving = ref(false)
const errorMsg = ref('')
const notice = ref('')

// keypad
const padProductId = ref(null)
const padBuffer = ref('')
const padKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫']

/* ------------------------------------------------------------ formatting */
function peso(n) {
    return '₱' + Math.round(Number(n) || 0).toLocaleString('en-US')
}

function num(n) {
    return (Number(n) || 0).toLocaleString('en-US')
}

// rates are sub-peso (₱0.35 – ₱1.80), so they render with 2 decimals
function rateLabel(product) {
    return '₱' + (Number(product?.price_per_unit) || 0).toFixed(2)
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

function catLabel(category) {
    if (category === 'Single Walled') return 'Single wall'
    if (category === 'Double Walled') return 'Double wall'
    return category || 'Uncategorised'
}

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

function getQty(workerId, productId) {
    return Number(qty.value[workerId]?.[productId]) || 0
}

function setQty(workerId, productId, value) {
    if (!qty.value[workerId]) qty.value[workerId] = {}
    const n = Math.max(0, Math.floor(Number(value) || 0))
    if (n > 0) qty.value[workerId][productId] = n
    else delete qty.value[workerId][productId]
}

function onCellInput(workerId, productId, raw) {
    setQty(workerId, productId, parseInt(String(raw).replace(/\D/g, ''), 10) || 0)
}

function cellValue(workerId, productId) {
    const v = getQty(workerId, productId)
    return v > 0 ? String(v) : ''
}

function workerName(workerId) {
    return workers.value.find(w => w.id === workerId)?.name || 'Unknown'
}

function rateOf(productId) {
    return Number(products.value.find(p => p.id === productId)?.price_per_unit) || 0
}

function workerPcs(workerId) {
    return products.value.reduce((sum, p) => sum + getQty(workerId, p.id), 0)
}

function workerPayout(workerId) {
    return products.value.reduce((sum, p) => sum + getQty(workerId, p.id) * rateOf(p.id), 0)
}

// 'saved' = in memory and in the DB agree, and there is something there
function workerStatus(workerId) {
    const cur = normQty(qty.value[workerId])
    const snap = normQty(snapshot.value[workerId])
    const hasCur = Object.keys(cur).length > 0
    if (!hasCur && !Object.keys(snap).length) return 'empty'
    if (hasCur && sameQty(cur, snap)) return 'saved'
    return 'unsaved'
}

function isSaved(workerId) {
    return workerStatus(workerId) === 'saved'
}

/* ------------------------------------------------------------ chip styling */
function chipStyle(workerId) {
    const active = workerId === activeWorkerId.value
    const saved = isSaved(workerId)
    return {
        background: active ? 'rgba(74,222,128,.14)' : saved ? 'rgba(255,255,255,.04)' : 'transparent',
        borderColor: active ? '#4ade80' : saved ? 'rgba(255,255,255,.1)' : 'rgba(255,255,255,.14)'
    }
}

function chipNameColor(workerId) {
    if (workerId === activeWorkerId.value) return '#fff'
    return isSaved(workerId) ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.5)'
}

function chipSubColor(workerId) {
    if (workerId === activeWorkerId.value) return '#86efac'
    return isSaved(workerId) ? 'rgba(74,222,128,.7)' : 'rgba(255,255,255,.3)'
}

function chipSub(workerId) {
    if (isSaved(workerId)) return '✓ ' + peso(workerPayout(workerId))
    const pcs = workerPcs(workerId)
    return pcs > 0 ? num(pcs) + ' pcs · unsaved' : 'not logged'
}

/* ------------------------------------------------------------ tile styling */
function tileStyle(product) {
    const on = getQty(activeWorkerId.value, product.id) > 0
    const isPad = padProductId.value === product.id
    return {
        background: isPad ? 'rgba(74,222,128,.16)' : on ? 'rgba(74,222,128,.07)' : 'rgba(255,255,255,.03)',
        borderColor: isPad ? '#4ade80' : on ? 'rgba(74,222,128,.3)' : 'rgba(255,255,255,.08)'
    }
}

/* ----------------------------------------------------------- cell styling */
function cellStyle(workerId, productId) {
    const on = getQty(workerId, productId) > 0
    return {
        color: on ? '#fff' : 'rgba(255,255,255,.3)',
        background: on ? 'rgba(74,222,128,.07)' : 'rgba(255,255,255,.03)',
        borderColor: on ? 'rgba(74,222,128,.25)' : 'rgba(255,255,255,.07)'
    }
}

function statusLabel(workerId) {
    const status = workerStatus(workerId)
    if (status === 'saved') return '✓ saved'
    return workerPcs(workerId) > 0 ? 'unsaved' : 'empty'
}

function statusColor(workerId) {
    const status = workerStatus(workerId)
    if (status === 'saved') return 'rgba(74,222,128,.75)'
    return workerPcs(workerId) > 0 ? '#fbbf24' : 'rgba(255,255,255,.25)'
}

/* ------------------------------------------------------------- computeds */
const weekLabel = computed(() => {
    try {
        return format(parseISO(selectedDate.value), 'd MMM yyyy')
    } catch {
        return selectedDate.value
    }
})

const activeWorker = computed(() => workers.value.find(w => w.id === activeWorkerId.value) || null)

const activeLines = computed(() => {
    if (!activeWorkerId.value) return []
    return products.value
        .filter(p => getQty(activeWorkerId.value, p.id) > 0)
        .map(p => {
            const q = getQty(activeWorkerId.value, p.id)
            return { id: p.id, name: p.name, qty: q, amount: q * (Number(p.price_per_unit) || 0) }
        })
})

// "logged" means committed to the DB, not merely typed in
const loggedCount = computed(() => workers.value.filter(w => isSaved(w.id)).length)
const loggedLabel = computed(() => `${loggedCount.value} of ${workers.value.length} logged`)
const progressPct = computed(() => {
    if (!workers.value.length) return 0
    return Math.round((loggedCount.value / workers.value.length) * 100)
})

const offSheetWorkers = computed(() => workers.value.filter(w => !sheetWorkerIds.value.includes(w.id)))

const gridCols = computed(
    () => `150px repeat(${products.value.length}, 72px) 74px minmax(100px, 1fr)`
)

function productTotal(productId) {
    return sheetWorkerIds.value.reduce((sum, wid) => sum + getQty(wid, productId), 0)
}

function categoryPcs(category) {
    return sheetWorkerIds.value.reduce(
        (sum, wid) => sum + products.value.filter(p => p.category === category)
            .reduce((s, p) => s + getQty(wid, p.id), 0),
        0
    )
}

const singlePcs = computed(() => categoryPcs('Single Walled'))
const doublePcs = computed(() => categoryPcs('Double Walled'))
const grandPcs = computed(() => sheetWorkerIds.value.reduce((sum, wid) => sum + workerPcs(wid), 0))
const grandPeso = computed(() => sheetWorkerIds.value.reduce((sum, wid) => sum + workerPayout(wid), 0))

// design's rule: an on-sheet worker with pieces that is not yet saved
const anyDirty = computed(
    () => sheetWorkerIds.value.some(wid => !isSaved(wid) && workerPcs(wid) > 0)
)

// what "Save all" actually has to write — includes rows cleared to zero,
// which the design has no concept of but the DB does (deletes)
const hasPendingWrites = computed(
    () => workers.value.some(w => workerStatus(w.id) === 'unsaved')
)

/* ---------------------------------------------------------------- keypad */
const padProduct = computed(() => products.value.find(p => p.id === padProductId.value) || null)

// buffer empty => show the product's current qty; otherwise the typed buffer
const padValue = computed(() => {
    if (padBuffer.value === '') return getQty(activeWorkerId.value, padProductId.value)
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

function commitPad() {
    if (activeWorkerId.value && padProductId.value !== null) {
        setQty(activeWorkerId.value, padProductId.value, padValue.value)
    }
    closePad()
}

function selectWorker(workerId) {
    activeWorkerId.value = workerId
    closePad()
}

/* ----------------------------------------------------------------- data */
async function fetchStock(date) {
    loading.value = true
    errorMsg.value = ''
    notice.value = ''
    const { data, error } = await supabase
        .from('bodega_stock')
        .select('*')
        .eq('week_start', date)

    if (error) {
        console.error('Failed to fetch bodega stock:', error)
        errorMsg.value = 'Could not load stock for this week.'
        loading.value = false
        return
    }

    const nextQty = {}
    const nextRows = {}
    for (const row of data || []) {
        if (!nextQty[row.worker_id]) nextQty[row.worker_id] = {}
        if (!nextRows[row.worker_id]) nextRows[row.worker_id] = {}
        nextQty[row.worker_id][row.product_id] = Number(row.quantity) || 0
        nextRows[row.worker_id][row.product_id] = row.id
    }

    qty.value = nextQty
    rowIds.value = nextRows
    snapshot.value = Object.fromEntries(
        Object.keys(nextQty).map(workerId => [workerId, normQty(nextQty[workerId])])
    )

    sheetWorkerIds.value = workers.value
        .filter(w => Object.keys(normQty(nextQty[w.id])).length > 0)
        .map(w => w.id)

    const stillValid = workers.value.some(w => w.id === activeWorkerId.value)
    if (!stillValid) {
        const next = workers.value.find(w => !isSaved(w.id)) || workers.value[0]
        activeWorkerId.value = next ? next.id : null
    }

    loading.value = false
}

onMounted(async () => {
    const [{ data: prods, error: prodErr }, { data: staff, error: staffErr }] = await Promise.all([
        supabase.from('products').select('id, name, price_per_unit, category').order('id'),
        supabase.from('workers').select('id, name').eq('is_active', true).order('name')
    ])

    if (prodErr) console.error('Failed to fetch products:', prodErr)
    if (staffErr) console.error('Failed to fetch workers:', staffErr)

    // Column/tile order: Single wall first, then Double wall, then the rest,
    // alphabetical within each group.
    const categoryRank = { 'Single Walled': 0, 'Double Walled': 1 }
    products.value = (prods || []).slice().sort((a, b) => {
        const rankA = categoryRank[a.category] ?? 2
        const rankB = categoryRank[b.category] ?? 2
        if (rankA !== rankB) return rankA - rankB
        return String(a.name).localeCompare(String(b.name))
    })
    workers.value = staff || []

    // fetchStock picks the first not-yet-saved worker as the active chip
    await fetchStock(selectedDate.value)
})

watch(selectedDate, async (date) => {
    closePad()
    showPicker.value = false
    pendingRemoveId.value = null
    await fetchStock(date)
})

/* ---------------------------------------------------------------- saving */
async function persistWorker(workerId) {
    const cur = normQty(qty.value[workerId])
    const snap = normQty(snapshot.value[workerId])
    const ids = rowIds.value[workerId] || {}

    for (const product of products.value) {
        const pid = product.id
        const target = cur[pid] || 0
        const rowId = ids[pid]

        if (target > 0 && !rowId) {
            const { data, error } = await supabase
                .from('bodega_stock')
                .insert({
                    worker_id: workerId,
                    product_id: pid,
                    quantity: target,
                    week_start: selectedDate.value,
                    price_snapshot: product.price_per_unit,
                    remarks: ''
                })
                .select('id')
                .single()
            if (error) throw error
            if (!rowIds.value[workerId]) rowIds.value[workerId] = {}
            rowIds.value[workerId][pid] = data.id
        } else if (target > 0 && rowId && target !== (snap[pid] || 0)) {
            const { error } = await supabase
                .from('bodega_stock')
                .update({ quantity: target })
                .eq('id', rowId)
            if (error) throw error
        } else if (target === 0 && rowId) {
            const { error } = await supabase.from('bodega_stock').delete().eq('id', rowId)
            if (error) throw error
            delete rowIds.value[workerId][pid]
        }
    }

    snapshot.value[workerId] = { ...cur }
}

async function saveWorker(workerId) {
    if (isSaving.value || !workerId) return false
    isSaving.value = true
    errorMsg.value = ''
    notice.value = ''
    try {
        await persistWorker(workerId)
        const hasRows = Object.keys(normQty(qty.value[workerId])).length > 0
        if (hasRows && !sheetWorkerIds.value.includes(workerId)) sheetWorkerIds.value.push(workerId)
        return true
    } catch (err) {
        console.error('Failed to save bodega stock:', err)
        errorMsg.value = err?.message || 'Could not save. Please try again.'
        return false
    } finally {
        isSaving.value = false
    }
}

async function saveWorkerAndAdvance() {
    const current = activeWorkerId.value
    const ok = await saveWorker(current)
    if (!ok) return
    closePad()
    // first worker in list order that still is not saved, else stay put
    const next = workers.value.find(w => w.id !== current && !isSaved(w.id))
    if (next) activeWorkerId.value = next.id
}

async function saveAll() {
    if (isSaving.value) return
    isSaving.value = true
    errorMsg.value = ''
    notice.value = ''
    try {
        // covers sheet rows plus anything edited on the phone surface,
        // so "All saved" is always reachable from this button
        for (const worker of [...workers.value]) {
            if (workerStatus(worker.id) !== 'unsaved') continue
            await persistWorker(worker.id)
            if (!sheetWorkerIds.value.includes(worker.id) && workerPcs(worker.id) > 0) {
                sheetWorkerIds.value.push(worker.id)
            }
        }
    } catch (err) {
        console.error('Failed to save bodega stock:', err)
        errorMsg.value = err?.message || 'Could not save. Please try again.'
    } finally {
        isSaving.value = false
    }
}

/* ------------------------------------------------------------ sheet ops */
const pendingAdd = ref([])

function togglePending(workerId) {
    const i = pendingAdd.value.indexOf(workerId)
    if (i === -1) pendingAdd.value.push(workerId)
    else pendingAdd.value.splice(i, 1)
}

function confirmPendingAdd() {
    for (const workerId of pendingAdd.value) {
        if (!sheetWorkerIds.value.includes(workerId)) sheetWorkerIds.value.push(workerId)
        if (!qty.value[workerId]) qty.value[workerId] = {}
    }
    closePicker()
}

function closePicker() {
    pendingAdd.value = []
    showPicker.value = false
}

// Takes a worker off the sheet. Anything already written for them this week
// is deleted from bodega_stock; a row that was only added by mistake and never
// saved just disappears locally. The worker stays available in "+ Add worker".
async function removeRow(workerId) {
    if (isSaving.value) return
    const existingIds = Object.values(rowIds.value[workerId] || {})
    isSaving.value = true
    errorMsg.value = ''
    notice.value = ''
    try {
        if (existingIds.length) {
            const { error } = await supabase.from('bodega_stock').delete().in('id', existingIds)
            if (error) throw error
        }
        delete qty.value[workerId]
        delete snapshot.value[workerId]
        delete rowIds.value[workerId]
        sheetWorkerIds.value = sheetWorkerIds.value.filter(id => id !== workerId)
        pendingRemoveId.value = null
    } catch (err) {
        console.error('Failed to remove bodega stock row:', err)
        errorMsg.value = err?.message || 'Could not remove the row.'
    } finally {
        isSaving.value = false
    }
}

async function copyLastWeek() {
    errorMsg.value = ''
    notice.value = ''

    let previous
    try {
        previous = await latestCountBefore(supabase, selectedDate.value)
    } catch (err) {
        console.error('Failed to find the previous count:', err)
        errorMsg.value = 'Could not load the last count.'
        return
    }
    if (!previous) {
        notice.value = 'Nothing to copy: there is no earlier count.'
        return
    }

    const { data, error } = await supabase
        .from('bodega_stock')
        .select('worker_id, product_id, quantity')
        .eq('week_start', previous)

    if (error) {
        console.error('Failed to fetch last week stock:', error)
        errorMsg.value = 'Could not load the last count.'
        return
    }

    const byWorker = {}
    for (const row of data || []) {
        if (!byWorker[row.worker_id]) byWorker[row.worker_id] = {}
        byWorker[row.worker_id][row.product_id] = Number(row.quantity) || 0
    }

    let filled = 0
    for (const workerId of sheetWorkerIds.value) {
        if (Object.keys(normQty(qty.value[workerId])).length) continue
        const source = byWorker[workerId]
        if (!source) continue
        qty.value[workerId] = normQty(source)
        filled++
    }

    if (!filled) notice.value = `Nothing to copy from ${previous} for the empty rows on this sheet.`
}
</script>

<style scoped>
.sheet-up {
    animation: sheetUp 0.22s ease-out;
}

@keyframes sheetUp {
    from {
        transform: translateY(100%);
    }

    to {
        transform: translateY(0);
    }
}

.noscroll::-webkit-scrollbar {
    height: 0;
    width: 0;
}

.noscroll {
    scrollbar-width: none;
}
</style>
