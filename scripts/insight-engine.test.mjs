// The insight engine (app/utils/insightEngine.js). Date-dependent: also run under 4 time zones by npm run test:tz.
// Every expected figure below is worked out by hand in the comment next to it, so a change to a method shows up as a failure here.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { median, mad, modifiedZ, oneOffThreshold, normalizeNote, forecastCycle, categoryPace, unusualExpenses, detectRecurring, habits, noSpendDays, patterns, healthScore, recommendations, analyze } from '../app/utils/insightEngine.js'

if (process.env.EXPECT_TZ_OFFSET !== undefined) {
  test('the time zone of this run really applied', () => {
    assert.equal(new Date(2026, 10, 15, 12).getTimezoneOffset(), Number(process.env.EXPECT_TZ_OFFSET))
  })
}

const NOW = new Date(2026, 11, 20, 12) // Sunday 20 Dec 2026, local noon; with reset day 1 the cycle is 1-31 Dec, day 20 of 31
const noon = (y, m, d) => new Date(y, m - 1, d, 12).toISOString()
let seq = 0
const tx = (y, m, d, amount, extra = {}) => ({ id: `t${++seq}`, date: noon(y, m, d), amount, categoryId: 'food', note: '', source: 'manual', createdAt: noon(y, m, d), ...extra })
const days = (y, m, from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i).map((d) => [y, m, d])
const money = (n) => `Rs ${n}`

test('statistics: median, MAD, modified z-score', () => {
  assert.equal(median([]), null)
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 2, 3]), 2.5)
  assert.equal(mad([1, 2, 3, 4, 100]), 1) // median 3, deviations 2,1,0,1,97 -> 1
  assert.equal(modifiedZ(10, [1, 2]), null) // too few values
  assert.equal(modifiedZ(10, [5, 5, 5]), null) // no spread
  assert.ok(Math.abs(modifiedZ(100, [1, 2, 3, 4, 100]) - 0.6745 * 97) < 1e-9)
})

test('oneOffThreshold: z of 3.5 and at least 3x the median; nothing is a one-off with few payments', () => {
  assert.equal(oneOffThreshold([100, 200, 300]), Infinity)
  assert.equal(oneOffThreshold(Array(12).fill(1000)), 3000) // no spread: 3x the median
  // tight spread: median 150, MAD 30 -> the z rule gives 305.67, so the 3x-median floor (450) wins
  assert.equal(oneOffThreshold([100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200]), 450)
  // wide spread: median 100, MAD 80 -> 100 + 3.5 x 80 / 0.6745 = 515.12 beats 3x the median (300)
  assert.ok(Math.abs(oneOffThreshold([10, 20, 50, 100, 100, 100, 150, 200, 300, 400, 500]) - (100 + (3.5 * 80) / 0.6745)) < 1e-9)
})

test('normalizeNote: case, punctuation, emoji and a leading "Recurring:" do not matter', () => {
  assert.equal(normalizeNote('Recurring: Claude '), 'claude')
  assert.equal(normalizeNote('Netflix 🎬'), 'netflix')
  assert.equal(normalizeNote('  Burger,   King! '), 'burger king')
  assert.equal(normalizeNote(undefined), '')
})

