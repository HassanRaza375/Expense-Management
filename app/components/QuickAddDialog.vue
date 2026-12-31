<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Sparkles } from '@lucide/vue'
import { useQuickAdd } from '../composables/useQuickAdd.js'
import { useExpenses } from '../composables/useExpenses.js'
import { useCategories } from '../composables/useCategories.js'
import { useSettings } from '../composables/useSettings.js'
import { useAccounts } from '../composables/useAccounts.js'
import { initialAccountId } from '../utils/accountsView.js'
import { localDayKey, localNoonISO, addDays } from '../utils/reporting.js'
import { formatCurrency, parseAmount } from '../utils/currency.js'
import { quickPicks, suggestCategory, frequentCategories } from '../utils/quickAdd.js'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Label } from '@/components/ui/label/index.js'
import { toast } from '@/components/ui/sonner/index.js'
import AccountPicker from './AccountPicker.vue'

// "Add expense" from anywhere (D69). Amount first; the person's frequent purchases as one-tap picks; the category suggested from the
// note (from their own earlier entries) or the last one used; today by default. It saves exactly what the Expenses form saves for an
// ordinary expense (local noon of the chosen day, source 'manual'), and receipts or refunds stay on the full form, one tap away.
const quick = useQuickAdd()
const router = useRouter()
const { expenses, addExpense, deleteExpense } = useExpenses()
const { sorted, findById } = useCategories()
const { settings, setLastCategoryId, setLastAccountId } = useSettings()
const { store: accountStore } = useAccounts()
const money = (n) => formatCurrency(n, settings.currencySymbol)

const amount = ref('')
const note = ref('')
const categoryId = ref('')
const chosenByHand = ref(false)
const suggested = ref(false)
const when = ref('today') // 'today' | 'yesterday' | 'other'
const otherDay = ref('')
const accountId = ref('')
const error = ref('')

const todayKey = () => localDayKey(new Date())
function defaultCategory() {
  if (settings.lastCategoryId && findById(settings.lastCategoryId)) return settings.lastCategoryId
  return sorted()[0]?.id || ''
}
function reset() {
  amount.value = ''
  note.value = ''
  categoryId.value = defaultCategory()
  chosenByHand.value = false
  suggested.value = false
  when.value = 'today'
  otherDay.value = todayKey()
  accountId.value = initialAccountId(accountStore, { mode: 'create', lastAccountId: settings.lastAccountId, defaultAccountId: settings.defaultAccountId })
  error.value = ''
}
function focusAmount() {
  nextTick(() => document.getElementById('qa-amount')?.focus())
}
watch(
  () => quick.state.open,
  (open) => {
    if (!open) return
    reset()
    focusAmount()
  }
)

const picks = computed(() => (quick.state.open ? quickPicks(expenses).filter((p) => findById(p.categoryId)) : []))
// the chips: the most used categories, always including the one chosen; the rest are in the list next to them
const chipIds = computed(() => {
  const ids = frequentCategories(expenses).filter((id) => findById(id)).slice(0, 5)
  for (const c of sorted()) if (ids.length < 5 && !ids.includes(c.id)) ids.push(c.id)
  if (categoryId.value && !ids.includes(categoryId.value)) ids.push(categoryId.value)
  return ids
})

watch(note, (text) => {
  if (chosenByHand.value) return
  const id = suggestCategory(text, expenses)
  if (id && findById(id)) {
    categoryId.value = id
    suggested.value = true
  } else if (suggested.value) {
    categoryId.value = defaultCategory()
    suggested.value = false
  }
})
function chooseCategory(id) {
  categoryId.value = id
  chosenByHand.value = true
  suggested.value = false
}
function usePick(p) {
  note.value = p.note
  amount.value = String(p.amount)
  chooseCategory(p.categoryId)
  focusAmount()
}

const dayKey = computed(() => (when.value === 'today' ? todayKey() : when.value === 'yesterday' ? addDays(todayKey(), -1) : otherDay.value || todayKey()))

function save(another = false) {
  error.value = ''
  const amt = parseAmount(amount.value)
  if (!(amt > 0)) {
    error.value = 'Enter an amount above zero.'
    focusAmount()
    return
  }
  if (!categoryId.value || !findById(categoryId.value)) {
    error.value = 'Choose a category.'
    return
  }
  try {
    const text = note.value.trim()
    const created = addExpense({ date: localNoonISO(dayKey.value), amount: amt, categoryId: categoryId.value, note: text, source: 'manual', accountId: accountId.value || undefined })
    setLastCategoryId(categoryId.value)
    setLastAccountId?.(accountId.value)
    toast(`Added ${money(amt)}${text ? ` · ${text}` : ''}`, { action: { label: 'Undo', onClick: () => deleteExpense(created.id) } })
    if (another) {
      const keepDay = when.value
      const keepOther = otherDay.value
      reset()
      when.value = keepDay
      otherDay.value = keepOther
      focusAmount()
    } else quick.close()
  } catch (e) {
    error.value = e.message
  }
}

