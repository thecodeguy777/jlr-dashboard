// Shared, timezone-independent date-range math.
//
// All inputs/outputs are 'yyyy-MM-dd' strings (or 'yyyy-MM' for months).
// Every calculation is done in pure UTC so that a machine in UTC+8 (Philippines)
// produces exactly the same strings as a machine in UTC. Never build a
// local-midnight Date and serialize it with .toISOString() — that shifts the
// date back one day east of Greenwich.
import { format } from 'date-fns'

function pad(n) {
  return String(n).padStart(2, '0')
}

// 'yyyy-MM-dd' -> Date at UTC midnight (null when unparseable)
function parseUTC(dateStr) {
  const parts = String(dateStr || '').split('-')
  if (parts.length !== 3) return null
  const [y, m, d] = parts.map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  return isNaN(dt.getTime()) ? null : dt
}

function toStr(dt) {
  return dt.toISOString().split('T')[0]
}

// Today in the machine's LOCAL calendar, as 'yyyy-MM-dd'.
export function localToday() {
  return format(new Date(), 'yyyy-MM-dd')
}

// Add (or subtract) whole days to a 'yyyy-MM-dd' string, in UTC.
export function addDaysStr(dateStr, n) {
  const dt = parseUTC(dateStr) || parseUTC(localToday())
  dt.setUTCDate(dt.getUTCDate() + n)
  return toStr(dt)
}

// Every 'yyyy-MM-dd' from start to end, both included.
export function daysBetween(start, end) {
  const days = []
  for (let day = start; day <= end; day = addDaysStr(day, 1)) days.push(day)
  return days
}

// Payroll/data week for a given date.
//
// Convention (must match existing DB data): find the calendar week's Saturday S
// for dateStr (snapping forward), then the week is [S-7 .. S-1] — the previous
// Saturday through Friday. Payout rows store week_start = S-7.
export function weekRange(dateStr) {
  const dt = parseUTC(dateStr) || parseUTC(localToday())
  const offset = (6 - dt.getUTCDay() + 7) % 7
  dt.setUTCDate(dt.getUTCDate() + offset)
  const saturday = toStr(dt)

  return {
    saturday,
    start: addDaysStr(saturday, -7),
    end: addDaysStr(saturday, -1),
    prevStart: addDaysStr(saturday, -14),
    prevEnd: addDaysStr(saturday, -8)
  }
}

// Calendar month range for a 'yyyy-MM' string, plus the preceding month.
export function monthRange(monthStr) {
  const parts = String(monthStr || '').split('-')
  let y = Number(parts[0])
  let m = Number(parts[1])
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    const fallback = localToday().split('-')
    y = Number(fallback[0])
    m = Number(fallback[1])
  }

  const prevY = m === 1 ? y - 1 : y
  const prevM = m === 1 ? 12 : m - 1

  // Date.UTC(y, m, 0) is the last day of month m (1-based) in UTC.
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const prevLastDay = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate()

  return {
    start: `${y}-${pad(m)}-01`,
    end: `${y}-${pad(m)}-${pad(lastDay)}`,
    prevStart: `${prevY}-${pad(prevM)}-01`,
    prevEnd: `${prevY}-${pad(prevM)}-${pad(prevLastDay)}`
  }
}
