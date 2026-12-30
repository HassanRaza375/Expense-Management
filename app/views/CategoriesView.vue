<script setup>
import { computed, reactive, ref } from 'vue'
import { Plus, ArrowUp, ArrowDown, Layers } from '@lucide/vue'
import { useCategories } from '../composables/useCategories.js'
import { useExpenses } from '../composables/useExpenses.js'
import { useRecurring } from '../composables/useRecurring.js'
import { useSettings } from '../composables/useSettings.js'
import { useCategoryMerge } from '../composables/useCategoryMerge.js'
import { groupsOf, groupKey, MAX_GROUP_LENGTH } from '../utils/categoryGroups.js'
import { formatCurrency } from '../utils/currency.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Label } from '@/components/ui/label/index.js'
import { Badge } from '@/components/ui/badge/index.js'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog/index.js'
import { toast } from '@/components/ui/sonner/index.js'

// Categories, shown in their groups. A group is a name a category carries (utils/categoryGroups.js); merging moves everything that
// uses a category into another one behind a safety snapshot, with Undo (utils/categoryMerge.js, D68). Deleting a category that is in
// use goes through the same merge, so nothing is ever left pointing at a category that is gone.
const { categories, sorted, addCategory, updateCategory, renameGroup, restoreGroups, reorder, deleteCategory, restoreCategory } = useCategories()
const { expenses } = useExpenses()
const { recurring } = useRecurring()
const { settings } = useSettings()
const merger = useCategoryMerge()
const money = (n) => formatCurrency(n, settings.currencySymbol)

// ---- what uses each category (for the row text and to know whether a delete needs a merge)
const counts = computed(() => {
  const m = new Map()
  for (const e of expenses) m.set(e.categoryId, (m.get(e.categoryId) || 0) + 1)
  return m
})
const recurringCounts = computed(() => {
  const m = new Map()
  for (const t of recurring) m.set(t.categoryId, (m.get(t.categoryId) || 0) + 1)
  return m
})
const hasBudget = (id) => Object.prototype.hasOwnProperty.call(settings.categoryBudgets || {}, id)
const inUse = (id) => (counts.value.get(id) || 0) > 0 || (recurringCounts.value.get(id) || 0) > 0 || hasBudget(id)
function usageText(id) {
  const n = counts.value.get(id) || 0
  const r = recurringCounts.value.get(id) || 0
  const parts = [n ? `${n} ${n === 1 ? 'entry' : 'entries'}` : 'No entries']
  if (r) parts.push(`${r} recurring`)
  return parts.join(' · ')
}

// ---- sections: each group, then the categories in no group
const sections = computed(() => {
  const all = sorted()
  const out = groupsOf(all).map((g) => ({ key: g.key, name: g.name, items: all.filter((c) => groupKey(c.group) === g.key) }))
  const loose = all.filter((c) => !groupKey(c.group))
  if (loose.length) out.push({ key: '', name: '', items: loose })
  return out
})
const anyGroup = computed(() => sections.value.some((s) => s.name))
const groupNames = computed(() => groupsOf(categories).map((g) => g.name))

// moving up and down swaps two neighbours of the same section in the overall order
function move(section, idx, dir) {
  const other = section.items[idx + dir]
  if (!other) return
  const ids = sorted().map((c) => c.id)
  const a = ids.indexOf(section.items[idx].id)
  const b = ids.indexOf(other.id)
  ;[ids[a], ids[b]] = [ids[b], ids[a]]
  reorder(ids)
}

// ---- add / edit
const modalOpen = ref(false)
const editingId = ref(null)
const error = ref('')
const form = reactive({ name: '', icon: '🏷️', color: '#4A9498', group: '' })

function openAdd(group = '') {
  editingId.value = null
  Object.assign(form, { name: '', icon: '🏷️', color: '#4A9498', group })
  error.value = ''
  modalOpen.value = true
}
function openEdit(cat) {
  editingId.value = cat.id
  Object.assign(form, { name: cat.name, icon: cat.icon, color: cat.color, group: cat.group || '' })
  error.value = ''
  modalOpen.value = true
}
function submit() {
  error.value = ''
  try {
    const fields = { name: form.name, icon: form.icon, color: form.color, group: form.group }
    if (editingId.value) updateCategory(editingId.value, fields)
    else addCategory(fields)
    modalOpen.value = false
  } catch (e) {
    error.value = e.message
  }
}

