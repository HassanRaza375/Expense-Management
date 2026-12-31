<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { Lightbulb, TrendingUp, ShieldCheck, Repeat, Coffee, AlertTriangle, CalendarDays, Info } from '@lucide/vue'
import { useExpenses } from '../composables/useExpenses.js'
import { useIncome } from '../composables/useIncome.js'
import { useRecurring } from '../composables/useRecurring.js'
import { useBills } from '../composables/useBills.js'
import { useCategories } from '../composables/useCategories.js'
import { useSettings } from '../composables/useSettings.js'
import { sanitizeResetDay } from '../utils/budgetMath.js'
import { formatCurrency } from '../utils/currency.js'
import { formatDayKey, cycleLabel } from '../utils/reporting.js'
import { analyze } from '../utils/insightEngine.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Badge } from '@/components/ui/badge/index.js'
import LineChart from '../components/LineChart.vue'
import BarChart from '../components/BarChart.vue'
import ReportsTabs from '../components/ReportsTabs.vue'

// What the records say and what to do about it. All of it is worked out on this device by app/utils/insightEngine.js (pure,
// tested); this page only lays it out. Every figure says where it came from.
const router = useRouter()
const { expenses } = useExpenses()
const { income } = useIncome()
const { recurring } = useRecurring()
const { bills } = useBills()
const { categories, findById } = useCategories()
const { settings } = useSettings()

const money = (n) => formatCurrency(n, settings.currencySymbol)
const about = (n) => formatCurrency(Math.round(n), settings.currencySymbol)
const now = new Date()
const report = computed(() =>
  analyze(
    { expenses, income, recurring, bills: bills, categories, resetDay: sanitizeResetDay(settings.cycleResetDay), overallBudget: settings.overallBudget },
    { now, format: money }
  )
)
const GREY = '#8FA0AC'
const categoryOf = (id) => findById(id) || { name: id === null ? 'No category' : 'Deleted category', icon: '', color: GREY }
const dayText = (k) => formatDayKey(k, { year: false })

// ---- forecast
const f = computed(() => report.value.forecast)
const headline = computed(() => {
  const x = f.value
  if (x.budget !== null) {
    const d = x.projectedVsBudget
    return { text: d > 0 ? `${about(d)} over your ${money(x.budget)} budget` : `${about(-d)} under your ${money(x.budget)} budget`, tone: d > 0 ? 'text-status-over' : 'text-status-good' }
  }
  if (x.typical !== null) {
    const d = x.projected - x.typical
    if (Math.abs(d) < x.typical * 0.05) return { text: 'about the same as a typical cycle', tone: 'text-muted-foreground' }
    return { text: `${about(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than a typical cycle (${about(x.typical)})`, tone: d > 0 ? 'text-status-warn' : 'text-status-good' }
  }
  return { text: 'a first estimate: there is no earlier cycle to compare with yet', tone: 'text-muted-foreground' }
})
const forecastSeries = computed(() => {
  const s = f.value.series
  const out = [{ name: 'Spent so far', data: s.actual, color: 'var(--primary)' }, { name: 'Forecast', data: s.projected, color: 'var(--status-warn)', dash: 6 }]
  if (s.typical.some((v) => v !== null)) out.push({ name: 'A typical cycle', data: s.typical, color: GREY, dash: 2 })
  return out
})
// how the forecast was made, in words that fit the day (the last day of a cycle has no pace left to project)
const forecastNote = computed(() => {
  const x = f.value
  const parts = [
    x.days.left > 0
      ? `The forecast adds what you have spent, the recurring payments and bills still due this cycle, and your everyday pace for the ${x.days.left} ${x.days.left === 1 ? 'day' : 'days'} left.`
      : 'This is the last day of the cycle: the forecast is what you have spent plus the recurring payments and bills still due.',
  ]
  if (x.historicalRate !== null && x.days.left > 0) parts.push(`The pace blends this cycle (${about(x.currentRate)} a day) with your usual (${about(x.historicalRate)} a day), trusting this cycle more as it goes on.`)
  if (x.oneOffAbove !== null && x.oneOffSoFar > 0) parts.push(`One-off payments above ${about(x.oneOffAbove)} (${money(x.oneOffSoFar)} this cycle) are counted once, not projected forward.`)
  return parts.join(' ')
})
const forecastAria = computed(() => `Spending this cycle: ${money(f.value.spent)} so far by day ${f.value.days.elapsed} of ${f.value.days.total}, heading for about ${about(f.value.projected)}${f.value.typical !== null ? `; a typical cycle is about ${about(f.value.typical)}` : ''}.`)

