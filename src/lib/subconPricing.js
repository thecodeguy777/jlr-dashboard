// Per-subcontractor product rates.
//
// Until now `products.subcon_price` held ONE global rate per product, shared by
// every subcontractor. In reality each subcon charges its own rate per product
// (1L is 7.50 for most, 7.75 for ANV, 7.00 for Noel's Box; 330mL is 6.00 or
// 6.50; cups 10.00 or 10.50), and some subcons do not produce a product at all.
// `public.subcon_product_prices` holds those per-subcon rates, keyed
// (subcon_id, product_id, effective_from) — append-only, so a rate change is a
// NEW row with a later effective_from rather than an edit of the old one.
//
// FALLBACK CHAIN — resolveSubconPrice() walks it in this order:
//   1. the newest subcon_product_prices row for that subcon+product whose
//      effective_from is on or before the delivery date  -> 'override'
//   2. products.subcon_price, the legacy global rate                -> 'default'
//   3. 0                                                            -> 'none'
//
// WHAT THIS NEVER TOUCHES: every subcon delivery row stores `price_snapshot` at
// entry time, and all payroll/dashboard math reads that snapshot, never the live
// rate. Resolution here only decides what a BRAND NEW row's snapshot will be.
// Rows already in the database keep the value they were written with, so adding
// (or later correcting) a rate here cannot re-value a single historical row.
//
// Dates are 'yyyy-MM-dd' strings compared as STRINGS. The repo runs in UTC+8,
// where building a Date for calendar logic shifts the day — see @/lib/dateRanges.
import { supabase } from './supabase'

// Sorts after every real 'yyyy-MM-dd', so an absent/garbled date resolves to the
// newest rate on file — i.e. "whatever is in force now".
const FAR_FUTURE = '9999-12-31'

function isDateStr(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
}

/**
 * Fetch every per-subcon rate and index it for lookup.
 *
 * The table is small (a handful of rows per subcontractor), so this is one trip.
 * It is still ordered newest-first with `id` as the unique tiebreaker, per the
 * repo's pagination discipline — an ambiguous sort key silently reshuffles rows
 * between pages and corrupts totals.
 *
 * Degrades on error: logs and returns an empty index, so every caller falls
 * through to `products.subcon_price` exactly as it did before this table existed.
 *
 * @returns {Promise<Object>} { [subconId]: { [productId]: [{ price, effective_from }, ...] } }
 *                            each array newest-first
 */
export async function loadSubconPrices() {
  const { data, error } = await supabase
    .from('subcon_product_prices')
    .select('id, subcon_id, product_id, price, effective_from')
    .order('effective_from', { ascending: false })
    .order('id')

  if (error) {
    console.warn('[subconPricing] could not load per-subcon rates:', error.message)
    return {}
  }

  return buildSubconPriceIndex(data || [])
}

/**
 * Index already-fetched rows. Split out so a caller that has the rows in hand
 * (the Settings editor, after a save) can re-index without another round trip.
 */
export function buildSubconPriceIndex(rows) {
  const index = {}

  for (const row of rows || []) {
    if (!row?.subcon_id || !row?.product_id) continue
    const bySubcon = index[row.subcon_id] || (index[row.subcon_id] = {})
    const entries = bySubcon[row.product_id] || (bySubcon[row.product_id] = [])
    entries.push({
      price: Number(row.price),
      effective_from: String(row.effective_from || '')
    })
  }

  // The query already returns newest-first, but re-sort defensively so an
  // index built from rows fetched in some other order behaves identically.
  for (const subconId in index) {
    for (const productId in index[subconId]) {
      index[subconId][productId].sort(
        (a, b) => String(b.effective_from).localeCompare(String(a.effective_from))
      )
    }
  }

  return index
}

// The override in force for a subcon+product on `dateStr`, or null.
function findOverride(index, subconId, productId, dateStr) {
  const entries = index?.[subconId]?.[productId]
  if (!Array.isArray(entries) || !entries.length) return null

  const on = isDateStr(dateStr) ? String(dateStr) : FAR_FUTURE
  // Entries are newest-first, so the first one that has come into effect wins.
  for (const entry of entries) {
    if (entry.effective_from <= on && Number.isFinite(entry.price)) return entry
  }
  return null
}

/**
 * The rate to snapshot for a subcon delivery of `productId` on `dateStr`.
 *
 * Pure — no network, no `new Date()`. Pass the product row (needs `subcon_price`)
 * so the legacy global rate can act as the fallback.
 *
 * @param {Object} index    from loadSubconPrices()
 * @param {string} subconId subcontractors.id
 * @param {string} productId products.id
 * @param {string} dateStr  the delivery/pickup date, 'yyyy-MM-dd'
 * @param {Object} [product] the products row, for the global fallback
 * @returns {number}
 */
export function resolveSubconPrice(index, subconId, productId, dateStr, product) {
  const override = findOverride(index, subconId, productId, dateStr)
  if (override) return override.price

  const fallback = Number(product?.subcon_price)
  return Number.isFinite(fallback) ? fallback : 0
}

/**
 * Where the rate in force came from, for UI badges.
 *
 * `product` is optional: without it this can only tell an override from its
 * absence, so it answers 'override' | 'none'. Pass the product row to have the
 * legacy global rate reported as 'default'.
 *
 * @returns {'override'|'default'|'none'}
 */
export function priceSourceFor(index, subconId, productId, dateStr, product) {
  if (findOverride(index, subconId, productId, dateStr)) return 'override'
  return Number.isFinite(Number(product?.subcon_price)) ? 'default' : 'none'
}

/**
 * Every override on file for a subcon+product, newest first — the read-only
 * history the Settings editor shows so a successor can see when a rate moved.
 *
 * @returns {Array<{ price: number, effective_from: string }>}
 */
export function subconPriceHistory(index, subconId, productId) {
  const entries = index?.[subconId]?.[productId]
  return Array.isArray(entries) ? entries : []
}