test('forecastCycle: spent + fixed still to come + a blended everyday rate x days left; one-offs counted once', () => {
  const expenses = [
    ...days(2026, 9, 1, 30).map(([y, m, d]) => tx(y, m, d, 300)), // Sep: 9,000
    ...days(2026, 10, 1, 31).map(([y, m, d]) => tx(y, m, d, 300)), // Oct: 9,300
    ...days(2026, 11, 1, 30).map(([y, m, d]) => tx(y, m, d, 300)), // Nov: 9,000
    ...days(2026, 12, 1, 20).map(([y, m, d]) => tx(y, m, d, 600)), // Dec so far: 12,000 everyday
    tx(2026, 12, 5, 20000, { categoryId: 'shopping', note: 'Helmet' }), // a one-off (threshold: 3x the median 300 = 900)
    tx(2026, 12, 3, 2000, { source: 'recurring', recurringId: 'r2', note: 'Recurring: Gym' }), // fixed
    tx(2026, 12, 25, 777), // future-dated: not spent yet
  ]
  const recurring = [
    { id: 'r1', name: 'Rent', amountMode: 'fixed', amount: 3000, active: true, lastConfirmedCycle: null }, // to come
    { id: 'r2', name: 'Gym', amountMode: 'fixed', amount: 2000, active: true, lastConfirmedCycle: null }, // paid this cycle (an expense links to it)
    { id: 'r3', name: 'Phone', amountMode: 'fixed', amount: 700, active: true, lastConfirmedCycle: '2026-11-30' }, // stamped this cycle (UTC form of 1 Dec ahead of UTC)
    { id: 'r4', name: 'Net', amountMode: 'fixed', amount: 500, active: true, lastConfirmedCycle: '2026-11-01' }, // stamped LAST cycle: to come
    { id: 'r5', name: 'Paused', amountMode: 'fixed', amount: 999, active: false },
    { id: 'r6', name: 'Ended', amountMode: 'fixed', amount: 111, active: true, endDate: '2026-12-19' },
    { id: 'r7', name: 'Electric', amountMode: 'variable', amount: null, active: true },
    { id: 'r8', name: 'Ends today', amountMode: 'fixed', amount: 50, active: true, endDate: '2026-12-20' }, // still counts
    { id: 'r9', name: 'Gym', amountMode: 'fixed', amount: 2000, active: true }, // no link, but a recurring "Gym" expense was paid this cycle
  ]
  const bills = [
    { internalBillId: 'B-1', status: 'unpaid', dueDate: noon(2026, 12, 25), amount: 1000, arrears: 200 }, // to come: 1,200
    { internalBillId: 'B-2', status: 'paid', dueDate: noon(2026, 12, 2), amount: 900 },
    { internalBillId: 'B-3', status: 'unpaid', dueDate: noon(2027, 1, 5), amount: 400 }, // next cycle
    { internalBillId: 'B-4', status: 'awaiting', dueDate: noon(2026, 12, 10), amount: 300 }, // overdue, still to pay
  ]
  const f = forecastCycle({ expenses, recurring, bills, resetDay: 1, overallBudget: 50000, now: NOW })
  assert.deepEqual(f.days, { total: 31, elapsed: 20, left: 11 })
  assert.equal(f.oneOffAbove, 900)
  assert.equal(f.everydaySoFar, 12000)
  assert.equal(f.oneOffSoFar, 20000)
  assert.equal(f.fixedSoFar, 2000)
  assert.equal(f.spent, 34000)
  assert.deepEqual(f.toCome.map((x) => x.name), ['Rent', 'Net', 'Ends today', 'B-1', 'B-4'])
  assert.equal(f.toComeTotal, 3000 + 500 + 50 + 1200 + 300)
  // rate: this cycle 600/day, past cycles' median 300/day; trust this cycle 20/31 -> (20*600 + 11*300) / 31 = 493.548...
  assert.equal(f.currentRate, 600)
  assert.equal(f.historicalRate, 300)
  assert.equal(f.dailyRate, 493.55)
  assert.equal(f.historyCycles, 3)
  // projected: 34,000 + 5,050 + 11 x 493.5484 = 44,479.03
  assert.equal(f.projected, 44479.03)
  assert.equal(f.projectedVsBudget, -5520.97)
  assert.equal(f.safePerDay, 995.45) // (50,000 - 34,000 - 5,050) / 11
  assert.equal(f.typical, 9000) // median of 9,000, 9,300, 9,000
  // the chart
  assert.equal(f.series.days.length, 31)
  assert.equal(f.series.actual[19], 34000)
  assert.equal(f.series.actual[20], null)
  assert.equal(f.series.projected[18], null)
  assert.equal(f.series.projected[19], 34000)
  assert.equal(f.series.projected[30], 44479.03)
  assert.equal(f.series.typical[0], 300)
  assert.equal(f.series.typical[30], 9000) // Sep and Nov end on day 30 at 9,000; Oct at 9,300
})