// ---- score
const score = computed(() => report.value.score)
const scoreTone = (n) => (n >= 70 ? 'bg-status-good' : n >= 45 ? 'bg-status-warn' : 'bg-status-over')
const missingChecks = computed(() => {
  const have = new Set((score.value?.parts || []).map((p) => p.id))
  const hints = []
  if (!have.has('income') && !income.length) hints.push('add your income') // recorded income counts once a cycle with income has ended
  if (!have.has('budget')) hints.push('set a budget')
  if (!have.has('bills')) hints.push('track your bills')
  return hints
})

// ---- categories against their usual
const pace = computed(() => report.value.categories)
const paceRows = computed(() => pace.value.rows.slice(0, 8).map((r) => ({ ...r, category: categoryOf(r.categoryId) })))
const STATUS = { high: ['Higher than usual', 'warn'], low: ['Lower than usual', 'good'], usual: ['Usual', 'outline'], new: ['New this cycle', 'secondary'] }
const paceSeries = computed(() => [
  { name: 'This cycle so far', data: paceRows.value.map((r) => r.current), color: 'var(--primary)' },
  { name: 'Usual by this day', data: paceRows.value.map((r) => r.typical), color: GREY },
])

// ---- recurring
const recurringRows = computed(() => report.value.recurring)
const fixedMonthly = computed(() => recurringRows.value.filter((r) => r.active && (r.kind === 'subscription' || r.tracked) && r.cadence === 'monthly').reduce((s, r) => s + r.monthly, 0))

// ---- habits
const habitName = (h) => h.name || `${categoryOf(h.categoryId).name} (no note)`

// ---- calendar heat map: 4 levels from the quartiles of the days that had spending
const noSpend = computed(() => report.value.noSpend)
const levels = computed(() => {
  const totals = (noSpend.value?.calendar || []).filter((c) => c.total > 0).map((c) => c.total).sort((a, b) => a - b)
  const q = (p) => (totals.length ? totals[Math.min(totals.length - 1, Math.floor(p * totals.length))] : 0)
  return [q(0.25), q(0.5), q(0.75)]
})
function levelOf(total) {
  if (total <= 0) return 0
  const [a, b, c] = levels.value
  return total <= a ? 1 : total <= b ? 2 : total <= c ? 3 : 4
}
const LEVEL_CLASS = ['heat-0', 'heat-1', 'heat-2', 'heat-3', 'heat-4']
const calendarAria = computed(() => {
  const n = noSpend.value
  if (!n) return ''
  return `Everyday spending for each of the last ${n.calendar.length} days, darker for more. ${n.current.noSpend} of ${n.current.days} days this cycle had no everyday spending.`
})

