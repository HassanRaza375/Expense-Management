import { reactive, watch } from 'vue'
import { get, set, STORAGE_KEYS, registerState } from '../utils/storage.js'
import { cleanHidden } from '../utils/sections.js'

const defaults = {
  profileName: 'You',
  profileAvatar: '',
  currencySymbol: '₨',
  cycleResetDay: 6,
  theme: 'dark',
  overallBudget: 0,
  categoryBudgets: {}, // { [categoryId]: number }
  rollover: false,
  lastCategoryId: '', // category used for the previous new expense (pre-selected in the form)
  defaultAccountId: '', // account pre-selected when nothing else is known ('' = none)  (Phase 2)
  lastAccountId: '', // account used for the previous new record (remembered by the forms)
}

const state = reactive({ ...defaults, ...get(STORAGE_KEYS.SETTINGS, {}) })

// lets a change that arrives from the account (account mode) reach this state without a reload
registerState(STORAGE_KEYS.SETTINGS, state)

watch(
  state,
  (val) => {
    set(STORAGE_KEYS.SETTINGS, { ...val })
  },
  { deep: true }
)

export function useSettings() {
  function updateProfile({ name, avatar }) {
    if (name !== undefined) state.profileName = name
    if (avatar !== undefined) state.profileAvatar = avatar
  }

  function setCurrencySymbol(symbol) {
    state.currencySymbol = symbol || '₨'
  }

  function setCycleResetDay(day) {
    const n = Number(day)
    if (n >= 1 && n <= 31) state.cycleResetDay = n
  }

  // Sections hidden from the menu (D74). Stored only when something is hidden: settings without it keep their old shape.
  function setHiddenSections(paths) {
    const clean = cleanHidden(paths)
    if (clean.length) state.hiddenSections = clean
    else delete state.hiddenSections
  }
  const isHidden = (path) => cleanHidden(state.hiddenSections).includes(path)

  // The Dashboard's Get started card has been finished or skipped (D74); absent until then.
  function markSetupDone() {
    state.setupDone = true
  }

  function setTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark'
  }

  function toggleTheme() {
    setTheme(state.theme === 'dark' ? 'light' : 'dark')
  }

  function setOverallBudget(amount) {
    state.overallBudget = Math.max(0, Number(amount) || 0)
  }

  function setCategoryBudget(categoryId, amount) {
    state.categoryBudgets[categoryId] = Math.max(0, Number(amount) || 0)
  }

  function removeCategoryBudget(categoryId) {
    delete state.categoryBudgets[categoryId]
  }

  function setRollover(enabled) {
    state.rollover = !!enabled
  }

  function setLastCategoryId(id) {
    state.lastCategoryId = id || ''
  }

  function setDefaultAccountId(id) {
    state.defaultAccountId = id || ''
  }

  function setLastAccountId(id) {
    state.lastAccountId = id || ''
  }

  function resetAllSettings() {
    Object.assign(state, defaults)
  }

  return {
    setHiddenSections,
    isHidden,
    markSetupDone,
    settings: state,
    updateProfile,
    setCurrencySymbol,
    setCycleResetDay,
    setTheme,
    toggleTheme,
    setOverallBudget,
    setCategoryBudget,
    removeCategoryBudget,
    setRollover,
    setLastCategoryId,
    setDefaultAccountId,
    setLastAccountId,
    resetAllSettings,
  }
}