test('forecastCycle: no history -> the current pace only, no typical; no budget -> no safe-per-day', () => {
  const f = forecastCycle({ expenses: days(2026, 12, 1, 4).map(([y, m, d]) => tx(y, m, d, 100)), resetDay: 1, now: NOW })
  assert.equal(f.historicalRate, null)
  assert.equal(f.weightCurrent, 1)
  assert.equal(f.currentRate, 20) // 400 over 20 days
  assert.equal(f.projected, 400 + 20 * 11)
  assert.equal(f.typical, null)
  assert.equal(f.budget, null)
  assert.equal(f.safePerDay, null)
})

test('a cycle the records start half way through is never a usual cycle (it would look cheap)', () => {
  // records from 15 Nov: November is only half covered, so there is no past cycle to learn from yet
  const expenses = [...days(2026, 11, 15, 30), ...days(2026, 12, 1, 20)].map(([y, m, d]) => tx(y, m, d, 300))
  const f = forecastCycle({ expenses, resetDay: 1, now: NOW })
  assert.equal(f.historicalRate, null)
  assert.equal(f.weightCurrent, 1)
  assert.equal(f.typical, null)
  // starting on the 2nd still counts (three days of grace)
  const fromSecond = [...days(2026, 11, 2, 30), ...days(2026, 12, 1, 20)].map(([y, m, d]) => tx(y, m, d, 300))
  assert.equal(forecastCycle({ expenses: fromSecond, resetDay: 1, now: NOW }).historyCycles, 1)
})

test('forecastCycle: a record at 00:30 on the first day of the cycle is in it; 23:30 the night before is not (every time zone)', () => {
  const early = { id: 'a', date: new Date(2026, 11, 1, 0, 30).toISOString(), amount: 100, categoryId: 'x' }
  const late = { id: 'b', date: new Date(2026, 10, 30, 23, 30).toISOString(), amount: 50, categoryId: 'x' }
  assert.equal(forecastCycle({ expenses: [early, late], resetDay: 1, now: NOW }).spent, 100)
})

test('categoryPace: like-for-like by the same day of the cycle; high, low and new', () => {
  const pastCycle = (m) => [tx(2026, m, 5, 2000), tx(2026, m, 15, 2000), tx(2026, m, 25, 3000), tx(2026, m, 8, 1000, { categoryId: 'transport' })]
  const expenses = [...[8, 9, 10, 11].flatMap(pastCycle), tx(2026, 12, 5, 2000), tx(2026, 12, 15, 2000), tx(2026, 12, 18, 6000), tx(2026, 12, 10, 500, { categoryId: 'gift' })]
  const r = categoryPace({ expenses, resetDay: 1, now: NOW })
  assert.equal(r.ready, true)
  assert.equal(r.cycles, 3) // August's records start on the 5th, so August is not a full cycle to compare with
  const by = Object.fromEntries(r.rows.map((x) => [x.categoryId, x]))
  // Food by day 20 is usually 4,000 (the 3,000 on day 25 comes later); now 10,000
  assert.equal(by.food.typical, 4000)
  assert.equal(by.food.current, 10000)
  assert.equal(by.food.typicalFull, 7000)
  assert.equal(by.food.status, 'high')
  assert.equal(by.transport.status, 'low')
  assert.equal(by.gift.status, 'new')
  assert.deepEqual(r.rows.map((x) => x.categoryId), ['food', 'gift', 'transport'])
  // two past cycles are not enough to call anything high
  assert.equal(categoryPace({ expenses: [...[10, 11].flatMap(pastCycle), tx(2026, 12, 18, 9000)], resetDay: 1, now: NOW }).ready, false)
})

