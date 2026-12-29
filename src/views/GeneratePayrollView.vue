<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { supabase } from '@/lib/supabase'
import { format } from 'date-fns'
import { weekRange } from '@/lib/dateRanges'
import { resolvePeriod } from '@/lib/payrollPeriod'

// Money precision helper - PHP amounts are rounded to 2 decimals
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

const workers = ref([])
const selectedWeek = ref(format(new Date(), 'yyyy-MM-dd'))
const isProcessing = ref(false)
const isLoading = ref(false)
const error = ref(null)
const searchQuery = ref('')

// --- one-sheet / queue UI state -------------------------------------------
const activeFilter = ref('all')          // 'all' | 'hours' | 'flag'
const expandedId = ref(null)
const queueIndex = ref(0)
const skipped = reactive({})             // { [workerId]: { savings: 300, ... } } client-side only
const drafts = reactive({})              // raw text buffers so typing "8." doesn't fight the model
const autosaveState = reactive({})       // { [workerId]: 'saving' | 'saved' | 'error' }
const warnDismissed = reactive({})       // { [workerId]: true } - "Deduct now"

// --- display helpers -------------------------------------------------------
function peso2(n) {
    const v = Number(n) || 0
    return (v < 0 ? '-₱' : '₱') + Math.abs(Math.round(v)).toLocaleString()
}
function num(n) {
    return (Number(n) || 0).toLocaleString()
}
function parseNum(v) {
    const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, ''))
    return isNaN(n) ? 0 : n
}
function draftKey(workerId, field) {
    return workerId + ':' + field
}
function draftValue(workerId, field, value) {
    const k = draftKey(workerId, field)
    if (drafts[k] !== undefined) return drafts[k]
    return value ? String(value) : ''
}
function clearDraft(workerId, field) {
    delete drafts[draftKey(workerId, field)]
}

// --- the single net-pay formula -------------------------------------------
// net = pieces + hours pay + additions - deductions. Used by the row, the
// queue card, the KPI sums and by what commit writes.
function sumVals(obj, skipKeys = []) {
    return Object.entries(obj || {})
        .filter(([key]) => !skipKeys.includes(key))
        .reduce((sum, [, val]) => sum + (Number(val) || 0), 0)
}
function additionsOf(worker) {
    return round2(sumVals(worker.allowances) + sumVals(worker.commissions, ['labor']))
}
function deductionsOf(worker) {
    return round2(sumVals(worker.deductions, ['loan_applied']))
}
function hoursPayOf(worker) {
    const inh = (Number(worker.regular_hours) || 0) * (Number(worker.regular_rate) || 0)
    const asst = (Number(worker.assistant_hours) || 0) * (Number(worker.assistant_rate) || 0)
    return round2(inh + asst)
}
function recompute(worker) {
    worker.hours_pay = hoursPayOf(worker)
    worker.paid_by_hours = {
        inhouse: round2((Number(worker.regular_hours) || 0) * (Number(worker.regular_rate) || 0)),
        assistant: round2((Number(worker.assistant_hours) || 0) * (Number(worker.assistant_rate) || 0))
    }
    worker.total_hours = round2((Number(worker.regular_hours) || 0) + (Number(worker.assistant_hours) || 0))
    worker.total_additions = additionsOf(worker)
    worker.total_deductions = deductionsOf(worker)
    worker.gross = round2((Number(worker.pieces) || 0) + worker.hours_pay)
    worker.net = round2(
        (Number(worker.pieces) || 0) + worker.hours_pay + worker.total_additions - worker.total_deductions
    )
}

// Pre-fill the four deduction fields, but only for a worker that has no payout
// deductions for this week yet (and is not already committed).
function applyPrefill(worker) {
    if (worker.confirmed_at) return
    const hasExisting = Object.keys(worker.deductions || {}).some(k => k !== 'loan_applied')
    if (hasExisting) return
    const s = worker.suggested || {}
    worker.deductions = {
        savings: round2(s.savings || 0),
        sss: round2(s.sss || 0),
        loan: round2(s.loan || 0),
        cash_advance: 0
    }
}

function hydrateRows() {
    workers.value.forEach(worker => {
        applyPrefill(worker)
        // Committed payouts keep their stored historical amounts (net_total,
        // gross_income) from loadData - recomputing from live stock data could
        // silently change what a past payroll shows as paid.
        if (!worker.confirmed_at) recompute(worker)
    })
    if (queueIndex.value > workers.value.length - 1) {
        queueIndex.value = Math.max(0, workers.value.length - 1)
    }
}

// --- editing ---------------------------------------------------------------
function setHours(worker, field, value) {
    if (worker.confirmed_at) return
    const clamped = Math.max(0, Math.min(120, parseNum(value)))
    worker[field === 'inhouse' ? 'regular_hours' : 'assistant_hours'] = clamped
    recompute(worker)
    scheduleAutosave(worker)
}
function stepHours(worker, field, delta) {
    if (worker.confirmed_at) return
    const key = field === 'inhouse' ? 'regular_hours' : 'assistant_hours'
    worker[key] = Math.max(0, Math.min(120, round2((Number(worker[key]) || 0) + delta)))
    clearDraft(worker.id, field)
    recompute(worker)
    scheduleAutosave(worker)
}
function setAdditions(worker, value) {
    if (worker.confirmed_at) return
    worker.allowances = { ...(worker.allowances || {}), general: round2(parseNum(value)) }
    recompute(worker)
    scheduleAutosave(worker)
}
function setDeduction(worker, key, value) {
    if (worker.confirmed_at) return
    worker.deductions = { ...(worker.deductions || {}), [key]: round2(parseNum(value)) }
    recompute(worker)
    scheduleAutosave(worker)
}

// Skip / Include on the review queue. The remembered amount lives in memory
// only - a skipped deduction is persisted as 0.
function isSkipped(worker, key) {
    return !!(skipped[worker.id] && skipped[worker.id][key] !== undefined)
}
function toggleSkip(worker, key) {
    if (worker.confirmed_at) return
    if (!skipped[worker.id]) skipped[worker.id] = {}
    if (isSkipped(worker, key)) {
        const remembered = skipped[worker.id][key]
        delete skipped[worker.id][key]
        setDeduction(worker, key, remembered)
    } else {
        skipped[worker.id][key] = Number(worker.deductions?.[key] || 0)
        setDeduction(worker, key, 0)
    }
}

// Negative net: shave deductions (loan first) until the worker is whole again.
// Whatever is not collected simply stays on loans.balance for next week.
function carryToNextWeek(worker) {
    if (worker.confirmed_at) return
    const order = ['loan', 'savings', 'sss', 'cash_advance']
    for (const key of order) {
        if ((Number(worker.net) || 0) >= 0) break
        const current = Number(worker.deductions?.[key] || 0)
        if (current <= 0) continue
        const deficit = -(Number(worker.net) || 0)
        worker.deductions = {
            ...(worker.deductions || {}),
            [key]: round2(Math.max(0, current - Math.min(current, deficit)))
        }
        recompute(worker)
    }
    scheduleAutosave(worker)
}
function deductNow(worker) {
    warnDismissed[worker.id] = true
}

// --- autosave --------------------------------------------------------------
// The editor modal is gone, so inline edits are written back on a debounce.
const autosaveTimers = {}
const autosaveInflight = {}

function scheduleAutosave(worker) {
    if (worker.confirmed_at) return
    if (autosaveTimers[worker.id]) clearTimeout(autosaveTimers[worker.id])
    autosaveTimers[worker.id] = setTimeout(() => {
        autosaveTimers[worker.id] = null
        saveDraft(worker)
    }, 2000)
}

async function saveDraft(worker) {
    if (worker.confirmed_at) return
    if (autosaveInflight[worker.id]) {
        // Something is already in flight - retry once it settles.
        if (autosaveTimers[worker.id]) clearTimeout(autosaveTimers[worker.id])
        autosaveTimers[worker.id] = setTimeout(() => {
            autosaveTimers[worker.id] = null
            saveDraft(worker)
        }, 500)
        return
    }

    autosaveInflight[worker.id] = true
    autosaveState[worker.id] = 'saving'
    try {
        // `labor` is display-only (derived from returns_summary) - never stored.
        const commissionsToSave = { ...(worker.commissions || {}) }
        delete commissionsToSave.labor

        const { error: saveError } = await supabase
            .from('payouts')
            .upsert({
                employee_id: worker.id,
                week_start: worker.week_start,
                gross_income: worker.gross,
                paid_by_hours: worker.paid_by_hours,
                rate_snapshots: worker.rate_snapshots,
                deductions: { ...(worker.deductions || {}) },
                allowances: worker.allowances,
                commissions: commissionsToSave,
                net_total: worker.net,
                returns_summary: worker.returns_summary,
                status: 'pending',
                confirmed_at: null
            }, {
                onConflict: 'employee_id,week_start'
            })

        if (saveError) throw saveError
        autosaveState[worker.id] = 'saved'
    } catch (err) {
        console.error(`Autosave failed for ${worker.name}:`, err)
        autosaveState[worker.id] = 'error'
    } finally {
        autosaveInflight[worker.id] = false
    }
}

// Anything still on the debounce has to land before a commit or a reload.
async function flushAutosaves() {
    const pendingIds = Object.keys(autosaveTimers).filter(id => autosaveTimers[id])
    for (const id of pendingIds) {
        clearTimeout(autosaveTimers[id])
        autosaveTimers[id] = null
        const worker = workers.value.find(w => String(w.id) === String(id))
        if (worker) await saveDraft(worker)
    }
}

onBeforeUnmount(() => {
    Object.keys(autosaveTimers).forEach(id => {
        if (autosaveTimers[id]) clearTimeout(autosaveTimers[id])
    })
})