// ---- patterns
const p = computed(() => report.value.patterns)
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-6" data-testid="insights-page">
    <ReportsTabs />
    <p class="m-0 flex items-start gap-2 text-sm text-muted-foreground">
      <Info class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>What your records say about your spending, and what you could do about it. All of this is worked out on this device; nothing is sent anywhere.</span>
    </p>

    <Card v-if="!expenses.length">
      <CardContent class="flex flex-col items-center gap-3 p-14 text-center">
        <h2 class="m-0 font-display text-xl">No insights yet</h2>
        <p class="m-0 text-muted-foreground">Add your expenses as you spend and this page will start to explain them.</p>
        <Button @click="router.push('/expenses')">Add an expense</Button>
      </CardContent>
    </Card>

    <template v-else>
      <Card v-if="!report.enough" data-testid="insights-warming-up">
        <CardContent class="flex flex-col gap-2 p-5">
          <h2 class="m-0 text-base font-semibold">Insights are warming up</h2>
          <p class="m-0 text-sm text-muted-foreground">They need records on at least 14 different days to say something useful. You have {{ report.activeDays }} so far; the forecast below already works.</p>
          <div class="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" :aria-valuenow="report.activeDays" aria-valuemin="0" aria-valuemax="14" aria-label="Days with records, out of 14">
            <div class="h-full rounded-full bg-primary" :style="{ width: Math.min(100, (report.activeDays / 14) * 100) + '%' }" />
          </div>
        </CardContent>
      </Card>

      <!-- forecast + score -->
      <section class="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card class="lg:col-span-2" data-testid="insights-forecast">
          <CardContent class="flex flex-col gap-3 p-5">
            <div class="flex items-center gap-2 text-sm font-semibold"><TrendingUp class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">Where this cycle is heading</h2></div>
            <div>
              <div class="text-xs text-muted-foreground">{{ cycleLabel(f.cycle) }} · day {{ f.days.elapsed }} of {{ f.days.total }}</div>
              <div class="amount text-3xl font-semibold" data-testid="forecast-total">About {{ about(f.projected) }}</div>
              <div class="text-sm" :class="headline.tone" data-testid="forecast-headline">{{ headline.text }}</div>
            </div>
            <LineChart :labels="f.series.days.map(dayText)" :series="forecastSeries" :reference="f.budget" reference-label="Budget" :height="240" :aria-label="forecastAria" />
            <dl class="m-0 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
              <div><dt class="text-xs text-muted-foreground">Spent so far</dt><dd class="amount m-0 font-semibold">{{ money(f.spent) }}</dd></div>
              <div><dt class="text-xs text-muted-foreground">Still to come</dt><dd class="amount m-0 font-semibold">{{ money(f.toComeTotal) }}</dd><dd class="m-0 text-xs text-muted-foreground">recurring and bills</dd></div>
              <div><dt class="text-xs text-muted-foreground">Everyday pace</dt><dd class="amount m-0 font-semibold">{{ about(f.dailyRate) }} / day</dd></div>
              <div v-if="f.safePerDay !== null"><dt class="text-xs text-muted-foreground">Safe to spend</dt><dd class="amount m-0 font-semibold">{{ about(f.safePerDay) }} / day</dd><dd class="m-0 text-xs text-muted-foreground">to stay within budget</dd></div>
            </dl>
            <p class="m-0 text-xs text-muted-foreground" data-testid="forecast-note">{{ forecastNote }}</p>
          </CardContent>
        </Card>

        <Card data-testid="insights-score">
          <CardContent class="flex flex-col gap-3 p-5">
            <div class="flex items-center gap-2"><ShieldCheck class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">Spending health</h2></div>
            <template v-if="score">
              <div class="flex items-baseline gap-2">
                <span class="amount text-4xl font-semibold" data-testid="score-value">{{ score.score }}</span>
                <span class="text-sm text-muted-foreground">/ 100 · {{ score.label }}</span>
              </div>
              <ul class="m-0 flex list-none flex-col gap-2.5 p-0">
                <li v-for="part in score.parts" :key="part.id" class="flex flex-col gap-1">
                  <div class="flex items-center justify-between gap-2 text-sm"><span>{{ part.label }}</span><span class="amount font-medium">{{ part.score }}</span></div>
                  <div class="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true"><div class="h-full rounded-full" :class="scoreTone(part.score)" :style="{ width: part.score + '%' }" /></div>
                  <p class="m-0 text-xs text-muted-foreground">{{ part.detail }}</p>
                </li>
              </ul>
              <p class="m-0 text-xs text-muted-foreground">Based on {{ score.parts.length }} of 5 checks.<template v-if="missingChecks.length"> For a fuller picture, {{ missingChecks.join(', ') }}.</template></p>
            </template>
            <p v-else class="m-0 text-sm text-muted-foreground">A score needs at least two things to judge: a few cycles of records, your income, a budget or your bills.</p>
          </CardContent>
        </Card>
      </section>

      <!-- recommendations -->
      <Card v-if="report.recommendations.length" data-testid="recommendations">
        <CardContent class="flex flex-col gap-3 p-5">
          <div class="flex items-center gap-2"><Lightbulb class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">What you could do</h2></div>
          <ol class="m-0 flex list-none flex-col gap-0 p-0">
            <li v-for="(r, i) in report.recommendations" :key="r.id" class="flex gap-3 border-t border-border py-3 first:border-t-0 first:pt-0" data-testid="recommendation">
              <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold" :class="r.urgent ? 'bg-status-over/15 text-status-over' : 'bg-muted text-foreground'" aria-hidden="true">{{ i + 1 }}</span>
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium">{{ r.title }}</span>
                  <Badge v-if="r.urgent" variant="over">This cycle</Badge>
                  <Badge v-if="r.impact" variant="good">Could save about {{ about(r.impact) }} a year</Badge>
                </div>
                <p class="m-0 text-sm text-muted-foreground">{{ r.detail }}</p>
                <a v-if="r.action.to.startsWith('#')" :href="r.action.to" class="self-start text-sm text-primary underline underline-offset-2">{{ r.action.label }}</a>
                <RouterLink v-else :to="r.action.to" class="self-start text-sm text-primary underline underline-offset-2">{{ r.action.label }}</RouterLink>
              </div>
            </li>
          </ol>
        </CardContent>
      </Card>

      <!-- categories against their usual -->
      <Card id="categories" class="scroll-mt-4" data-testid="insights-categories">
        <CardContent class="flex flex-col gap-3 p-5">
          <h2 class="m-0 text-sm font-semibold">Categories against your usual</h2>
          <template v-if="pace.ready && paceRows.length">
            <p class="m-0 text-xs text-muted-foreground">This cycle so far, against what you usually spend by day {{ pace.elapsed }} of a cycle (the middle value of your last {{ pace.cycles }} cycles).</p>
            <BarChart :labels="paceRows.map((r) => r.category.name)" :series="paceSeries" horizontal :height="Math.max(200, paceRows.length * 44)" :aria-label="'Categories this cycle against your usual: ' + paceRows.map((r) => `${r.category.name} ${money(r.current)}, usually ${money(r.typical)}`).join('; ')" />
            <ul class="m-0 flex list-none flex-col p-0 text-sm">
              <li v-for="r in paceRows" :key="String(r.categoryId)" class="flex flex-wrap items-center gap-2 border-t border-border py-2">
                <span aria-hidden="true">{{ r.category.icon }}</span>
                <span class="min-w-0 flex-1 truncate font-medium">{{ r.category.name }}</span>
                <Badge :variant="STATUS[r.status][1]">{{ STATUS[r.status][0] }}</Badge>
                <span class="text-right">
                  <span class="amount block text-sm font-medium">{{ money(r.current) }}</span>
                  <span class="block whitespace-nowrap text-xs text-muted-foreground">usually {{ money(r.typical) }}</span>
                </span>
              </li>
            </ul>
          </template>
          <p v-else class="m-0 text-sm text-muted-foreground">This needs at least 3 earlier cycles with records ({{ pace.cycles }} so far), so a normal cycle can be told from an unusual one.</p>
        </CardContent>
      </Card>

      <!-- recurring payments -->
      <Card id="recurring" class="scroll-mt-4" data-testid="insights-recurring">
        <CardContent class="flex flex-col gap-3 p-5">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex items-center gap-2"><Repeat class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">Subscriptions and regular payments</h2></div>
            <span v-if="fixedMonthly > 0" class="text-xs text-muted-foreground">Fixed monthly payments: <span class="amount font-medium text-foreground">{{ about(fixedMonthly) }}</span> a month, {{ about(fixedMonthly * 12) }} a year</span>
          </div>
          <p class="m-0 text-xs text-muted-foreground">Found from your notes: the same payment, at a similar amount, every week or every month.</p>
          <ul v-if="recurringRows.length" class="m-0 flex list-none flex-col p-0 text-sm">
            <li v-for="r in recurringRows" :key="r.key" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border py-2.5" data-testid="recurring-row">
              <div class="min-w-0 flex-1 basis-40">
                <div class="font-medium">{{ r.name }}</div>
                <div class="text-xs text-muted-foreground">{{ r.cadence === 'weekly' ? 'Every week' : 'Every month' }} · {{ r.count }} payments · last on {{ dayText(r.lastDay) }}<template v-if="r.active"> · next around {{ dayText(r.nextDay) }}</template></div>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <Badge :variant="r.kind === 'subscription' ? 'secondary' : 'outline'">{{ r.kind === 'subscription' ? 'Subscription' : 'Regular' }}</Badge>
                <Badge v-if="r.priceChange !== null" :variant="r.priceChange > 0 ? 'warn' : 'good'">{{ r.priceChange > 0 ? 'Up' : 'Down' }} {{ Math.abs(Math.round(r.priceChange)) }}%</Badge>
                <Badge v-if="!r.active" variant="outline">May have stopped</Badge>
                <Badge v-if="r.tracked" variant="good">Set up as recurring</Badge>
                <RouterLink v-else-if="r.active" to="/recurring" class="text-xs text-primary underline underline-offset-2">Add as recurring</RouterLink>
              </div>
              <div class="w-28 text-right">
                <div class="amount font-semibold">{{ money(r.typical) }}</div>
                <div class="text-xs text-muted-foreground">{{ about(r.yearly) }} a year</div>
              </div>
            </li>
          </ul>
          <p v-else class="m-0 text-sm text-muted-foreground">Nothing repeats regularly yet. Writing the same short note for the same payment (for example "Netflix") lets Hisaab spot it.</p>
        </CardContent>
      </Card>

      <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <!-- habits -->
        <Card id="habits" class="scroll-mt-4" data-testid="insights-habits">
          <CardContent class="flex flex-col gap-3 p-5">
            <div class="flex items-center gap-2"><Coffee class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">Small things that add up</h2></div>
            <p class="m-0 text-xs text-muted-foreground">Everyday purchases you make often, over the last 3 months, and what they come to in a year at the same rate.</p>
            <ul v-if="report.habits.length" class="m-0 flex list-none flex-col p-0 text-sm">
              <li v-for="h in report.habits" :key="h.key" class="flex items-center gap-3 border-t border-border py-2" data-testid="habit-row">
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium">{{ habitName(h) }}</div>
                  <div class="text-xs text-muted-foreground">{{ h.count }} times · {{ h.perWeek.toFixed(1) }} a week · {{ money(h.average) }} each</div>
                </div>
                <div class="text-right">
                  <div class="amount font-semibold">{{ about(h.yearly) }}</div>
                  <div class="text-xs text-muted-foreground">a year</div>
                </div>
              </li>
            </ul>
            <p v-else class="m-0 text-sm text-muted-foreground">No small purchase repeats often enough yet.</p>
          </CardContent>
        </Card>

        <!-- unusual -->
        <Card data-testid="insights-unusual">
          <CardContent class="flex flex-col gap-3 p-5">
            <div class="flex items-center gap-2"><AlertTriangle class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">Unusual expenses</h2></div>
            <p class="m-0 text-xs text-muted-foreground">Payments of the last 45 days far bigger than your usual one in the same category.</p>
            <ul v-if="report.unusual.length" class="m-0 flex list-none flex-col p-0 text-sm">
              <li v-for="u in report.unusual.slice(0, 6)" :key="u.id" class="flex items-center gap-3 border-t border-border py-2" data-testid="unusual-row">
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium">{{ u.note || categoryOf(u.categoryId).name }}</div>
                  <div class="text-xs text-muted-foreground">{{ dayText(u.day) }} · {{ categoryOf(u.categoryId).name }} · {{ u.times.toFixed(1) }}× your usual {{ money(u.typical) }}</div>
                </div>
                <div class="amount font-semibold">{{ money(u.amount) }}</div>
              </li>
            </ul>
            <p v-else class="m-0 text-sm text-muted-foreground">Nothing out of the ordinary lately.</p>
          </CardContent>
        </Card>
      </section>

      <!-- calendar -->
      <Card v-if="noSpend" id="calendar" class="scroll-mt-4" data-testid="insights-calendar">
        <CardContent class="flex flex-col gap-4 p-5">
          <div class="flex items-center gap-2"><CalendarDays class="h-4 w-4 text-muted-foreground" aria-hidden="true" /><h2 class="m-0 text-sm font-semibold">Your spending calendar</h2></div>
          <dl class="m-0 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            <div><dt class="text-xs text-muted-foreground">No-spend days this cycle</dt><dd class="amount m-0 font-semibold" data-testid="no-spend-current">{{ noSpend.current.noSpend }} of {{ noSpend.current.days }}</dd></div>
            <div v-if="noSpend.previous"><dt class="text-xs text-muted-foreground">Last cycle</dt><dd class="amount m-0 font-semibold">{{ noSpend.previous.noSpend }} of {{ noSpend.previous.days }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Current streak</dt><dd class="amount m-0 font-semibold">{{ noSpend.streak }} {{ noSpend.streak === 1 ? 'day' : 'days' }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Best in 90 days</dt><dd class="amount m-0 font-semibold">{{ noSpend.best }} {{ noSpend.best === 1 ? 'day' : 'days' }}</dd></div>
          </dl>
          <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Spending calendar (scrolls sideways)">
            <div class="flex gap-2">
              <div class="grid grid-rows-7 gap-1 pt-0 text-[10px] leading-3 text-muted-foreground" aria-hidden="true">
                <span v-for="(d, i) in ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']" :key="i" class="h-3.5">{{ d }}</span>
              </div>
              <div class="heat-grid" role="img" :aria-label="calendarAria" data-testid="heat-grid">
                <span v-for="c in noSpend.calendar" :key="c.day" class="heat-cell" :class="c.tracked ? LEVEL_CLASS[levelOf(c.total)] : 'heat-none'" :title="c.tracked ? `${dayText(c.day)}: ${c.total > 0 ? money(c.total) : 'no everyday spending'}` : dayText(c.day)" />
              </div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" aria-hidden="true">
            <span>No spending</span>
            <span v-for="l in [0, 1, 2, 3, 4]" :key="l" class="heat-cell" :class="LEVEL_CLASS[l]" />
            <span>More</span>
          </div>
          <p class="m-0 text-xs text-muted-foreground">Bills and recurring payments do not count against a no-spend day.</p>
        </CardContent>
      </Card>

      <!-- patterns -->
      <Card v-if="p" id="patterns" class="scroll-mt-4" data-testid="insights-patterns">
        <CardContent class="flex flex-col gap-3 p-5">
          <h2 class="m-0 text-sm font-semibold">Patterns in the last 3 months</h2>
          <dl class="m-0 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt class="text-xs text-muted-foreground">Weekends</dt><dd class="m-0"><span class="amount font-semibold">{{ Math.round(p.weekendShare) }}%</span> of everyday spending <span class="text-xs text-muted-foreground">(29% would be an even spread)</span></dd></div>
            <div><dt class="text-xs text-muted-foreground">Busiest day</dt><dd class="m-0"><span class="font-semibold">{{ p.busiestDay }}</span>, {{ about(p.busiestAverage) }} on average <span class="text-xs text-muted-foreground">(a typical day: {{ about(p.overallAverage) }})</span></dd></div>
            <div><dt class="text-xs text-muted-foreground">Filed as "Other"</dt><dd class="m-0"><span class="amount font-semibold">{{ Math.round(p.vagueShare) }}%</span> of everyday spending</dd></div>
            <div><dt class="text-xs text-muted-foreground">Entries without a note</dt><dd class="m-0"><span class="amount font-semibold">{{ Math.round(p.noNoteShare) }}%</span> of {{ p.entries }}</dd></div>
          </dl>
        </CardContent>
      </Card>

      <details class="rounded-lg border border-border bg-card p-4 text-sm" data-testid="insights-method">
        <summary class="cursor-pointer font-medium">How these are worked out</summary>
        <ul class="mb-0 mt-3 flex flex-col gap-2 pl-5 text-muted-foreground">
          <li>"Usual" and "typical" are the middle value (the median) of your own past cycles, so one very expensive month cannot distort them.</li>
          <li>Everyday spending leaves out recurring payments and bills. A single payment far above your usual size (worked out with a robust outlier test) is a one-off: it counts once and is never projected forward.</li>
          <li>A category is "higher than usual" only when it is well outside its normal range for this point of the cycle, compared like for like (day 12 against the first 12 days of earlier cycles).</li>
          <li>Subscriptions are notes that repeat every week or month at a similar amount; a set price makes it a subscription, a varying one a regular payment.</li>
          <li>The health score averages only the checks there is data for; each check shows its own reason. The income check uses bands like those of the FinHealth Score.</li>
          <li>Nothing here leaves your device, and nothing is guessed by a remote service.</li>
        </ul>
      </details>
    </template>
  </div>
</template>

<style scoped>
.heat-grid {
  display: grid;
  grid-template-rows: repeat(7, 0.875rem);
  grid-auto-flow: column;
  grid-auto-columns: 0.875rem;
  gap: 0.25rem;
}
.heat-cell {
  display: inline-block;
  width: 0.875rem;
  height: 0.875rem;
  border-radius: 0.1875rem;
}
.heat-none { background: transparent; outline: 1px dashed var(--border); outline-offset: -1px; }
.heat-0 { background: var(--muted); outline: 1px solid var(--border); outline-offset: -1px; }
.heat-1 { background: color-mix(in oklab, var(--primary) 25%, var(--card)); }
.heat-2 { background: color-mix(in oklab, var(--primary) 50%, var(--card)); }
.heat-3 { background: color-mix(in oklab, var(--primary) 75%, var(--card)); }
.heat-4 { background: var(--primary); }
</style>