test('unusualExpenses: far above the category usual (z > 3.5 AND 2.5x the median), recent only, enough history only', () => {
  const base = [250, 300, 350, 300, 280, 320, 310, 290, 300, 330, 270, 300].map((a, i) => tx(2026, 10, i + 1, a))
  const expenses = [
    ...base,
    tx(2026, 9, 1, 5000), // an old outlier: history, but not listed (older than 45 days)
    tx(2026, 12, 10, 2000, { note: 'Fish' }), // listed: median 300, 6.7x
    tx(2026, 12, 12, 600), // z is high but only 2x the median: not listed
    ...[1, 2, 3].map((d) => tx(2026, 12, d, 9000, { categoryId: 'shopping' })), // too little history to judge
    tx(2026, 12, 14, 8000, { source: 'bill', categoryId: 'food' }), // a bill: not judged
  ]
  const r = unusualExpenses({ expenses, now: NOW })
  assert.equal(r.length, 1)
  assert.equal(r[0].note, 'Fish')
  assert.equal(r[0].typical, 300)
  assert.equal(r[0].day, '2026-12-10')
  assert.ok(Math.abs(r[0].times - 2000 / 300) < 1e-9)
})

test('detectRecurring: monthly with drift and a price rise, weekly, tracked by a template, stale; irregular and unsteady are not', () => {
  const expenses = [
    ...[[8, 12], [9, 11], [10, 13], [11, 12]].map(([m, d], i) => tx(2026, m, d, 900, { categoryId: 'subs', note: ['Netflix', 'netflix', 'Netflix 🎬', 'NETFLIX'][i] })),
    tx(2026, 12, 12, 1000, { categoryId: 'subs', note: 'Netflix' }),
    tx(2026, 10, 9, 3000, { categoryId: 'subs', note: 'Claude ' }),
    tx(2026, 11, 10, 3000, { categoryId: 'subs', note: 'Recurring: Claude', source: 'recurring', recurringId: 'r1' }),
    tx(2026, 12, 9, 3000, { categoryId: 'subs', note: 'Recurring: Claude', source: 'recurring', recurringId: 'r1' }),
    ...[[11, 1], [11, 8], [11, 15], [11, 22], [11, 29], [12, 6], [12, 13]].map(([m, d]) => tx(2026, m, d, 150, { note: 'Milk' })),
    ...[1, 2, 4, 5, 8, 9, 11, 15].map((d) => tx(2026, 12, d, 200, { note: 'Lunch' })),
    ...[[9, 500], [10, 5000], [11, 1200], [12, 3000]].map(([m, a]) => tx(2026, m, 5, a, { note: 'Clothes' })),
    ...[6, 7, 8].map((m) => tx(2026, m, 15, 1500, { note: 'Gym' })),
    tx(2026, 9, 8, 500, { note: 'Crunchyroll' }),
    tx(2026, 11, 10, 456, { note: 'Crunchyroll' }),
    ...[9, 10, 11, 12].map((m) => tx(2026, m, 10, 4000, { note: 'Electricity', source: 'bill' })),
  ]
  const r = detectRecurring({ expenses, recurring: [{ id: 'r1', name: 'Claude' }], now: NOW })
  assert.deepEqual(r.map((x) => x.key), ['claude', 'netflix', 'milk', 'gym'])
  const by = Object.fromEntries(r.map((x) => [x.key, x]))
  assert.equal(by.netflix.cadence, 'monthly')
  assert.equal(by.netflix.typical, 900)
  assert.equal(by.netflix.latest, 1000)
  assert.ok(Math.abs(by.netflix.priceChange - (100 / 9)) < 1e-9) // +11.1%
  assert.equal(by.netflix.nextDay, '2027-01-11') // 12 Dec + the median gap of 30 days
  assert.equal(by.netflix.tracked, false)
  assert.equal(by.netflix.name, 'Netflix')
  assert.equal(by.claude.tracked, true)
  assert.equal(by.claude.name, 'Claude')
  assert.equal(by.milk.cadence, 'weekly')
  assert.equal(by.milk.monthly, 650) // 150 x 52 / 12
  assert.equal(by.milk.yearly, 7800)
  assert.equal(by.gym.active, false) // last paid 15 Aug
  assert.equal(by.claude.priceChange, null)
  assert.equal(by.netflix.kind, 'subscription') // 4 of 5 payments at the set price
  assert.equal(by.claude.kind, 'subscription')
  assert.equal(by.milk.kind, 'regular') // weekly
})

