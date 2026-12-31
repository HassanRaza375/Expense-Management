<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useExpenses } from '../composables/useExpenses.js'
import { useCategories } from '../composables/useCategories.js'
import { useSettings } from '../composables/useSettings.js'
import { useRecurring } from '../composables/useRecurring.js'
import { useBudget } from '../composables/useBudget.js'
import { formatCurrency } from '../utils/currency.js'
import { summarize, categoryBreakdown, dailySeries, weeklySeries } from '../utils/reporting.js'
import { hasGroups, rollUp, describeBucket } from '../utils/categoryGroups.js'
import { monthKeys, inLastMonths, splitOneOffs, monthsTracked, monthlyByCategory, categoryMonthly, weekdayTotals, recurringCost, monthLabel, REST_ID } from '../utils/spending.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Label } from '@/components/ui/label/index.js'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs/index.js'
import DonutChart from '../components/DonutChart.vue'
import BarChart from '../components/BarChart.vue'
import TrendChart from '../components/TrendChart.vue'
import ReportsTabs from '../components/ReportsTabs.vue'

// Where the money goes: categories, month by month, one category over time, days of the week, and what recurring payments cost.
// Every figure is net of refunds and grouped by the LOCAL day the record was made (utils/spending.js), the same rules as the
// Expenses and Budget pages, so totals here always match theirs for the same records.
const router = useRouter()
const { expenses } = useExpenses()
const { categories } = useCategories()
const { settings } = useSettings()
const { recurring: templates } = useRecurring()
const budget = useBudget()

const money = (n) => formatCurrency(n, settings.currencySymbol)
const GREY = '#8FA0AC'
function categoryFor(id) {
  if (id === REST_ID) return { name: 'Everything else', color: GREY, icon: '' }
  if (id === null || id === undefined) return { name: 'No category', color: GREY, icon: '' }
  return describeBucket(id, categories) || { name: 'Deleted category', color: GREY, icon: '❓' } // a category, or a group's bucket
}

// Groups or single categories (utils/categoryGroups.js). With groups, they are shown first: that is why they were made.
const canGroup = computed(() => hasGroups(categories))
const view = ref(hasGroups(categories) ? 'groups' : 'categories')
const byGroup = computed(() => canGroup.value && view.value === 'groups')

// ---- controls (page state only; nothing is saved)
const months = ref('6')
const monthCount = computed(() => Number(months.value))
const threshold = ref('')
const now = new Date()

const windowList = computed(() => inLastMonths(expenses, monthCount.value, now))
const split = computed(() => splitOneOffs(windowList.value, threshold.value))
const list = computed(() => (byGroup.value ? rollUp(split.value.everyday, categories) : split.value.everyday))
const keys = computed(() => monthKeys(monthCount.value, now))
const crossesYear = computed(() => keys.value[0].slice(0, 4) !== keys.value[keys.value.length - 1].slice(0, 4))
const labelOf = (k) => monthLabel(k, { year: crossesYear.value && k.endsWith('-01') })

// ---- summary
const summary = computed(() => summarize(list.value))
const tracked = computed(() => monthsTracked(keys.value, expenses))
const perMonth = computed(() => (tracked.value > 0 ? Math.round((summary.value.net * 100) / tracked.value) / 100 : 0))

// ---- by category
const breakdown = computed(() =>
  categoryBreakdown(list.value)
    .filter((r) => r.net > 0)
    .map((r) => ({ ...r, category: categoryFor(r.categoryId) }))
)
const showAllCategories = ref(false)
const visibleBreakdown = computed(() => (showAllCategories.value ? breakdown.value : breakdown.value.slice(0, 6)))
const donutSegments = computed(() => breakdown.value.map((r) => ({ label: r.category.name, value: r.net, color: r.category.color })))

// ---- month by month, stacked by category
const stacked = computed(() => monthlyByCategory(list.value, { months: monthCount.value, now, top: 5 }))
const stackedSeries = computed(() => stacked.value.series.map((s) => ({ name: categoryFor(s.categoryId).name, data: s.data, color: categoryFor(s.categoryId).color })))
const busiestMonth = computed(() => {
  const t = stacked.value.totals
  let best = -1
  t.forEach((v, i) => (best === -1 || v > t[best] ? (best = i) : null))
  return best >= 0 && t[best] > 0 ? { month: stacked.value.months[best], total: t[best] } : null
})

