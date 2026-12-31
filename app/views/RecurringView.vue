<script setup>
import { reactive, ref, computed } from 'vue'
import { Plus, Pause, Play, Trash2, Pencil } from '@lucide/vue'
import { useRecurring } from '../composables/useRecurring.js'
import { useCategories } from '../composables/useCategories.js'
import { useSettings } from '../composables/useSettings.js'
import { useAccounts } from '../composables/useAccounts.js'
import { initialAccountId } from '../utils/accountsView.js'
import AccountPicker from '../components/AccountPicker.vue'
import { toInputDate } from '../utils/date.js'
import { currentCycle, localDayKey, formatDayKey } from '../utils/reporting.js'
import { recurringCost } from '../utils/spending.js'
import { toast } from '@/components/ui/sonner/index.js'
import { toDateCycle, sanitizeResetDay } from '../utils/budgetMath.js'
import { formatCurrency } from '../utils/currency.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Label } from '@/components/ui/label/index.js'
import { Badge } from '@/components/ui/badge/index.js'
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select/index.js'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog/index.js'

const { recurring, addTemplate, updateTemplate, togglePause, deleteTemplate, restoreTemplate, sortedByDueDate, effectiveDueDate, getPending } = useRecurring()
const { sorted } = useCategories()
const { settings } = useSettings()
const { store: accountStore } = useAccounts()

const cycle = computed(() => toDateCycle(currentCycle(new Date(), sanitizeResetDay(settings.cycleResetDay))))
const list = computed(() => sortedByDueDate(cycle.value).concat(recurring.filter((r) => !r.active)))
// plain words for each row (redesign phase 2, D70): the next date, and whether this cycle's payment is done
const cost = computed(() => recurringCost(recurring))
const pendingIds = computed(() => new Set(getPending(cycle.value).map((t) => t.id)))
const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th')
function statusOf(tpl) {
  if (!tpl.active) return { text: 'Paused', variant: 'secondary' }
  if (pendingIds.value.has(tpl.id)) return { text: 'To confirm', variant: 'warn' }
  const cycleStart = cycle.value.start.toISOString().slice(0, 10)
  if (tpl.lastConfirmedCycle === cycleStart) return { text: 'Done this cycle', variant: 'good' }
  return { text: 'Next ' + formatDayKey(localDayKey(effectiveDueDate(tpl, cycle.value.start)), { year: false }), variant: 'outline' }
}
function remove(tpl) {
  const removed = deleteTemplate(tpl.id)
  if (removed) toast(`"${tpl.name}" deleted`, { action: { label: 'Undo', onClick: () => restoreTemplate(removed) } })
}

const modalOpen = ref(false)
const editingId = ref(null)

const form = reactive({
  name: '',
  categoryId: '',
  amountMode: 'fixed',
  amount: '',
  dueDay: 1,
  leadDays: 0,
  endDate: '',
  accountId: '', // the account this is paid from; '' = the default account when confirmed (if any)
})

function resetForm() {
  form.name = ''
  form.categoryId = sorted()[0]?.id || ''
  form.amountMode = 'fixed'
  form.amount = ''
  form.dueDay = 1
  form.leadDays = 0
  form.endDate = ''
  form.accountId = initialAccountId(accountStore, { mode: 'create', defaultAccountId: '' }) // none: confirm falls back to the default account
}

function openAdd() {
  editingId.value = null
  resetForm()
  modalOpen.value = true
}

function openEdit(tpl) {
  editingId.value = tpl.id
  form.name = tpl.name
  form.categoryId = tpl.categoryId
  form.amountMode = tpl.amountMode
  form.amount = tpl.amount || ''
  form.dueDay = tpl.dueDay
  form.leadDays = tpl.leadDays
  form.endDate = tpl.endDate ? toInputDate(tpl.endDate) : ''
  form.accountId = initialAccountId(accountStore, { mode: 'edit', current: tpl.accountId })
  modalOpen.value = true
}

function submit() {
  const payload = {
    name: form.name,
    categoryId: form.categoryId,
    amountMode: form.amountMode,
    amount: form.amount,
    dueDay: form.dueDay,
    leadDays: form.leadDays,
    endDate: form.endDate ? new Date(form.endDate).toISOString() : null,
  }
  if (accountStore.accounts.length) payload.accountId = form.accountId // only when the picker was shown
  if (editingId.value) {
    updateTemplate(editingId.value, {
      ...payload,
      amount: payload.amountMode === 'fixed' ? Number(payload.amount) || 0 : null,
    })
  } else {
    addTemplate(payload)
  }
  modalOpen.value = false
}

