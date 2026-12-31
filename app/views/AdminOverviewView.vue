<script setup>
import { computed } from 'vue'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card/index.js'
import AdminNav from '../components/AdminNav.vue'
import AdminLoading from '../components/AdminLoading.vue'
import BarChart from '../components/BarChart.vue'
import { adminGet, useAdminLoad, minor } from '../composables/useAdmin'
import { formatBytes } from '../utils/receipts.js'
import { localDayKey } from '../utils/reporting.js'
import { monthKeys, monthLabel } from '../utils/spending.js'

// The service at a glance (redesign phase 5, D73): the counts, how many accounts joined each month (grouped by THIS browser's local
// month from each account's creation time: the server never works out a month, rule 3), and expenses per month across accounts.
const { data, error, loading } = useAdminLoad(() => adminGet('/api/admin/overview'))

const months = monthKeys(12)
const signupSeries = computed(() => {
  const counts = new Map(months.map((m) => [m, 0]))
  for (const iso of data.value?.signups ?? []) {
    const k = localDayKey(iso)?.slice(0, 7)
    if (k && counts.has(k)) counts.set(k, counts.get(k) + 1)
  }
  return [...counts.values()]
})
const joinedThisYear = computed(() => signupSeries.value.reduce((s, n) => s + n, 0))
const expenseMonths = computed(() => data.value?.expenses ?? [])
const plain = (v) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })
</script>

<template>
  <div class="flex max-w-5xl flex-col gap-4" data-testid="admin-overview">
    <AdminNav />
    <p v-if="error" class="m-0 text-sm text-destructive" role="alert">{{ error }}</p>
    <AdminLoading v-else-if="loading" variant="stats" label="Loading the overview" />
    <template v-else-if="data">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card v-for="s in [['Users', data.users], ['Super admins', data.superAdmins], ['Disabled', data.disabled], ['Synced in the last 7 days', data.activeLast7Days], ['Records', data.records], ['Stored', formatBytes(data.bytes)]]" :key="s[0]">
          <CardContent class="pt-6">
            <div class="text-xs text-muted-foreground">{{ s[0] }}</div>
            <div class="amount text-2xl font-semibold" :data-testid="'stat-' + s[0]">{{ s[1] }}</div>
          </CardContent>
        </Card>
      </div>

      <div class="grid gap-4 lg:grid-cols-2">
        <Card data-testid="admin-signups">
          <CardHeader><CardTitle class="text-base">New accounts per month</CardTitle></CardHeader>
          <CardContent class="flex flex-col gap-2">
            <p class="m-0 text-sm text-muted-foreground"><span class="amount font-medium text-foreground">{{ joinedThisYear }}</span> joined in the last 12 months.</p>
            <BarChart :labels="months.map((m) => monthLabel(m))" :series="[{ name: 'New accounts', data: signupSeries }]" :height="220" :format="plain" :aria-label="'New accounts per month: ' + months.map((m, i) => monthLabel(m, { year: true }) + ' ' + signupSeries[i]).join(', ')" empty-text="No new accounts in the last 12 months" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle class="text-base">Expenses per month, all accounts</CardTitle></CardHeader>
          <CardContent class="flex flex-col gap-2">
            <BarChart :labels="expenseMonths.map((m) => monthLabel(m.month))" :series="[{ name: 'Net', data: expenseMonths.map((m) => m.net / 100) }]" :height="220" :format="plain" :aria-label="'Net expenses per month: ' + expenseMonths.map((m) => monthLabel(m.month, { year: true }) + ' ' + minor(m.net)).join(', ')" empty-text="Nothing yet" />
            <details class="text-sm">
              <summary class="cursor-pointer text-muted-foreground">The exact figures</summary>
              <div class="mt-2 overflow-x-auto" tabindex="0" role="region" aria-label="Table (scrolls sideways)">
                <table class="w-full text-sm">
                  <thead><tr class="text-left text-muted-foreground"><th class="py-1 pr-4">Month</th><th class="pr-4 text-right">Spent</th><th class="pr-4 text-right">Refunds</th><th class="pr-4 text-right">Net</th><th class="text-right">Count</th></tr></thead>
                  <tbody>
                    <tr v-for="m in expenseMonths" :key="m.month" class="border-t border-border"><td class="py-1 pr-4">{{ m.month }}</td><td class="amount pr-4 text-right">{{ minor(m.gross) }}</td><td class="amount pr-4 text-right">{{ minor(m.refunds) }}</td><td class="amount pr-4 text-right font-medium">{{ minor(m.net) }}</td><td class="text-right">{{ m.count }}</td></tr>
                    <tr v-if="!expenseMonths.length"><td colspan="5" class="py-2 text-muted-foreground">Nothing yet.</td></tr>
                  </tbody>
                </table>
              </div>
            </details>
          </CardContent>
        </Card>
      </div>
      <p class="m-0 text-xs text-muted-foreground">Amounts are in each account's own currency. Totals come from amounts, dates and categories only; notes, receipts, attachments, the Vault and passwords are never read.</p>
    </template>
  </div>
</template>
