// ---------------------------------------------------------------------------------------------------------------------
// The insight engine behind the Insights page. Pure: no Vue, no storage, no network. Everything runs on the device over the
// person's own records, and every result carries the numbers it was worked out from, so the page can say WHY.
//
// Methods (chosen to be robust with the small, lumpy data a personal ledger has; see docs/DECISIONS.md D67):
//  * typical values are MEDIANS, spread is the MEDIAN ABSOLUTE DEVIATION (MAD): a few big payments cannot drag them;
//  * outliers use the modified z-score of Iglewicz and Hoaglin, 0.6745 * (x - median) / MAD, flagged above 3.5;
//  * "fixed" spending is what recurring templates and bills created (source 'recurring' | 'bill'); everything else is
//    "everyday" spending, and an everyday payment far above the usual size is a "one-off" that is counted once, never
//    projected forward;
//  * the forecast = spent so far + recurring payments and bills still to come this cycle + an everyday daily rate x days left.
//    The rate blends this cycle's pace with the median pace of past cycles, trusting this cycle more as it goes on;
//  * cycles are the budget cycles (reset day) and days are LOCAL day keys, exactly as on every other page; money is integer cents.
// ---------------------------------------------------------------------------------------------------------------------
import { localDayKey, addDays, diffDays, currentCycle, adjacentCycle, isRefund, isDayKey, parseDayKey, weekStartOf } from './reporting.js'

const toCents = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}
const fromCents = (c) => Math.round(c) / 100
const list = (x) => (Array.isArray(x) ? x.filter((r) => r !== null && typeof r === 'object') : [])
const signedCents = (t) => (isRefund(t) ? -toCents(t.amount) : toCents(t.amount))
const isFixed = (t) => t?.source === 'recurring' || t?.source === 'bill'

// ---- statistics -------------------------------------------------------------------------------------------------------

