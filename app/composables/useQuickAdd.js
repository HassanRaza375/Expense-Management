import { reactive } from 'vue'

// Whether the quick "Add expense" sheet is open. Page state only (nothing stored): any page, the phone's bottom bar, the header
// button and the N key open the same sheet (components/QuickAddDialog.vue, mounted once in the layout).
const state = reactive({ open: false })

export function useQuickAdd() {
  return {
    state,
    open: () => (state.open = true),
    close: () => (state.open = false),
  }
}
