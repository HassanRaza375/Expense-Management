// Merging one category into another without losing anything (CLAUDE.md rules 1 and 2, D68). Pure: it works on the arrays and the
// settings object it is given: the composables' reactive state in the app, plain objects in the tests.
//
// What a category id is held by, and so what moves from `from` to `to`:
//   * expenses and refunds (`categoryId`);
//   * recurring payments (`categoryId`; a template left on a removed category would create expenses in a category that is gone);
//   * the category's budget (settings.categoryBudgets): added to the target's, since two budgets now cover one category;
//   * the form's "last category used" (settings.lastCategoryId).
// Nothing else stores one: a bill hands a category to the expense it creates, receipts, accounts and the rest never refer to one.
// Then `from` is removed. "Other" (the default, where an unknown category falls back to) can be merged into but never away.
//
// Undo puts back exactly what moved: the category with its own id (a sync delete is a tombstone that a later put brings back), the
// records that still point at `to` (one edited since keeps its new category), and the budgets as they were unless changed since.

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k)
const round2 = (n) => Math.round(n * 100) / 100
const plain = (o) => JSON.parse(JSON.stringify(o))

/**
 * What merging `fromId` into `toId` would do, for the confirmation: { ok, reason?, fromName, toName, expenses, refunds, recurring,
 * budgetFrom, budgetTo, budgetMerged, lastCategory }. `reason` is 'missing' | 'same' | 'default' when it cannot be done.
 */
export function planMerge({ fromId, toId, categories = [], expenses = [], recurring = [], settings = {} }) {
  const from = categories.find((c) => c?.id === fromId)
  const to = categories.find((c) => c?.id === toId)
  if (!from || !to) return { ok: false, reason: 'missing' }
  if (fromId === toId) return { ok: false, reason: 'same' }
  if (from.isDefault) return { ok: false, reason: 'default' }
  const moving = expenses.filter((e) => e?.categoryId === fromId)
  const budgets = settings.categoryBudgets || {}
  const budgetFrom = own(budgets, fromId) ? Number(budgets[fromId]) || 0 : null
  const budgetTo = own(budgets, toId) ? Number(budgets[toId]) || 0 : null
  return {
    ok: true,
    fromId,
    toId,
    fromName: from.name,
    toName: to.name,
    expenses: moving.filter((e) => e.kind !== 'refund').length,
    refunds: moving.filter((e) => e.kind === 'refund').length,
    recurring: recurring.filter((t) => t?.categoryId === fromId).length,
    budgetFrom,
    budgetTo,
    budgetMerged: budgetFrom === null && budgetTo === null ? null : round2((budgetFrom || 0) + (budgetTo || 0)),
    lastCategory: settings.lastCategoryId === fromId,
  }
}

/**
 * Does the merge on the given state and returns what Undo needs. Moves whatever points at `from` at this moment (a record added since
 * the plan was shown moves too: nothing may be left pointing at a removed category). Throws when it cannot be done.
 */
export function applyMerge({ fromId, toId }, { categories, expenses, recurring, settings }) {
  const check = planMerge({ fromId, toId, categories, expenses, recurring, settings })
  if (!check.ok) throw new Error(check.reason === 'default' ? 'The default category cannot be merged away' : 'These categories cannot be merged')
  const index = categories.findIndex((c) => c.id === fromId)
  const category = plain(categories[index])
  const expenseIds = []
  for (const e of expenses) {
    if (e?.categoryId !== fromId) continue
    e.categoryId = toId
    expenseIds.push(e.id)
  }
  const recurringIds = []
  for (const t of recurring) {
    if (t?.categoryId !== fromId) continue
    t.categoryId = toId
    recurringIds.push(t.id)
  }
  // budgets: touched only when one of the two has one (a merge without budgets leaves settings exactly as they were)
  const budgets = settings.categoryBudgets && typeof settings.categoryBudgets === 'object' ? settings.categoryBudgets : null
  const before = { from: own(budgets, fromId) ? budgets[fromId] : undefined, to: own(budgets, toId) ? budgets[toId] : undefined }
  if (budgets && (before.from !== undefined || before.to !== undefined)) {
    budgets[toId] = round2((Number(before.from) || 0) + (Number(before.to) || 0))
    delete budgets[fromId]
  }
  const lastCategory = settings.lastCategoryId === fromId
  if (lastCategory) settings.lastCategoryId = toId
  categories.splice(index, 1)
  return { fromId, toId, category, index, expenseIds, recurringIds, budgets: before, budgetAfter: budgets && own(budgets, toId) ? budgets[toId] : undefined, lastCategory }
}

/** Reverses applyMerge() as far as nothing has changed since. Returns how many records went back: { expenses, recurring }. */
export function undoMerge(undo, { categories, expenses, recurring, settings }) {
  if (!categories.some((c) => c.id === undo.fromId)) categories.splice(Math.min(undo.index, categories.length), 0, plain(undo.category))
  const backTo = (records, ids) => {
    const wanted = new Set(ids)
    let n = 0
    for (const r of records) {
      if (!r || !wanted.has(r.id) || r.categoryId !== undo.toId) continue
      r.categoryId = undo.fromId
      n++
    }
    return n
  }
  const result = { expenses: backTo(expenses, undo.expenseIds), recurring: backTo(recurring, undo.recurringIds) }
  const budgets = settings.categoryBudgets && typeof settings.categoryBudgets === 'object' ? settings.categoryBudgets : null
  if (!budgets) {
    // no budgets at all now: nothing to put back
  } else if (undo.budgetAfter !== undefined && budgets[undo.toId] === undo.budgetAfter) {
    // untouched since the merge: exactly as before
    if (undo.budgets.to === undefined) delete budgets[undo.toId]
    else budgets[undo.toId] = undo.budgets.to
    if (undo.budgets.from !== undefined) budgets[undo.fromId] = undo.budgets.from
  } else if (undo.budgets.from !== undefined && !own(budgets, undo.fromId)) {
    // the target's budget was changed since: keep that, and give the category its own budget back
    budgets[undo.fromId] = undo.budgets.from
  }
  if (undo.lastCategory && settings.lastCategoryId === undo.toId) settings.lastCategoryId = undo.fromId
  return result
}
