// Hiding sections from the menu and the Get started marker (app/utils/sections.js, useSettings): settings keep their old shape until
// something is hidden, and only known optional sections can be hidden (D74).
import { test } from 'node:test'
import assert from 'node:assert/strict'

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
const OLD = { cycleResetDay: 1, currencySymbol: '₨', theme: 'light', overallBudget: 0, categoryBudgets: {} }
store.set('hisaab:settings', JSON.stringify(OLD))

const { nextTick } = await import('vue')
const { cleanHidden, OPTIONAL_SECTIONS } = await import('../app/utils/sections.js')
const { useSettings } = await import('../app/composables/useSettings.js')
const read = () => JSON.parse(store.get('hisaab:settings'))

test('cleanHidden: known optional sections only, once each, in menu order', () => {
  assert.deepEqual(cleanHidden(['/vault', '/expenses', '/vault', '/bills', 'junk']), ['/bills', '/vault'])
  assert.deepEqual(cleanHidden(undefined), [])
  assert.ok(!OPTIONAL_SECTIONS.some((s) => ['/dashboard', '/expenses', '/settings', '/categories'].includes(s.path)))
})

test('hiding and showing sections; the field exists only while something is hidden', async () => {
  const s = useSettings()
  assert.equal('hiddenSections' in s.settings, false)
  s.setHiddenSections(['/vehicles', '/dashboard'])
  await nextTick()
  assert.deepEqual(read().hiddenSections, ['/vehicles'])
  assert.equal(s.isHidden('/vehicles'), true)
  assert.equal(s.isHidden('/expenses'), false)
  s.setHiddenSections([])
  await nextTick()
  assert.equal('hiddenSections' in read(), false)
})

test('Get started: absent until finished, then true; nothing else in settings changes', async () => {
  const s = useSettings()
  assert.equal(s.settings.setupDone, undefined)
  s.markSetupDone()
  await nextTick()
  const saved = read()
  assert.equal(saved.setupDone, true)
  for (const [k, v] of Object.entries(OLD)) assert.deepEqual(saved[k], v)
})