// Payroll period of the rows on screen. loadData() replaces it together with
// workers; the plain Sat-Fri week only stands in until the first load lands.
const period = ref({ ...weekRange(selectedWeek.value), days: 7 })

// --- derived lists ---------------------------------------------------------
const searchedWorkers = computed(() => {
    if (!searchQuery.value.trim()) return workers.value
    const query = searchQuery.value.toLowerCase()
    return workers.value.filter(worker => worker.name.toLowerCase().includes(query))
})

const visibleRows = computed(() => {
    return searchedWorkers.value.filter(worker => {
        if (activeFilter.value === 'hours') {
            return ((Number(worker.regular_hours) || 0) + (Number(worker.assistant_hours) || 0)) === 0
        }
        if (activeFilter.value === 'flag') return (Number(worker.net) || 0) < 0
        return true
    })
})

const needsHoursCount = computed(() => workers.value.filter(
    w => ((Number(w.regular_hours) || 0) + (Number(w.assistant_hours) || 0)) === 0
).length)
const flaggedCount = computed(() => workers.value.filter(w => (Number(w.net) || 0) < 0).length)
const committedCount = computed(() => workers.value.filter(w => w.confirmed_at).length)
const readyCount = computed(() => workers.value.filter(w => !w.confirmed_at && (Number(w.net) || 0) > 0).length)
const readyToCommit = computed(() => readyCount.value > 0)

// Flatten a category → product → {quantity, value} stock map into totals,
// used by the expanded row to justify the piece-pay number.
function stockTotals(map) {
    let pcs = 0
    let value = 0
    for (const category of Object.values(map || {})) {
        for (const item of Object.values(category || {})) {
            pcs += Number(item.quantity) || 0
            value += Number(item.value) || 0
        }
    }
    return { pcs, value: round2(value) }
}

const kpiPieces = computed(() => workers.value.reduce((s, w) => s + (Number(w.pieces) || 0), 0))
const kpiGross = computed(() => workers.value.reduce((s, w) => s + (Number(w.gross) || 0), 0))
const kpiHoursPay = computed(() => workers.value.reduce((s, w) => s + (Number(w.hours_pay) || 0), 0))
const kpiHoursLogged = computed(() => workers.value.reduce(
    (s, w) => s + (Number(w.regular_hours) || 0) + (Number(w.assistant_hours) || 0), 0
))
const kpiDeductions = computed(() => workers.value.reduce((s, w) => s + (Number(w.total_deductions) || 0), 0))
// Cash that will actually be paid out: a negative-net worker gets ₱0 this
// week (the shortfall carries), so negatives must not drag the total down.
const kpiNet = computed(() => workers.value.reduce((s, w) => s + Math.max(0, Number(w.net) || 0), 0))

// Cash advance is ALREADY inside total_deductions - this is a read-out of that
// one slice, not an extra subtraction. It exists so the week's advances can be
// tallied line by line against the paper log before committing.
const kpiCashAdvance = computed(() => workers.value.reduce(
    (s, w) => s + (Number(w.deductions?.cash_advance) || 0), 0
))
const cashAdvanceRows = computed(() => workers.value
    .filter(w => (Number(w.deductions?.cash_advance) || 0) > 0)
    .map(w => ({
        id: w.id,
        name: w.name,
        amount: round2(Number(w.deductions.cash_advance) || 0),
        committed: !!w.confirmed_at
    }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
)
const showCashAdvance = ref(false)

const weekLabel = computed(() => {
    const fmt = (iso) => {
        const [y, m, d] = iso.split('-').map(Number)
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
            day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
        })
    }
    return `${fmt(period.value.start)} to ${fmt(period.value.end)}`
})
// Only set when the period is not a regular 7-day week
const daysNote = computed(() => {
    const { days } = period.value
    return days === 7 ? '' : `${days} ${days === 1 ? 'day' : 'days'}`
})

function loanHint(worker) {
    return worker.loan_balance > 0
        ? `Balance ${peso2(worker.loan_balance)} · 1/8 weekly`
        : 'No loan'
}
function dedFields(worker) {
    return [
        { key: 'savings', label: 'Savings', hint: 'Carried from last payroll' },
        { key: 'sss', label: 'SSS', hint: 'Optional' },
        { key: 'loan', label: 'Loan payment', hint: loanHint(worker) },
        { key: 'cash_advance', label: 'Cash advance', hint: 'This week only' }
    ]
}
function queueDedFields(worker) {
    return [
        { key: 'savings', label: 'Savings', hint: 'Carried from last payroll' },
        { key: 'loan', label: 'Loan payment', hint: loanHint(worker) },
        { key: 'sss', label: 'SSS', hint: 'Optional' },
        { key: 'cash_advance', label: 'Cash advance', hint: 'This week only' }
    ]
}
function hasNothingEntered(worker) {
    return ((Number(worker.regular_hours) || 0) + (Number(worker.assistant_hours) || 0)) === 0
        && (Number(worker.pcs) || 0) === 0
}
function flagText(worker) {
    if ((Number(worker.net) || 0) < 0) {
        return 'Deductions exceed earnings by ' + peso2(-(Number(worker.net) || 0))
    }
    return 'Nothing entered yet — add hours or deliveries'
}
// Single entry point for every inline edit: keep the raw keystrokes in the
// draft buffer so typing "8." isn't rewritten mid-word, then apply the value.
function editField(worker, field, value) {
    drafts[draftKey(worker.id, field)] = value
    if (field === 'inhouse' || field === 'assistant') setHours(worker, field, value)
    else if (field === 'additions') setAdditions(worker, value)
    else if (field.startsWith('ded-')) setDeduction(worker, field.slice(4), value)
}
function toggleRow(worker) {
    expandedId.value = expandedId.value === worker.id ? null : worker.id
}

// --- review queue ----------------------------------------------------------
const queueWorker = computed(() => {
    const queue = searchedWorkers.value
    if (!queue.length) return null
    return queue[Math.min(queueIndex.value, queue.length - 1)]
})
const queuePos = computed(() => Math.min(queueIndex.value, Math.max(0, searchedWorkers.value.length - 1)) + 1)
const queuePct = computed(() => {
    const total = searchedWorkers.value.length
    if (!total) return '0%'
    return Math.round((queuePos.value / total) * 100) + '%'
})
function queueNext() {
    queueIndex.value = Math.min(Math.max(0, searchedWorkers.value.length - 1), queueIndex.value + 1)
}
function queueBack() {
    queueIndex.value = Math.max(0, queueIndex.value - 1)
}
async function queueConfirm() {
    const worker = queueWorker.value
    if (!worker) return
    if (!worker.confirmed_at) {
        await commitWorker(worker)
    }
    queueNext()
}

// Shared commit logic used by both commitAll() and commitWorker().
// Creates the payout row when it doesn't exist yet (the worker was never opened
// in the editor), applies the loan repayment idempotently and syncs savings.
async function commitSingleWorker(worker, now) {
    // 1. Read how much loan repayment was already applied for this week, so a
    //    re-commit after an edit doesn't deduct the loan balance twice.
    const { data: priorPayout, error: priorError } = await supabase
        .from('payouts')
        .select('deductions')
        .eq('employee_id', worker.id)
        .eq('week_start', worker.week_start)
        .maybeSingle()

    if (priorError) {
        console.error(`Failed to read existing payout for ${worker.name}:`, priorError)
    }

    const alreadyApplied = Number(priorPayout?.deductions?.loan_applied || 0)
    const loanDeduction = Number(worker.deductions?.loan || 0)
    const delta = round2(loanDeduction - alreadyApplied)

    // `labor` is derived from returns_summary for display only - the editor
    // never persists it, so keep it out of the stored commissions.
    const commissionsToSave = { ...(worker.commissions || {}) }
    delete commissionsToSave.labor

    // 2. Create-or-update the payout row (a plain .update() matches zero rows
    //    when the worker was never saved from the editor).
    const { error: payoutError } = await supabase
        .from('payouts')
        .upsert({
            employee_id: worker.id,
            week_start: worker.week_start,
            gross_income: worker.gross,
            paid_by_hours: worker.paid_by_hours,
            rate_snapshots: worker.rate_snapshots,
            deductions: {
                ...(worker.deductions || {}),
                loan_applied: loanDeduction
            },
            allowances: worker.allowances,
            commissions: commissionsToSave,
            net_total: worker.net,
            returns_summary: worker.returns_summary,
            amount: worker.net,
            status: 'confirmed',
            confirmed_at: now
        }, {
            onConflict: 'employee_id,week_start'
        })

    if (payoutError) {
        console.error(`Failed to commit payout for ${worker.name}:`, payoutError)
        throw new Error(`Failed to commit payout for ${worker.name}`)
    }

    // 3. Apply only the difference to the loan balances, oldest loan first.
    if (delta !== 0) {
        let { data: activeLoans, error: loansError } = await supabase
            .from('loans')
            .select('id, balance, start_date')
            .eq('worker_id', worker.id)
            .eq('status', 'active')
            .gt('balance', 0)
            .order('start_date', { ascending: true })

        if (loansError) {
            console.error(`Failed to fetch loans for ${worker.name}:`, loansError)
        } else if (delta > 0) {
            let remaining = delta
            for (const loan of (activeLoans || [])) {
                if (remaining <= 0) break
                const applied = Math.min(remaining, Number(loan.balance) || 0)
                if (applied <= 0) continue
                const newBalance = round2(Number(loan.balance) - applied)
                const { error: loanError } = await supabase
                    .from('loans')
                    .update({ balance: newBalance })
                    .eq('id', loan.id)

                if (loanError) {
                    console.error(`Failed to update loan ${loan.id} for ${worker.name}:`, loanError)
                }
                remaining = round2(remaining - applied)
            }
        } else {
            // Lowered deduction: give the amount back to the oldest loan. A loan
            // the previous commit drove to exactly 0 is filtered out by the
            // balance check above, so fall back to all active loans.
            if (!activeLoans || activeLoans.length === 0) {
                const { data: allActiveLoans, error: allLoansError } = await supabase
                    .from('loans')
                    .select('id, balance, start_date')
                    .eq('worker_id', worker.id)
                    .eq('status', 'active')
                    .order('start_date', { ascending: true })

                if (allLoansError) {
                    console.error(`Failed to fetch active loans for ${worker.name}:`, allLoansError)
                }
                activeLoans = allActiveLoans
            }

            if (!activeLoans || activeLoans.length === 0) {
                console.error(`No active loan to credit the lowered deduction back to for ${worker.name}`)
            } else {
                const loan = activeLoans[0]
                const newBalance = round2(Number(loan.balance) - delta)
                const { error: loanError } = await supabase
                    .from('loans')
                    .update({ balance: newBalance })
                    .eq('id', loan.id)

                if (loanError) {
                    console.error(`Failed to update loan ${loan.id} for ${worker.name}:`, loanError)
                }
            }
        }
    }

    // 4. Sync the savings table (canonical amount lives in deductions.savings)
    const savingsAmount = Number(worker.deductions?.savings ?? worker.savings ?? 0)
    if (savingsAmount > 0) {
        const { data: updateResult, error: updateError } = await supabase
            .from('savings')
            .update({ amount: savingsAmount })
            .eq('worker_id', worker.id)
            .eq('week_start', worker.week_start)
            .eq('type', 'auto')
            .select()

        if (updateError) {
            console.error(`Failed to update savings for ${worker.name}:`, updateError)
        }

        // If no rows were updated, insert a new record
        if (!updateResult || updateResult.length === 0) {
            const { error: insertError } = await supabase
                .from('savings')
                .insert({
                    worker_id: worker.id,
                    amount: savingsAmount,
                    week_start: worker.week_start,
                    type: 'auto',
                    created_at: new Date().toISOString()
                })

            if (insertError) {
                console.error(`Failed to insert savings for ${worker.name}:`, insertError)
                alert(`Failed to save savings for ${worker.name}: ${insertError.message}`)
            }
        }
    }
}