// ---- one category over time (defaults to the largest one, follows a tap on the list)
const selectedId = ref(undefined)
watch(
  breakdown,
  (rows) => {
    if (!rows.length) selectedId.value = undefined
    else if (selectedId.value === undefined || !rows.some((r) => r.categoryId === selectedId.value)) selectedId.value = rows[0].categoryId
  },
  { immediate: true }
)
// a <select> works with strings; the category ids are strings, and "no category" (null) is mapped to ''
const selectValue = computed({
  get: () => (selectedId.value === null ? '' : selectedId.value ?? ''),
  set: (v) => (selectedId.value = v === '' ? null : v),
})
const trend = computed(() => (selectedId.value === undefined ? null : categoryMonthly(list.value, selectedId.value, { months: monthCount.value, now, history: expenses })))
const selected = computed(() => (selectedId.value === undefined ? null : categoryFor(selectedId.value)))
const trendChange = computed(() => {
  const t = trend.value
  if (!t?.lastMonth || !t.previousMonth || t.previousMonth.total <= 0) return null
  return ((t.lastMonth.total - t.previousMonth.total) / t.previousMonth.total) * 100
})
function pick(id) {
  selectedId.value = id
  document.getElementById('category-trend')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// ---- days of the week
const weekdays = computed(() => weekdayTotals(list.value))
const topWeekday = computed(() => weekdays.value.reduce((best, d) => (d.total > (best?.total ?? 0) ? d : best), null))

// ---- recurring payments
const recurring = computed(() => recurringCost(templates, { now }))
const activeFixed = computed(() =>
  templates
    .filter((t) => t.active !== false && t.amountMode !== 'variable' && Number(t.amount) > 0)
    .slice()
    .sort((a, b) => Number(b.amount) - Number(a.amount))
)

// ---- this cycle, day by day (what the Dashboard's trend chart used to show)
const cycleView = ref('day')
const cyclePoints = computed(() => (cycleView.value === 'week' ? weeklySeries(budget.cycleExpenses.value) : dailySeries(budget.cycleExpenses.value)))

const pct = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(0)}%`
const describeStacked = computed(() => stacked.value.months.map((m, i) => `${monthLabel(m, { year: true })} ${money(stacked.value.totals[i])}`).join(', '))
</script>

<template>
  <div class="flex flex-col gap-6" data-testid="spending">
    <ReportsTabs />
    <Card v-if="!expenses.length">
      <CardContent class="flex flex-col items-center gap-3 p-14 text-center">
        <h2 class="font-display text-xl">No spending to show yet</h2>
        <p class="m-0 text-muted-foreground">Add a few expenses and this page will show where your money goes.</p>
        <Button @click="router.push('/expenses')">Add an expense</Button>
      </CardContent>
    </Card>

    <template v-else>
      <!-- controls -->
      <section class="flex flex-wrap items-end justify-between gap-4" aria-label="What to show">
        <div class="flex flex-col gap-1">
          <span id="sp-range-label" class="text-xs text-muted-foreground">Period</span>
          <Tabs v-model="months" aria-labelledby="sp-range-label">
            <TabsList>
              <TabsTrigger value="3" data-testid="range-3">3 months</TabsTrigger>
              <TabsTrigger value="6" data-testid="range-6">6 months</TabsTrigger>
              <TabsTrigger value="12" data-testid="range-12">12 months</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div v-if="canGroup" class="flex flex-col gap-1">
          <span id="sp-view-label" class="text-xs text-muted-foreground">Show</span>
          <Tabs v-model="view" aria-labelledby="sp-view-label">
            <TabsList>
              <TabsTrigger value="groups" data-testid="view-groups">Groups</TabsTrigger>
              <TabsTrigger value="categories" data-testid="view-categories">Categories</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div class="flex flex-col gap-1">
          <Label for="sp-threshold" class="text-xs font-normal text-muted-foreground">Leave out single payments above</Label>
          <Input id="sp-threshold" v-model="threshold" type="number" inputmode="decimal" min="0" step="any" placeholder="No limit" class="w-40" data-testid="one-off-threshold" />
        </div>
      </section>

      <!-- summary -->
      <Card>
        <CardContent class="flex flex-col gap-3 p-4">
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <div class="text-xs text-muted-foreground">Spent in {{ monthCount }} months</div>
              <div class="amount text-3xl font-semibold" data-testid="spending-total">{{ money(summary.net) }}</div>
            </div>
            <div>
              <div class="text-xs text-muted-foreground">Average per month</div>
              <div class="amount text-xl font-semibold" data-testid="spending-per-month">{{ money(perMonth) }}</div>
              <div v-if="tracked < monthCount" class="text-xs text-muted-foreground">Over the {{ tracked }} {{ tracked === 1 ? 'month' : 'months' }} you have records for</div>
            </div>
            <div>
              <div class="text-xs text-muted-foreground">Entries</div>
              <div class="amount text-xl font-semibold">{{ summary.count }}</div>
              <div v-if="busiestMonth" class="text-xs text-muted-foreground">Highest month: {{ monthLabel(busiestMonth.month, { year: true }) }}, {{ money(busiestMonth.total) }}</div>
            </div>
          </div>
          <p v-if="split.oneOffs.length" class="m-0 text-sm text-muted-foreground" data-testid="one-off-note">
            Leaving out {{ split.oneOffs.length }} {{ split.oneOffs.length === 1 ? 'payment' : 'payments' }} above {{ money(Number(threshold)) }} ({{ money(split.oneOffTotal) }} in all), so these figures show your everyday spending.
          </p>
        </CardContent>
      </Card>

      <!-- by category + month by month -->
      <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardContent class="flex flex-col gap-3 p-4">
            <h2 class="m-0 text-sm font-semibold">{{ byGroup ? 'By group' : 'By category' }}</h2>
            <DonutChart :segments="donutSegments" empty-text="No spending in this period" />
            <ul class="m-0 flex list-none flex-col gap-1 p-0" data-testid="category-list">
              <li v-for="r in visibleBreakdown" :key="String(r.categoryId)">
                <button
                  type="button"
                  class="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                  :class="selectedId === r.categoryId && 'bg-accent'"
                  :aria-pressed="selectedId === r.categoryId"
                  @click="pick(r.categoryId)"
                >
                  <span class="h-2.5 w-2.5 shrink-0 rounded-full" :style="{ background: r.category.color }" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate">{{ r.category.name }}</span>
                  <span class="text-xs text-muted-foreground">{{ r.share.toFixed(0) }}% · {{ r.count }}</span>
                  <span class="amount w-24 text-right font-medium">{{ money(r.net) }}</span>
                </button>
              </li>
            </ul>
            <Button v-if="breakdown.length > 6" variant="ghost" size="sm" class="self-start" @click="showAllCategories = !showAllCategories">
              {{ showAllCategories ? 'Show fewer' : `Show all ${breakdown.length} categories` }}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardContent class="flex flex-col gap-3 p-4">
            <h2 class="m-0 text-sm font-semibold">Month by month</h2>
            <p class="m-0 text-xs text-muted-foreground">Your five largest {{ byGroup ? 'groups and categories' : 'categories' }}; the rest are put together as “Everything else”.</p>
            <BarChart :labels="stacked.months.map(labelOf)" :series="stackedSeries" stacked :height="320" :aria-label="'Spending per month: ' + describeStacked" />
          </CardContent>
        </Card>
      </section>

      <!-- one category over time -->
      <Card id="category-trend" class="scroll-mt-4" data-testid="category-trend">
        <CardContent class="flex flex-col gap-4 p-4">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <h2 class="m-0 text-sm font-semibold">{{ byGroup ? 'One group or category over time' : 'One category over time' }}</h2>
            <div v-if="breakdown.length" class="flex flex-col gap-1">
              <Label for="sp-category" class="text-xs font-normal text-muted-foreground">{{ byGroup ? 'Group or category' : 'Category' }}</Label>
              <select id="sp-category" v-model="selectValue" class="h-9 min-w-44 rounded-md border border-input bg-transparent px-2 text-sm" data-testid="trend-category">
                <option v-for="r in breakdown" :key="String(r.categoryId)" :value="r.categoryId === null ? '' : r.categoryId">{{ r.category.name }}</option>
              </select>
            </div>
          </div>
          <template v-if="trend && selected">
            <div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div><div class="text-xs text-muted-foreground">Total</div><div class="amount text-lg font-semibold" data-testid="trend-total">{{ money(trend.total) }}</div></div>
              <div><div class="text-xs text-muted-foreground">Per month</div><div class="amount text-lg font-semibold">{{ money(trend.perMonth) }}</div></div>
              <div><div class="text-xs text-muted-foreground">Entries</div><div class="amount text-lg font-semibold">{{ trend.count }}</div><div class="text-xs text-muted-foreground">{{ money(trend.perEntry) }} each on average</div></div>
              <div v-if="trend.lastMonth">
                <div class="text-xs text-muted-foreground">{{ monthLabel(trend.lastMonth.month) }} vs {{ trend.previousMonth ? monthLabel(trend.previousMonth.month) : '' }}</div>
                <div class="amount text-lg font-semibold">{{ money(trend.lastMonth.total) }}</div>
                <div v-if="trendChange !== null" class="text-xs" :class="trendChange > 0 ? 'text-status-warn' : 'text-status-good'">{{ pct(trendChange) }} on the month before</div>
              </div>
            </div>
            <BarChart
              :labels="trend.months.map(labelOf)"
              :series="[{ name: selected.name, data: trend.data, color: selected.color }]"
              :height="240"
              :aria-label="selected.name + ' per month: ' + trend.months.map((m, i) => monthLabel(m) + ' ' + money(trend.data[i])).join(', ')"
            />
            <RouterLink :to="{ path: '/expenses', query: { category: selectedId === null ? undefined : selectedId, cycle: 'all' } }" class="self-start text-sm text-primary underline underline-offset-2">See these entries</RouterLink>
          </template>
          <p v-else class="m-0 text-sm text-muted-foreground">No spending in this period.</p>
        </CardContent>
      </Card>

      <!-- days of the week + recurring -->
      <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardContent class="flex flex-col gap-3 p-4">
            <h2 class="m-0 text-sm font-semibold">Which days you spend</h2>
            <p v-if="topWeekday" class="m-0 text-xs text-muted-foreground">Most of it goes on {{ topWeekday.day }}: {{ money(topWeekday.total) }} over {{ topWeekday.count }} entries.</p>
            <BarChart :labels="weekdays.map((d) => d.day)" :series="[{ name: 'Spent', data: weekdays.map((d) => d.total) }]" :height="220" :aria-label="'Spending by day of the week: ' + weekdays.map((d) => d.day + ' ' + money(d.total)).join(', ')" />
          </CardContent>
        </Card>

        <Card>
          <CardContent class="flex flex-col gap-3 p-4" data-testid="recurring-cost">
            <h2 class="m-0 text-sm font-semibold">Recurring payments</h2>
            <template v-if="recurring.fixedCount || recurring.variableCount">
              <div class="flex flex-wrap gap-6">
                <div><div class="text-xs text-muted-foreground">Every month</div><div class="amount text-2xl font-semibold">{{ money(recurring.monthly) }}</div></div>
                <div><div class="text-xs text-muted-foreground">Over a year</div><div class="amount text-2xl font-semibold">{{ money(recurring.yearly) }}</div></div>
              </div>
              <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                <li v-for="t in activeFixed.slice(0, 6)" :key="t.id" class="flex items-center justify-between gap-3 border-t border-border pt-1">
                  <span class="truncate">{{ t.name }}</span><span class="amount">{{ money(Number(t.amount)) }}</span>
                </li>
              </ul>
              <p v-if="recurring.variableCount" class="m-0 text-xs text-muted-foreground">Plus {{ recurring.variableCount }} with an amount that changes each month.</p>
            </template>
            <p v-else class="m-0 text-sm text-muted-foreground">No recurring payments yet. Subscriptions and fees you pay every month can be added once and confirmed with one tap.</p>
            <RouterLink to="/recurring" class="self-start text-sm text-primary underline underline-offset-2">Manage recurring payments</RouterLink>
          </CardContent>
        </Card>
      </section>

      <!-- this cycle -->
      <Card>
        <CardContent class="flex flex-col gap-3 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="m-0 text-sm font-semibold">This cycle</h2>
            <Tabs v-model="cycleView">
              <TabsList>
                <TabsTrigger value="day">By day</TabsTrigger>
                <TabsTrigger value="week">By week</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <TrendChart :points="cyclePoints" />
        </CardContent>
      </Card>
    </template>
  </div>
</template>
