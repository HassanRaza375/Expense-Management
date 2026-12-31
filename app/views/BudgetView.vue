<script setup>
import { computed, ref } from 'vue'
import { Lightbulb } from '@lucide/vue'
import { useBudget } from '../composables/useBudget.js'
import { useSettings } from '../composables/useSettings.js'
import { useExpenses } from '../composables/useExpenses.js'
import { formatCurrency } from '../utils/currency.js'
import { sanitizeResetDay } from '../utils/budgetMath.js'
import { categoryPace, forecastCycle } from '../utils/insightEngine.js'
import { niceBudget } from '../utils/spending.js'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Progress } from '@/components/ui/progress/index.js'
import { Switch } from '@/components/ui/switch/index.js'

// Budgets (redesign phase 2, D70). Categories with a budget show their progress; the others are a quiet list with what they
// usually cost and a suggested budget, so a category without one never looks "over". Suggestions are the usual (median) cycle
// from the person's own records, rounded up to a round figure (utils/spending.js niceBudget).
const budget = useBudget()
const { expenses } = useExpenses()
const { settings, setOverallBudget, setCategoryBudget, removeCategoryBudget, setRollover } = useSettings()
const money = (n) => formatCurrency(n, settings.currencySymbol)
const statusTextClass = { good: 'text-status-good', warn: 'text-status-warn', over: 'text-status-over' }

const resetDay = computed(() => sanitizeResetDay(settings.cycleResetDay))
const hasOverall = computed(() => Number(settings.overallBudget) > 0)
const usualCycle = computed(() => forecastCycle({ expenses, resetDay: resetDay.value }).typical)
const usualByCategory = computed(() => {
  const pace = categoryPace({ expenses, resetDay: resetDay.value })
  return new Map(pace.ready ? pace.rows.map((r) => [r.categoryId, r.typicalFull]) : [])
})

const hasBudget = (row) => Number(row.budget) > 0
const withBudget = computed(() => budget.categoryBreakdown.value.filter(hasBudget))
const withoutBudget = computed(() =>
  budget.categoryBreakdown.value
    .filter((row) => !hasBudget(row))
    .map((row) => ({ ...row, usual: usualByCategory.value.get(row.category.id) ?? null }))
    .sort((a, b) => (b.usual ?? 0) - (a.usual ?? 0) || b.spent - a.spent)
)