async function commitAll() {
    isProcessing.value = true
    try {
        await flushAutosaves()
        const now = new Date().toISOString()
        const pendingWorkers = workers.value.filter(w => !w.confirmed_at && (Number(w.net) || 0) > 0)

        for (const worker of pendingWorkers) {
            await commitSingleWorker(worker, now)
        }

        // Reload data after committing all
        await loadData()
    } catch (error) {
        console.error('Failed to commit payouts:', error)
        alert('Failed to commit payouts. Please try again.')
    } finally {
        isProcessing.value = false
    }
}

// Helper functions
async function fetchSavings(worker_id, week_start) {
    const { data, error } = await supabase
        .from('savings')
        .select('amount')
        .eq('worker_id', worker_id)
        .eq('week_start', week_start)
        .eq('type', 'auto')
        .maybeSingle()

    if (error) {
        console.error('Failed to fetch savings:', error)
        return 0
    }

    return data?.amount || 0
}

async function fetchTotalSavings(worker_id) {
    const { data, error } = await supabase
        .from('savings')
        .select('amount')
        .eq('worker_id', worker_id)

    if (error) {
        console.error('Failed to fetch total savings:', error)
        return 0
    }

    return data.reduce((sum, s) => sum + (s.amount || 0), 0)
}

// Load workers and their payroll data
let latestLoadId = 0