/** The median of a list of numbers, or null for an empty list. */
export function median(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

/** The median absolute deviation around `center` (default: the median), or null for an empty list. */
export function mad(values, center = median(values)) {
  if (center === null) return null
  return median(values.map((x) => Math.abs(x - center)))
}

/** The modified z-score of x against `values` (Iglewicz & Hoaglin); null when there are fewer than 3 values or no spread. */
export function modifiedZ(x, values) {
  if (values.length < 3) return null
  const m = median(values)
  const d = mad(values, m)
  if (!d) return null
  return (0.6745 * (x - m)) / d
}

/**
 * The size above which an everyday payment counts as a one-off, in cents: the amount whose modified z-score is 3.5, and never
 * less than 3x the median payment. Infinity (nothing is a one-off) with fewer than `minCount` payments to judge from.
 */
export function oneOffThreshold(amountsC, { minCount = 10 } = {}) {
  const v = amountsC.filter((c) => c > 0)
  if (v.length < minCount) return Infinity
  const m = median(v)
  const d = mad(v, m)
  return Math.max(m + (3.5 * (d || 0)) / 0.6745, 3 * m)
}

// ---- shared preparation -----------------------------------------------------------------------------------------------

function prepare(expenses) {
  return list(expenses)
    .map((t) => ({ t, k: localDayKey(t.date), c: signedCents(t), fixed: isFixed(t), refund: isRefund(t) }))
    .filter((x) => x.k !== null)
}

const lengthOf = (c) => diffDays(c.startKey, c.endKey) + 1

/** The earliest day with a record, up to today, or null. */
function firstDay(items, today) {
  let lo = null
  for (const x of items) if (x.k <= today && (lo === null || x.k < lo)) lo = x.k
  return lo
}

/**
 * A past cycle can stand for a usual cycle only when the records cover it from (nearly) its first day: a cycle in which the person
 * started using Hisaab half way through would look cheap and make every "usual" figure too low. Three days of grace.
 */
const covers = (first, c) => first !== null && first <= addDays(c.startKey, 2)
const inCycle = (k, c) => k >= c.startKey && k <= c.endKey

function cyclesBack(now, resetDay, n) {
  const cur = currentCycle(now, resetDay)
  const out = [cur]
  let c = cur
  for (let i = 0; i < n; i++) {
    c = adjacentCycle(c, resetDay, -1)
    out.push(c)
  }
  return out
}

/** A name to show: trimmed, first letter in capitals ("lunch" -> "Lunch"). */
const tidy = (s) => {
  const t = String(s || '').replace(/^\s*recurring:\s*/i, '').trim()
  return t ? t.charAt(0).toLocaleUpperCase() + t.slice(1) : ''
}

/** The spelling of a note the person used most often in a group (the latest one on a tie). */
function commonSpelling(xs) {
  const counts = new Map()
  for (const x of [...xs].sort((a, b) => (a.k < b.k ? -1 : 1))) {
    const n = String(x.t.note || '').trim()
    counts.set(n, (counts.get(n) || 0) + 1)
  }
  let best = ''
  let most = 0
  for (const [n, c] of counts) if (c >= most) [best, most] = [n, c]
  return best
}

/** Notes compared the way a person would: case, punctuation, emoji and a leading "Recurring:" do not matter. */
export function normalizeNote(note) {
  return String(note ?? '')
    .toLowerCase()
    .replace(/^\s*recurring:\s*/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// ---- forecast ---------------------------------------------------------------------------------------------------------

/**
 * Where this cycle is heading.
 * inputs: { expenses, recurring, bills, resetDay, overallBudget, now, history (past cycles used, default 3) }
 * Returns figures in money units plus a day-by-day series for a chart: actual (cumulative, up to today), projected (today to the
 * end), typical (the median cumulative of past cycles at the same day of the cycle).
 */
export function forecastCycle({ expenses, recurring = [], bills = [], resetDay, overallBudget = 0, now = new Date(), history = 3 }) {
  const today = localDayKey(now)
  if (today === null) throw new TypeError('Invalid "now" date')
  const [cur, ...past] = cyclesBack(now, resetDay, 6)
  const total = lengthOf(cur)
  const elapsed = diffDays(cur.startKey, today) + 1
  const left = total - elapsed
  const items = prepare(expenses)
  const first = firstDay(items, today)

  // what counts as a one-off: judged from the everyday payments of the last 6 cycles and this one
  const windowStart = past[past.length - 1].startKey
  const threshold = oneOffThreshold(items.filter((x) => !x.fixed && !x.refund && x.k >= windowStart && x.k <= today).map((x) => x.c))
  const kindOf = (x) => (x.fixed ? 'fixed' : Math.abs(x.c) > threshold ? 'oneOff' : 'everyday')

  // this cycle so far
  const so = { fixed: 0, oneOff: 0, everyday: 0 }
  const dailyC = new Array(total).fill(0)
  for (const x of items) {
    if (!inCycle(x.k, cur) || x.k > today) continue
    so[kindOf(x)] += x.c
    dailyC[diffDays(cur.startKey, x.k)] += x.c
  }
  const spentC = so.fixed + so.oneOff + so.everyday

  // past cycles that have any record
  const pastCycles = past
    .map((c) => {
      const len = lengthOf(c)
      const days = new Array(len).fill(0)
      let everydayC = 0
      let totalC = 0
      let n = 0
      for (const x of items) {
        if (!inCycle(x.k, c)) continue
        n++
        totalC += x.c
        days[diffDays(c.startKey, x.k)] += x.c
        if (kindOf(x) === 'everyday') everydayC += x.c
      }
      let run = 0
      const cumulative = days.map((d) => (run += d))
      return { cycle: c, len, n, everydayC, totalC, cumulative }
    })
    .filter((p) => p.n > 0 && covers(first, p.cycle))
  const recent = pastCycles.slice(0, history)

  const currentRateC = so.everyday / elapsed
  const historicalRateC = recent.length ? median(recent.map((p) => p.everydayC / p.len)) : null
  const weightCurrent = historicalRateC === null ? 1 : elapsed / total
  const rateC = Math.max(0, historicalRateC === null ? currentRateC : weightCurrent * currentRateC + (1 - weightCurrent) * historicalRateC)

  // fixed payments still to come: active recurring templates not confirmed (or skipped) this cycle, and bills not paid yet that fall due by the end of it
  const toCome = []
  for (const tpl of list(recurring)) {
    if (tpl.active === false || tpl.amountMode === 'variable' || !(toCents(tpl.amount) > 0)) continue
    const end = !tpl.endDate ? null : isDayKey(tpl.endDate) ? tpl.endDate : localDayKey(tpl.endDate) // a date input gives a day key: never read it through UTC
    if (end !== null && end < today) continue
    // paid this cycle: an expense links to the template, or a recurring expense carries its name (an older record without the link)
    const tplKey = normalizeNote(tpl.name)
    const confirmedHere = items.some((x) => inCycle(x.k, cur) && (x.t.recurringId === tpl.id || (x.t.source === 'recurring' && tplKey && normalizeNote(x.t.note) === tplKey)))
    // the stamp is the cycle's first day as the app wrote it (UTC), so it can read as the day before in a zone ahead of UTC
    const stamped = typeof tpl.lastConfirmedCycle === 'string' && tpl.lastConfirmedCycle >= addDays(cur.startKey, -1) && tpl.lastConfirmedCycle <= cur.endKey
    if (!confirmedHere && !stamped) toCome.push({ kind: 'recurring', name: tpl.name, amount: fromCents(toCents(tpl.amount)), c: toCents(tpl.amount) })
  }
  for (const b of list(bills)) {
    if (b.status !== 'unpaid' && b.status !== 'awaiting') continue
    const due = localDayKey(b.dueDate)
    if (due === null || due > cur.endKey) continue
    const c = toCents(b.amount) + toCents(b.arrears)
    if (c > 0) toCome.push({ kind: 'bill', name: b.internalBillId || 'Bill', amount: fromCents(c), c })
  }
  const toComeC = toCome.reduce((s, x) => s + x.c, 0)
  const remainingC = toComeC + rateC * left
  const projectedC = spentC + remainingC

  const typicalC = pastCycles.length >= 2 ? median(pastCycles.slice(0, 6).map((p) => p.totalC)) : null
  const budgetC = toCents(overallBudget)
  const safePerDayC = budgetC > 0 && left > 0 ? Math.max(0, (budgetC - spentC - toComeC) / left) : null

  // the chart: cumulative actual to today, a straight projection to the end, and the typical path of past cycles
  const days = []
  const actual = []
  const projected = []
  const typical = []
  let run = 0
  for (let i = 0; i < total; i++) {
    const k = addDays(cur.startKey, i)
    days.push(k)
    run += dailyC[i]
    actual.push(i < elapsed ? fromCents(run) : null)
    projected.push(i < elapsed - 1 ? null : fromCents(left > 0 ? spentC + (remainingC * (i - (elapsed - 1))) / left : projectedC))
    typical.push(recent.length >= 2 ? fromCents(median(recent.map((p) => p.cumulative[Math.min(i, p.len - 1)]))) : null)
  }

  return {
    cycle: cur,
    days: { total, elapsed, left },
    spent: fromCents(spentC),
    fixedSoFar: fromCents(so.fixed),
    oneOffSoFar: fromCents(so.oneOff),
    everydaySoFar: fromCents(so.everyday),
    toCome: toCome.map(({ kind, name, amount }) => ({ kind, name, amount })),
    toComeTotal: fromCents(toComeC),
    dailyRate: fromCents(rateC),
    currentRate: fromCents(currentRateC),
    historicalRate: historicalRateC === null ? null : fromCents(historicalRateC),
    weightCurrent,
    historyCycles: recent.length,
    oneOffAbove: Number.isFinite(threshold) ? fromCents(threshold) : null,
    projected: fromCents(projectedC),
    typical: typicalC === null ? null : fromCents(typicalC),
    budget: budgetC > 0 ? fromCents(budgetC) : null,
    projectedVsBudget: budgetC > 0 ? fromCents(projectedC - budgetC) : null,
    safePerDay: safePerDayC === null ? null : fromCents(safePerDayC),
    series: { days, actual, projected, typical },
  }
}

// ---- categories against their usual ----------------------------------------------------------------------------------

/**
 * Each category this cycle SO FAR against what the same category usually is by the same day of a cycle (like for like: day 12 is
 * compared with the first 12 days of past cycles). Needs at least 3 past cycles with records ({ ready: false } otherwise).
 * rows: [{ categoryId, current, typical, typicalFull, z, status: 'high' | 'low' | 'usual' | 'new' }], largest first.
 */
export function categoryPace({ expenses, resetDay, now = new Date(), history = 6 }) {
  const today = localDayKey(now)
  const [cur, ...past] = cyclesBack(now, resetDay, history)
  const elapsed = diffDays(cur.startKey, today) + 1
  const items = prepare(expenses)
  const first = firstDay(items, today)
  const sumBy = (from, to) => {
    const m = new Map()
    let total = 0
    let n = 0
    for (const x of items) {
      if (x.k < from || x.k > to) continue
      m.set(x.t.categoryId ?? null, (m.get(x.t.categoryId ?? null) || 0) + x.c)
      total += x.c
      n++
    }
    return { m, total, n }
  }
  const now1 = sumBy(cur.startKey, today)
  const hist = past
    .map((c) => {
      const toDateEnd = addDays(c.startKey, Math.min(elapsed, lengthOf(c)) - 1)
      return { c, toDate: sumBy(c.startKey, toDateEnd), full: sumBy(c.startKey, c.endKey) }
    })
    .filter((h) => h.full.n > 0 && covers(first, h.c))
  if (hist.length < 3) return { ready: false, cycles: hist.length, elapsed, rows: [] }

  const overallTypicalC = median(hist.map((h) => h.toDate.total)) || 0
  const ids = new Set([...now1.m.keys(), ...hist.flatMap((h) => [...h.toDate.m.keys()])])
  const rows = []
  for (const id of ids) {
    const curC = now1.m.get(id) || 0
    const values = hist.map((h) => h.toDate.m.get(id) || 0)
    const typ = median(values)
    const spread = mad(values, typ)
    const scale = Math.max(1.4826 * spread, 0.25 * typ, 0.03 * overallTypicalC, 100)
    const z = (curC - typ) / scale
    if (curC <= 0 && typ <= 0) continue
    // never spent on by this day before: "new", not "high" (anything is high against nothing)
    const status = typ <= 0 ? 'new' : curC > typ && z >= 2 && curC >= 1.3 * typ ? 'high' : z <= -2 && curC <= 0.7 * typ ? 'low' : 'usual'
    rows.push({ categoryId: id, current: fromCents(curC), typical: fromCents(typ), typicalFull: fromCents(median(hist.map((h) => h.full.m.get(id) || 0))), z, status })
  }
  rows.sort((a, b) => b.current - a.current || b.typical - a.typical)
  return { ready: true, cycles: hist.length, elapsed, rows }
}

// ---- unusual single expenses ------------------------------------------------------------------------------------------

/**
 * Everyday expenses of the last `days` days that are far bigger than that category's usual payment (modified z-score above 3.5 AND
 * at least 2.5x the median), judged against at least `minHistory` payments in the category. Newest first.
 */
export function unusualExpenses({ expenses, now = new Date(), days = 45, minHistory = 8 }) {
  const today = localDayKey(now)
  const from = addDays(today, -(days - 1))
  const items = prepare(expenses).filter((x) => !x.fixed && !x.refund && x.c > 0 && x.k <= today)
  const byCat = new Map()
  for (const x of items) {
    const id = x.t.categoryId ?? null
    if (!byCat.has(id)) byCat.set(id, [])
    byCat.get(id).push(x.c)
  }
  const out = []
  for (const x of items) {
    if (x.k < from) continue
    const values = byCat.get(x.t.categoryId ?? null)
    if (values.length < minHistory) continue
    const m = median(values)
    const z = modifiedZ(x.c, values)
    const far = z === null ? x.c >= 3 * m : z > 3.5
    if (far && x.c >= 2.5 * m) out.push({ id: x.t.id, day: x.k, amount: fromCents(x.c), categoryId: x.t.categoryId ?? null, note: x.t.note || '', typical: fromCents(m), times: x.c / m })
  }
  return out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.amount - a.amount))
}

// ---- recurring payments and subscriptions -----------------------------------------------------------------------------

const CADENCES = [
  { id: 'weekly', min: 5, max: 9, perMonth: 52 / 12 },
  { id: 'monthly', min: 25, max: 35, perMonth: 1 },
]

/**
 * Payments that repeat: the same note (compared loosely, see normalizeNote) at regular gaps (weekly or monthly) with a similar
 * amount. Rules: at least 3 payments on different days; at least 70% of the gaps inside the cadence window; at least 70% of the
 * amounts within 20% of the median amount. A group already linked to a recurring template (or with a template of the same name)
 * is `tracked`; the others are suggestions. `active` = the last payment is not overdue by more than half a cadence. `kind` is
 * 'subscription' for a monthly payment with a set price, 'regular' otherwise.
 */
export function detectRecurring({ expenses, recurring = [], now = new Date() }) {
  const today = localDayKey(now)
  const templateNames = new Set(list(recurring).map((t) => normalizeNote(t.name)).filter(Boolean))
  const templateIds = new Set(list(recurring).map((t) => t.id))
  const groups = new Map()
  for (const x of prepare(expenses)) {
    if (x.refund || x.c <= 0 || x.k > today || x.t.source === 'bill') continue
    const key = normalizeNote(x.t.note)
    if (key.length < 2) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(x)
  }
  const out = []
  for (const [key, xs] of groups) {
    // one payment per day (two on the same day are one purchase split, or two different things: either way not a cadence)
    const perDay = new Map()
    for (const x of xs) perDay.set(x.k, (perDay.get(x.k) || 0) + x.c)
    const daysSorted = [...perDay.keys()].sort()
    if (daysSorted.length < 3) continue
    const gaps = daysSorted.slice(1).map((d, i) => diffDays(daysSorted[i], d))
    const g = median(gaps)
    const cadence = CADENCES.find((c) => g >= c.min && g <= c.max)
    if (!cadence) continue
    const regular = gaps.filter((x) => x >= cadence.min - 2 && x <= cadence.max + 5).length / gaps.length
    if (regular < 0.7) continue
    const amounts = daysSorted.map((d) => perDay.get(d))
    const m = median(amounts)
    const steady = amounts.filter((a) => Math.abs(a - m) <= 0.2 * m).length / amounts.length
    if (steady < 0.7) continue
    // a subscription has a set price (at least 80% of payments within 5% of the usual); a haircut every month is regular, not a subscription
    const fixedPrice = amounts.filter((a) => Math.abs(a - m) <= 0.05 * m).length / amounts.length >= 0.8
    const last = daysSorted[daysSorted.length - 1]
    const latestC = perDay.get(last)
    const earlier = median(amounts.slice(0, -1))
    const change = earlier > 0 ? ((latestC - earlier) / earlier) * 100 : 0
    const sample = xs.find((x) => x.k === last)
    const tracked = xs.some((x) => x.t.recurringId && templateIds.has(x.t.recurringId)) || templateNames.has(key)
    out.push({
      key,
      name: tidy(sample.t.note) || tidy(key),
      categoryId: sample.t.categoryId ?? null,
      cadence: cadence.id,
      kind: cadence.id === 'monthly' && fixedPrice ? 'subscription' : 'regular',
      count: daysSorted.length,
      typical: fromCents(m),
      latest: fromCents(latestC),
      priceChange: Math.abs(change) >= 5 ? change : null,
      monthly: fromCents(m * cadence.perMonth),
      yearly: fromCents(m * cadence.perMonth * 12),
      lastDay: last,
      nextDay: addDays(last, Math.round(g)),
      active: diffDays(last, today) <= g * 1.5,
      tracked,
    })
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || b.monthly - a.monthly)
}

// ---- habits: small purchases that add up -------------------------------------------------------------------------------

/**
 * Everyday purchases made often in the last `days` days: grouped by note (or by category when there is no note), at least
 * `minCount` times, with a typical size no more than twice the person's typical purchase (the "latte factor": frequent and
 * small, so easy to overlook). Recurring payments are left out. Largest total first.
 * [{ key, name, categoryId, count, total, average, perWeek, yearly }]
 */
export function habits({ expenses, now = new Date(), days = 90, minCount = 6, exclude = [] }) {
  const today = localDayKey(now)
  const from = addDays(today, -(days - 1))
  const all = prepare(expenses).filter((x) => !x.fixed && !x.refund && x.c > 0 && x.k <= today)
  const inWindow = all.filter((x) => x.k >= from)
  if (!inWindow.length) return []
  const first = all.reduce((lo, x) => (x.k < lo ? x.k : lo), today)
  const span = Math.max(14, Math.min(days, diffDays(first > from ? first : from, today) + 1))
  const typicalC = median(inWindow.map((x) => x.c))
  const skip = new Set(exclude)
  const groups = new Map()
  for (const x of inWindow) {
    const note = normalizeNote(x.t.note)
    const key = note ? `note:${note}` : `cat:${x.t.categoryId ?? ''}`
    if (skip.has(note)) continue
    if (!groups.has(key)) groups.set(key, { key, hasNote: !!note, categoryId: x.t.categoryId ?? null, xs: [] })
    groups.get(key).xs.push(x)
  }
  const out = []
  for (const g of groups.values()) {
    if (g.xs.length < minCount) continue
    const m = median(g.xs.map((x) => x.c))
    if (m > 2 * typicalC) continue
    const totalC = g.xs.reduce((s, x) => s + x.c, 0)
    out.push({ key: g.key, name: g.hasNote ? tidy(commonSpelling(g.xs)) : '', categoryId: g.categoryId, count: g.xs.length, days: span, total: fromCents(totalC), average: fromCents(totalC / g.xs.length), perWeek: (g.xs.length * 7) / span, yearly: fromCents((totalC * 365) / span) })
  }
  return out.sort((a, b) => b.total - a.total).slice(0, 6)
}

// ---- no-spend days and the calendar ------------------------------------------------------------------------------------

/**
 * Days with no everyday spending (recurring payments and bills do not break a no-spend day, as in the usual no-spend challenge
 * rules). Counted from the first day the person has any record. Also a calendar of the last `weeks` weeks (Monday first) with
 * each day's everyday spending, for a heat map. null when there are no records at all.
 */
export function noSpendDays({ expenses, resetDay, now = new Date(), weeks = 13 }) {
  const today = localDayKey(now)
  const items = prepare(expenses).filter((x) => x.k <= today)
  if (!items.length) return null
  const first = items.reduce((lo, x) => (x.k < lo ? x.k : lo), today)
  const spent = new Map()
  for (const x of items) if (!x.fixed) spent.set(x.k, (spent.get(x.k) || 0) + x.c)
  const isSpendDay = (k) => (spent.get(k) || 0) > 0
  const count = (from, to) => {
    let free = 0
    let n = 0
    for (let k = from < first ? first : from; k <= to; k = addDays(k, 1)) {
      n++
      if (!isSpendDay(k)) free++
    }
    return { noSpend: free, days: n }
  }
  const cur = currentCycle(now, resetDay)
  const prev = adjacentCycle(cur, resetDay, -1)
  let streak = 0
  for (let k = today; k >= first && !isSpendDay(k); k = addDays(k, -1)) streak++
  let best = 0
  let run = 0
  const from90 = addDays(today, -89)
  for (let k = from90 < first ? first : from90; k <= today; k = addDays(k, 1)) {
    run = isSpendDay(k) ? 0 : run + 1
    best = Math.max(best, run)
  }
  const start = addDays(weekStartOf(today), -7 * (weeks - 1))
  const calendar = []
  for (let k = start; k <= today; k = addDays(k, 1)) calendar.push({ day: k, total: fromCents(spent.get(k) || 0), tracked: k >= first })
  return { current: count(cur.startKey, today), previous: prev.endKey < first ? null : count(prev.startKey, prev.endKey), streak, best, calendar }
}

// ---- patterns ----------------------------------------------------------------------------------------------------------

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const weekdayIndex = (k) => {
  const { y, m, d } = parseDayKey(k)
  const dt = new Date(0)
  dt.setUTCFullYear(y, m - 1, d)
  return (dt.getUTCDay() + 6) % 7
}

/**
 * Patterns in the last `days` days of everyday spending: the weekend's share (Saturday and Sunday, 2 of 7 days = 29% if spending
 * were even), the weekday with the highest average, and how clear the records are (share of spending in the default "Other"
 * category or a deleted one, and share of entries with no note).
 */
export function patterns({ expenses, categories = [], now = new Date(), days = 90 }) {
  const today = localDayKey(now)
  const from = addDays(today, -(days - 1))
  const items = prepare(expenses).filter((x) => !x.fixed && x.k >= from && x.k <= today)
  const totalC = items.reduce((s, x) => s + x.c, 0)
  if (!items.length || totalC <= 0) return null
  const byDay = WEEKDAYS.map(() => 0)
  for (const x of items) byDay[weekdayIndex(x.k)] += x.c
  // average per occurrence of each weekday in the window (a window can hold 12 Mondays and 13 Sundays)
  const occurrences = WEEKDAYS.map(() => 0)
  const first = items.reduce((lo, x) => (x.k < lo ? x.k : lo), today)
  for (let k = first > from ? first : from; k <= today; k = addDays(k, 1)) occurrences[weekdayIndex(k)]++
  const averages = byDay.map((c, i) => (occurrences[i] ? c / occurrences[i] : 0))
  const top = averages.indexOf(Math.max(...averages))
  const known = new Map(list(categories).map((c) => [c.id, c]))
  const vagueC = items.filter((x) => !known.has(x.t.categoryId) || known.get(x.t.categoryId).isDefault).reduce((s, x) => s + Math.max(x.c, 0), 0)
  const noNote = items.filter((x) => !String(x.t.note || '').trim()).length
  return {
    weekendShare: ((byDay[5] + byDay[6]) / totalC) * 100,
    busiestDay: WEEKDAYS[top],
    busiestAverage: fromCents(averages[top]),
    overallAverage: fromCents(totalC / Math.max(1, occurrences.reduce((s, n) => s + n, 0))),
    vagueShare: (vagueC / totalC) * 100,
    noNoteShare: (noNote / items.length) * 100,
    entries: items.length,
  }
}

// ---- spending health score ---------------------------------------------------------------------------------------------

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

/**
 * A 0-100 score made only of parts there is data for (at least two parts, or null). Each part is 0-100 with the reason:
 *  income    spending against income over the last 3 complete cycles with income (bands after the FinHealth Score's
 *            "spend less than income": much less 100, a little less 75, about equal 50, more 25);
 *  budget    the share of the last 3 complete cycles that stayed within the overall budget;
 *  steady    how even everyday spending is from cycle to cycle (coefficient of variation, 15% or less = 100, 60% or more = 20);
 *  bills     the share of bills of the last 6 months paid by their due date (an unpaid overdue bill counts as late);
 *  records   the share of the last 90 days' everyday spending that has a real category (not "Other").
 */
export function healthScore({ expenses, income = [], bills = [], categories = [], resetDay, overallBudget = 0, now = new Date() }) {
  const today = localDayKey(now)
  const items = prepare(expenses)
  const [, ...past] = cyclesBack(now, resetDay, 6)
  const parts = []
  const first = firstDay(items, today)
  const totals = past.filter((c) => covers(first, c)).map((c) => ({ c, spentC: items.filter((x) => inCycle(x.k, c)).reduce((s, x) => s + x.c, 0), n: items.filter((x) => inCycle(x.k, c)).length }))

  const incomeC = (c) => list(income).reduce((s, r) => { const k = localDayKey(r.date); return k !== null && inCycle(k, c) ? s + toCents(r.amount) : s }, 0)
  const withIncome = totals.map((t) => ({ ...t, incomeC: incomeC(t.c) })).filter((t) => t.incomeC > 0).slice(0, 3)
  if (withIncome.length) {
    const ratio = withIncome.reduce((s, t) => s + t.spentC, 0) / withIncome.reduce((s, t) => s + t.incomeC, 0)
    const score = ratio <= 0.8 ? 100 : ratio <= 0.95 ? 75 : ratio <= 1.05 ? 50 : 25
    parts.push({ id: 'income', label: 'Spending vs income', score, detail: `You spent ${Math.round(ratio * 100)}% of your income over the last ${withIncome.length} ${withIncome.length === 1 ? 'cycle' : 'cycles'}.` })
  }

  const budgetC = toCents(overallBudget)
  const recentWithData = totals.filter((t) => t.n > 0).slice(0, 3)
  if (budgetC > 0 && recentWithData.length) {
    const within = recentWithData.filter((t) => t.spentC <= budgetC).length
    parts.push({ id: 'budget', label: 'Staying within budget', score: Math.round((within / recentWithData.length) * 100), detail: `${within} of your last ${recentWithData.length} ${recentWithData.length === 1 ? 'cycle' : 'cycles'} stayed within budget.` })
  }

  const threshold = oneOffThreshold(items.filter((x) => !x.fixed && !x.refund).map((x) => x.c))
  const everyday = totals.filter((t) => t.n > 0).map((t) => items.filter((x) => inCycle(x.k, t.c) && !x.fixed && Math.abs(x.c) <= threshold).reduce((s, x) => s + x.c, 0))
  if (everyday.length >= 3) {
    const mean = everyday.reduce((s, x) => s + x, 0) / everyday.length
    const sd = Math.sqrt(everyday.reduce((s, x) => s + (x - mean) ** 2, 0) / everyday.length)
    const cv = mean > 0 ? sd / mean : 1
    const score = Math.round(clamp(100 - ((cv - 0.15) / 0.45) * 80, 20, 100))
    parts.push({ id: 'steady', label: 'Steady everyday spending', score, detail: `Your everyday spending changes by about ${Math.round(cv * 100)}% from one cycle to the next.` })
  }

  const sixMonthsAgo = addDays(today, -182)
  let onTime = 0
  let judged = 0
  for (const b of list(bills)) {
    const due = localDayKey(b.dueDate)
    if (due === null || due < sixMonthsAgo || due > today || b.status === 'cancelled') continue
    if (b.status === 'paid' && b.paidDate) {
      judged++
      if (localDayKey(b.paidDate) <= due) onTime++
    } else if (b.status === 'unpaid') judged++ // overdue and still unpaid: late
  }
  if (judged) parts.push({ id: 'bills', label: 'Bills paid on time', score: Math.round((onTime / judged) * 100), detail: judged === 1 ? `The 1 bill due in the last 6 months was ${onTime ? '' : 'not '}paid by its due date.` : `${onTime} of ${judged} bills due in the last 6 months were paid by their due date.` })

  const p = patterns({ expenses, categories, now })
  if (p && p.entries >= 10) parts.push({ id: 'records', label: 'Clear records', score: Math.round(clamp(100 - p.vagueShare * 2, 0, 100)), detail: `${Math.round(p.vagueShare)}% of your everyday spending is filed as "Other" or under a deleted category.` })

  if (parts.length < 2) return null
  const score = Math.round(parts.reduce((s, x) => s + x.score, 0) / parts.length)
  return { score, label: score >= 80 ? 'Strong' : score >= 60 ? 'Good' : score >= 40 ? 'Fair' : 'Needs work', parts }
}

// ---- recommendations ---------------------------------------------------------------------------------------------------

/**
 * Turns the findings into a short, ranked list of things to do. Each: { id, title, detail, impact (money a year, or null), urgent,
 * action: { label, to } }. Urgent ones first (this cycle is heading over budget, a category is far above its usual), then by the
 * money at stake. `names` maps category ids to names; `format` turns money into text.
 */
export function recommendations(report, { names = {}, format = (n) => String(n) } = {}) {
  const out = []
  const about = (n) => format(Math.round(n)) // estimates are shown in whole units: a projection to the paisa would claim a precision it does not have
  const name = (id) => names[id] || 'Uncategorised'
  const f = report.forecast
  if (f && f.budget !== null && f.days.left > 0 && f.projectedVsBudget > 0) {
    out.push({
      id: 'forecast-over',
      urgent: true,
      title: `On course to go ${about(f.projectedVsBudget)} over budget`,
      detail: `At your current pace this cycle ends near ${about(f.projected)} against a budget of ${format(f.budget)}. Keeping everyday spending under ${about(f.safePerDay)} a day for the ${f.days.left} days left brings it back.`,
      impact: null,
      action: { label: 'See your budget', to: '/budget' },
    })
  } else if (f && f.budget === null && f.typical !== null) {
    out.push({ id: 'set-budget', urgent: false, title: 'Set a budget for each cycle', detail: `A typical cycle costs you about ${about(f.typical)}. A budget near that figure lets Hisaab warn you early when a cycle runs ahead.`, impact: null, action: { label: 'Set a budget', to: '/budget' } })
  }
  for (const r of (report.categories?.rows || []).filter((r) => r.status === 'high').slice(0, 2)) {
    out.push({
      id: `category-${r.categoryId}`,
      urgent: true,
      title: `${name(r.categoryId)} is running high`,
      detail: `${format(r.current)} so far this cycle; by this day you usually spend about ${format(r.typical)}.${Math.abs(r.typicalFull - r.typical) > 0.05 * Math.max(r.typical, 1) ? ` A whole cycle is usually about ${format(r.typicalFull)}.` : ''}`,
      impact: null,
      action: { label: `See ${name(r.categoryId)}`, to: r.categoryId === null ? '/expenses' : `/expenses?category=${encodeURIComponent(r.categoryId)}` },
    })
  }
  const monthlyActive = (report.recurring || []).filter((s) => s.active && s.cadence === 'monthly')
  // fixed monthly payments: set-price subscriptions, and anything already set up as a recurring payment
  const subs = monthlyActive.filter((s) => s.kind === 'subscription' || s.tracked)
  const untracked = monthlyActive.filter((s) => !s.tracked)
  if (subs.length >= 2) {
    const monthly = subs.reduce((s, x) => s + x.monthly, 0)
    out.push({ id: 'subscriptions', urgent: false, title: `Review ${subs.length} fixed monthly payments`, detail: `Together they cost about ${about(monthly)} a month (${about(monthly * 12)} a year). Cancelling one you no longer use is the easiest saving there is.`, impact: Math.max(...subs.map((s) => s.yearly)), action: { label: 'See them below', to: '#recurring' } })
  }
  for (const s of untracked.slice(0, 1)) {
    out.push({ id: `track-${s.key}`, urgent: false, title: `Add "${s.name}" as a recurring payment`, detail: `It came ${s.count} times, about every ${s.cadence === 'weekly' ? 'week' : 'month'}, at around ${format(s.typical)}. As a recurring payment it is counted in your forecast and confirmed with one tap.`, impact: null, action: { label: 'Add recurring payment', to: '/recurring' } })
  }
  for (const s of subs.filter((s) => s.priceChange !== null && s.priceChange > 0).slice(0, 1)) {
    out.push({ id: `price-${s.key}`, urgent: false, title: `"${s.name}" went up ${Math.round(s.priceChange)}%`, detail: `The last payment was ${format(s.latest)}; before that it was usually ${format(s.typical)}. Worth checking the plan.`, impact: (s.latest - s.typical) * 12, action: { label: 'See them below', to: '#recurring' } })
  }
  const h = (report.habits || [])[0]
  if (h && h.yearly > 0) {
    const label = h.name || name(h.categoryId)
    const span = h.days >= 84 ? '3 months' : `${Math.round(h.days / 7)} weeks`
    out.push({ id: `habit-${h.key}`, urgent: false, title: `${label} adds up to about ${about(h.yearly)} a year`, detail: `${h.count} times in the last ${span} (about ${h.perWeek.toFixed(1)} a week, ${about(h.average)} each). Cutting it by a quarter would save about ${about(h.yearly / 4)} a year.`, impact: h.yearly / 4, action: { label: 'See your habits', to: '#habits' } })
  }
  const p = report.patterns
  if (p && p.vagueShare >= 10) {
    out.push({ id: 'records', urgent: false, title: 'Give your "Other" spending a category', detail: `${Math.round(p.vagueShare)}% of your everyday spending has no real category, so these insights cannot see where it goes.`, impact: null, action: { label: 'Open expenses', to: '/expenses' } })
  }
  if (p && p.weekendShare >= 45) {
    out.push({ id: 'weekend', urgent: false, title: 'Weekends take a big share', detail: `${Math.round(p.weekendShare)}% of your everyday spending happens on Saturday and Sunday (about 29% would be an even spread). Planning weekend outings ahead is where to look first.`, impact: null, action: { label: 'See which days', to: '#patterns' } })
  }
  const n = report.noSpend
  if (n && n.previous && n.previous.days >= 14) {
    // a goal this cycle only while it can still be reached (the no-spend days so far + the days left); otherwise next cycle's
    const target = n.previous.noSpend + 2
    const soFar = n.current?.noSpend ?? 0
    const reachable = soFar + (f?.days?.left ?? 0) >= target
    out.push({
      id: 'no-spend',
      urgent: false,
      title: `Aim for ${target} no-spend days ${reachable ? 'this' : 'next'} cycle`,
      detail: `Last cycle you had ${n.previous.noSpend} days with no everyday spending${reachable ? '' : `, and this one has ${soFar} so far`}. Bills and recurring payments do not count against a no-spend day.`,
      impact: null,
      action: { label: 'See your calendar', to: '#calendar' },
    })
  }
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (b.impact ?? -1) - (a.impact ?? -1)).slice(0, 6)
}

