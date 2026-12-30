// Category groups (app/utils/categoryGroups.js) and merging categories (app/utils/categoryMerge.js). Pure code; the composables
// and the stored shape are tested in category-store.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { normalizeGroupName, groupKey, groupsOf, hasGroups, makeBucketer, rollUp, describeBucket, categoryIdsOf, isGroupBucket, GROUP_PREFIX } from '../app/utils/categoryGroups.js'
import { planMerge, applyMerge, undoMerge } from '../app/utils/categoryMerge.js'
import { categoryBreakdown, summarize } from '../app/utils/reporting.js'

const cats = () => [
  { id: 'food', name: 'Food', icon: '🍔', color: '#5FAE86', order: 0 },
  { id: 'travel', name: 'Travel', icon: '🚗', color: '#D6963A', order: 1, group: 'transport ' },
  { id: 'fuel', name: 'Fuel', icon: '⛽', color: '#111111', order: 2, group: 'Transport' },
  { id: 'bike', name: 'Bike work', icon: '🔧', color: '#222222', order: 3, group: 'TRANSPORT' },
  { id: 'milk', name: 'Milk', icon: '🥛', color: '#333333', order: 4, group: 'Groceries' },
  { id: 'other', name: 'Other', icon: '📎', color: '#8FA0AC', order: 5, isDefault: true },
]
let seq = 0
const tx = (categoryId, amount, extra = {}) => ({ id: `e${++seq}`, date: new Date(2026, 11, 1 + (seq % 20), 12).toISOString(), amount, categoryId, note: '', ...extra })

test('normalizeGroupName and groupKey: spaces, case, length', () => {
  assert.equal(normalizeGroupName('  Transport    costs  '), 'Transport costs')
  assert.equal(normalizeGroupName(null), '')
  assert.equal(normalizeGroupName('x'.repeat(60)).length, 40)
  assert.equal(groupKey(' TransPort '), 'transport')
})

test('groupsOf: one group whatever the case; spelling, colour and member order from the categories order', () => {
  const g = groupsOf(cats())
  assert.deepEqual(g.map((x) => x.key), ['transport', 'groceries'])
  assert.equal(g[0].id, GROUP_PREFIX + 'transport')
  assert.equal(g[0].name, 'transport') // the first category in order (Travel) spells it that way
  assert.equal(g[0].color, '#D6963A')
  assert.deepEqual(g[0].categoryIds, ['travel', 'fuel', 'bike'])
  assert.equal(hasGroups(cats()), true)
  assert.equal(hasGroups([{ id: 'a', group: '   ' }]), false)
})

test('rollUp: grouped categories count under their group; amounts and totals are untouched', () => {
  const list = [tx('fuel', 2000), tx('bike', 1200), tx('travel', 1500), tx('food', 300), tx('fuel', 100, { kind: 'refund' }), tx(null, 50), tx('gone', 70)]
  const rolled = rollUp(list, cats())
  assert.equal(rolled.length, list.length)
  assert.deepEqual(rolled.map((t) => t.amount), list.map((t) => t.amount))
  assert.equal(list[0].categoryId, 'fuel') // the records themselves are never changed
  const by = Object.fromEntries(categoryBreakdown(rolled).map((r) => [r.categoryId, r.net]))
  assert.equal(by['group:transport'], 2000 + 1200 + 1500 - 100)
  assert.equal(by.food, 300)
  assert.equal(by[null] ?? by.null, 50) // no category stays no category
  assert.equal(by.gone, 70) // a deleted category stays itself
  assert.equal(summarize(rolled).net, summarize(list).net)
  const bucket = makeBucketer(cats())
  assert.equal(bucket('milk'), 'group:groceries')
  assert.equal(bucket('food'), 'food')
})

test('describeBucket and categoryIdsOf', () => {
  assert.deepEqual(describeBucket('group:transport', cats()), { id: 'group:transport', name: 'transport', color: '#D6963A', icon: '', isGroup: true, members: ['Travel', 'Fuel', 'Bike work'] })
  assert.equal(describeBucket('food', cats()).name, 'Food')
  assert.equal(describeBucket('group:nothing', cats()), null)
  assert.equal(describeBucket('gone', cats()), null)
  assert.deepEqual(categoryIdsOf('group:transport', cats()), ['travel', 'fuel', 'bike'])
  assert.deepEqual(categoryIdsOf('food', cats()), ['food'])
  assert.equal(isGroupBucket('group:x'), true)
  assert.equal(isGroupBucket('cat-food'), false)
})

// ---- merging -------------------------------------------------------------------------------------------------------------

function world() {
  return {
    categories: cats(),
    expenses: [tx('bike', 1200), tx('bike', 600), tx('bike', 100, { kind: 'refund' }), tx('fuel', 2000), tx('food', 300)],
    recurring: [{ id: 'r1', name: 'Bike service', categoryId: 'bike', amount: 1500 }, { id: 'r2', name: 'Gym', categoryId: 'food', amount: 1500 }],
    settings: { categoryBudgets: { bike: 3000, fuel: 5000.5 }, lastCategoryId: 'bike', theme: 'light' },
  }
}
const clone = (o) => JSON.parse(JSON.stringify(o))

