// Names the admin panel can show for a category id without reading anyone's records (D54, D73). The app's default categories have
// fixed ids, so their names are known; a category a person made has a random id and its name lives only in their own records, so it
// stays "Custom category" (with the end of its id, to tell several apart).
const DEFAULT_NAMES = {
  'cat-food': 'Food',
  'cat-bills': 'Bills',
  'cat-travel': 'Travel',
  'cat-health': 'Health/Vitamins',
  'cat-gym': 'Gym',
  'cat-shopping': 'Shopping',
  'cat-other': 'Other',
}

export function adminCategoryName(id) {
  if (id === null || id === undefined || id === '') return 'No category'
  if (DEFAULT_NAMES[id]) return DEFAULT_NAMES[id]
  return `Custom category …${String(id).slice(-4)}`
}