test('detectRecurring: a monthly payment whose price varies is regular, not a subscription', () => {
  const cuts = [[9, 12, 1500], [10, 10, 1500], [11, 7, 1200], [12, 12, 1500]].map(([m, d, a]) => tx(2026, m, d, a, { note: 'cutting' }))
  const [c] = detectRecurring({ expenses: cuts, now: NOW })
  assert.equal(c.name, 'Cutting')
  assert.equal(c.cadence, 'monthly')
  assert.equal(c.kind, 'regular')
})

test('habits: frequent small purchases, by note or by category; big ones and excluded keys are left out', () => {
  const expenses = [
    ...days(2026, 10, 1, 30).map(([y, m, d], i) => tx(y, m, d, [200, 300, 400][i % 3], { note: i % 2 ? 'Lunch' : 'lunch ' })),
    ...[1, 2, 3].map((d) => tx(2026, 11, d, 2000, { note: 'Fuel' })),
    ...[1, 2, 3, 4, 5, 6].map((d) => tx(2026, 11, d, 50000, { note: 'Laptop' })),
    ...[[11, 1], [11, 8], [11, 15], [11, 22], [11, 29], [12, 6], [12, 13]].map(([m, d]) => tx(2026, m, d, 150, { note: 'Milk' })),
    ...[1, 2, 3, 4, 5, 6].map((d) => tx(2026, 12, d, 100, { categoryId: 'snacks' })),
  ]
  const all = habits({ expenses, now: NOW })
  assert.deepEqual(all.map((h) => h.key), ['note:lunch', 'note:milk', 'cat:snacks'])
  const lunch = all[0]
  assert.equal(lunch.count, 30)
  assert.equal(lunch.total, 9000)
  assert.equal(lunch.days, 81) // from the first record (1 Oct) to 20 Dec
  assert.equal(lunch.yearly, 40555.56) // 9,000 x 365 / 81
  assert.equal(all[2].name, '') // no note: the page names it after the category
  assert.equal(lunch.name, 'Lunch') // the spelling used most often (a tie: the latest), first letter in capitals
  assert.deepEqual(habits({ expenses, now: NOW, exclude: ['milk'] }).map((h) => h.key), ['note:lunch', 'cat:snacks'])
  assert.deepEqual(habits({ expenses: [], now: NOW }), [])
})

test('noSpendDays: bills and recurring payments do not break a no-spend day; streak, best run, previous cycle, calendar', () => {
  const expenses = [
    ...[[11, 25], [11, 27], [11, 30], [12, 1], [12, 2], [12, 5], [12, 10], [12, 15], [12, 16]].map(([m, d]) => tx(2026, m, d, 100)),
    tx(2026, 12, 18, 3000, { source: 'recurring', recurringId: 'r1' }),
    tx(2026, 12, 19, 100, { kind: 'refund' }),
  ]
  const r = noSpendDays({ expenses, resetDay: 1, now: NOW })
  assert.deepEqual(r.current, { noSpend: 14, days: 20 })
  assert.deepEqual(r.previous, { noSpend: 3, days: 6 }) // counted from the first record, 25 Nov
  assert.equal(r.streak, 4) // 17, 18 (a recurring payment), 19 (a refund), 20
  assert.equal(r.best, 4)
  assert.equal(r.calendar.length, 91) // 13 weeks from Monday 21 Sep to Sunday 20 Dec
  assert.equal(r.calendar[0].day, '2026-09-21')
  assert.equal(r.calendar[0].tracked, false)
  assert.equal(r.calendar.find((c) => c.day === '2026-12-18').total, 0)
  assert.equal(r.calendar.find((c) => c.day === '2026-12-16').total, 100)
  assert.equal(noSpendDays({ expenses: [], resetDay: 1, now: NOW }), null)
})

