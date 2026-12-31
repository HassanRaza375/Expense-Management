// The Spending page's and the Dashboard's figures: where the money goes, month by month and category by category.
// Pure functions over the expense records, like reporting.js (which they build on). Rules kept from reporting.js:
//  * money is added as integer cents, so totals never drift;
//  * a refund (kind 'refund') counts against its category (net = spent - refunds);
//  * a day is the LOCAL day of the record (localDayKey) and a month is the first 7 characters of that day key,
//    so a record never moves to another month because of a time zone.
// Records with an unreadable date have no day and are left out of every series here (as on every chart in the app).

import { localDayKey, parseDayKey, isDayKey, isRefund, categoryBreakdown } from './reporting.js'

const pad = (n, w) => String(n).padStart(w, '0')
const toCents = (t) => {
  const n = Number(t?.amount)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}
const signedCents = (t) => (isRefund(t) ? -toCents(t) : toCents(t))
const fromCents = (c) => c / 100

function todayKey(now) {
  const key = localDayKey(now)
  if (key === null) throw new TypeError('Invalid "now" date')
  return key
}

function shiftMonth(y, m, delta) {
  const total = y * 12 + (m - 1) + delta
  return { y: Math.floor(total / 12), m: (((total % 12) + 12) % 12) + 1 }
}

/** The last `months` calendar months ending with the current one, oldest first: ['YYYY-MM', ...]. */
export function monthKeys(months = 6, now = new Date()) {
  const n = Math.max(1, Math.trunc(months) || 1)
  const { y, m } = parseDayKey(todayKey(now))
  const out = []
  for (let i = n - 1; i >= 0; i--) {
    const t = shiftMonth(y, m, -i)
    out.push(`${pad(t.y, 4)}-${pad(t.m, 2)}`)
  }
  return out
}

/** Records whose local day falls in the last `months` calendar months, up to and including today (a future-dated record is not spending yet). */
export function inLastMonths(list, months = 6, now = new Date()) {
  const keys = monthKeys(months, now)
  const from = `${keys[0]}-01`
  const today = todayKey(now)
  return (list || []).filter((t) => {
    const key = localDayKey(t?.date)
    return key !== null && key >= from && key <= today
  })
}

/**
 * Splits the list into everyday records and one-off payments: a record whose amount is ABOVE `threshold` is a one-off.
 * Refunds follow the same rule, so the refund of a large one-off purchase leaves with it. No threshold (0, empty, not a
 * number) means nothing is left out. Returns { everyday, oneOffs, oneOffTotal } (oneOffTotal is net, like every total here).
 */
export function splitOneOffs(list, threshold) {
  const limit = Number(threshold)
  const items = list || []
  if (!Number.isFinite(limit) || limit <= 0) return { everyday: items, oneOffs: [], oneOffTotal: 0 }
  const limitC = Math.round(limit * 100)
  const everyday = []
  const oneOffs = []
  let oneOffC = 0
  for (const t of items) {
    if (toCents(t) > limitC) {
      oneOffs.push(t)
      oneOffC += signedCents(t)
    } else everyday.push(t)
  }
  return { everyday, oneOffs, oneOffTotal: fromCents(oneOffC) }
}

/** The month key of the earliest record with a readable date, or null. */
function firstMonthOf(list) {
  let first = null
  for (const t of list || []) {
    const key = localDayKey(t?.date)
    if (key !== null && (first === null || key < first)) first = key
  }
  return first === null ? null : first.slice(0, 7)
}

/**
 * How many months of the window count for an average: from the first month that has any record (in `history`, normally
 * all of the user's expenses) to the current month. Someone who started using the app two months ago gets an average
 * over two months, not over the whole window.
 */
export function monthsTracked(keys, history) {
  const first = firstMonthOf(history)
  if (first === null) return 0
  return keys.filter((k) => k >= first).length
}

const REST = '__rest__'
export const REST_ID = REST

/**
 * Net spending per month and category, for a stacked bar chart.
 * The `top` categories with the largest net over the window get their own series (largest first); everything else is one
 * series with categoryId REST_ID. Months with nothing are 0. Every month's series add up to that month's net total.
 * Returns { months: ['YYYY-MM'], totals: [net per month], series: [{ categoryId, data: [net per month], total }] }.
 */
export function monthlyByCategory(list, { months = 6, now = new Date(), top = 5 } = {}) {
  const keys = monthKeys(months, now)
  const index = new Map(keys.map((k, i) => [k, i]))
  const perCategory = new Map()
  const totalsC = keys.map(() => 0)
  for (const t of inLastMonths(list, months, now)) {
    const i = index.get(localDayKey(t.date).slice(0, 7))
    if (i === undefined) continue
    const id = t?.categoryId ?? null
    let row = perCategory.get(id)
    if (!row) {
      row = { categoryId: id, dataC: keys.map(() => 0), totalC: 0 }
      perCategory.set(id, row)
    }
    const c = signedCents(t)
    row.dataC[i] += c
    row.totalC += c
    totalsC[i] += c
  }
  const ranked = [...perCategory.values()].sort((a, b) => b.totalC - a.totalC || String(a.categoryId).localeCompare(String(b.categoryId)))
  const shown = ranked.slice(0, Math.max(0, top))
  const rest = ranked.slice(Math.max(0, top))
  const series = shown.map((r) => ({ categoryId: r.categoryId, data: r.dataC.map(fromCents), total: fromCents(r.totalC) }))
  if (rest.length) {
    const dataC = keys.map((_, i) => rest.reduce((s, r) => s + r.dataC[i], 0))
    series.push({ categoryId: REST, data: dataC.map(fromCents), total: fromCents(dataC.reduce((s, c) => s + c, 0)), categories: rest.length })
  }
  return { months: keys, totals: totalsC.map(fromCents), series }
}

