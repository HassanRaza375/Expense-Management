// Quick add (app/utils/quickAdd.js): frequent picks, the category suggested from a note, the most used categories.
// Date-dependent: also run under 4 time zones by npm run test:tz.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quickPicks, suggestCategory, frequentCategories } from '../app/utils/quickAdd.js'

if (process.env.EXPECT_TZ_OFFSET !== undefined) {
  test('the time zone of this run really applied', () => {
    assert.equal(new Date(2026, 10, 15, 12).getTimezoneOffset(), Number(process.env.EXPECT_TZ_OFFSET))
  })
}

const NOW = new Date(2026, 11, 31, 12)
const noon = (m, d) => new Date(2026, m - 1, d, 12).toISOString()
let seq = 0
const tx = (m, d, amount, note, categoryId = 'food', extra = {}) => ({ id: `e${++seq}`, date: noon(m, d), amount, note, categoryId, source: 'manual', ...extra })

test('quickPicks: frequent note + category, most frequent first, median amount, the spelling used most', () => {
  const list = [
    tx(12, 1, 300, 'Lunch'), tx(12, 5, 250, 'lunch'), tx(12, 9, 350, 'Lunch'), // 3x
    tx(12, 2, 2000, 'Fuel', 'fuel'), tx(12, 20, 2000, 'fuel ⛽', 'fuel'), // 2x
    tx(12, 3, 150, 'Milk'), // once: not a pick
    tx(12, 4, 100, 'Lunch', 'food', { kind: 'refund' }), // a refund is never a pick
    tx(12, 6, 3000, 'Claude', 'subs', { source: 'recurring' }), tx(12, 7, 3000, 'Claude', 'subs', { source: 'recurring' }), // not typed in
    tx(9, 1, 900, 'Old'), tx(9, 2, 900, 'Old'), // older than 60 days
    tx(12, 8, 500, 'Lunch', 'office'), tx(12, 10, 500, 'Lunch', 'office'), // same note, another category: its own pick
  ]
  const p = quickPicks(list, { now: NOW })
  assert.deepEqual(p.map((x) => [x.note, x.categoryId, x.amount, x.count]), [['Lunch', 'food', 300, 3], ['Fuel', 'fuel', 2000, 2], ['Lunch', 'office', 500, 2]])
  assert.equal(quickPicks(list, { now: NOW, limit: 1 }).length, 1)
  assert.deepEqual(quickPicks([], { now: NOW }), [])
})

test('suggestCategory: the same note first, then notes that start with it; the most used wins, the latest breaks a tie', () => {
  const list = [tx(12, 1, 300, 'Lunch'), tx(12, 2, 300, 'lunch'), tx(12, 3, 300, 'Lunch', 'office'), tx(12, 4, 2000, 'Fuel', 'fuel'), tx(12, 5, 1200, 'Bike wash', 'bike'), tx(12, 6, 200, 'Bike wash', 'bike')]
  assert.equal(suggestCategory('LUNCH!', list), 'food')
  assert.equal(suggestCategory('bik', list), 'bike') // a prefix of 3+ letters
  assert.equal(suggestCategory('bi', list), null) // too short to guess from a prefix
  assert.equal(suggestCategory('Pizza', list), null)
  assert.equal(suggestCategory('', list), null)
  const tie = [tx(12, 1, 1, 'Tea', 'a'), tx(12, 9, 1, 'Tea', 'b')]
  assert.equal(suggestCategory('tea', tie), 'b')
})

test('frequentCategories: most used in the last 60 days first', () => {
  const list = [tx(12, 1, 1, 'x', 'a'), tx(12, 2, 1, 'x', 'b'), tx(12, 3, 1, 'x', 'b'), tx(9, 1, 1, 'x', 'c')]
  assert.deepEqual(frequentCategories(list, { now: NOW }), ['b', 'a'])
})