async function loadData() {
    // Loads can overlap (quick date changes): only the newest may touch state.
    const loadId = ++latestLoadId
    isLoading.value = true
    error.value = null

    try {
        // Resolve the period first to ensure its dates are available throughout the function
        const loadedPeriod = await resolvePeriod(supabase, selectedWeek.value)
        const weekStartStr = loadedPeriod.start  // Previous count date (payout week_start)
        const weekEndStr = loadedPeriod.end      // Day before the current count

        // The returns query filters on a timestamp column, so the upper bound has
        // to be exclusive on the day AFTER weekEnd to keep the final day's rows.
        const weekEndExclusive = (() => {
            const [ey, em, ed] = weekEndStr.split('-').map(Number)
            const dt = new Date(Date.UTC(ey, em - 1, ed))
            dt.setUTCDate(dt.getUTCDate() + 1)
            return dt.toISOString().split('T')[0]
        })()

        const currentStockDate = loadedPeriod.count
        const prevWeekStr = loadedPeriod.prevCount

        // 1. Get all active workers
        const { data: workersData, error: workersError } = await supabase
            .from('workers')
            .select('*')
            .eq('is_active', true)

        if (workersError) throw workersError

        // 2. Get existing payouts for this week
        const { data: payoutsData, error: payoutsError } = await supabase
            .from('payouts')
            .select(`
                *,
                id,
                employee_id,
                week_start,
                gross_income,
                paid_by_hours,
                rate_snapshots,
                deductions,
                allowances,
                commissions,
                net_total,
                confirmed_at,
                status,
                returns_summary
            `)
            .eq('week_start', weekStartStr)

        if (payoutsError) throw payoutsError

        // 3. Get returns data for this week
        const { data: returnsData, error: returnsError } = await supabase
            .from('returns')
            .select(`
                id,
                created_at,
                worker_id,
                repair_worker_id,
                product_id,
                quantity,
                type,
                labor_cost,
                product:product_id (name),
                worker:worker_id (name)
            `)
            .gte('created_at', weekStartStr)
            .lt('created_at', weekEndExclusive)

        if (returnsError) throw returnsError

        // Group returns by worker
        const returnsByWorker = {}
        returnsData.forEach(r => {
            // As repair worker
            if (r.repair_worker_id) {
                if (!returnsByWorker[r.repair_worker_id]) {
                    returnsByWorker[r.repair_worker_id] = {
                        as_repair_worker: [],
                        as_worker: []
                    }
                }
                returnsByWorker[r.repair_worker_id].as_repair_worker.push(r)
            }

            // As worker with returns
            if (r.worker_id) {
                if (!returnsByWorker[r.worker_id]) {
                    returnsByWorker[r.worker_id] = {
                        as_repair_worker: [],
                        as_worker: []
                    }
                }
                returnsByWorker[r.worker_id].as_worker.push(r)
            }
        })

        // 4. Get products info
        const { data: products, error: productsError } = await supabase
            .from('products')
            .select('id, name, price_per_unit, category')

        if (productsError) throw productsError

        // Create a price map for quick lookup
        const priceMap = products.reduce((acc, p) => {
            acc[p.id] = p.price_per_unit
            return acc
        }, {})

        // 5. Get previous stock (at previous count)
        const { data: prevStock, error: prevError } = await supabase
            .from('bodega_stock')
            .select('*, products(name, category, price_per_unit), workers(name)')
            .eq('week_start', prevWeekStr)

        // Use only exact week_start match for previous stock
        const previousStock = prevStock || []

        // 6. Get current stock (at current count)
        const { data: currentStock, error: currentStockError } = await supabase
            .from('bodega_stock')
            .select('*, products(name, category, price_per_unit), workers(name)')
            .eq('week_start', currentStockDate)

        if (prevError) console.error('Error fetching previous stock:', prevError)
        if (currentStockError) throw currentStockError

        // 7. Get deliveries for the week
        const { data: deliveries, error: deliveriesError } = await supabase
            .from('deliveries')
            .select(`
                id,
                worker_id,
                product_id,
                quantity,
                delivery_date,
                price_snapshot,
                products:product_id (
                    name,
                    category,
                    price_per_unit
                )
            `)
            .gte('delivery_date', weekStartStr)
            .lte('delivery_date', weekEndStr)

        if (deliveriesError) throw deliveriesError

        // 8. Deduction pre-fill sources, batched for every worker at once.
        const workerIds = (workersData || []).map(w => w.id)

        const { data: suggestLoans, error: suggestLoansError } = await supabase
            .from('loans')
            .select('worker_id, amount, balance, loan_category, weekly_deduction')
            .in('worker_id', workerIds)
            .eq('status', 'active')
            .gt('balance', 0)

        if (suggestLoansError) console.error('Error fetching loan suggestions:', suggestLoansError)

        const loanSuggestionMap = {}
        ;(suggestLoans || []).forEach(loan => {
            let weekly
            if (loan.loan_category === 'asset' && loan.weekly_deduction) {
                weekly = Number(loan.weekly_deduction) || 0
            } else {
                weekly = Math.min(Math.round(Number(loan.amount) / 8) || 0, Number(loan.balance) || 0)
            }
            loanSuggestionMap[loan.worker_id] = round2((loanSuggestionMap[loan.worker_id] || 0) + weekly)
        })

        const { data: suggestSavings, error: suggestSavingsError } = await supabase
            .from('savings')
            .select('worker_id, amount, week_start')
            .in('worker_id', workerIds)
            .eq('type', 'auto')
            .order('week_start', { ascending: false })

        if (suggestSavingsError) console.error('Error fetching savings suggestions:', suggestSavingsError)

        const savingsSuggestionMap = {}
        ;(suggestSavings || []).forEach(row => {
            if (savingsSuggestionMap[row.worker_id] === undefined) {
                savingsSuggestionMap[row.worker_id] = Number(row.amount) || 0
            }
        })

        const { data: priorPayouts, error: priorPayoutsError } = await supabase
            .from('payouts')
            .select('employee_id, week_start, deductions')
            .in('employee_id', workerIds)
            .lt('week_start', weekStartStr)
            .order('week_start', { ascending: false })

        if (priorPayoutsError) console.error('Error fetching prior payouts:', priorPayoutsError)

        const sssSuggestionMap = {}
        ;(priorPayouts || []).forEach(row => {
            if (sssSuggestionMap[row.employee_id] === undefined && row.deductions?.sss != null) {
                sssSuggestionMap[row.employee_id] = Number(row.deductions.sss) || 0
            }
        })

        // Helper function to get previous stock quantity
        function getPreviousStockQuantity(workerId, productId) {
            const stockItems = (previousStock || []).filter(
                item => item.worker_id === workerId && item.product_id === productId
            )
            return stockItems.reduce((sum, item) => sum + (item.quantity || 0), 0)
        }

        // Process workers data
        const loadedWorkers = await Promise.all(workersData.map(async (worker) => {
            const existingPayout = payoutsData?.find(p => p.employee_id === worker.id)
            const workerReturns = returnsByWorker[worker.id] || { as_repair_worker: [], as_worker: [] }

            // Calculate returns summary if not in existing payout
            let returnsSummary = existingPayout?.returns_summary
            if (!returnsSummary) {
                returnsSummary = {
                    as_repair_worker: workerReturns.as_repair_worker.map(r => ({
                        id: r.id,
                        type: r.type,
                        quantity: r.quantity,
                        labor_cost: r.labor_cost,
                        product_name: r.product?.name || `Product ${r.product_id}`,
                        worker_name: r.worker?.name || 'Unknown Worker'
                    })),
                    as_worker: workerReturns.as_worker.map(r => ({
                        id: r.id,
                        type: r.type,
                        quantity: r.quantity,
                        product_name: r.product?.name || `Product ${r.product_id}`
                    })),
                    totals: {
                        labor_earnings: workerReturns.as_repair_worker.reduce((sum, r) => sum + (Number(r.labor_cost) || 0), 0),
                        repaired_quantity: workerReturns.as_repair_worker.filter(r => r.type === 'repair').reduce((sum, r) => sum + (Number(r.quantity) || 0), 0),
                        transformed_quantity: workerReturns.as_repair_worker.filter(r => r.type === 'transform').reduce((sum, r) => sum + (Number(r.quantity) || 0), 0),
                        returned_quantity: workerReturns.as_worker.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0)
                    }
                }
            }

            // Initialize variables
            let regularHours = 0
            let assistantHours = 0
            let regularRate = worker.inhouse_rate || worker.hourly_rate || worker.regular_rate || 56.25
            let assistantRate = worker.assistant_rate || 75.00
            let paidByHours = { inhouse: 0, assistant: 0 }

            if (existingPayout) {
                // Always use current worker rates, not old snapshots
                regularRate = worker.inhouse_rate || worker.hourly_rate || worker.regular_rate || existingPayout.rate_snapshots?.inhouse || 56.25
                assistantRate = worker.assistant_rate || existingPayout.rate_snapshots?.assistant || 75.00

                // Handle paid_by_hours (could be a number or an object)
                if (existingPayout.paid_by_hours) {
                    if (typeof existingPayout.paid_by_hours === 'number') {
                        // Legacy format: all hours are inhouse hours
                        paidByHours = {
                            inhouse: Number(existingPayout.paid_by_hours),
                            assistant: 0
                        }
                        regularHours = round2(paidByHours.inhouse / regularRate)
                        assistantHours = 0
                    } else {
                        // New JSONB format
                        paidByHours = {
                            inhouse: Number(existingPayout.paid_by_hours.inhouse || 0),
                            assistant: Number(existingPayout.paid_by_hours.assistant || 0)
                        }
                        regularHours = round2(paidByHours.inhouse / regularRate)
                        assistantHours = round2(paidByHours.assistant / assistantRate)
                    }
                }
            }

            // Calculate total hours pay
            const hoursPay = (regularHours * regularRate) + (assistantHours * assistantRate)

            // Group current stock by category
            const workerCurrStock = (currentStock || []).filter(s => s.worker_id === worker.id)
            const workerPrevStock = (previousStock || []).filter(s => s.worker_id === worker.id)

            // Group previous stock by category
            const prevCategoryMap = {}
            workerPrevStock.forEach(item => {
                const category = item.products?.category || 'Uncategorized'
                if (!prevCategoryMap[category]) prevCategoryMap[category] = {}
                const name = item.products?.name || `Product ${item.product_id}`
                if (!prevCategoryMap[category][name]) {
                    prevCategoryMap[category][name] = {
                        quantity: 0,
                        value: 0,
                        price_snapshot: item.price_snapshot
                    }
                }
                prevCategoryMap[category][name].quantity += (item.quantity || 0)
                prevCategoryMap[category][name].value += (item.quantity || 0) * (item.price_snapshot || item.products?.price_per_unit || 0)
            })

            // Group current stock by category
            const currCategoryMap = {}
            workerCurrStock.forEach(item => {
                const category = item.products?.category || 'Uncategorized'
                if (!currCategoryMap[category]) currCategoryMap[category] = {}
                const name = item.products?.name || `Product ${item.product_id}`
                if (!currCategoryMap[category][name]) {
                    currCategoryMap[category][name] = {
                        quantity: 0,
                        value: 0,
                        price_snapshot: item.price_snapshot
                    }
                }
                currCategoryMap[category][name].quantity += (item.quantity || 0)
                currCategoryMap[category][name].value += (item.quantity || 0) * (item.price_snapshot || item.products?.price_per_unit || 0)
            })

            // Group this week's deliveries by category (same shape as the stock maps)
            const deliveriesMap = deliveries.filter(d => d.worker_id === worker.id).reduce((acc, d) => {
                const category = d.products?.category || 'Uncategorized'
                if (!acc[category]) acc[category] = {}
                const name = d.products?.name || `Product ${d.product_id}`
                if (!acc[category][name]) {
                    acc[category][name] = {
                        quantity: 0,
                        value: 0,
                        price_snapshot: d.price_snapshot
                    }
                }
                acc[category][name].quantity += (d.quantity || 0)
                acc[category][name].value += (d.quantity || 0) * (d.price_snapshot || d.products?.price_per_unit || 0)
                return acc
            }, {})

            // Sum the snapshot-priced values of each grouping
            const sumMapValue = (map) => Object.values(map).reduce(
                (sum, productsInCategory) => sum + Object.values(productsInCategory).reduce(
                    (s, item) => s + (Number(item.value) || 0), 0
                ), 0
            )

            const prevValue = sumMapValue(prevCategoryMap)
            const currValue = sumMapValue(currCategoryMap)
            const deliveriesValue = sumMapValue(deliveriesMap)
            const laborEarnings = returnsSummary.totals.labor_earnings || 0

            // Same formula as the editor's grossPayCalculation:
            // current stock + deliveries - previous stock + repair labor
            const computedGross = currValue + deliveriesValue - prevValue + laborEarnings

            // Per-product stock differences (display only)
            const stockDifferences = {}

            // Process all product categories
            const allCategories = new Set([
                ...Object.keys(currCategoryMap),
                ...Object.keys(prevCategoryMap)
            ])

            allCategories.forEach(category => {
                if (!stockDifferences[category]) stockDifferences[category] = {}

                // Get all products in this category
                const allProducts = new Set([
                    ...Object.keys(currCategoryMap[category] || {}),
                    ...Object.keys(prevCategoryMap[category] || {})
                ])

                allProducts.forEach(product => {
                    const current = currCategoryMap[category]?.[product]?.quantity || 0
                    const previous = prevCategoryMap[category]?.[product]?.quantity || 0
                    const diff = current - previous

                    if (diff !== 0) {
                        stockDifferences[category][product] = {
                            quantity: diff,
                            trend: diff > 0 ? 'increase' : 'decrease'
                        }
                    }
                })
            })

            // Get savings information
            const savings = await fetchSavings(worker.id, weekStartStr)
            const totalSavings = await fetchTotalSavings(worker.id)

            // Get loan information
            const { data: loanInfo } = await supabase
                .from('loans')
                .select('balance')
                .eq('worker_id', worker.id)
                .eq('status', 'active')
                .order('start_date', { ascending: false })
                .limit(1)
                .maybeSingle()

            const loanBalance = loanInfo?.balance || 0

            // Calculate totals
            // `loan_applied` is bookkeeping (how much was already taken off the loan
            // balance), not a deduction - keep it out of the totals.
            const totalDeductions = Object.entries(existingPayout?.deductions || {})
                .filter(([key]) => key !== 'loan_applied')
                .reduce((sum, [, val]) => sum + (val || 0), 0)
            const totalAllowances = Object.values(existingPayout?.allowances || {}).reduce((a, b) => a + (b || 0), 0)
            // Don't include labor in commissions total - it's already in gross
            const totalCommissions = Object.entries(existingPayout?.commissions || {})
                .filter(([key]) => key !== 'labor')
                .reduce((sum, [, val]) => sum + (val || 0), 0)

            // The savings table amount is only additive when no payout row exists;
            // once saved, deductions.savings is the canonical value (and is already
            // inside totalDeductions).
            const savingsForNet = existingPayout ? 0 : savings

            // Flatten the delivery map into the line list the sheet renders.
            const deliveryLines = []
            let deliveredPcs = 0
            Object.values(deliveriesMap).forEach(productsInCategory => {
                Object.entries(productsInCategory).forEach(([name, item]) => {
                    deliveryLines.push({
                        name,
                        pcs: Number(item.quantity) || 0,
                        amount: round2(item.value)
                    })
                    deliveredPcs += Number(item.quantity) || 0
                })
            })

            const workerData = {
                id: worker.id,
                name: worker.name,
                avatar: worker.name.substring(0, 2).toUpperCase(),
                week_start: weekStartStr,
                confirmed_at: existingPayout?.confirmed_at || null,
                gross: existingPayout?.gross_income ?? round2(computedGross + hoursPay),
                regular_hours: regularHours,
                assistant_hours: assistantHours,
                regular_rate: regularRate,
                assistant_rate: assistantRate,
                paid_by_hours: paidByHours,
                rate_snapshots: existingPayout?.rate_snapshots || {
                    inhouse: regularRate,
                    assistant: assistantRate
                },
                total_hours: round2(regularHours + assistantHours),
                hours_pay: round2(hoursPay),
                deductions: existingPayout?.deductions || {},
                allowances: existingPayout?.allowances || {},
                commissions: {
                    ...(existingPayout?.commissions || {}),
                    labor: returnsSummary.totals.labor_earnings || 0
                },
                savings,
                total_savings: totalSavings,
                loan_balance: loanBalance,
                total_deductions: existingPayout ? round2(totalDeductions) : round2(totalDeductions + savings),
                total_additions: round2(totalAllowances + totalCommissions),  // Labor is already in gross
                net: existingPayout?.net_total ?? round2(
                    computedGross +
                    hoursPay +
                    totalAllowances +
                    totalCommissions -
                    totalDeductions -
                    savingsForNet
                ),
                status: existingPayout ? 'exists' : 'pending',
                payout_id: existingPayout?.id,
                previous_stock: prevCategoryMap,
                current_stock: currCategoryMap,
                stock_differences: stockDifferences,
                deliveries: deliveriesMap,
                returns_summary: returnsSummary,

                // --- fields the one-sheet / queue surfaces need ---------------
                role: worker.role || worker.position || '',
                pcs: deliveredPcs,
                pieces: round2(computedGross),
                delivery_lines: deliveryLines,
                suggested: {
                    savings: savingsSuggestionMap[worker.id] || 0,
                    sss: sssSuggestionMap[worker.id] || 0,
                    loan: loanSuggestionMap[worker.id] || 0
                }
            }

            return workerData
        }))

        if (loadId !== latestLoadId) return
        period.value = loadedPeriod
        workers.value = loadedWorkers

        // Pre-fill suggested deductions and settle on the single net formula.
        hydrateRows()
    } catch (err) {
        console.error('Error loading data:', err)
        if (loadId === latestLoadId) error.value = err.message
    } finally {
        if (loadId === latestLoadId) isLoading.value = false
    }
}