test('patterns: weekend share, busiest weekday per occurrence, vague categories and missing notes', () => {
  const categories = [{ id: 'food', name: 'Food' }, { id: 'cat-other', name: 'Other', isDefault: true }]
  const expenses = [
    tx(2026, 12, 19, 600, { categoryId: 'cat-other', note: 'snacks' }), // Saturday
    tx(2026, 12, 13, 400, { note: '' }), // Sunday
    tx(2026, 12, 14, 1000, { note: 'x' }), // Monday
    tx(2026, 12, 15, 5000, { source: 'bill', note: 'Power' }), // not everyday spending
  ]
  const p = patterns({ expenses, categories, now: NOW })
  assert.equal(p.weekendShare, 50)
  assert.equal(p.busiestDay, 'Monday') // 1,000 on its one Monday; Sundays: 400 over two
  assert.equal(p.busiestAverage, 1000)
  assert.equal(p.overallAverage, 250) // 2,000 over the 8 days from 13 to 20 Dec
  assert.equal(p.vagueShare, 30)
  assert.ok(Math.abs(p.noNoteShare - 100 / 3) < 1e-9)
  assert.equal(patterns({ expenses: [], now: NOW }), null)
})

test('healthScore: only parts with data, each explained; bands for spending vs income', () => {
  const spend = [9, 10, 11].flatMap((m) => days(2026, m, 1, 7).map(([y, mm, d]) => tx(y, mm, d, 1000))) // 7,000 a cycle
  const income = (amount) => [9, 10, 11].map((m) => ({ id: `i${m}`, date: noon(2026, m, 20), amount }))
  const bills = [
    { status: 'paid', dueDate: noon(2026, 10, 10), paidDate: noon(2026, 10, 9) },
    { status: 'paid', dueDate: noon(2026, 11, 10), paidDate: noon(2026, 11, 12) },
    { status: 'cancelled', dueDate: noon(2026, 11, 1) },
    { status: 'unpaid', dueDate: noon(2027, 1, 10) },
  ]
  const categories = [{ id: 'food', name: 'Food' }]
  const s = healthScore({ expenses: spend, income: income(10000), bills, categories, resetDay: 1, overallBudget: 8000, now: NOW })
  assert.deepEqual(s.parts.map((p) => [p.id, p.score]), [['income', 100], ['budget', 100], ['steady', 100], ['bills', 50], ['records', 100]])
  assert.equal(s.score, 90)
  assert.equal(s.label, 'Strong')
  assert.match(s.parts[0].detail, /70% of your income over the last 3 cycles/)
  const band = (amount) => healthScore({ expenses: spend, income: income(amount), categories, resetDay: 1, now: NOW }).parts.find((p) => p.id === 'income').score
  assert.equal(band(7000), 50) // spent all of it
  assert.equal(band(5000), 25) // spent more than came in
  assert.equal(healthScore({ expenses: spend, income: income(10000), categories, resetDay: 1, overallBudget: 6500, now: NOW }).parts.find((p) => p.id === 'budget').score, 0)
  assert.equal(healthScore({ expenses: [], bills, resetDay: 1, now: NOW }), null) // one part (bills) is not a score
  const one = healthScore({ expenses: spend, income: income(10000), bills: [bills[1]], categories, resetDay: 1, now: NOW })
  assert.equal(one.parts.find((p) => p.id === 'bills').detail, 'The 1 bill due in the last 6 months was not paid by its due date.')
})

