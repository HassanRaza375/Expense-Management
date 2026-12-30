// Category groups and merging through the composables, as the app runs them: what is stored in localStorage (the shape must stay
// what it was for a category without a group), the safety snapshot before a merge, and Undo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { installFakeIndexedDB } from './fake-indexeddb.mjs'

const store = new Map()
globalThis.localStorage = {
  get length() {
    return store.size
  },
  key: (i) => [...store.keys()][i] ?? null,
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
  clear: () => store.clear(),
}
installFakeIndexedDB()

const noon = (d) => new Date(2026, 11, d, 12).toISOString()
const OLD_CATEGORIES = [
  { id: 'cat-food', name: 'Food', icon: '🍔', color: '#5FAE86', isDefault: false, order: 0, createdAt: noon(1) },
  { id: 'cat-fuel', name: 'Fuel', icon: '⛽', color: '#D6963A', isDefault: false, order: 1, createdAt: noon(1) },
  { id: 'cat-bike', name: 'Bike work', icon: '🔧', color: '#2E6E72', isDefault: false, order: 2, createdAt: noon(1) },
  { id: 'cat-other', name: 'Other', icon: '📎', color: '#8FA0AC', isDefault: true, order: 3, createdAt: noon(1) },
]
store.set('hisaab:categories', JSON.stringify(OLD_CATEGORIES))
store.set('hisaab:expenses', JSON.stringify([
  { id: 'e1', date: noon(2), amount: 1200, categoryId: 'cat-bike', note: 'Mobiloil', source: 'manual', createdAt: noon(2) },
  { id: 'e2', date: noon(3), amount: 2000, categoryId: 'cat-fuel', note: 'Fuel', source: 'manual', createdAt: noon(3) },
  { id: 'e3', date: noon(4), amount: 300, categoryId: 'cat-food', note: 'Lunch', source: 'manual', createdAt: noon(4) },
]))
store.set('hisaab:recurring', JSON.stringify([{ id: 'r1', name: 'Bike service', categoryId: 'cat-bike', amountMode: 'fixed', amount: 1500, dueDay: 5, leadDays: 0, endDate: null, active: true, lastConfirmedCycle: null, createdAt: noon(1) }]))
store.set('hisaab:settings', JSON.stringify({ cycleResetDay: 1, currencySymbol: '₨', theme: 'light', overallBudget: 0, categoryBudgets: { 'cat-bike': 3000 }, lastCategoryId: 'cat-bike' }))

const { nextTick } = await import('vue')
const { useCategories } = await import('../app/composables/useCategories.js')
const { useCategoryMerge } = await import('../app/composables/useCategoryMerge.js')
const { listSnapshots } = await import('../app/utils/snapshots.js')

const read = (key) => JSON.parse(store.get(`hisaab:${key}`))
const cat = useCategories()

test('a category without a group is stored exactly as before (no new field)', async () => {
  const c = cat.addCategory({ name: 'Books', icon: '📚', color: '#123456' })
  await nextTick()
  assert.deepEqual(Object.keys(read('categories').find((x) => x.id === c.id)).sort(), ['color', 'createdAt', 'icon', 'id', 'isDefault', 'name', 'order'])
  // and the stored categories from before are untouched
  for (const old of OLD_CATEGORIES) assert.deepEqual(read('categories').find((x) => x.id === old.id), old)
})

test('setting, changing and clearing a group; renaming a group and undoing it', async () => {
  cat.updateCategory('cat-fuel', { group: '  Transport ' })
  cat.updateCategory('cat-bike', { group: 'transport' })
  await nextTick()
  assert.equal(read('categories').find((x) => x.id === 'cat-fuel').group, 'Transport')
  const changed = cat.renameGroup('TRANSPORT', 'Bike & fuel')
  assert.deepEqual(changed, [{ id: 'cat-fuel', group: 'Transport' }, { id: 'cat-bike', group: 'transport' }])
  await nextTick()
  assert.deepEqual(read('categories').filter((x) => x.group).map((x) => x.group), ['Bike & fuel', 'Bike & fuel'])
  cat.restoreGroups(changed)
  await nextTick()
  assert.equal(read('categories').find((x) => x.id === 'cat-bike').group, 'transport')
  // clearing removes the field again
  const ungrouped = cat.renameGroup('transport', '')
  assert.equal(ungrouped.length, 2)
  await nextTick()
  assert.ok(read('categories').every((x) => !('group' in x)))
  assert.equal(cat.renameGroup('', 'x').length, 0)
})

test('merge: a safety snapshot first, then expenses, the recurring payment, the budget and the last category move; Undo puts it back', async () => {
  const merger = useCategoryMerge()
  const plan = merger.plan('cat-bike', 'cat-fuel')
  assert.equal(plan.expenses, 1)
  assert.equal(plan.recurring, 1)
  const before = (await listSnapshots()).length
  const undo = await merger.merge('cat-bike', 'cat-fuel')
  const snaps = await listSnapshots()
  assert.equal(snaps.length, before + 1)
  assert.equal(snaps[0].reason, 'Before merging "Bike work" into "Fuel"')
  assert.ok(snaps[0].backup.data.categories.some((c) => c.id === 'cat-bike')) // the snapshot holds the state before the merge
  await nextTick()
  assert.equal(read('expenses').find((e) => e.id === 'e1').categoryId, 'cat-fuel')
  assert.equal(read('recurring')[0].categoryId, 'cat-fuel')
  assert.deepEqual(read('settings').categoryBudgets, { 'cat-fuel': 3000 })
  assert.equal(read('settings').lastCategoryId, 'cat-fuel')
  assert.ok(!read('categories').some((c) => c.id === 'cat-bike'))
  assert.equal(read('expenses').length, 3)

  merger.undo(undo)
  await nextTick()
  assert.equal(read('expenses').find((e) => e.id === 'e1').categoryId, 'cat-bike')
  assert.equal(read('recurring')[0].categoryId, 'cat-bike')
  assert.deepEqual(read('settings').categoryBudgets, { 'cat-bike': 3000 })
  assert.equal(read('settings').lastCategoryId, 'cat-bike')
  assert.deepEqual(read('categories').find((c) => c.id === 'cat-bike'), OLD_CATEGORIES[2])
})

test('merge refuses the default category, and asks before going on without a snapshot', async () => {
  const merger = useCategoryMerge()
  await assert.rejects(() => merger.merge('cat-other', 'cat-food'), /default category/)
  const realOpen = indexedDB.open
  indexedDB.open = () => {
    throw new Error('blocked')
  }
  try {
    assert.equal(await merger.merge('cat-bike', 'cat-food', { confirmWithoutSnapshot: () => false }), null)
    assert.ok(read('categories').some((c) => c.id === 'cat-bike')) // nothing happened
    const undo = await merger.merge('cat-bike', 'cat-food', { confirmWithoutSnapshot: () => true })
    assert.ok(undo)
    merger.undo(undo)
  } finally {
    indexedDB.open = realOpen
  }
})