// Watch for week changes
watch(selectedWeek, () => {
    expandedId.value = null
    queueIndex.value = 0
    loadData()
})

// Initial load
await loadData()

// Update individual commit function
async function commitWorker(worker) {
    try {
        await flushAutosaves()
        const now = new Date().toISOString()

        await commitSingleWorker(worker, now)

        // Reload data after committing
        await loadData()
    } catch (error) {
        console.error(`Failed to commit payout for ${worker.name}:`, error)
        alert(`Failed to commit payout for ${worker.name}. Please try again.`)
    }
}

// Reopen a committed payout for last-minute changes. Safe by design: the
// deductions.loan_applied ledger survives, so re-committing applies only the
// DIFFERENCE of any loan change to the balance (and savings re-sync by week).
async function reopenWorker(worker) {
    if (!worker.confirmed_at) return
    try {
        const { data, error } = await supabase
            .from('payouts')
            .update({ status: 'pending', confirmed_at: null })
            .eq('employee_id', worker.id)
            .eq('week_start', worker.week_start)
            .select()

        if (error) throw error
        if (!data || data.length === 0) throw new Error('No payout row was reopened.')

        await loadData()
    } catch (error) {
        console.error(`Failed to reopen payout for ${worker.name}:`, error)
        alert(`Failed to reopen payout for ${worker.name}. Please try again.`)
    }
}
</script>