test('recommendations: urgent first, then by the money at stake; whole-unit estimates; at most 6', () => {
  const report = {
    forecast: { budget: 10000, days: { left: 5 }, projectedVsBudget: 1234.4, projected: 11234.4, safePerDay: 150.5, typical: 9000 },
    categories: { rows: [{ categoryId: 'food', status: 'high', current: 5000, typical: 2000, typicalFull: 4000 }, { categoryId: 'gift', status: 'new', current: 500, typical: 0, typicalFull: 0 }] },
    recurring: [
      { key: 'netflix', name: 'Netflix', active: true, cadence: 'monthly', kind: 'subscription', tracked: true, monthly: 900, yearly: 10800, priceChange: 11.1, latest: 1000, typical: 900, count: 5 },
      { key: 'gym', name: 'Gym', active: true, cadence: 'monthly', kind: 'subscription', tracked: false, monthly: 500, yearly: 6000, priceChange: null, latest: 500, typical: 500, count: 4 },
      { key: 'milk', name: 'Milk', active: true, cadence: 'weekly', kind: 'regular', tracked: false, monthly: 650, yearly: 7800, priceChange: null, latest: 150, typical: 150, count: 7 },
    ],
    habits: [{ key: 'note:lunch', name: 'Lunch', categoryId: 'food', count: 30, days: 81, perWeek: 2.59, average: 300, total: 9000, yearly: 40555.56 }],
    patterns: { vagueShare: 12, weekendShare: 50 },
    noSpend: { previous: { noSpend: 5, days: 30 } },
  }
  const r = recommendations(report, { names: { food: 'Food' }, format: money })
  assert.deepEqual(r.map((x) => x.id), ['forecast-over', 'category-food', 'subscriptions', 'habit-note:lunch', 'price-netflix', 'track-gym'])
  assert.equal(r[0].title, 'On course to go Rs 1234 over budget')
  assert.match(r[0].detail, /under Rs 151 a day for the 5 days left/)
  assert.equal(r[2].title, 'Review 2 fixed monthly payments') // the weekly one is not a subscription
  assert.match(r[2].detail, /about Rs 1400 a month \(Rs 16800 a year\)/)
  assert.equal(r[3].title, 'Lunch adds up to about Rs 40556 a year')
  assert.match(r[3].detail, /30 times in the last 12 weeks/)
  assert.ok(!r.some((x) => x.id === 'category-gift')) // new is not high
  // no budget: suggest one, from the typical cycle
  const noBudget = recommendations({ ...report, forecast: { ...report.forecast, budget: null, projectedVsBudget: null } }, { format: money })
  assert.equal(noBudget[0].id, 'category-food')
  assert.ok(noBudget.some((x) => x.id === 'set-budget' && /about Rs 9000/.test(x.detail)))
})

test('recommendations: a no-spend goal for this cycle only while it can still be reached; no repeated "whole cycle" figure', () => {
  const base = { forecast: { budget: null, typical: null, days: { left: 5 } }, noSpend: { previous: { noSpend: 5, days: 30 }, current: { noSpend: 3, days: 26 } } }
  const reachable = recommendations(base, { format: money }).find((x) => x.id === 'no-spend')
  assert.equal(reachable.title, 'Aim for 7 no-spend days this cycle') // 3 so far + 5 days left >= 7
  const late = recommendations({ ...base, noSpend: { ...base.noSpend, current: { noSpend: 1, days: 26 } } }, { format: money }).find((x) => x.id === 'no-spend')
  assert.equal(late.title, 'Aim for 7 no-spend days next cycle') // 1 + 5 < 7
  assert.match(late.detail, /and this one has 1 so far/)
  const same = recommendations({ ...base, categories: { rows: [{ categoryId: 'food', status: 'high', current: 9000, typical: 4000, typicalFull: 4100 }] } }, { format: money }).find((x) => x.id === 'category-food')
  assert.equal(same.detail, 'Rs 9000 so far this cycle; by this day you usually spend about Rs 4000.')
})

test('analyze: quiet until there are records on 14 different days', () => {
  const few = days(2026, 12, 1, 10).map(([y, m, d]) => tx(y, m, d, 100))
  const a = analyze({ expenses: few, resetDay: 1, categories: [] }, { now: NOW, format: money })
  assert.equal(a.enough, false)
  assert.equal(a.activeDays, 10)
  assert.deepEqual(a.recommendations, [])
  const many = [...days(2026, 11, 1, 30), ...days(2026, 12, 1, 20)].map(([y, m, d]) => tx(y, m, d, 100 + d, { note: 'Lunch' }))
  const b = analyze({ expenses: many, resetDay: 1, categories: [{ id: 'food', name: 'Food' }] }, { now: NOW, format: money })
  assert.equal(b.enough, true)
  assert.ok(b.forecast.projected > b.forecast.spent)
  assert.ok(b.habits.some((h) => h.key === 'note:lunch'))
  assert.ok(Array.isArray(b.recommendations))
})
