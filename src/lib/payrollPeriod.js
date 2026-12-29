// Payroll period resolution, driven by the stock counts that actually exist.
//
// bodega_stock.week_start holds the COUNT DATE. A payroll period runs from the
// previous count date up to the day before the current count, and
// payouts.week_start stores the period's first day (= the previous count date).
// Counts are normally 7 days apart, but a skipped payday makes a longer period.
//
// All inputs/outputs are 'yyyy-MM-dd' strings, calculated in pure UTC (see
// dateRanges.js). Query errors are thrown: guessing a period would misstate pay.
import { addDaysStr, weekRange } from './dateRanges.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000

// Both ends included. Date.parse reads a date-only string as UTC midnight.
function countDays(start, end) {
  return Math.round((Date.parse(end) - Date.parse(start)) / MS_PER_DAY) + 1
}

function buildPeriod(start, end, prevCount, count) {
  return { start, end, prevCount, count, days: countDays(start, end) }
}

// 'Dec 19 – 28', 'Dec 26 – Jan 1' ('Dec 26, 2026 – Jan 1, 2027' when it matters)
export function periodLabel({ start, end }) {
  const day = (str, options) =>
    new Date(str + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...options })
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    return `${day(start, { year: 'numeric' })} – ${day(end, { year: 'numeric' })}`
  }
  const right = start.slice(0, 7) === end.slice(0, 7) ? String(Number(end.slice(8))) : day(end)
  return `${day(start)} – ${right}, ${end.slice(0, 4)}`
}

// First count date matching a filter. Many rows share a date, hence limit(1).
async function findCount(client, operator, dateStr, ascending) {
  const { data, error } = await client
    .from('bodega_stock')
    .select('week_start')
    .filter('week_start', operator, dateStr)
    .order('week_start', { ascending })
    .limit(1)

  if (error) throw error
  return data[0]?.week_start ?? null
}

// Latest count date strictly before dateStr, or null.
export function latestCountBefore(client, dateStr) {
  return findCount(client, 'lt', dateStr, false)
}

// Payroll period for a date picked in the app.
export async function resolvePeriod(client, selectedDate) {
  const prev = await latestCountBefore(client, selectedDate)

  // Before the first recorded count there is only the fixed Sat-Fri week.
  if (!prev) {
    const { start, end } = weekRange(selectedDate)
    return buildPeriod(start, end, addDaysStr(selectedDate, -7), selectedDate)
  }

  // No count on or after the date means the selected day's is not entered yet.
  const count = (await findCount(client, 'gte', selectedDate, true)) || selectedDate
  return buildPeriod(prev, addDaysStr(count, -1), prev, count)
}

// Period of an existing payout, from its week_start. Null when it can't be
// derived: no count on that exact date, or no later count.
export async function periodForPayout(client, weekStart) {
  const prev = await findCount(client, 'eq', weekStart, true)
  if (!prev) return null

  const count = await findCount(client, 'gt', weekStart, true)
  if (!count) return null

  return buildPeriod(prev, addDaysStr(count, -1), prev, count)
}

// Period shown in the weekly report, plus the period before it to compare with.
export async function resolveReportPeriod(client, selectedDate) {
  const prev = await latestCountBefore(client, selectedDate)
  const next = prev && await findCount(client, 'gte', selectedDate, true)
  const week = weekRange(selectedDate)

  // While the period is still open it runs to the end of the selected week, not
  // to the selected day as in resolvePeriod: a report opened midweek has to
  // include that day's deliveries.
  const period = next
    ? buildPeriod(prev, addDaysStr(next, -1), prev, next)
    : buildPeriod(prev || week.start, week.end, prev || week.start, week.saturday)

  const prevStart = (await latestCountBefore(client, period.start)) || addDaysStr(period.start, -7)
  const prevEnd = addDaysStr(period.start, -1)
  return { ...period, prevStart, prevEnd, prevDays: countDays(prevStart, prevEnd) }
}