// ---- everything at once -----------------------------------------------------------------------------------------------

/**
 * The whole report for the Insights page.
 * inputs: { expenses, income, recurring, bills, categories, resetDay, overallBudget }
 * `enough` is false until there are records on at least 14 different days: before that most findings would be noise.
 */
export function analyze(inputs, { now = new Date(), format = (n) => String(n) } = {}) {
  const expenses = list(inputs.expenses)
  const resetDay = inputs.resetDay
  const today = localDayKey(now)
  const activeDays = new Set(prepare(expenses).filter((x) => x.k <= today).map((x) => x.k)).size
  const recurringFound = detectRecurring({ expenses, recurring: inputs.recurring, now })
  const report = {
    enough: activeDays >= 14,
    activeDays,
    forecast: forecastCycle({ expenses, recurring: inputs.recurring, bills: inputs.bills, resetDay, overallBudget: inputs.overallBudget, now }),
    categories: categoryPace({ expenses, resetDay, now }),
    unusual: unusualExpenses({ expenses, now }),
    recurring: recurringFound,
    habits: habits({ expenses, now, exclude: recurringFound.map((r) => r.key) }),
    noSpend: noSpendDays({ expenses, resetDay, now }),
    patterns: patterns({ expenses, categories: inputs.categories, now }),
    score: healthScore({ expenses, income: inputs.income, bills: inputs.bills, categories: inputs.categories, resetDay, overallBudget: inputs.overallBudget, now }),
  }
  const names = Object.fromEntries(list(inputs.categories).map((c) => [c.id, c.name]))
  report.recommendations = report.enough ? recommendations(report, { names, format }) : []
  return report
}
