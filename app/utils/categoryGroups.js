// Category groups: an optional short name on a category (`group`) that puts it together with other categories in reports, for
// example "Transport" = Fuel + Bike work + Travel. Pure: no Vue, no storage (D68).
//
// A group is not a record of its own. It exists while at least one category carries its name, so there is no second list to keep in
// step, nothing new to store or sync, and an older copy of the app keeps the field untouched (it edits categories in place).
// Names are compared without case and extra spaces ("transport " and "Transport" are one group); the spelling shown is the one on the
// first category of the group in the categories' order.
//
// Reports work on "buckets": a grouped category's records are counted under the group's bucket id (`group:<name>`), every other
// category under its own id. Nothing in a record changes: rollUp() returns copies with the bucket id in `categoryId`, for a chart.

export const GROUP_PREFIX = 'group:'
export const MAX_GROUP_LENGTH = 40
const GREY = '#8FA0AC'

/** A group name as stored: single spaces, trimmed, at most MAX_GROUP_LENGTH characters; '' for no group. */
export function normalizeGroupName(name) {
  return String(name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_GROUP_LENGTH)
    .trim()
}

/** The comparison key of a group name ('' for no group). */
export const groupKey = (name) => normalizeGroupName(name).toLocaleLowerCase()

/** True for a group's bucket id. Category ids never start with the prefix (they are 'cat-…' or generated UUIDs). */
export const isGroupBucket = (id) => typeof id === 'string' && id.startsWith(GROUP_PREFIX)

const byOrder = (a, b) => (Number(a?.order) || 0) - (Number(b?.order) || 0)
const list = (x) => (Array.isArray(x) ? x.filter((c) => c && typeof c === 'object') : [])

/**
 * The groups, in the order of their first category: [{ id, key, name, color, categoryIds }]. A group's colour is its first
 * category's, so a chart keeps a colour people already know.
 */
export function groupsOf(categories) {
  const out = new Map()
  for (const c of list(categories).sort(byOrder)) {
    const key = groupKey(c.group)
    if (!key) continue
    if (!out.has(key)) out.set(key, { id: GROUP_PREFIX + key, key, name: normalizeGroupName(c.group), color: c.color || GREY, categoryIds: [] })
    out.get(key).categoryIds.push(c.id)
  }
  return [...out.values()]
}

export const hasGroups = (categories) => list(categories).some((c) => groupKey(c.group))

/** A function from a category id to its report bucket: the group's bucket id for a grouped category, the id itself otherwise. */
export function makeBucketer(categories) {
  const map = new Map()
  for (const c of list(categories)) {
    const key = groupKey(c.group)
    if (key) map.set(c.id, GROUP_PREFIX + key)
  }
  return (id) => map.get(id) ?? id
}

/** The same records with each grouped category's id replaced by its bucket id; everything else (amount, date, kind) untouched. */
export function rollUp(records, categories) {
  const bucket = makeBucketer(categories)
  return (Array.isArray(records) ? records : []).map((t) => {
    const id = t?.categoryId ?? null
    const b = bucket(id)
    return b === id ? t : { ...t, categoryId: b }
  })
}

/**
 * What to show for a bucket id: { id, name, color, icon, isGroup, members (names, for a group) }. A group that no longer exists, or
 * a category that was deleted, gives null (the page decides the fallback text).
 */
export function describeBucket(id, categories) {
  const cats = list(categories)
  if (isGroupBucket(id)) {
    const g = groupsOf(cats).find((x) => x.id === id)
    if (!g) return null
    return { id, name: g.name, color: g.color, icon: '', isGroup: true, members: g.categoryIds.map((cid) => cats.find((c) => c.id === cid)?.name).filter(Boolean) }
  }
  const c = cats.find((x) => x.id === id)
  return c ? { id, name: c.name, color: c.color || GREY, icon: c.icon || '', isGroup: false, members: [] } : null
}

/** The category ids a bucket stands for: a group's members, or the one category. */
export function categoryIdsOf(id, categories) {
  if (!isGroupBucket(id)) return [id]
  return groupsOf(categories).find((g) => g.id === id)?.categoryIds ?? []
}