test('planMerge: what would move, and the cases that cannot be merged', () => {
  const w = world()
  const p = planMerge({ fromId: 'bike', toId: 'fuel', ...w })
  assert.deepEqual(p, { ok: true, fromId: 'bike', toId: 'fuel', fromName: 'Bike work', toName: 'Fuel', expenses: 2, refunds: 1, recurring: 1, budgetFrom: 3000, budgetTo: 5000.5, budgetMerged: 8000.5, lastCategory: true })
  assert.equal(planMerge({ fromId: 'bike', toId: 'bike', ...w }).reason, 'same')
  assert.equal(planMerge({ fromId: 'nope', toId: 'fuel', ...w }).reason, 'missing')
  assert.equal(planMerge({ fromId: 'other', toId: 'fuel', ...w }).reason, 'default') // "Other" can never be merged away...
  assert.equal(planMerge({ fromId: 'food', toId: 'other', ...w }).ok, true) // ...but anything can be merged into it
  assert.equal(planMerge({ fromId: 'milk', toId: 'food', ...w }).budgetMerged, null) // neither has a budget
})

test('applyMerge: everything moves, nothing is lost, nothing points at the removed category', () => {
  const w = world()
  const totalBefore = summarize(w.expenses).net
  const countBefore = w.expenses.length
  const undo = applyMerge({ fromId: 'bike', toId: 'fuel' }, w)
  assert.equal(w.expenses.length, countBefore)
  assert.equal(summarize(w.expenses).net, totalBefore)
  assert.ok(!w.expenses.some((e) => e.categoryId === 'bike'))
  assert.ok(!w.recurring.some((t) => t.categoryId === 'bike'))
  assert.equal(w.expenses.filter((e) => e.categoryId === 'fuel').length, 4) // 2 expenses + 1 refund + the one already there
  assert.equal(w.recurring[0].categoryId, 'fuel')
  assert.equal(w.recurring[1].categoryId, 'food') // untouched
  assert.deepEqual(w.settings.categoryBudgets, { fuel: 8000.5 }) // the two budgets added together
  assert.equal(w.settings.lastCategoryId, 'fuel')
  assert.ok(!w.categories.some((c) => c.id === 'bike'))
  assert.equal(undo.category.name, 'Bike work')
  assert.equal(undo.expenseIds.length, 3)
  assert.throws(() => applyMerge({ fromId: 'other', toId: 'food' }, w), /default category/)
})

test('applyMerge moves a record added after the plan was shown (nothing may be left on a removed category)', () => {
  const w = world()
  planMerge({ fromId: 'bike', toId: 'fuel', ...w })
  w.expenses.push(tx('bike', 999))
  applyMerge({ fromId: 'bike', toId: 'fuel' }, w)
  assert.ok(!w.expenses.some((e) => e.categoryId === 'bike'))
})

test('undoMerge right away gives back exactly the state before', () => {
  const w = world()
  const before = clone(w)
  const undo = applyMerge({ fromId: 'bike', toId: 'fuel' }, w)
  assert.deepEqual(undoMerge(undo, w), { expenses: 3, recurring: 1 })
  assert.deepEqual(clone(w), before)
})

test('undoMerge after later changes: an expense moved since keeps its new category; a budget changed since is kept', () => {
  const w = world()
  const undo = applyMerge({ fromId: 'bike', toId: 'fuel' }, w)
  const moved = w.expenses.find((e) => e.id === undo.expenseIds[0])
  moved.categoryId = 'food' // the person re-filed one afterwards
  w.settings.categoryBudgets.fuel = 9000 // and changed the merged budget
  w.settings.lastCategoryId = 'food'
  assert.deepEqual(undoMerge(undo, w), { expenses: 2, recurring: 1 })
  assert.equal(moved.categoryId, 'food')
  assert.deepEqual(w.settings.categoryBudgets, { fuel: 9000, bike: 3000 })
  assert.equal(w.settings.lastCategoryId, 'food')
  assert.equal(w.categories.find((c) => c.id === 'bike').order, 3) // back with its own id and place
})

test('a merge with no budgets leaves settings exactly as they were', () => {
  const w = world()
  w.settings = { theme: 'dark', lastCategoryId: '' }
  const before = clone(w.settings)
  const undo = applyMerge({ fromId: 'milk', toId: 'food' }, w)
  assert.deepEqual(w.settings, before)
  undoMerge(undo, w)
  assert.deepEqual(w.settings, before)
})

test('only the source has a budget: the target gets it; undo takes it back', () => {
  const w = world()
  w.settings.categoryBudgets = { milk: 400 }
  const undo = applyMerge({ fromId: 'milk', toId: 'food' }, w)
  assert.deepEqual(w.settings.categoryBudgets, { food: 400 })
  undoMerge(undo, w)
  assert.deepEqual(w.settings.categoryBudgets, { milk: 400 })
})