function fullForm() {
  quick.close()
  router.push({ path: '/expenses', query: { add: '1' } })
}
</script>

<template>
  <Dialog :open="quick.state.open" @update:open="(v) => !v && quick.close()">
    <DialogContent
      class="bottom-0 left-0 top-auto w-full max-w-full translate-x-0 translate-y-0 rounded-b-none pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-2rem)] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-b-lg sm:pb-6"
    >
      <DialogHeader>
        <DialogTitle>Add expense</DialogTitle>
        <DialogDescription class="sr-only">Amount first; everything else is optional or already filled in.</DialogDescription>
      </DialogHeader>
      <form class="flex flex-col gap-4" data-testid="quick-add" @submit.prevent="save(false)">
        <div class="flex flex-col gap-1.5">
          <Label for="qa-amount">Amount</Label>
          <div class="flex items-center gap-2 rounded-md border border-input px-3 focus-within:ring-2 focus-within:ring-ring/50">
            <span class="amount text-lg text-muted-foreground" aria-hidden="true">{{ settings.currencySymbol }}</span>
            <input id="qa-amount" v-model="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0" class="amount h-12 w-full bg-transparent text-2xl font-semibold outline-none" data-testid="qa-amount" />
          </div>
        </div>

        <div v-if="picks.length" class="flex flex-col gap-1.5">
          <span id="qa-picks-label" class="text-sm font-medium">Frequent</span>
          <div class="flex flex-wrap gap-2" role="group" aria-labelledby="qa-picks-label">
            <button v-for="p in picks" :key="p.key" type="button" class="rounded-full border border-border px-3 py-1 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="qa-pick" @click="usePick(p)">
              {{ findById(p.categoryId)?.icon }} {{ p.note }} · <span class="amount">{{ money(p.amount) }}</span>
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="qa-note">What for? <span class="font-normal text-muted-foreground">(optional)</span></Label>
          <Input id="qa-note" v-model="note" type="text" autocomplete="off" maxlength="200" placeholder="e.g. Lunch" data-testid="qa-note" />
        </div>

        <div class="flex flex-col gap-1.5">
          <span id="qa-cat-label" class="flex items-center gap-1.5 text-sm font-medium">
            Category
            <span v-if="suggested" class="flex items-center gap-1 text-xs font-normal text-muted-foreground" data-testid="qa-suggested"><Sparkles class="h-3 w-3" aria-hidden="true" /> from your earlier entries</span>
          </span>
          <div class="flex flex-wrap gap-2" role="group" aria-labelledby="qa-cat-label">
            <button
              v-for="id in chipIds"
              :key="id"
              type="button"
              class="rounded-full border px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              :class="categoryId === id ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'"
              :aria-pressed="categoryId === id"
              data-testid="qa-category"
              @click="chooseCategory(id)"
            >
              {{ findById(id)?.icon }} {{ findById(id)?.name }}
            </button>
            <select
              :value="chipIds.includes(categoryId) ? '' : categoryId"
              class="h-8 rounded-full border border-border bg-transparent px-2 text-sm"
              aria-label="Another category"
              @change="(e) => e.target.value && chooseCategory(e.target.value)"
            >
              <option value="">More…</option>
              <option v-for="c in sorted()" :key="c.id" :value="c.id">{{ c.icon }} {{ c.name }}</option>
            </select>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span id="qa-day-label" class="text-sm font-medium">When</span>
          <div class="flex flex-wrap items-center gap-2" role="group" aria-labelledby="qa-day-label">
            <button v-for="d in [['today', 'Today'], ['yesterday', 'Yesterday'], ['other', 'Another day']]" :key="d[0]" type="button" class="rounded-full border px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50" :class="when === d[0] ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'" :aria-pressed="when === d[0]" @click="when = d[0]">{{ d[1] }}</button>
            <Input v-if="when === 'other'" v-model="otherDay" type="date" class="w-40" aria-label="Date" :max="todayKey()" />
          </div>
        </div>

        <AccountPicker v-model="accountId" refocus-id="qa-amount" />

        <p v-if="error" class="m-0 text-sm text-destructive" role="alert" data-testid="qa-error">{{ error }}</p>

        <div class="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="submit" size="lg" class="sm:flex-1" data-testid="qa-save">Save</Button>
          <Button type="button" variant="outline" size="lg" data-testid="qa-save-another" @click="save(true)">Save &amp; add another</Button>
        </div>
        <button type="button" class="self-center text-sm text-primary underline underline-offset-2" data-testid="qa-full-form" @click="fullForm">More options (receipt, refund, notes)</button>
      </form>
    </DialogContent>
  </Dialog>
</template>
