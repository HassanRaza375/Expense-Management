// Quick add: the helpers behind the "Add expense" sheet that opens from anywhere. Pure: no Vue, no storage.
// Logging that takes too many taps is why people stop tracking (docs/DECISIONS.md D69), so the sheet offers the person's own
// frequent purchases as one-tap picks and fills in the category from earlier entries with the same note.
import { localDayKey, addDays, isRefund } from './reporting.js'
import { normalizeNote, median } from './insightEngine.js'

const round2 = (n) => Math.round(n * 100) / 100

/**
 * Frequent everyday purchases of the last `days` days, most frequent first (the most recent breaks a tie): the same note in the same
 * category at least twice. Each: { key, note (the spelling used most), categoryId, amount (the median), count }. Refunds and what
 * recurring payments or bills created are left out: those are not typed in.
 */
export function quickPicks(expenses, { now = new Date(), days = 60, limit = 6 } = {}) {
  const today = localDayKey(now)
  const from = addDays(today, -(days - 1))
  const groups = new Map()
  for (const e of Array.isArray(expenses) ? expenses : []) {
    if (!e || isRefund(e) || (e.source && e.source !== 'manual')) continue
    const k = localDayKey(e.date)
    if (k === null || k < from || k > today) continue
    const note = normalizeNote(e.note)
    if (note.length < 2) continue
    const key = `${note}|${e.categoryId ?? ''}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { key, categoryId: e.categoryId ?? null, amounts: [], last: k, spellings: new Map() }))
    g.amounts.push(Number(e.amount) || 0)
    if (k > g.last) g.last = k
    const spelling = String(e.note).trim()
    g.spellings.set(spelling, (g.spellings.get(spelling) || 0) + 1)
  }
  return [...groups.values()]
    .filter((g) => g.amounts.length >= 2)
    .sort((a, b) => b.amounts.length - a.amounts.length || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
    .slice(0, limit)
    .map((g) => ({
      key: g.key,
      note: [...g.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
      categoryId: g.categoryId,
      amount: round2(median(g.amounts)),
      count: g.amounts.length,
    }))
}

/**
 * The category the person used before for a note like this one, or null: the most frequent category among earlier entries with the
 * same note (compared loosely: case, punctuation and emoji do not matter); failing that, among notes that start with it (3+ letters
 * typed). A tie goes to the category used most recently.
 */
export function suggestCategory(note, expenses) {
  const typed = normalizeNote(note)
  if (typed.length < 2) return null
  const tally = (match) => {
    const counts = new Map()
    for (const e of Array.isArray(expenses) ? expenses : []) {
      if (!e?.categoryId || isRefund(e)) continue
      const n = normalizeNote(e.note)
      if (!n || !match(n)) continue
      const c = counts.get(e.categoryId) || { n: 0, last: '' }
      c.n++
      const k = localDayKey(e.date) || ''
      if (k > c.last) c.last = k
      counts.set(e.categoryId, c)
    }
    const best = [...counts.entries()].sort((a, b) => b[1].n - a[1].n || (a[1].last < b[1].last ? 1 : -1))[0]
    return best ? best[0] : null
  }
  return tally((n) => n === typed) ?? (typed.length >= 3 ? tally((n) => n.startsWith(typed)) : null)
}

/** The categories used most in the last `days` days, most used first (for the sheet's category chips). */
export function frequentCategories(expenses, { now = new Date(), days = 60 } = {}) {
  const today = localDayKey(now)
  const from = addDays(today, -(days - 1))
  const counts = new Map()
  for (const e of Array.isArray(expenses) ? expenses : []) {
    const k = localDayKey(e?.date)
    if (!e?.categoryId || k === null || k < from || k > today) continue
    counts.set(e.categoryId, (counts.get(e.categoryId) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}
