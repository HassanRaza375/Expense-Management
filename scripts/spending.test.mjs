// The Spending page's figures (app/utils/spending.js). Date-dependent: also run under 4 time zones by npm run test:tz.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { monthKeys, inLastMonths, splitOneOffs, monthsTracked, monthlyByCategory, categoryMonthly, weekdayTotals, categoryChanges, recurringCost, REST_ID } from '../app/utils/spending.js'
import { summarize } from '../app/utils/reporting.js'

if (process.env.EXPECT_TZ_OFFSET !== undefined) {
  test('the time zone of this run really applied', () => {
    assert.equal(new Date(2026, 10, 15, 12).getTimezoneOffset(), Number(process.env.EXPECT_TZ_OFFSET))
  })
}

const NOW = new Date(2026, 11, 20, 12) // 20 Dec 2026, local noon
const noon = (y, m, d) => new Date(y, m - 1, d, 12).toISOString()
let seq = 0
const tx = (date, amount, categoryId, extra = {}) => ({ id: `t${++seq}`, date, amount, categoryId, note: '', createdAt: new Date(2026, 0, 1, 0, 0, seq).toISOString(), ...extra })

// A small ledger shaped like real use: many small Food entries, a few subscriptions, two large one-offs, one refund.
const LEDGER = [
  tx(noon(2026, 8, 7), 3000, 'subs'),
  tx(noon(2026, 8, 10), 14847, 'bills'),
  tx(noon(2026, 8, 12), 210, 'food'),
  tx(noon(2026, 9, 8), 3000, 'subs'),
  tx(noon(2026, 9, 8), 482, 'food'),
  tx(noon(2026, 9, 11), 8000, 'shopping'),
  tx(noon(2026, 10, 9), 3000, 'subs'),
  tx(noon(2026, 10, 13), 160, 'food'),
  tx(noon(2026, 11, 10), 3000, 'subs'),
  tx(noon(2026, 11, 11), 4600, 'food'),
  tx(noon(2026, 11, 12), 220, 'food'),
  tx(noon(2026, 12, 9), 3000, 'subs'),
  tx(noon(2026, 12, 11), 453, 'food'),
  tx(noon(2026, 12, 12), 900, 'subs'),
  tx(noon(2026, 12, 14), 100, 'food', { kind: 'refund' }),
  tx(noon(2026, 12, 15), 2000, 'fuel'),
  tx(noon(2026, 12, 15), 1500, 'gym'),
  tx(noon(2026, 12, 16), 535, 'food'),
  tx('not a date', 999, 'food'), // unreadable: never on a chart
  tx(noon(2026, 12, 28), 700, 'food'), // future-dated (after NOW): not spending yet
]

test('monthKeys: the last N calendar months ending with this one, oldest first, across a year end', () => {
  assert.deepEqual(monthKeys(3, NOW), ['2026-10', '2026-11', '2026-12'])
  assert.deepEqual(monthKeys(3, new Date(2027, 0, 5, 12)), ['2026-11', '2026-12', '2027-01'])
  assert.deepEqual(monthKeys(0, NOW), ['2026-12']) // at least one month
})

test('inLastMonths: from the first day of the window up to today; future and unreadable records are out', () => {
  const ids = inLastMonths(LEDGER, 3, NOW).map((t) => t.amount)
  assert.ok(!ids.includes(999))
  assert.ok(!ids.includes(700))
  assert.ok(!ids.includes(14847)) // August is outside a 3-month window
  assert.ok(ids.includes(160)) // 13 Oct is inside
})

test('a record at the very start of a local month lands in that month in every time zone', () => {
  const early = tx(new Date(2026, 11, 1, 0, 30).toISOString(), 50, 'food') // 00:30 local on 1 Dec
  const late = tx(new Date(2026, 10, 30, 23, 30).toISOString(), 70, 'food') // 23:30 local on 30 Nov
  const r = monthlyByCategory([early, late], { months: 2, now: NOW })
  assert.deepEqual(r.months, ['2026-11', '2026-12'])
  assert.deepEqual(r.totals, [70, 50])
})

test('splitOneOffs: above the threshold is a one-off (refunds too); no threshold leaves everything in', () => {
  const list = [tx(noon(2026, 12, 1), 5000, 'a'), tx(noon(2026, 12, 1), 5000.01, 'a'), tx(noon(2026, 12, 2), 6000, 'a', { kind: 'refund' }), tx(noon(2026, 12, 3), 10, 'a')]
  const r = splitOneOffs(list, 5000)
  assert.deepEqual(r.everyday.map((t) => t.amount), [5000, 10]) // exactly the threshold is not "above" it
  assert.deepEqual(r.oneOffs.map((t) => t.amount), [5000.01, 6000])
  assert.equal(r.oneOffTotal, -999.99) // net: 5000.01 spent - 6000 refunded
  for (const none of [0, '', null, undefined, 'abc', -5]) assert.equal(splitOneOffs(list, none).everyday.length, 4)
})