/**
 * One category month by month: { months, data: [net per month], total, count, perMonth, perEntry, lastMonth, previousMonth }.
 * `perMonth` averages over the months tracked (see monthsTracked; `history` defaults to the list itself);
 * `perEntry` is the net divided by the number of ordinary expenses. lastMonth/previousMonth are the two latest COMPLETE
 * months (the current month is still running), for a fair comparison.
 */
export function categoryMonthly(list, categoryId, { months = 6, now = new Date(), history = list } = {}) {
  const keys = monthKeys(months, now)
  const index = new Map(keys.map((k, i) => [k, i]))
  const dataC = keys.map(() => 0)
  let count = 0
  let expenseCount = 0
  for (const t of inLastMonths(list, months, now)) {
    if ((t?.categoryId ?? null) !== categoryId) continue
    const i = index.get(localDayKey(t.date).slice(0, 7))
    if (i === undefined) continue
    dataC[i] += signedCents(t)
    count++
    if (!isRefund(t)) expenseCount++
  }
  const totalC = dataC.reduce((s, c) => s + c, 0)
  const tracked = monthsTracked(keys, history)
  return {
    months: keys,
    data: dataC.map(fromCents),
    total: fromCents(totalC),
    count,
    perMonth: tracked > 0 ? fromCents(Math.round(totalC / tracked)) : 0,
    perEntry: expenseCount > 0 ? fromCents(Math.round(totalC / expenseCount)) : 0,
    lastMonth: keys.length >= 2 ? { month: keys[keys.length - 2], total: fromCents(dataC[keys.length - 2]) } : null,
    previousMonth: keys.length >= 3 ? { month: keys[keys.length - 3], total: fromCents(dataC[keys.length - 3]) } : null,
  }
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Net spending by day of the week, Monday first: [{ day: 'Mon', total, count }]. The weekday is the one of the LOCAL day key. */
export function weekdayTotals(list) {
  const totalsC = WEEKDAYS.map(() => 0)
  const counts = WEEKDAYS.map(() => 0)
  for (const t of list || []) {
    const key = localDayKey(t?.date)
    if (key === null) continue
    const { y, m, d } = parseDayKey(key)
    const dt = new Date(0)
    dt.setUTCFullYear(y, m - 1, d)
    const i = (dt.getUTCDay() + 6) % 7 // 0 = Monday
    totalsC[i] += signedCents(t)
    counts[i]++
  }
  return WEEKDAYS.map((day, i) => ({ day, total: fromCents(totalsC[i]), count: counts[i] }))
}

/**
 * Each category of `current` with the same category's net in `previous` (for example this cycle and the last one), largest first:
 * [{ categoryId, net, count, share, previousNet, change }]. `change` is the percent change, or null when the previous net was
 * zero or less (a percentage of nothing means nothing).
 */
export function categoryChanges(current, previous) {
  const before = new Map(categoryBreakdown(previous).map((r) => [r.categoryId, r.net]))
  return categoryBreakdown(current).map((r) => {
    const previousNet = before.get(r.categoryId) ?? 0
    return { categoryId: r.categoryId, net: r.net, count: r.count, share: r.share, previousNet, change: previousNet > 0 ? ((r.net - previousNet) / previousNet) * 100 : null }
  })
}

/**
 * What the active recurring templates cost: { monthly, yearly, fixedCount, variableCount }. Templates repeat monthly (a due day);
 * a 'variable' template has no amount until it is confirmed, so it is counted but adds nothing. A paused template (active false)
 * or one whose end date has passed is left out.
 */
export function recurringCost(templates, { now = new Date() } = {}) {
  const today = todayKey(now)
  let monthlyC = 0
  let fixedCount = 0
  let variableCount = 0
  for (const t of templates || []) {
    if (!t || t.active === false) continue
    const end = !t.endDate ? null : isDayKey(t.endDate) ? t.endDate : localDayKey(t.endDate) // a date input gives a day key; never read it through UTC
    if (end !== null && end < today) continue
    if (t.amountMode === 'variable') variableCount++
    else {
      monthlyC += toCents(t)
      fixedCount++
    }
  }
  return { monthly: fromCents(monthlyC), yearly: fromCents(monthlyC * 12), fixedCount, variableCount }
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'YYYY-MM' as 'Dec', or 'Dec 2026' with { year: true }. Pure string work: no Date, so no time zone. */
export function monthLabel(key, { year = false } = {}) {
  const [y, m] = String(key).split('-')
  const name = MONTH_NAMES[Number(m) - 1] ?? String(key)
  return year ? `${name} ${y}` : name
}

/**
 * A budget figure to suggest from a usual amount: rounded UP to a round number people would choose (to 100 below 1,000, to 500
 * below 10,000, to 1,000 above), so following the suggestion leaves a little room. 0 or less gives 0.
 */
export function niceBudget(amount) {
  const n = Number(amount)
  if (!Number.isFinite(n) || n <= 0) return 0
  const step = n < 1000 ? 100 : n < 10000 ? 500 : 1000
  return Math.ceil(n / step) * step
}