// ---- groups: rename (a name another group has joins the two) and ungroup, both with Undo
const groupDialog = reactive({ open: false, name: '', value: '' })
function openRename(section) {
  Object.assign(groupDialog, { open: true, name: section.name, value: section.name })
}
function saveRename() {
  const changed = renameGroup(groupDialog.name, groupDialog.value)
  groupDialog.open = false
  if (changed.length) toast(groupDialog.value.trim() ? `Group renamed to "${groupDialog.value.trim()}"` : `"${groupDialog.name}" ungrouped`, { action: { label: 'Undo', onClick: () => restoreGroups(changed) } })
}
function ungroup(section) {
  const changed = renameGroup(section.name, '')
  if (changed.length) toast(`"${section.name}" ungrouped`, { action: { label: 'Undo', onClick: () => restoreGroups(changed) } })
}

// ---- merge (and delete of a category in use)
const mergeDialog = reactive({ open: false, fromId: '', toId: '', reason: 'merge', busy: false, error: '' })
const mergePlan = computed(() => (mergeDialog.open && mergeDialog.fromId && mergeDialog.toId ? merger.plan(mergeDialog.fromId, mergeDialog.toId) : null))
const mergeFrom = computed(() => categories.find((c) => c.id === mergeDialog.fromId) || null)
const mergeTargets = computed(() => sorted().filter((c) => c.id !== mergeDialog.fromId))
const mergeTo = computed(() => categories.find((c) => c.id === mergeDialog.toId) || null)
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
// the confirmation, in plain sentences: only what will really move
const mergeLines = computed(() => {
  const p = mergePlan.value
  if (!p?.ok) return []
  const lines = []
  const parts = [p.expenses ? plural(p.expenses, 'expense', 'expenses') : '', p.refunds ? plural(p.refunds, 'refund', 'refunds') : ''].filter(Boolean)
  lines.push(parts.length ? `${parts.join(' and ')} ${p.expenses + p.refunds === 1 ? 'moves' : 'move'} to ${p.toName}` : 'No expenses to move')
  if (p.recurring) lines.push(`${plural(p.recurring, 'recurring payment', 'recurring payments')} ${p.recurring === 1 ? 'moves' : 'move'} too`)
  if (p.budgetFrom !== null) lines.push(`Its budget of ${money(p.budgetFrom)} is added to ${p.toName}'s: ${money(p.budgetMerged)} in all`)
  // a merge can take records into, or out of, a group: say so
  const fromGroup = mergeFrom.value?.group || ''
  const toGroup = mergeTo.value?.group || ''
  if (groupKey(toGroup) !== groupKey(fromGroup)) {
    if (toGroup) lines.push(`${p.toName} is in the group "${toGroup}", so they count there from now on`)
    else lines.push(`${p.toName} is not in the group "${fromGroup}", so they no longer count there`)
  }
  lines.push(`"${p.fromName}" is then removed`)
  return lines
})

function openMerge(cat, reason = 'merge') {
  // a sensible first choice: another category of the same group, else the default "Other"
  const sameGroup = groupKey(cat.group) ? sorted().find((c) => c.id !== cat.id && groupKey(c.group) === groupKey(cat.group)) : null
  const fallback = sorted().find((c) => c.isDefault && c.id !== cat.id) || sorted().find((c) => c.id !== cat.id)
  Object.assign(mergeDialog, { open: true, fromId: cat.id, toId: (sameGroup || fallback)?.id || '', reason, busy: false, error: '' })
}
async function confirmMerge() {
  const plan = mergePlan.value
  if (!plan?.ok || mergeDialog.busy) return
  mergeDialog.busy = true
  mergeDialog.error = ''
  try {
    const undo = await merger.merge(plan.fromId, plan.toId, {
      confirmWithoutSnapshot: () => window.confirm('A safety snapshot could not be saved. Merge anyway? (Undo is still available right after.)'),
    })
    if (!undo) return
    mergeDialog.open = false
    const moved = undo.expenseIds.length
    toast(`"${plan.fromName}" merged into "${plan.toName}"`, {
      description: `${moved} ${moved === 1 ? 'entry' : 'entries'} moved${undo.recurringIds.length ? `, and ${undo.recurringIds.length} recurring` : ''}.`,
      action: {
        label: 'Undo',
        onClick: () => {
          merger.undo(undo)
          toast(`"${plan.fromName}" is back`)
        },
      },
    })
  } catch (e) {
    mergeDialog.error = e.message
  } finally {
    mergeDialog.busy = false
  }
}