test('monthlyByCategory: every month\'s series add up to the month\'s net, which matches summarize()', () => {
  const r = monthlyByCategory(LEDGER, { months: 5, now: NOW, top: 2 })
  assert.deepEqual(r.months, ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
  r.months.forEach((month, i) => {
    const sum = r.series.reduce((s, x) => s + Math.round(x.data[i] * 100), 0) / 100
    assert.equal(sum, r.totals[i], month)
  })
  // the window's total equals the app's own summary of the same records
  const net = summarize(inLastMonths(LEDGER, 5, NOW)).net
  assert.equal(Math.round(r.totals.reduce((s, x) => s + x * 100, 0)) / 100, net)
  // largest first; the rest folded into one series
  assert.deepEqual(r.series.map((s) => s.categoryId), ['subs', 'bills', REST_ID]) // subs 15,900 then bills 14,847
  assert.equal(r.series[2].categories, 4) // shopping, food, fuel, gym
  // December: subs 3900, food 453 - 100 + 535 = 888, fuel 2000, gym 1500 (28 Dec is in the future)
  assert.equal(r.totals[4], 3900 + 888 + 2000 + 1500)
})

test('monthlyByCategory: an empty ledger gives zero months and no series', () => {
  const r = monthlyByCategory([], { months: 3, now: NOW })
  assert.deepEqual(r.totals, [0, 0, 0])
  assert.deepEqual(r.series, [])
})

test('categoryMonthly: per month, the average over the months tracked, per entry, and the last two complete months', () => {
  const food = categoryMonthly(LEDGER, 'food', { months: 12, now: NOW })
  assert.equal(food.months.length, 12)
  assert.equal(food.total, 210 + 482 + 160 + 4600 + 220 + 453 - 100 + 535)
  assert.equal(food.count, 8) // the refund is an entry; the unreadable and the future record are not
  // tracked since August (the ledger's first month): 5 months, not 12
  assert.equal(monthsTracked(food.months, LEDGER), 5)
  assert.equal(food.perMonth, Math.round((food.total * 100) / 5) / 100)
  assert.equal(food.perEntry, Math.round((food.total * 100) / 7) / 100) // 7 ordinary expenses
  assert.deepEqual(food.lastMonth, { month: '2026-11', total: 4820 })
  assert.deepEqual(food.previousMonth, { month: '2026-10', total: 160 })
  const none = categoryMonthly([], 'food', { months: 3, now: NOW })
  assert.equal(none.perMonth, 0)
  assert.equal(none.perEntry, 0)
})

test('categoryMonthly: a null category (no category) is its own bucket', () => {
  const list = [tx(noon(2026, 12, 2), 40, null), tx(noon(2026, 12, 2), 60, undefined), tx(noon(2026, 12, 2), 5, 'x')]
  assert.equal(categoryMonthly(list, null, { months: 1, now: NOW }).total, 100)
})

test('weekdayTotals: Monday first, by the local day', () => {
  // 14 Dec 2026 is a Monday, 20 Dec a Sunday
  const r = weekdayTotals([tx(noon(2026, 12, 14), 10, 'a'), tx(noon(2026, 12, 20), 5, 'a'), tx(noon(2026, 12, 20), 2, 'a', { kind: 'refund' }), tx('bad', 9, 'a')])
  assert.deepEqual(r.map((d) => d.day), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  assert.deepEqual(r[0], { day: 'Mon', total: 10, count: 1 })
  assert.deepEqual(r[6], { day: 'Sun', total: 3, count: 2 })
  assert.equal(r.reduce((s, d) => s + d.count, 0), 3)
})

test('categoryChanges: current vs previous per category; no percentage of nothing', () => {
  const cur = [tx(noon(2026, 12, 1), 300, 'food'), tx(noon(2026, 12, 1), 100, 'new')]
  const prev = [tx(noon(2026, 11, 1), 200, 'food'), tx(noon(2026, 11, 1), 50, 'gone')]
  const r = categoryChanges(cur, prev)
  assert.deepEqual(r.map((x) => x.categoryId), ['food', 'new'])
  assert.equal(r[0].previousNet, 200)
  assert.equal(r[0].change, 50)
  assert.equal(r[1].change, null)
  assert.equal(r[0].share, 75)
})

test('recurringCost: active fixed templates per month and per year; variable counted, paused and ended left out', () => {
  const r = recurringCost(
    [
      { amountMode: 'fixed', amount: 3000, active: true },
      { amountMode: 'fixed', amount: 1500.5, active: true, endDate: '2026-12-20' }, // ends today: still counts
      { amountMode: 'fixed', amount: 999, active: true, endDate: '2026-12-19' }, // ended yesterday
      { amountMode: 'fixed', amount: 700, active: false },
      { amountMode: 'variable', amount: null, active: true },
    ],
    { now: NOW }
  )
  assert.deepEqual(r, { monthly: 4500.5, yearly: 54006, fixedCount: 2, variableCount: 1 })
  assert.deepEqual(recurringCost([], { now: NOW }), { monthly: 0, yearly: 0, fixedCount: 0, variableCount: 0 })
})

test('monthLabel: from the key alone', async () => {
  const { monthLabel } = await import('../app/utils/spending.js')
  assert.equal(monthLabel('2026-12'), 'Dec')
  assert.equal(monthLabel('2027-01', { year: true }), 'Jan 2027')
})

test('niceBudget: rounded up to a round figure', async () => {
  const { niceBudget } = await import('../app/utils/spending.js')
  assert.equal(niceBudget(0), 0)
  assert.equal(niceBudget(-5), 0)
  assert.equal(niceBudget(230), 300)
  assert.equal(niceBudget(1000), 1000)
  assert.equal(niceBudget(6850), 7000)
  assert.equal(niceBudget(6400), 6500)
  assert.equal(niceBudget(46486), 47000)
})
