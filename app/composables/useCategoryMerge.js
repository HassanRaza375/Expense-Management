// Merging categories from the Categories page: a safety snapshot first, then utils/categoryMerge.js on the live state, and an Undo.
// Imported only by the Categories page (a lazy chunk), so it never loads before the startup data check (CLAUDE.md, module-load order).
import { useCategories } from './useCategories.js'
import { useExpenses } from './useExpenses.js'
import { useRecurring } from './useRecurring.js'
import { useSettings } from './useSettings.js'
import { saveSnapshot } from '../utils/snapshots.js'
import { planMerge, applyMerge, undoMerge } from '../utils/categoryMerge.js'

export function useCategoryMerge() {
  const { categories } = useCategories()
  const { expenses } = useExpenses()
  const { recurring } = useRecurring()
  const { settings } = useSettings()
  const live = { categories, expenses, recurring, settings }

  /** What the merge would move (for the confirmation). */
  const plan = (fromId, toId) => planMerge({ fromId, toId, ...live })

  /**
   * Saves a snapshot, then merges. If the snapshot cannot be saved, `confirmWithoutSnapshot()` decides (Undo is still offered).
   * Returns the Undo record, or null when the person chose not to go ahead.
   */
  async function merge(fromId, toId, { confirmWithoutSnapshot = () => false } = {}) {
    const p = plan(fromId, toId)
    if (!p.ok) throw new Error(p.reason === 'default' ? 'The default category cannot be merged away' : 'These categories cannot be merged')
    try {
      await saveSnapshot(`Before merging "${p.fromName}" into "${p.toName}"`)
    } catch {
      if (!confirmWithoutSnapshot()) return null
    }
    return applyMerge(p, live)
  }

  const undo = (record) => undoMerge(record, live)

  return { plan, merge, undo }
}