function categoryFor(id) {
  return sorted().find((c) => c.id === id) || {}
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="m-0 font-display text-xl">Recurring payments</h2>
        <p class="m-0 text-sm text-muted-foreground">Rent, fees and subscriptions: added once, confirmed with one tap each cycle.</p>
      </div>
      <Button data-testid="add-recurring" @click="openAdd"><Plus class="h-4 w-4" aria-hidden="true" /> Add recurring</Button>
    </div>
    <p v-if="cost.fixedCount || cost.variableCount" class="m-0 text-sm" data-testid="recurring-total">
      <span class="amount font-semibold">{{ formatCurrency(cost.monthly, settings.currencySymbol) }}</span> a month,
      <span class="amount">{{ formatCurrency(cost.yearly, settings.currencySymbol) }}</span> a year<template v-if="cost.variableCount">, plus {{ cost.variableCount }} with a changing amount</template>
    </p>

    <Card v-if="!list.length">
      <CardContent class="p-8 text-center text-muted-foreground">
        No recurring expenses yet. Add rent, gym, or bills to get reminded each cycle.
      </CardContent>
    </Card>

    <div class="flex flex-col gap-2">
      <Card v-for="tpl in list" :key="tpl.id" :class="!tpl.active && 'opacity-55'">
        <CardContent class="flex flex-wrap items-center justify-between gap-3 p-4">
          <div class="min-w-0 flex-1 basis-48">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{{ categoryFor(tpl.categoryId).icon }} {{ tpl.name }}</span>
              <Badge :variant="statusOf(tpl).variant" data-testid="recurring-status">{{ statusOf(tpl).text }}</Badge>
            </div>
            <div class="text-sm text-muted-foreground">
              <span class="amount">{{ tpl.amountMode === 'fixed' ? formatCurrency(tpl.amount, settings.currencySymbol) : 'Amount changes' }}</span>
              · every month on the {{ ordinal(tpl.dueDay) }}<template v-if="tpl.leadDays"> · reminder {{ tpl.leadDays }} {{ tpl.leadDays === 1 ? 'day' : 'days' }} before</template><template v-if="tpl.endDate"> · until {{ new Date(tpl.endDate).toLocaleDateString('en-GB') }}</template>
            </div>
          </div>
          <div class="flex gap-1">
            <Button variant="ghost" size="sm" :aria-label="'Edit ' + tpl.name" @click="openEdit(tpl)"><Pencil class="h-4 w-4" aria-hidden="true" /> Edit</Button>
            <Button variant="ghost" size="sm" :aria-label="(tpl.active ? 'Pause ' : 'Resume ') + tpl.name" @click="togglePause(tpl.id)"><component :is="tpl.active ? Pause : Play" class="h-4 w-4" aria-hidden="true" /> {{ tpl.active ? 'Pause' : 'Resume' }}</Button>
            <Button variant="ghost" size="icon" :aria-label="'Delete ' + tpl.name" title="Delete" data-testid="delete-recurring" @click="remove(tpl)"><Trash2 class="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        </CardContent>
      </Card>
    </div>

    <Dialog :open="modalOpen" @update:open="(v) => !v && (modalOpen = false)">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{{ editingId ? 'Edit recurring' : 'Add recurring' }}</DialogTitle>
          <DialogDescription class="sr-only">A repeating expense. You will be asked to confirm it each budget cycle.</DialogDescription>
        </DialogHeader>
        <div class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <Label>Name</Label>
            <Input v-model="form.name" type="text" placeholder="Rent, Gym, Electricity..." />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label>Category</Label>
            <Select v-model="form.categoryId">
              <SelectTrigger><SelectValue>{{ categoryFor(form.categoryId).icon }} {{ categoryFor(form.categoryId).name }}</SelectValue></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="cat in sorted()" :key="cat.id" :value="cat.id">{{ cat.icon }} {{ cat.name }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="flex flex-col gap-1.5">
            <Label>Is it the same amount each time?</Label>
            <Select v-model="form.amountMode">
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="fixed">Yes, a fixed amount</SelectItem>
                <SelectItem value="variable">No, it changes</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div v-if="form.amountMode === 'fixed'" class="flex flex-col gap-1.5">
            <Label>Amount</Label>
            <Input v-model="form.amount" type="number" min="0" step="0.01" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label>Day of the month it is due (1–31)</Label>
            <Input v-model="form.dueDay" type="number" min="1" max="31" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label>Remind me this many days before</Label>
            <Input v-model="form.leadDays" type="number" min="0" />
          </div>
          <AccountPicker v-model="form.accountId" />
          <div class="flex flex-col gap-1.5">
            <Label>End date (optional)</Label>
            <Input v-model="form.endDate" type="date" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" @click="modalOpen = false">Cancel</Button>
          <Button @click="submit">Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