<template>
    <div class="touch-targets text-white">
        <!-- Error State -->
        <div v-if="error" class="rounded-2xl border border-[#f87171]/30 bg-[#f87171]/[0.09] p-6 text-center">
            <h3 class="mb-2 text-lg font-bold text-[#fca5a5]">Error loading payroll</h3>
            <p class="mb-4 text-sm text-[#fca5a5]/80">{{ error }}</p>
            <button @click="loadData"
                class="rounded-xl border border-[#f87171]/40 bg-[#f87171]/[0.14] px-4 py-2 text-sm font-bold text-[#fca5a5]">
                Try again
            </button>
        </div>

        <template v-else>
            <!-- ============================ 2a - one-sheet cutoff (desktop) -->
            <div class="hidden md:block">
                <div
                    class="flex flex-col overflow-hidden rounded-[20px] border border-white/[0.12] bg-[#0b0f11] shadow-[0_30px_80px_rgba(0,0,0,.6)]">

                    <!-- Header -->
                    <div
                        class="flex items-center justify-between gap-5 border-b border-white/[0.07] bg-[#0d1214] px-[22px] py-[18px]">
                        <div class="flex flex-col gap-[3px]">
                            <div class="text-[18px] font-black -tracking-[0.01em]">Weekly payout — {{ weekLabel }}
                                <span v-if="daysNote" class="ml-1 text-[12px] font-bold text-white/40">{{ daysNote }}</span>
                            </div>
                            <div class="text-[12px] text-white/40">
                                {{ committedCount }} of {{ workers.length }} committed · pieces come from Bodega Stock,
                                hours are entered here
                            </div>
                        </div>
                        <div class="flex items-center gap-3">
                            <input type="date" v-model="selectedWeek"
                                class="rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 py-[11px] text-[13px] font-bold text-white outline-none focus:border-[#4ade80]" />
                            <button @click="commitAll" :disabled="!readyToCommit || isProcessing"
                                class="min-h-[46px] whitespace-nowrap rounded-xl bg-[#16a34a] px-5 py-[13px] text-[14px] font-black text-white disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/40">
                                {{ isProcessing ? 'Committing…' : 'Commit ' + readyCount + ' payouts' }}
                            </button>
                        </div>
                    </div>

                    <!-- Filters + search -->
                    <div class="flex items-center gap-[10px] border-b border-white/[0.07] px-[22px] py-[14px]">
                        <button @click="activeFilter = 'all'" :class="[
                            'rounded-full border px-[14px] py-2 text-[12.5px] font-bold',
                            activeFilter === 'all' ? 'border-[#4ade80] bg-[#4ade80]/[0.14] text-white' : 'border-white/10 bg-white/[0.04] text-white/55'
                        ]">All {{ workers.length }}</button>
                        <button @click="activeFilter = 'hours'" :class="[
                            'rounded-full border px-[14px] py-2 text-[12.5px] font-bold',
                            activeFilter === 'hours' ? 'border-[#4ade80] bg-[#4ade80]/[0.14] text-white' : 'border-white/10 bg-white/[0.04] text-white/55'
                        ]">Needs hours {{ needsHoursCount }}</button>
                        <button @click="activeFilter = 'flag'" :class="[
                            'rounded-full border px-[14px] py-2 text-[12.5px] font-bold',
                            activeFilter === 'flag' ? 'border-[#4ade80] bg-[#4ade80]/[0.14] text-white' : 'border-white/10 bg-white/[0.04] text-white/55'
                        ]">Flagged {{ flaggedCount }}</button>

                        <div class="relative ml-auto w-[180px] lg:w-[240px]">
                            <input type="text" v-model="searchQuery" placeholder="Search workers…"
                                class="w-full rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-[12.5px] font-bold text-white outline-none focus:border-[#4ade80]" />
                            <button v-if="searchQuery" @click="searchQuery = ''"
                                class="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white">✕</button>
                        </div>
                    </div>

                    <!-- KPI cards -->
                    <div class="grid grid-cols-3 gap-[10px] border-b border-white/[0.07] px-[22px] py-4 lg:flex">
                        <div
                            class="flex flex-1 flex-col gap-[3px] rounded-[14px] border border-white/[0.07] bg-white/[0.04] px-[14px] py-3">
                            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">Piece pay</div>
                            <div class="text-[21px] font-black -tracking-[0.02em] text-[#93c5fd]">{{ peso2(kpiPieces) }}
                            </div>
                        </div>
                        <div
                            class="flex flex-1 flex-col gap-[3px] rounded-[14px] border border-white/[0.07] bg-white/[0.04] px-[14px] py-3">
                            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">Hours pay</div>
                            <div class="text-[21px] font-black -tracking-[0.02em] text-[#93c5fd]">{{ peso2(kpiHoursPay)
                                }}</div>
                            <div class="text-[11px] text-white/35">{{ num(kpiHoursLogged) }} hrs logged</div>
                        </div>
                        <div
                            class="flex flex-1 flex-col gap-[3px] rounded-[14px] border border-white/[0.07] bg-white/[0.04] px-[14px] py-3">
                            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">Gross payroll
                            </div>
                            <div class="text-[21px] font-black -tracking-[0.02em] text-white/85">{{ peso2(kpiGross) }}
                            </div>
                        </div>
                        <div
                            class="flex flex-1 flex-col gap-[3px] rounded-[14px] border border-white/[0.07] bg-white/[0.04] px-[14px] py-3">
                            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">Deductions
                            </div>
                            <div class="text-[21px] font-black -tracking-[0.02em] text-[#fca5a5]">-{{
                                peso2(kpiDeductions) }}</div>
                        </div>
                        <!-- Cash advance: a slice of Deductions, broken out so it can be
                             ticked off against the paper log. Click to list it worker by worker. -->
                        <button type="button" @click="showCashAdvance = !showCashAdvance"
                            class="flex flex-1 flex-col gap-[3px] rounded-[14px] border px-[14px] py-3 text-left transition"
                            :class="showCashAdvance
                                ? 'border-[#fbbf24]/[0.38] bg-[#fbbf24]/[0.10]'
                                : 'border-white/[0.07] bg-white/[0.04] hover:bg-white/[0.07]'">
                            <div
                                class="flex items-center gap-[5px] text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">
                                Cash advance
                                <svg class="h-[11px] w-[11px] transition-transform"
                                    :class="showCashAdvance ? 'rotate-180' : ''" fill="none" stroke="currentColor"
                                    stroke-width="3.5" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                            <div class="text-[21px] font-black -tracking-[0.02em] text-[#fbbf24]">{{
                                peso2(kpiCashAdvance) }}</div>
                            <div class="text-[11px] text-white/35">
                                {{ cashAdvanceRows.length }} worker{{ cashAdvanceRows.length !== 1 ? 's' : '' }} ·
                                inside deductions
                            </div>
                        </button>
                        <div
                            class="flex flex-[1.2] flex-col gap-[3px] rounded-[14px] border border-[#4ade80]/[0.22] bg-[#4ade80]/[0.08] px-[14px] py-3">
                            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#86efac]/60">Net payroll
                            </div>
                            <div class="text-[21px] font-black -tracking-[0.02em] text-white">{{ peso2(kpiNet) }}</div>
                            <div v-if="flaggedCount > 0" class="text-[11px] text-[#fca5a5]">
                                {{ flaggedCount }} negative row{{ flaggedCount !== 1 ? 's' : '' }} excluded
                            </div>
                        </div>
                    </div>

                    <!-- Cash advance tally - read line by line against the paper log -->
                    <div v-if="showCashAdvance" class="border-b border-white/[0.07] bg-[#fbbf24]/[0.04] px-[22px] py-4">
                        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <div class="text-[11px] font-bold uppercase tracking-[0.1em] text-[#fbbf24]/70">
                                Cash advance tally · {{ weekLabel }}
                            </div>
                            <div class="text-[12px] text-white/40">Check each line against the paper log</div>
                        </div>
                        <div v-if="!cashAdvanceRows.length" class="text-[13px] text-white/35">
                            No cash advances entered for this week yet.
                        </div>
                        <div v-else class="flex flex-col gap-[2px]">
                            <div v-for="row in cashAdvanceRows" :key="row.id"
                                class="flex items-center justify-between gap-4 rounded-[9px] px-[10px] py-[7px] odd:bg-white/[0.03]">
                                <div class="flex items-center gap-2 text-[13px] text-white/80">
                                    {{ row.name }}
                                    <span v-if="row.committed"
                                        class="rounded-full bg-[#4ade80]/[0.14] px-[7px] py-[1px] text-[10px] font-bold uppercase tracking-wider text-[#86efac]">
                                        Committed
                                    </span>
                                </div>
                                <div class="text-[13.5px] font-black tabular-nums text-[#fbbf24]">{{ peso2(row.amount)
                                    }}</div>
                            </div>
                            <div
                                class="mt-2 flex items-center justify-between gap-4 border-t border-white/[0.09] px-[10px] pt-[10px]">
                                <div class="text-[12px] font-bold uppercase tracking-[0.1em] text-white/45">Total</div>
                                <div class="text-[16px] font-black tabular-nums text-[#fbbf24]">{{ peso2(kpiCashAdvance)
                                    }}</div>
                            </div>
                        </div>
                    </div>

                    <!-- Sheet -->
                    <div class="overflow-x-auto">
                        <div class="min-w-[620px]">
                            <!-- Column heads -->
                            <div
                                class="pay-grid h-[42px] items-center border-b border-white/10 bg-white/[0.02] px-2 xl:px-[22px]">
                                <div class="text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em]">Worker
                                </div>
                                <div class="text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    Deliveries</div>
                                <div
                                    class="text-center text-[10.5px] font-bold uppercase leading-tight tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    In-house<br>hrs</div>
                                <div
                                    class="text-center text-[10.5px] font-bold uppercase leading-tight tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    Asst<br>hrs</div>
                                <div
                                    class="hidden text-right text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em] lg:block">
                                    Hours pay</div>
                                <div
                                    class="text-right text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    Gross</div>
                                <div
                                    class="text-center text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    Additions</div>
                                <div
                                    class="text-right text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    Deductions</div>
                                <div
                                    class="text-right text-[10.5px] font-bold uppercase tracking-normal text-white/55 lg:tracking-[0.08em]">
                                    Net pay</div>
                                <div></div>
                            </div>

                            <!-- Rows -->
                            <div v-for="w in visibleRows" :key="w.id" class="border-b border-white/[0.06]" :class="[
                                w.net < 0 ? 'bg-[#f87171]/[0.05]' : (hasNothingEntered(w) ? 'bg-[#fbbf24]/[0.03]' : '')
                            ]">
                                <div
                                    class="pay-grid min-h-[60px] items-center px-2 xl:px-[22px]">
                                    <!-- Worker -->
                                    <button @click="toggleRow(w)" class="flex items-center gap-2 text-left">
                                        <div
                                            class="h-[18px] w-[18px] flex-none rounded-md bg-white/[0.07] text-center text-[13px] font-black leading-[18px] text-white/55">
                                            {{ expandedId === w.id ? '−' : '+' }}
                                        </div>
                                        <div class="flex flex-col gap-[2px]">
                                            <div class="text-[14px] font-bold text-white">{{ w.name }}</div>
                                            <div class="text-[10.5px] text-white/35">{{ w.role }}</div>
                                        </div>
                                    </button>

                                    <!-- Deliveries -->
                                    <div class="flex flex-col gap-[2px]">
                                        <div class="text-[13px] font-bold"
                                            :class="w.pcs ? 'text-[#60a5fa]' : 'text-white/25'">
                                            {{ w.pcs ? num(w.pcs) + ' pcs' : 'no deliveries' }}
                                        </div>
                                        <div class="text-[11.5px] font-bold" :class="[
                                            w.pieces < 0 ? 'text-[#f87171]' : (w.pieces ? 'text-white/75' : 'text-white/25')
                                        ]">{{ w.pieces ? peso2(w.pieces) : '–' }}</div>
                                    </div>

                                    <!-- In-house hours -->
                                    <div class="px-[3px] lg:px-[6px]">
                                        <input type="text" inputmode="decimal" placeholder="0" :disabled="!!w.confirmed_at"
                                            :value="draftValue(w.id, 'inhouse', w.regular_hours)"
                                            @input="editField(w, 'inhouse', $event.target.value)"
                                            @blur="clearDraft(w.id, 'inhouse')" :class="[
                                                'h-[38px] w-full rounded-[9px] border text-center text-[14.5px] font-bold outline-none focus:border-[#60a5fa] focus:bg-[#60a5fa]/[0.14] disabled:cursor-not-allowed',
                                                w.regular_hours ? 'border-[#60a5fa]/30 bg-[#60a5fa]/[0.09] text-white' : 'border-white/[0.07] bg-white/[0.03] text-white/30'
                                            ]" />
                                    </div>

                                    <!-- Assistant hours -->
                                    <div class="px-[3px] lg:px-[6px]">
                                        <input type="text" inputmode="decimal" placeholder="0" :disabled="!!w.confirmed_at"
                                            :value="draftValue(w.id, 'assistant', w.assistant_hours)"
                                            @input="editField(w, 'assistant', $event.target.value)"
                                            @blur="clearDraft(w.id, 'assistant')" :class="[
                                                'h-[38px] w-full rounded-[9px] border text-center text-[14.5px] font-bold outline-none focus:border-[#60a5fa] focus:bg-[#60a5fa]/[0.14] disabled:cursor-not-allowed',
                                                w.assistant_hours ? 'border-[#60a5fa]/30 bg-[#60a5fa]/[0.09] text-white' : 'border-white/[0.07] bg-white/[0.03] text-white/30'
                                            ]" />
                                    </div>

                                    <!-- Hours pay (hidden on an upright iPad, where it is already inside Gross) -->
                                    <div class="hidden pr-2 lg:block text-right text-[13.5px] font-bold"
                                        :class="w.hours_pay ? 'text-[#93c5fd]' : 'text-white/25'">
                                        {{ w.hours_pay ? peso2(w.hours_pay) : '–' }}
                                    </div>

                                    <!-- Gross (pieces + hours) -->
                                    <div class="pr-2 text-right text-[13.5px] font-bold"
                                        :class="w.gross ? 'text-white/85' : 'text-white/25'">
                                        {{ w.gross ? peso2(w.gross) : '–' }}
                                    </div>

                                    <!-- Additions -->
                                    <div class="px-[3px] lg:px-[6px]">
                                        <input type="text" inputmode="decimal" placeholder="0" :disabled="!!w.confirmed_at"
                                            :value="draftValue(w.id, 'additions', w.allowances?.general)"
                                            @input="editField(w, 'additions', $event.target.value)"
                                            @blur="clearDraft(w.id, 'additions')"
                                            class="h-[38px] w-full rounded-[9px] border border-white/[0.07] bg-white/[0.03] text-center text-[13.5px] font-bold text-white outline-none focus:border-[#4ade80] focus:bg-[#4ade80]/10 disabled:cursor-not-allowed" />
                                    </div>

                                    <!-- Deductions total -->
                                    <button @click="toggleRow(w)" class="pr-2 text-right text-[13.5px] font-bold"
                                        :class="w.total_deductions ? 'text-[#fca5a5]' : 'text-white/25'">
                                        {{ w.total_deductions ? '-' + peso2(w.total_deductions) : '–' }}
                                    </button>

                                    <!-- Net pay -->
                                    <div class="pr-2 text-right text-[16px] font-black" :class="[
                                        w.net < 0 ? 'text-[#f87171]' : (w.net === 0 ? 'text-white/30' : 'text-[#4ade80]')
                                    ]">{{ peso2(w.net) }}</div>

                                    <!-- Commit -->
                                    <div class="flex flex-col items-end gap-[3px]">
                                        <div v-if="w.confirmed_at"
                                            class="whitespace-nowrap rounded-[9px] border border-[#4ade80]/30 bg-[#4ade80]/[0.12] px-2 py-[5px] text-[12px] font-black text-[#86efac]">
                                            ✓ Committed</div>
                                        <button v-else @click="commitWorker(w)"
                                            class="whitespace-nowrap rounded-[9px] border border-[#16a34a] bg-[#16a34a] px-3 py-[9px] text-[12px] font-black text-white">Commit</button>
                                        <button v-if="w.confirmed_at" @click="reopenWorker(w)"
                                            class="px-2 text-[12px] font-bold text-white/55 hover:text-[#fbbf24]">
                                            Reopen
                                        </button>
                                    </div>
                                </div>

                                <!-- Flag line -->
                                <div v-if="w.net < 0 || hasNothingEntered(w)"
                                    class="pb-[10px] pl-12 pr-[22px] text-[11.5px] font-bold"
                                    :class="w.net < 0 ? 'text-[#fca5a5]' : 'text-[#fcd34d]'">{{ flagText(w) }}</div>

                                <!-- Autosave note -->
                                <div v-if="autosaveState[w.id] === 'error'"
                                    class="pb-[10px] pl-12 pr-[22px] text-[11.5px] font-bold text-[#fca5a5]">
                                    Autosave failed — this row is not saved yet.
                                </div>

                                <!-- Expanded panels -->
                                <div v-if="expandedId === w.id"
                                    class="flex flex-col items-stretch gap-[14px] px-3 pb-5 pt-1 lg:flex-row lg:pl-12 lg:pr-[22px]">
                                    <div
                                        class="flex flex-[1.35] flex-col gap-[10px] rounded-[14px] border border-white/[0.07] bg-white/[0.03] p-[14px]">
                                        <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">
                                            Deductions this week</div>
                                        <div class="grid grid-cols-4 gap-[10px]">
                                            <div v-for="f in dedFields(w)" :key="f.key" class="flex flex-col gap-[5px]">
                                                <div class="text-[11.5px] font-bold text-white/60">{{ f.label }}</div>
                                                <input type="text" inputmode="decimal" placeholder="0"
                                                    :disabled="!!w.confirmed_at"
                                                    :value="draftValue(w.id, 'ded-' + f.key, w.deductions?.[f.key])"
                                                    @input="editField(w, 'ded-' + f.key, $event.target.value)"
                                                    @blur="clearDraft(w.id, 'ded-' + f.key)"
                                                    class="h-9 w-full rounded-[9px] border border-[#f87171]/[0.18] bg-[#f87171]/[0.06] px-[10px] text-[13.5px] font-bold text-white outline-none focus:border-[#f87171] focus:bg-[#f87171]/[0.12] disabled:cursor-not-allowed" />
                                                <div class="text-[10px] text-white/30">{{ f.hint }}</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div
                                        class="flex flex-1 flex-col gap-2 rounded-[14px] border border-white/[0.07] bg-white/[0.03] p-[14px]">
                                        <div class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/35">
                                            Delivered this week</div>
                                        <div v-for="line in w.delivery_lines" :key="line.name"
                                            class="flex items-center justify-between gap-[10px]">
                                            <div class="text-[12.5px] text-white/70">
                                                {{ line.name }} <span class="text-white/35">· {{ num(line.pcs) }}
                                                    pcs</span>
                                            </div>
                                            <div class="text-[12.5px] font-bold text-[#93c5fd]">{{ peso2(line.amount) }}
                                            </div>
                                        </div>
                                        <div v-if="!w.delivery_lines.length" class="text-[12.5px] italic text-white/30">
                                            No deliveries logged — paid by hours only.
                                        </div>

                                        <!-- Piece-pay reconciliation: deliveries + current stock − previous stock -->
                                        <div class="mt-1 flex flex-col gap-[6px] border-t border-white/[0.07] pt-2">
                                            <div class="flex items-center justify-between gap-[10px]">
                                                <div class="text-[12.5px] text-white/70">
                                                    Bodega stock this week
                                                    <span class="text-white/35">· {{ num(stockTotals(w.current_stock).pcs) }} pcs</span>
                                                </div>
                                                <div class="text-[12.5px] font-bold text-[#93c5fd]">
                                                    +{{ peso2(stockTotals(w.current_stock).value) }}
                                                </div>
                                            </div>
                                            <div class="flex items-center justify-between gap-[10px]">
                                                <div class="text-[12.5px] text-white/70">
                                                    Previous stock <span class="text-white/35">(already paid) · {{ num(stockTotals(w.previous_stock).pcs) }} pcs</span>
                                                </div>
                                                <div class="text-[12.5px] font-bold text-[#f87171]">
                                                    −{{ peso2(stockTotals(w.previous_stock).value) }}
                                                </div>
                                            </div>
                                            <div v-if="(w.returns_summary?.totals?.labor_earnings || 0) > 0"
                                                class="flex items-center justify-between gap-[10px]">
                                                <div class="text-[12.5px] text-white/70">Repair labor</div>
                                                <div class="text-[12.5px] font-bold text-[#c084fc]">
                                                    +{{ peso2(w.returns_summary.totals.labor_earnings) }}
                                                </div>
                                            </div>
                                            <div class="flex items-center justify-between gap-[10px] border-t border-white/[0.07] pt-[6px]">
                                                <div class="text-[12.5px] font-bold text-white/80">Piece pay</div>
                                                <div class="text-[13.5px] font-black"
                                                    :class="w.pieces < 0 ? 'text-[#f87171]' : 'text-[#4ade80]'">
                                                    {{ peso2(w.pieces) }}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div v-if="!visibleRows.length"
                                class="px-[22px] py-10 text-center text-[13px] text-white/35">
                                No workers match this filter.
                            </div>
                        </div>
                    </div>

                    <!-- Footer -->
                    <div class="flex items-center justify-between gap-5 bg-[#0d1214] px-[22px] py-4">
                        <div class="text-[12.5px] text-white/45">
                            Committing snapshots piece rates and hourly rates, so a later rate change never moves this
                            payroll.
                        </div>
                        <div class="flex items-baseline gap-5">
                            <button type="button" @click="showCashAdvance = !showCashAdvance"
                                class="flex items-baseline gap-[8px] rounded-[9px] px-[9px] py-[5px] transition hover:bg-white/[0.06]">
                                <div class="text-[11px] font-bold uppercase tracking-[0.1em] text-white/35">Cash advance
                                </div>
                                <div class="text-[16px] font-black -tracking-[0.02em] text-[#fbbf24]">{{
                                    peso2(kpiCashAdvance) }}</div>
                            </button>
                            <div class="flex items-baseline gap-[10px]">
                                <div class="text-[11px] font-bold uppercase tracking-[0.1em] text-white/35">Net payroll
                                </div>
                                <div class="text-[22px] font-black -tracking-[0.02em] text-[#4ade80]">{{ peso2(kpiNet) }}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- ============================= 2b - review queue (mobile) -->
                <div class="md:hidden">
                    <div v-if="!queueWorker" class="rounded-2xl border border-white/[0.12] bg-[#0b0f11] p-8 text-center">
                        <div class="text-[15px] font-bold text-white/60">No workers for this week.</div>
                    </div>

                    <div v-else
                        class="relative flex h-[calc(100dvh-8.75rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-h-[420px] flex-col overflow-hidden rounded-[34px] border border-white/[0.12] bg-[#0b0f11]">

                        <!-- Queue header -->
                        <div
                            class="flex flex-col gap-3 border-b border-white/[0.07] bg-[#0d1214] px-[18px] pb-[14px] pt-[18px]">
                            <div class="flex items-center justify-between gap-[10px]">
                                <div class="flex flex-col gap-[2px]">
                                    <div class="text-[16px] font-black -tracking-[0.01em]">Payroll review</div>
                                    <div class="text-[11.5px] text-white/40">
                                        {{ period.start }} to {{ period.end }}<template v-if="daysNote"> · {{ daysNote }}</template> · {{ queuePos }} of {{ searchedWorkers.length }}
                                    </div>
                                </div>
                                <button @click="queueBack"
                                    class="rounded-[11px] border border-white/[0.12] px-[13px] py-[9px] text-[12.5px] font-bold text-white/55">Back</button>
                            </div>
                            <input type="date" v-model="selectedWeek"
                                class="w-full rounded-[11px] border border-white/[0.12] bg-white/[0.04] px-3 py-2 text-[12.5px] font-bold text-white outline-none" />
                            <div class="h-[5px] overflow-hidden rounded-full bg-white/[0.08]">
                                <div class="h-full rounded-full bg-[#4ade80]" :style="{ width: queuePct }"></div>
                            </div>
                        </div>

                        <!-- Queue body -->
                        <div class="flex flex-1 flex-col gap-[14px] overflow-y-auto px-[18px] pb-[130px] pt-4">

                            <!-- Identity -->
                            <div class="flex items-center gap-3">
                                <div
                                    class="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[14px] border border-[#60a5fa]/30 bg-[#60a5fa]/[0.15] text-[15px] font-black text-[#93c5fd]">
                                    {{ queueWorker.avatar }}
                                </div>
                                <div class="flex flex-col gap-[2px]">
                                    <div class="text-[19px] font-black -tracking-[0.01em]">{{ queueWorker.name }}</div>
                                    <div class="text-[12px] text-white/40">{{ queueWorker.role }}</div>
                                </div>
                            </div>

                            <!-- Net pay -->
                            <div
                                class="flex flex-col gap-[6px] rounded-[18px] border border-[#4ade80]/[0.22] bg-[#4ade80]/[0.07] p-4">
                                <div class="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#86efac]/65">Net
                                    pay this week</div>
                                <div class="text-[38px] font-black leading-none -tracking-[0.03em]"
                                    :class="queueWorker.net < 0 ? 'text-[#f87171]' : 'text-[#4ade80]'">
                                    {{ peso2(queueWorker.net) }}
                                </div>
                                <div class="text-[11.5px] text-white/45">
                                    {{ peso2(queueWorker.pieces) }} pieces + {{ peso2(queueWorker.hours_pay) }} hours −
                                    {{ peso2(queueWorker.total_deductions) }} deductions
                                </div>
                            </div>

                            <!-- Pieces -->
                            <div
                                class="flex flex-col gap-[9px] rounded-2xl border border-white/[0.07] bg-white/[0.03] p-[14px]">
                                <div class="flex items-center justify-between">
                                    <div class="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/35">Pieces
                                        from bodega</div>
                                    <div class="text-[11.5px] font-bold text-white/40">
                                        {{ queueWorker.pcs ? num(queueWorker.pcs) + ' pcs' : 'No deliveries this week' }}
                                    </div>
                                </div>
                                <div v-for="line in queueWorker.delivery_lines" :key="line.name"
                                    class="flex items-center justify-between gap-[10px]">
                                    <div class="text-[13px] text-white/75">
                                        {{ line.name }} <span class="text-white/35">· {{ num(line.pcs) }} pcs</span>
                                    </div>
                                    <div class="text-[13px] font-bold text-[#93c5fd]">{{ peso2(line.amount) }}</div>
                                </div>
                                <div v-if="!queueWorker.delivery_lines.length"
                                    class="text-[12.5px] italic text-white/30">
                                    No deliveries — paid by hours only.
                                </div>
                            </div>

                            <!-- Hours -->
                            <div
                                class="flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-[14px]">
                                <div class="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/35">Hours this
                                    week</div>

                                <div class="flex items-center gap-[10px]">
                                    <div class="flex flex-1 flex-col gap-[2px]">
                                        <div class="text-[13.5px] font-bold text-white">In-house</div>
                                        <div class="text-[11px] text-white/35">
                                            ₱{{ (queueWorker.regular_rate || 0).toLocaleString() }} / hr · {{
                                                peso2(queueWorker.paid_by_hours?.inhouse) }}
                                        </div>
                                    </div>
                                    <button @click="stepHours(queueWorker, 'inhouse', -1)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="h-11 w-11 flex-none rounded-xl border border-white/[0.12] bg-white/[0.04] text-[20px] font-bold text-white disabled:opacity-40">−</button>
                                    <div class="w-[52px] text-center text-[21px] font-black text-white">{{
                                        num(queueWorker.regular_hours) }}</div>
                                    <button @click="stepHours(queueWorker, 'inhouse', 1)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="h-11 w-11 flex-none rounded-xl border border-[#60a5fa]/35 bg-[#60a5fa]/[0.14] text-[20px] font-bold text-[#93c5fd] disabled:opacity-40">+</button>
                                </div>

                                <div class="flex items-center gap-[10px]">
                                    <div class="flex flex-1 flex-col gap-[2px]">
                                        <div class="text-[13.5px] font-bold text-white">Assistant</div>
                                        <div class="text-[11px] text-white/35">
                                            ₱{{ (queueWorker.assistant_rate || 0).toLocaleString() }} / hr · {{
                                                peso2(queueWorker.paid_by_hours?.assistant) }}
                                        </div>
                                    </div>
                                    <button @click="stepHours(queueWorker, 'assistant', -1)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="h-11 w-11 flex-none rounded-xl border border-white/[0.12] bg-white/[0.04] text-[20px] font-bold text-white disabled:opacity-40">−</button>
                                    <div class="w-[52px] text-center text-[21px] font-black text-white">{{
                                        num(queueWorker.assistant_hours) }}</div>
                                    <button @click="stepHours(queueWorker, 'assistant', 1)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="h-11 w-11 flex-none rounded-xl border border-[#60a5fa]/35 bg-[#60a5fa]/[0.14] text-[20px] font-bold text-[#93c5fd] disabled:opacity-40">+</button>
                                </div>

                                <div class="flex gap-2">
                                    <button @click="stepHours(queueWorker, 'inhouse', 8)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="min-h-[44px] flex-1 rounded-[11px] border border-white/[0.12] bg-white/[0.04] py-[11px] text-[12px] font-bold text-white/70 disabled:opacity-40">+8
                                        hrs day</button>
                                    <button @click="setHours(queueWorker, 'inhouse', 48); clearDraft(queueWorker.id, 'inhouse')"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="min-h-[44px] flex-1 rounded-[11px] border border-white/[0.12] bg-white/[0.04] py-[11px] text-[12px] font-bold text-white/70 disabled:opacity-40">6-day
                                        week 48</button>
                                    <button @click="stepHours(queueWorker, 'assistant', 8)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="min-h-[44px] flex-1 rounded-[11px] border border-white/[0.12] bg-white/[0.04] py-[11px] text-[12px] font-bold text-white/70 disabled:opacity-40">Asst
                                        +8</button>
                                </div>
                            </div>

                            <!-- Deductions -->
                            <div
                                class="flex flex-col gap-[10px] rounded-2xl border border-white/[0.07] bg-white/[0.03] p-[14px]">
                                <div class="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/35">Deductions
                                    · pre-filled</div>
                                <div v-for="f in queueDedFields(queueWorker)" :key="f.key"
                                    class="flex items-center gap-[10px]">
                                    <div class="flex flex-1 flex-col gap-[2px]">
                                        <div class="text-[13.5px] font-bold text-white">{{ f.label }}</div>
                                        <div class="text-[11px] text-white/35">{{ f.hint }}</div>
                                    </div>
                                    <input v-if="!isSkipped(queueWorker, f.key)" type="text" inputmode="decimal"
                                        placeholder="0" :disabled="!!queueWorker.confirmed_at"
                                        :value="draftValue(queueWorker.id, 'ded-' + f.key, queueWorker.deductions?.[f.key])"
                                        @input="editField(queueWorker, 'ded-' + f.key, $event.target.value)"
                                        @blur="clearDraft(queueWorker.id, 'ded-' + f.key)"
                                        class="h-[44px] w-[96px] rounded-[10px] border border-[#f87171]/[0.18] bg-[#f87171]/[0.06] px-2 text-right text-[14px] font-black text-[#fca5a5] outline-none focus:border-[#f87171] focus:bg-[#f87171]/[0.12] disabled:cursor-not-allowed" />
                                    <div v-else class="min-w-[64px] text-right text-[14px] font-black text-white/30">
                                        Skipped</div>
                                    <button @click="toggleSkip(queueWorker, f.key)"
                                        :disabled="!!queueWorker.confirmed_at"
                                        class="min-h-[38px] rounded-[10px] border border-white/[0.12] bg-white/[0.04] px-[11px] py-[9px] text-[11.5px] font-bold text-white/60 disabled:opacity-40">
                                        {{ isSkipped(queueWorker, f.key) ? 'Include' : 'Skip' }}
                                    </button>
                                </div>
                            </div>

                            <!-- Negative net warning -->
                            <div v-if="queueWorker.net < 0 && !warnDismissed[queueWorker.id]"
                                class="flex flex-col gap-2 rounded-2xl border border-[#f87171]/30 bg-[#f87171]/[0.09] p-[14px]">
                                <div class="text-[12.5px] font-bold leading-[1.5] text-[#fca5a5]">
                                    Net is negative. Carry {{ peso2(-queueWorker.net) }} to next week instead of
                                    deducting it now?
                                </div>
                                <div class="flex gap-2">
                                    <button @click="carryToNextWeek(queueWorker)"
                                        class="min-h-[44px] flex-1 rounded-[11px] border border-[#f87171]/40 bg-[#f87171]/[0.14] py-[11px] text-[12.5px] font-bold text-[#fca5a5]">Carry
                                        to next week</button>
                                    <button @click="deductNow(queueWorker)"
                                        class="min-h-[44px] flex-1 rounded-[11px] border border-white/[0.12] py-[11px] text-[12.5px] font-bold text-white/60">Deduct
                                        now</button>
                                </div>
                            </div>

                            <div v-if="autosaveState[queueWorker.id] === 'error'"
                                class="text-[11.5px] font-bold text-[#fca5a5]">
                                Autosave failed — this worker is not saved yet.
                            </div>

                            <button v-if="queueWorker.confirmed_at" @click="reopenWorker(queueWorker)"
                                class="min-h-[44px] rounded-[11px] border border-[#fbbf24]/30 bg-[#fbbf24]/[0.08] py-[11px] text-[12.5px] font-bold text-[#fcd34d]">
                                Reopen this payout for last-minute changes
                            </button>
                        </div>

                        <!-- Sticky footer -->
                        <div
                            class="absolute inset-x-0 bottom-0 flex gap-[10px] bg-gradient-to-b from-transparent to-[#0b0f11] px-[18px] pb-5 pt-[14px]">
                            <button @click="queueNext"
                                class="min-h-[52px] rounded-2xl border border-white/[0.14] bg-white/[0.04] px-[18px] py-[15px] text-[14px] font-bold text-white/65">Skip</button>
                            <button @click="queueConfirm"
                                class="min-h-[52px] flex-1 rounded-2xl bg-[#16a34a] py-[15px] text-[14.5px] font-black text-white">
                                {{ queueWorker.confirmed_at ? 'Committed ✓ · Next' : 'Confirm & next' }}
                            </button>
                        </div>
                    </div>
                </div>
        </template>
    </div>
</template>

<style scoped>
/* Upright iPad: nine columns, so Net pay and Commit stay on screen without scrolling. */
.pay-grid {
    display: grid;
    grid-template-columns: minmax(78px, 1.4fr) minmax(70px, 1fr) 58px 58px minmax(62px, 1fr) 62px minmax(66px, 1fr) minmax(74px, 1.1fr) 92px;
}

@media (min-width: 1024px) {
    .pay-grid {
        grid-template-columns: minmax(130px, 1.5fr) minmax(92px, 1fr) 80px 80px minmax(82px, 1fr) minmax(82px, 1fr) 84px minmax(96px, 1fr) minmax(96px, 1fr) 112px;
    }
}
</style>
