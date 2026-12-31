// The sections a person can hide from the menu when they do not use them (redesign phase 6, D74). The daily pages (Dashboard,
// Expenses, Income, Recurring, Reports, Budget, Categories, Settings) always stay. A hidden page is still there: its address works,
// nothing is deleted, and showing it again brings it back as it was.
export const OPTIONAL_SECTIONS = [
  { path: '/bills', label: 'Bills', hint: 'Electricity, gas, water' },
  { path: '/accounts', label: 'Accounts', hint: 'Bank, cash and wallet balances' },
  { path: '/net-worth', label: 'Net worth', hint: 'Everything you own and owe' },
  { path: '/goals', label: 'Goals', hint: 'Saving towards something' },
  { path: '/investments', label: 'Investments', hint: 'Funds and their value' },
  { path: '/assets', label: 'Assets', hint: 'Things you own' },
  { path: '/lending', label: 'Lending', hint: 'Money lent or borrowed' },
  { path: '/vehicles', label: 'Vehicles', hint: 'Fuel and maintenance' },
  { path: '/vault', label: 'Vault', hint: 'Encrypted notes' },
]
const OPTIONAL = new Set(OPTIONAL_SECTIONS.map((s) => s.path))

/** Only known optional paths, each once, in a stable order (whatever is stored). */
export function cleanHidden(paths) {
  const wanted = new Set(Array.isArray(paths) ? paths : [])
  return OPTIONAL_SECTIONS.map((s) => s.path).filter((p) => wanted.has(p) && OPTIONAL.has(p))
}
