<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { BellRing, Wrench, ReceiptText, ChevronRight, Layers } from '@lucide/vue'
import { useBudget } from '../composables/useBudget.js'
import { useSettings } from '../composables/useSettings.js'
import { useRecurring } from '../composables/useRecurring.js'
import { useExpenses } from '../composables/useExpenses.js'
import { useAccounts } from '../composables/useAccounts.js'
import { useIncome } from '../composables/useIncome.js'
import { netWorthAt, netWorthSeries } from '../utils/netWorth.js'
import { buildInsights } from '../utils/insights.js'
import { sanitizeResetDay } from '../utils/budgetMath.js'
import { useGoals } from '../composables/useGoals.js'
import { useCategories } from '../composables/useCategories.js'
import { accountForNewRecord } from '../utils/accountsView.js'
import { useVehicles } from '../composables/useVehicles.js'
import { useVehicleMaintenance } from '../composables/useVehicleMaintenance.js'
import { useVehicleTags } from '../composables/useVehicleTags.js'
import { useFuelLogs } from '../composables/useFuelLogs.js'
import { useBills, useConnections } from '../composables/useBills.js'
import { useAssets } from '../composables/useAssets.js'
import { useLending } from '../composables/useLending.js'
import { useInvestments } from '../composables/useInvestments.js'
import { formatCurrency } from '../utils/currency.js'
import { formatDate } from '../utils/date.js'
import { adjacentCycle, dayInRange, formatDayKey, localDayKey, sortTransactions } from '../utils/reporting.js'
import { categoryChanges } from '../utils/spending.js'
import { hasGroups, rollUp, describeBucket } from '../utils/categoryGroups.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import CycleRail from '../components/CycleRail.vue'
import RecurringConfirmCard from '../components/RecurringConfirmCard.vue'
import GetStartedCard from '../components/GetStartedCard.vue'

// The home page answers three questions, in this order: how is this cycle going, does anything need me, and where did the
// money go. Everything else (net worth, bills, lending, investments, vehicles, meters) is one short "Money overview" list of
// links to the pages that own those numbers. The detailed charts live on the Spending page.
const router = useRouter()

const { settings } = useSettings()
const budget = useBudget()
const { recurring: recurringTemplates, getPending, sortedByDueDate, stampConfirmed } = useRecurring()
const { addExpense, expenses } = useExpenses()
const { store: accountStore, balanceOf } = useAccounts()
const accountBalanceFor = (id) => balanceOf(id)?.balance ?? null
const { income: incomeRecords } = useIncome()
const { goals, progress: goalProgressOf } = useGoals()
const { categories: categoryList, findById: findCategory } = useCategories()
const { vehicles } = useVehicles()
const { logs: maintenanceLogs, dueSoon } = useVehicleMaintenance()
const { findById: findTag } = useVehicleTags()
const { fuelLogs } = useFuelLogs()
const { bills, outstandingAmount, unpaidCount, overdueCount } = useBills()
const { meteredConnections } = useConnections()
const { assets, totalValue: totalAssetValue } = useAssets()
const { loans, totalOutstanding: totalLoansOutstanding } = useLending()
const { funds, currentValue: fundCurrentValue } = useInvestments()

const money = (n) => formatCurrency(n, settings.currencySymbol)
const resetDay = computed(() => sanitizeResetDay(settings.cycleResetDay))