// ---- editing
const editingOverall = ref(false)
const overallInput = ref(settings.overallBudget)
function saveOverall() {
  setOverallBudget(overallInput.value)
  editingOverall.value = false
}
const editingCategoryId = ref(null)
const categoryInput = ref('')
function startEditCategory(row, suggestion = null) {
  editingCategoryId.value = row.category.id
  categoryInput.value = suggestion ?? row.budget
}
function saveCategory(id) {
  setCategoryBudget(id, categoryInput.value)
  editingCategoryId.value = null
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-4">
    <Card data-testid="overall-budget">
      <CardHeader class="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Budget for each cycle</CardTitle>
          <p v-if="hasOverall" class="mt-1 text-sm text-muted-foreground">
            This cycle: <span class="amount">{{ money(budget.cycleSpent.value) }}</span> of <span class="amount">{{ money(settings.overallBudget) }}</span>
          </p>
          <p v-if="budget.cycleRefunds.value > 0" class="mt-0.5 text-xs text-muted-foreground" data-testid="budget-refunds">
            {{ money(budget.cycleGross.value) }} spent − {{ money(budget.cycleRefunds.value) }} refunds
          </p>
        </div>
        <Button v-if="!editingOverall && hasOverall" variant="outline" size="sm" @click="editingOverall = true; overallInput = settings.overallBudget">Edit</Button>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <form v-if="editingOverall || !hasOverall" class="flex flex-col gap-2" @submit.prevent="saveOverall">
          <p v-if="!hasOverall" class="m-0 text-sm text-muted-foreground">
            A budget lets Hisaab warn you while there is still time to slow down.
            <template v-if="usualCycle !== null"> Your usual cycle costs about <span class="amount font-medium text-foreground">{{ money(usualCycle) }}</span>.</template>
          </p>
          <div class="flex flex-wrap gap-2">
            <Input v-model="overallInput" type="number" min="0" step="1" class="w-40" aria-label="Budget for each cycle" data-testid="overall-input" />
            <Button type="submit">Save</Button>
            <Button v-if="!hasOverall && usualCycle !== null" type="button" variant="outline" data-testid="use-usual" @click="overallInput = niceBudget(usualCycle)">Use {{ money(niceBudget(usualCycle)) }}</Button>
            <Button v-if="editingOverall" type="button" variant="ghost" @click="editingOverall = false">Cancel</Button>
          </div>
        </form>
        <template v-if="hasOverall">
          <Progress :model-value="budget.overallPercentUsed.value" :status="budget.overallStatus.value" />
          <div class="flex justify-between text-sm text-muted-foreground">
            <span :class="statusTextClass[budget.overallStatus.value]">{{ Math.max(0, budget.overallPercentUsed.value).toFixed(0) }}% used</span>
            <span>{{ money(budget.overallRemaining.value) }} {{ budget.overallRemaining.value < 0 ? 'over' : 'remaining' }}</span>
          </div>
        </template>
        <label class="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          <Switch :model-value="settings.rollover" @update:model-value="(v) => setRollover(v)" />
          Carry what is left over into the next cycle
        </label>
      </CardContent>
    </Card>

    <Card data-testid="category-budgets">
      <CardHeader><CardTitle>Category budgets</CardTitle></CardHeader>
      <CardContent class="flex flex-col gap-4">
        <p v-if="!withBudget.length" class="m-0 text-sm text-muted-foreground">No category has its own budget yet. Set one for the categories you want to keep an eye on, below.</p>
        <div v-for="row in withBudget" :key="row.category.id" class="flex flex-col gap-1.5" data-testid="budget-row">
          <div class="flex flex-wrap items-center gap-2 text-sm">
            <span aria-hidden="true">{{ row.category.icon }}</span>
            <span class="font-medium">{{ row.category.name }}</span>
            <span class="amount ml-auto whitespace-nowrap">
              <span :class="statusTextClass[row.status]">{{ money(row.spent) }}</span>
              <span class="text-muted-foreground"> of {{ money(row.budget) }}</span>
            </span>
          </div>
          <Progress :model-value="row.percentUsed" :status="row.status" />
          <div v-if="editingCategoryId === row.category.id" class="flex flex-wrap gap-2">
            <Input v-model="categoryInput" type="number" min="0" class="w-32" :aria-label="`Budget for ${row.category.name}`" />
            <Button size="sm" @click="saveCategory(row.category.id)">Save</Button>
            <Button size="sm" variant="ghost" @click="editingCategoryId = null">Cancel</Button>
          </div>
          <div v-else class="flex gap-1">
            <Button variant="ghost" size="sm" @click="startEditCategory(row)">Change</Button>
            <Button variant="ghost" size="sm" @click="removeCategoryBudget(row.category.id)">Remove</Button>
          </div>
        </div>

        <div v-if="withoutBudget.length" class="flex flex-col gap-1 border-t border-border pt-3">
          <h3 class="m-0 flex items-center gap-1.5 text-sm font-semibold"><Lightbulb class="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Without a budget</h3>
          <p class="m-0 text-xs text-muted-foreground">What each spent this cycle, and what it usually costs in a cycle.</p>
          <ul class="m-0 flex list-none flex-col p-0 text-sm">
            <li v-for="row in withoutBudget" :key="row.category.id" class="flex flex-wrap items-center gap-2 border-t border-border py-2 first:border-t-0" data-testid="no-budget-row">
              <span aria-hidden="true">{{ row.category.icon }}</span>
              <span class="min-w-0 flex-1 truncate">{{ row.category.name }}</span>
              <template v-if="editingCategoryId === row.category.id">
                <Input v-model="categoryInput" type="number" min="0" class="w-28" :aria-label="`Budget for ${row.category.name}`" />
                <Button size="sm" @click="saveCategory(row.category.id)">Save</Button>
                <Button size="sm" variant="ghost" @click="editingCategoryId = null">Cancel</Button>
              </template>
              <template v-else>
                <span class="amount text-xs text-muted-foreground">{{ money(row.spent) }}<template v-if="row.usual !== null"> · usually {{ money(row.usual) }}</template></span>
                <Button variant="outline" size="sm" @click="startEditCategory(row, row.usual ? niceBudget(row.usual) : '')">
                  {{ row.usual ? `Set ${money(niceBudget(row.usual))}` : 'Set budget' }}<span class="sr-only"> for {{ row.category.name }}</span>
                </Button>
              </template>
            </li>
          </ul>
        </div>
        <div v-if="budget.unlistedSpent.value !== 0" class="flex items-center justify-between text-sm text-muted-foreground">
          <span>Deleted categories</span>
          <span class="amount">{{ money(budget.unlistedSpent.value) }}</span>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