function attemptDelete(cat) {
  if (cat.isDefault) return
  if (inUse(cat.id)) {
    openMerge(cat, 'delete')
    return
  }
  const removed = deleteCategory(cat.id, expenses)
  if (removed) toast(`"${cat.name}" deleted`, { action: { label: 'Undo', onClick: () => restoreCategory(removed) } })
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-5" data-testid="categories-page">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="m-0 font-display text-xl">Categories</h2>
      <Button data-testid="add-category" @click="openAdd()"><Plus class="h-4 w-4" aria-hidden="true" /> Add category</Button>
    </div>

    <Card v-if="!anyGroup">
      <CardContent class="flex items-start gap-3 p-4 text-sm">
        <Layers class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p class="m-0 text-muted-foreground">Give categories a <strong class="text-foreground">group</strong> (Edit, then Group) to see them added together in your reports, for example Transport = Fuel + Bike work + Travel. Two categories that mean the same thing can be <strong class="text-foreground">merged</strong> into one.</p>
      </CardContent>
    </Card>

    <section v-for="s in sections" :key="s.key || '__none'" class="flex flex-col gap-2" :aria-labelledby="'cat-sec-' + (s.key || 'none')" :data-testid="s.name ? 'group-section' : 'ungrouped-section'">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 :id="'cat-sec-' + (s.key || 'none')" class="m-0 flex items-center gap-2 text-sm font-semibold">
          <Layers v-if="s.name" class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {{ s.name || (anyGroup ? 'Not in a group' : 'All categories') }}
          <span class="text-xs font-normal text-muted-foreground">{{ s.items.length }} {{ s.items.length === 1 ? 'category' : 'categories' }}</span>
        </h3>
        <div v-if="s.name" class="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" data-testid="group-add" @click="openAdd(s.name)">Add to group</Button>
          <Button variant="ghost" size="sm" data-testid="group-rename" @click="openRename(s)">Rename</Button>
          <Button variant="ghost" size="sm" data-testid="group-ungroup" @click="ungroup(s)">Ungroup</Button>
        </div>
      </div>

      <Card v-for="(cat, idx) in s.items" :key="cat.id" data-testid="category-row" :data-name="cat.name">
        <CardContent class="flex flex-wrap items-center gap-3 p-3">
          <span class="text-lg" :style="{ color: cat.color }" aria-hidden="true">{{ cat.icon }}</span>
          <div class="min-w-0 flex-1 basis-32">
            <div class="flex items-center gap-2">
              <span class="truncate font-medium">{{ cat.name }}</span>
              <Badge v-if="cat.isDefault" variant="secondary">default</Badge>
            </div>
            <div class="text-xs text-muted-foreground">{{ usageText(cat.id) }}<template v-if="hasBudget(cat.id)"> · budget {{ money(settings.categoryBudgets[cat.id]) }}</template></div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="flex gap-0.5">
              <Button variant="outline" size="icon" class="h-7 w-7" :disabled="idx === 0" :aria-label="`Move ${cat.name} up`" @click="move(s, idx, -1)"><ArrowUp class="h-3.5 w-3.5" aria-hidden="true" /></Button>
              <Button variant="outline" size="icon" class="h-7 w-7" :disabled="idx === s.items.length - 1" :aria-label="`Move ${cat.name} down`" @click="move(s, idx, 1)"><ArrowDown class="h-3.5 w-3.5" aria-hidden="true" /></Button>
            </div>
            <Button variant="outline" size="sm" :aria-label="`Edit ${cat.name}`" @click="openEdit(cat)">Edit</Button>
            <Button variant="outline" size="sm" :disabled="cat.isDefault" :aria-label="`Merge ${cat.name} into another category`" data-testid="merge-button" @click="openMerge(cat)">Merge</Button>
            <Button variant="destructive" size="sm" :disabled="cat.isDefault" :aria-label="`Delete ${cat.name}`" data-testid="delete-button" @click="attemptDelete(cat)">Delete</Button>
          </div>
        </CardContent>
      </Card>
    </section>

    <!-- add / edit -->
    <Dialog :open="modalOpen" @update:open="(v) => !v && (modalOpen = false)">
      <DialogContent class="max-w-sm">
        <DialogHeader>
          <DialogTitle>{{ editingId ? 'Edit category' : 'Add category' }}</DialogTitle>
        </DialogHeader>
        <form class="flex flex-col gap-3" @submit.prevent="submit">
          <div class="flex flex-col gap-1.5">
            <Label for="cat-name">Name</Label>
            <Input id="cat-name" v-model="form.name" type="text" placeholder="e.g. Groceries" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="cat-icon">Icon (emoji)</Label>
            <Input id="cat-icon" v-model="form.icon" type="text" maxlength="4" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="cat-color">Color</Label>
            <Input id="cat-color" v-model="form.color" type="color" class="h-9 p-1" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="cat-group">Group (optional)</Label>
            <Input id="cat-group" v-model="form.group" type="text" list="cat-group-options" :maxlength="MAX_GROUP_LENGTH" placeholder="e.g. Transport" data-testid="group-input" />
            <datalist id="cat-group-options"><option v-for="g in groupNames" :key="g" :value="g" /></datalist>
            <p class="m-0 text-xs text-muted-foreground">Categories with the same group are added together in reports. Leave it empty for none.</p>
          </div>
          <p v-if="error" class="m-0 text-sm text-destructive" role="alert">{{ error }}</p>
          <DialogFooter>
            <Button type="button" variant="ghost" @click="modalOpen = false">Cancel</Button>
            <Button type="submit" data-testid="category-save">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <!-- rename a group -->
    <Dialog :open="groupDialog.open" @update:open="(v) => !v && (groupDialog.open = false)">
      <DialogContent class="max-w-sm">
        <DialogHeader>
          <DialogTitle>Rename "{{ groupDialog.name }}"</DialogTitle>
          <DialogDescription>Every category in the group gets the new name. A name another group already has puts the two together.</DialogDescription>
        </DialogHeader>
        <form class="flex flex-col gap-3" @submit.prevent="saveRename">
          <div class="flex flex-col gap-1.5">
            <Label for="group-new-name">Group name</Label>
            <Input id="group-new-name" v-model="groupDialog.value" type="text" list="cat-group-options" :maxlength="MAX_GROUP_LENGTH" data-testid="group-name-input" />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" @click="groupDialog.open = false">Cancel</Button>
            <Button type="submit" data-testid="group-rename-save">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <!-- merge, or delete a category in use -->
    <Dialog :open="mergeDialog.open" @update:open="(v) => !v && !mergeDialog.busy && (mergeDialog.open = false)">
      <DialogContent class="max-w-md">
        <DialogHeader>
          <DialogTitle>{{ mergeDialog.reason === 'delete' ? `"${mergeFrom?.name}" is in use` : `Merge "${mergeFrom?.name}"` }}</DialogTitle>
          <DialogDescription>
            {{ mergeDialog.reason === 'delete' ? 'Before it can be deleted, everything that uses it moves to another category.' : 'Everything in it moves to the category you choose, and then it is removed.' }}
          </DialogDescription>
        </DialogHeader>
        <div class="flex flex-col gap-1.5">
          <Label for="merge-target">Move everything to</Label>
          <select id="merge-target" v-model="mergeDialog.toId" class="h-9 rounded-md border border-input bg-transparent px-2 text-sm" data-testid="merge-target">
            <option v-for="c in mergeTargets" :key="c.id" :value="c.id">{{ c.icon }} {{ c.name }}{{ c.group ? ` (${c.group})` : '' }}</option>
          </select>
        </div>
        <ul v-if="mergeLines.length" class="m-0 flex list-disc flex-col gap-1 pl-5 text-sm" data-testid="merge-summary">
          <li v-for="line in mergeLines" :key="line">{{ line }}</li>
        </ul>
        <p class="m-0 text-xs text-muted-foreground">A safety copy of your data is saved first, and you can undo right after.</p>
        <p v-if="mergeDialog.error" class="m-0 text-sm text-destructive" role="alert">{{ mergeDialog.error }}</p>
        <DialogFooter>
          <Button variant="ghost" :disabled="mergeDialog.busy" @click="mergeDialog.open = false">Cancel</Button>
          <Button :disabled="!mergePlan?.ok || mergeDialog.busy" data-testid="merge-confirm" @click="confirmMerge">
            {{ mergeDialog.busy ? 'Merging…' : mergeDialog.reason === 'delete' ? 'Move and delete' : 'Merge' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