// ---- 1. this cycle
const hasBudget = computed(() => Number(settings.overallBudget) > 0)
const changeVsLast = computed(() => (budget.previousCycleSpent.value > 0 ? budget.cycleOverCycleChange.value : null))
const pct = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(0)}%`

const upcomingDueDates = computed(() =>
  sortedByDueDate(budget.cycle.value)
    .slice(0, 5)
    .map((t) => t.dueDay)
    .map((day) => new Date(budget.cycle.value.start.getFullYear(), budget.cycle.value.start.getMonth(), day))
)

// ---- 2. needs attention (each part shows only when there is something to do)
const pending = computed(() => getPending(budget.cycle.value))
const upcomingMaintenance = computed(() => dueSoon().slice(0, 3))
const billsDue = computed(() => (bills.length ? unpaidCount() + overdueCount() : 0)) // unpaidCount() leaves out overdue bills
const needsAttention = computed(() => pending.value.length > 0 || upcomingMaintenance.value.length > 0 || billsDue.value > 0)

// ---- 3. where it went this cycle: top categories against the same category last cycle
const previousCycleList = computed(() => {
  const prev = adjacentCycle(budget.cycleRange.value, resetDay.value, -1)
  return expenses.filter((e) => dayInRange(e.date, prev))
})
// with groups, a grouped category counts under its group here (utils/categoryGroups.js): "Transport" rather than Fuel, Bike work and Travel
const asBuckets = (records) => (hasGroups(categoryList) ? rollUp(records, categoryList) : records)
const categoryRows = computed(() => {
  const rows = categoryChanges(asBuckets(budget.cycleExpenses.value), asBuckets(previousCycleList.value)).filter((r) => r.net > 0)
  const top = rows[0]?.net || 1
  return rows.map((r) => ({
    ...r,
    category: describeBucket(r.categoryId, categoryList) || { name: r.categoryId === null ? 'No category' : 'Deleted category', icon: '', color: '#8FA0AC', isGroup: false, members: [] },
    width: Math.max((r.net / top) * 100, 2),
  }))
})
const topCategoryRows = computed(() => categoryRows.value.slice(0, 5))

// ---- 4. insights (utils/insights.js): fixed, explainable rules; nothing is shown when there is little to say
const insights = computed(() =>
  buildInsights(
    {
      expenses,
      income: incomeRecords,
      resetDay: resetDay.value,
      overallBudget: settings.overallBudget,
      categoryNames: Object.fromEntries(categoryList.map((c) => [c.id, c.name])),
      recurring: recurringTemplates,
      bills: bills,
      goals: goals.map((g) => ({ name: g.name, status: goalProgressOf(g, (id) => accountBalanceFor(id)).status })),
    },
    { format: money, limit: 3 }
  )
)
const INSIGHT_LABEL = { over: 'Needs attention', warn: 'Worth a look', info: 'For your information', good: 'Going well' }
const INSIGHT_CLASS = { over: 'text-status-over', warn: 'text-status-warn', good: 'text-status-good', info: 'text-muted-foreground' }

// ---- 5. recent entries (up to today: a future-dated record is not "recent")
const recent = computed(() => {
  const today = localDayKey(new Date())
  return sortTransactions(expenses.filter((e) => { const k = localDayKey(e.date); return k !== null && k <= today }), 'newest').slice(0, 5)
})
const categoryOf = (id) => findCategory(id) || { name: 'Deleted category', icon: '❓' }

// ---- 6. money overview: one line per area that has data, each a link to its own page
const netWorthInputs = computed(() => ({ accounts: accountStore, expenses, income: incomeRecords, loans, funds, assets }))
const netWorth = computed(() => netWorthAt(localDayKey(new Date()), netWorthInputs.value))
const netWorthChange = computed(() => {
  const pts = netWorthSeries(netWorthInputs.value, { months: 2 }) // [end of last month, today] once last month was tracked
  return pts.length < 2 ? null : netWorth.value.total - pts[0].total
})
const vehicleCycleCost = computed(
  () =>
    maintenanceLogs.filter((l) => budget.inCycle(l.date)).reduce((sum, l) => sum + (l.cost || 0), 0) +
    fuelLogs.filter((l) => budget.inCycle(l.date)).reduce((sum, l) => sum + (l.cost || 0), 0)
)
const overview = computed(() => {
  const rows = []
  if (netWorth.value.tracked) {
    const ch = netWorthChange.value
    rows.push({ id: 'net-worth', to: '/net-worth', label: 'Net worth', value: money(netWorth.value.total), sub: ch === null ? '' : `${ch >= 0 ? 'Up' : 'Down'} ${money(Math.abs(ch))} this month`, status: ch === null ? '' : ch >= 0 ? 'good' : 'over' })
  }
  if (accountStore.accounts.length) rows.push({ id: 'accounts', to: '/accounts', label: 'In accounts', value: money(netWorth.value.accounts), sub: netWorth.value.accountList.length + (netWorth.value.accountList.length === 1 ? ' account' : ' accounts') })
  if (bills.length) rows.push({ id: 'bills', to: '/bills', label: 'Bills outstanding', value: money(outstandingAmount()), sub: overdueCount() ? overdueCount() + ' overdue' : unpaidCount() + ' unpaid', status: overdueCount() ? 'over' : '' })
  if (loans.length) {
    rows.push({ id: 'lent', to: '/lending', label: 'Owed to you', value: money(totalLoansOutstanding('lent')) })
    rows.push({ id: 'borrowed', to: '/lending', label: 'You owe', value: money(totalLoansOutstanding('borrowed')) })
  }
  if (funds.length) rows.push({ id: 'investments', to: '/investments', label: 'Investments', value: money(funds.reduce((s, f) => s + (fundCurrentValue(f) || 0), 0)), sub: funds.length + (funds.length === 1 ? ' fund' : ' funds') })
  if (assets.length) rows.push({ id: 'assets', to: '/assets', label: 'Assets owned', value: money(totalAssetValue()) })
  if (vehicles.length) rows.push({ id: 'vehicles', to: '/vehicles', label: 'Vehicles this cycle', value: money(vehicleCycleCost.value), sub: 'Fuel and maintenance' })
  const meters = meteredConnections().length
  if (meters) rows.push({ id: 'meters', to: '/bills', label: 'Meters', value: String(meters), sub: 'Readings on the Bills page' })
  return rows
})
const STATUS_TEXT = { good: 'text-status-good', over: 'text-status-over', warn: 'text-status-warn', '': 'text-muted-foreground' }

const showGetStarted = computed(() => !settings.setupDone && expenses.length === 0)
const hasAnyData = computed(
  () =>
    budget.cycleExpenses.value.length > 0 ||
    budget.cycleIncome.value > 0 ||
    expenses.length > 0 ||
    bills.length > 0 ||
    assets.length > 0 ||
    loans.length > 0 ||
    vehicles.length > 0 ||
    meteredConnections().length > 0 ||
    funds.length > 0
)

function handleAdd(template, amount) {
  addExpense({
    date: new Date().toISOString(),
    amount,
    categoryId: template.categoryId,
    note: `Recurring: ${template.name}`,
    source: 'recurring',
    recurringId: template.id,
    accountId: accountForNewRecord(accountStore, { preferredId: template.accountId, defaultAccountId: settings.defaultAccountId }),
  })
  stampConfirmed(template.id, budget.cycle.value.start)
}

function handleSkip(template) {
  stampConfirmed(template.id, budget.cycle.value.start)
}

function handleSnooze() {
  // no stamp — re-prompts next load
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-4xl flex-col gap-6">
    <!-- a brand-new device: three choices first (D74) -->
    <GetStartedCard v-if="showGetStarted" />

    <!-- 1. this cycle -->
    <Card data-testid="cycle-summary">
      <CardContent class="flex flex-col gap-5 p-5">
        <div v-if="hasAnyData" class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div class="min-w-0">
            <div class="text-sm text-muted-foreground">Spent this cycle</div>
            <div class="amount text-4xl font-semibold leading-tight" :class="budget.overallStatus.value === 'over' && hasBudget ? 'text-status-over' : ''" data-testid="cycle-spent">{{ money(budget.cycleSpent.value) }}</div>
            <div v-if="budget.cycleRefunds.value > 0" class="text-xs text-muted-foreground">After {{ money(budget.cycleRefunds.value) }} of refunds</div>
          </div>
          <div v-if="hasBudget" class="text-right">
            <div class="text-sm text-muted-foreground">{{ budget.overallRemaining.value >= 0 ? 'Left to spend' : 'Over budget by' }}</div>
            <div class="amount text-2xl font-semibold" :class="STATUS_TEXT[budget.overallStatus.value] || ''" data-testid="cycle-remaining">{{ money(Math.abs(budget.overallRemaining.value)) }}</div>
          </div>
          <RouterLink v-else to="/budget" class="text-sm text-primary underline underline-offset-2">Set a monthly budget</RouterLink>
        </div>

        <dl v-if="hasAnyData" class="m-0 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <div>
            <dt class="text-xs text-muted-foreground">Days left</dt>
            <dd class="amount m-0 font-semibold">{{ budget.daysLeftInCycle.value }}</dd>
          </div>
          <div v-if="hasBudget">
            <dt class="text-xs text-muted-foreground">Safe to spend / day</dt>
            <dd class="amount m-0 font-semibold">{{ money(budget.safeToSpendPerDay.value) }}</dd>
          </div>
          <div v-else>
            <dt class="text-xs text-muted-foreground">Daily average</dt>
            <dd class="amount m-0 font-semibold">{{ money(budget.dailyAverageThisCycle.value) }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted-foreground">vs last cycle</dt>
            <dd class="amount m-0 font-semibold" :class="changeVsLast === null ? '' : changeVsLast > 0 ? 'text-status-warn' : 'text-status-good'">{{ changeVsLast === null ? '—' : pct(changeVsLast) }}</dd>
          </div>
          <div v-if="budget.cycleIncome.value > 0">
            <dt class="text-xs text-muted-foreground">Income this cycle</dt>
            <dd class="amount m-0 font-semibold">{{ money(budget.cycleIncome.value) }}</dd>
            <dd class="m-0 text-xs" :class="budget.netCashflow.value >= 0 ? 'text-status-good' : 'text-status-over'">{{ budget.netCashflow.value >= 0 ? 'Saved' : 'Short by' }} {{ money(Math.abs(budget.netCashflow.value)) }} ({{ budget.savingsRate.value.toFixed(0) }}%)</dd>
          </div>
          <div v-else-if="budget.biggestExpense.value">
            <dt class="text-xs text-muted-foreground">Biggest expense</dt>
            <dd class="amount m-0 font-semibold">{{ money(budget.biggestExpense.value.amount) }}</dd>
            <dd class="m-0 text-xs text-muted-foreground">{{ formatDate(budget.biggestExpense.value.date, 'short') }}</dd>
          </div>
        </dl>

        <CycleRail :cycle="budget.cycle.value" :is-over-budget="budget.overallStatus.value === 'over'" :due-ticks="upcomingDueDates" />
      </CardContent>
    </Card>

    <Card v-if="!hasAnyData && !showGetStarted">
      <CardContent class="flex flex-col items-center gap-3 p-14 text-center">
        <h2 class="font-display text-xl">Nothing tracked yet this cycle</h2>
        <p class="m-0 text-muted-foreground">Add your first expense to see your dashboard come alive.</p>
        <Button @click="router.push('/expenses')">Add an expense</Button>
      </CardContent>
    </Card>

    <!-- 2. needs attention -->
    <section v-if="needsAttention" class="flex flex-col gap-2" aria-labelledby="dash-attention" data-testid="needs-attention">
      <h2 id="dash-attention" class="m-0 flex items-center gap-2 text-base font-semibold"><BellRing class="h-4 w-4 text-status-warn" aria-hidden="true" /> Needs attention</h2>
      <RecurringConfirmCard v-for="tpl in pending" :key="tpl.id" :template="tpl" @add="(amount) => handleAdd(tpl, amount)" @skip="handleSkip(tpl)" @snooze="handleSnooze(tpl)" />
      <RouterLink v-if="billsDue" to="/bills" class="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <Card class="transition-colors hover:bg-accent/40">
          <CardContent class="flex items-center gap-3 p-3">
            <ReceiptText class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="flex-1 text-sm">{{ billsDue }} {{ billsDue === 1 ? 'bill' : 'bills' }} to pay<span v-if="overdueCount()" class="text-status-over">, {{ overdueCount() }} overdue</span></span>
            <span class="amount text-sm font-medium">{{ money(outstandingAmount()) }}</span>
            <ChevronRight class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </CardContent>
        </Card>
      </RouterLink>
      <RouterLink v-for="log in upcomingMaintenance" :key="log.id" :to="'/vehicles/' + log.vehicleId" class="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <Card class="transition-colors hover:bg-accent/40">
          <CardContent class="flex items-center gap-3 p-3">
            <Wrench class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="flex-1 text-sm">{{ findTag(log.tagId)?.name || 'Odometer reading' }}<span v-if="log.title"> — {{ log.title }}</span></span>
            <span class="text-xs text-muted-foreground">
              <span v-if="log.nextDueDate">by {{ formatDate(log.nextDueDate, 'short') }}</span>
              <span v-if="log.nextDueOdometer"> · at {{ log.nextDueOdometer.toLocaleString() }} km</span>
            </span>
          </CardContent>
        </Card>
      </RouterLink>
    </section>

    <template v-if="hasAnyData">
      <!-- 3. where it went -->
      <Card data-testid="dashboard-categories">
        <CardContent class="flex flex-col gap-3 p-5">
          <div class="flex items-baseline justify-between gap-3">
            <h2 class="m-0 text-base font-semibold">Where it went this cycle</h2>
            <RouterLink to="/spending" class="text-sm text-primary underline underline-offset-2">See all spending</RouterLink>
          </div>
          <ul v-if="topCategoryRows.length" class="m-0 flex list-none flex-col gap-1 p-0">
            <li v-for="r in topCategoryRows" :key="String(r.categoryId)">
              <RouterLink
                :to="{ path: '/expenses', query: r.categoryId === null ? {} : { category: r.categoryId } }"
                class="flex flex-col gap-1.5 rounded-md px-2 py-2 outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50"
                data-testid="dashboard-category"
              >
                <span class="flex items-center gap-2 text-sm">
                  <Layers v-if="r.category.isGroup" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span v-else aria-hidden="true">{{ r.category.icon }}</span>
                  <span class="min-w-0 flex-1 truncate"><span class="font-medium">{{ r.category.name }}</span><span v-if="r.category.isGroup" class="ml-1.5 text-xs text-muted-foreground">{{ r.category.members.join(', ') }}</span></span>
                  <span v-if="r.change !== null" class="text-xs" :class="r.change > 0 ? 'text-status-warn' : 'text-status-good'">{{ pct(r.change) }} vs last cycle</span>
                  <span v-else-if="r.previousNet <= 0" class="text-xs text-muted-foreground">new this cycle</span>
                  <span class="amount w-24 text-right font-semibold">{{ money(r.net) }}</span>
                </span>
                <span class="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span class="block h-full rounded-full" :style="{ width: r.width + '%', background: r.category.color }" />
                </span>
              </RouterLink>
            </li>
          </ul>
          <p v-else class="m-0 text-sm text-muted-foreground">No spending yet this cycle.</p>
          <p v-if="categoryRows.length > 5" class="m-0 text-xs text-muted-foreground">and {{ categoryRows.length - 5 }} more {{ categoryRows.length - 5 === 1 ? 'category' : 'categories' }} on the Spending page.</p>
        </CardContent>
      </Card>

      <!-- 4. insights -->
      <section v-if="insights.length" class="flex flex-col gap-2" aria-labelledby="dash-insights" data-testid="insights">
        <div class="flex items-baseline justify-between gap-3">
          <h2 id="dash-insights" class="m-0 text-base font-semibold">Insights</h2>
          <RouterLink to="/insights" class="text-sm text-primary underline underline-offset-2" data-testid="see-insights">See all insights</RouterLink>
        </div>
        <div class="grid grid-cols-1 gap-2 md:grid-cols-3">
          <RouterLink v-for="i in insights" :key="i.id" :to="i.to" class="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="insight">
            <Card class="h-full transition-colors hover:bg-accent/40">
              <CardContent class="flex flex-col gap-1 p-3">
                <span class="text-xs font-medium" :class="INSIGHT_CLASS[i.level]">{{ INSIGHT_LABEL[i.level] }}</span>
                <span class="font-medium">{{ i.title }}</span>
                <span class="text-sm text-muted-foreground">{{ i.detail }}</span>
              </CardContent>
            </Card>
          </RouterLink>
        </div>
      </section>

      <!-- 5. recent -->
      <Card v-if="recent.length" data-testid="dashboard-recent">
        <CardContent class="flex flex-col gap-1 p-5">
          <div class="mb-1 flex items-baseline justify-between gap-3">
            <h2 class="m-0 text-base font-semibold">Recent</h2>
            <RouterLink to="/expenses" class="text-sm text-primary underline underline-offset-2">All expenses</RouterLink>
          </div>
          <ul class="m-0 list-none p-0">
            <li v-for="e in recent" :key="e.id" class="flex items-center gap-3 border-t border-border py-2 first:border-t-0">
              <span class="w-6 text-center text-lg" aria-hidden="true">{{ categoryOf(e.categoryId).icon }}</span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">{{ e.note || categoryOf(e.categoryId).name }}</span>
                <span class="block truncate text-xs text-muted-foreground">{{ categoryOf(e.categoryId).name }} · {{ formatDayKey(localDayKey(e.date), { year: false }) }}</span>
              </span>
              <span class="amount text-sm font-medium" :class="e.kind === 'refund' ? 'text-status-good' : ''">{{ e.kind === 'refund' ? '−' : '' }}{{ money(e.amount) }}<span v-if="e.kind === 'refund'" class="ml-1 text-xs">refund</span></span>
            </li>
          </ul>
        </CardContent>
      </Card>

      <!-- 6. money overview -->
      <Card v-if="overview.length" data-testid="money-overview">
        <CardContent class="flex flex-col gap-2 p-5">
          <h2 class="m-0 text-base font-semibold">Money overview</h2>
          <div class="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <RouterLink
              v-for="row in overview"
              :key="row.id"
              :to="row.to"
              class="flex items-center gap-3 border-t border-border py-2.5 outline-none hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring/50"
              :data-testid="row.id === 'net-worth' ? 'dashboard-net-worth' : 'overview-' + row.id"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-sm">{{ row.label }}</span>
                <span v-if="row.sub" class="block text-xs" :class="STATUS_TEXT[row.status || '']">{{ row.sub }}</span>
              </span>
              <span class="amount font-semibold">{{ row.value }}</span>
              <ChevronRight class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </RouterLink>
          </div>
        </CardContent>
      </Card>
    </template>
  </div>
</template>
