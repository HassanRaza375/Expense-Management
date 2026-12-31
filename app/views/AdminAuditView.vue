<script setup>
import { ref, watch } from 'vue'
import { Download } from '@lucide/vue'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import AdminNav from '../components/AdminNav.vue'
import AdminLoading from '../components/AdminLoading.vue'
import { adminGet, useAdminLoad, when } from '../composables/useAdmin'
import { csvCell } from '../utils/reporting.js'

// The audit log (redesign phase 5, D73): filter by what was done and by which admin (on the server, so it covers the whole log),
// and save what is shown as a CSV file (written with the app's formula-safe CSV cells).
const page = ref(1)
const action = ref('')
const actor = ref('')
const query = () => new URLSearchParams({ page: String(page.value), ...(action.value ? { action: action.value } : {}), ...(actor.value.trim() ? { actor: actor.value.trim() } : {}) }).toString()
const { data, error, loading, load } = useAdminLoad(() => adminGet('/api/admin/audit?' + query()))
function go(p) {
  page.value = p
  load()
}
let timer = null
watch([action, actor], () => {
  page.value = 1
  clearTimeout(timer)
  timer = setTimeout(load, 300)
})
const ACTION_LABELS = { 'user.update': 'Name or email changed', 'user.role': 'Role changed', 'user.disable': 'Disabled', 'user.enable': 'Enabled', 'user.delete': 'Deleted', 'user.reset_email': 'Reset email sent' }
function exportCsv() {
  const rows = [['when', 'admin', 'action', 'what']].concat((data.value?.entries ?? []).map((e) => [new Date(e.at).toISOString(), e.actorEmail ?? '', e.action, describe(e.summary)]))
  const CRLF = String.fromCharCode(13, 10)
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(',')).join(CRLF) + CRLF], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'hisaab-audit-page-' + (data.value?.page ?? 1) + '.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}
const describe = (s) => {
  if (!s || typeof s !== 'object') return ''
  if (s.before && s.after) {
    return Object.keys(s.after)
      .filter((k) => s.before[k] !== s.after[k])
      .map((k) => `${k}: ${s.before[k]} to ${s.after[k]}`)
      .join('; ')
  }
  return s.before ? `${s.before.email} (${s.before.role})` : s.email || ''
}
</script>

<template>
  <div class="flex max-w-6xl flex-col gap-4" data-testid="admin-audit">
    <AdminNav />
    <p class="m-0 text-sm text-muted-foreground">Every change an admin makes: who, what, when, and a summary of the account fields that changed. Never notes or other private content.</p>
    <div class="flex flex-wrap items-end gap-3">
      <div class="flex flex-col gap-1">
        <label for="audit-action" class="text-xs text-muted-foreground">What was done</label>
        <select id="audit-action" v-model="action" class="h-9 rounded-md border border-input bg-transparent px-2 text-sm" data-testid="audit-action">
          <option value="">Everything</option>
          <option v-for="a in data?.actions ?? Object.keys(ACTION_LABELS)" :key="a" :value="a">{{ ACTION_LABELS[a] || a }}</option>
        </select>
      </div>
      <div class="flex flex-col gap-1">
        <label for="audit-actor" class="text-xs text-muted-foreground">Admin email contains</label>
        <Input id="audit-actor" v-model="actor" type="search" class="w-56" data-testid="audit-actor" />
      </div>
      <Button variant="outline" size="sm" class="ml-auto" :disabled="!data?.entries?.length" data-testid="audit-export" @click="exportCsv"><Download class="h-4 w-4" aria-hidden="true" /> Export CSV</Button>
    </div>
    <p v-if="error" class="m-0 text-sm text-destructive" role="alert">{{ error }}</p>
    <AdminLoading v-else-if="loading && !data" label="Loading the audit log" :columns="4" :rows="8" />
    <div class="-my-2 h-[3px]"><AdminLoading v-if="loading && data" variant="bar" label="Updating" /></div>
    <Card v-if="data">
      <CardContent class="overflow-x-auto pt-6" tabindex="0" role="region" aria-label="Table (scrolls sideways)">
        <table class="w-full text-sm">
          <thead><tr class="text-left text-muted-foreground"><th class="py-1 pr-4">When</th><th class="pr-4">Who</th><th class="pr-4">Action</th><th>What</th></tr></thead>
          <tbody>
            <tr v-for="e in data.entries" :key="e.id" class="border-t border-border" data-testid="audit-row"><td class="py-1.5 pr-4 whitespace-nowrap">{{ when(e.at) }}</td><td class="pr-4">{{ e.actorEmail }}</td><td class="pr-4"><span class="text-xs">{{ ACTION_LABELS[e.action] || e.action }}</span> <span class="font-mono text-xs text-muted-foreground">{{ e.action }}</span></td><td>{{ describe(e.summary) }}</td></tr>
            <tr v-if="!data.entries.length"><td colspan="4" class="py-2 text-muted-foreground">{{ action || actor ? 'No admin change matches.' : 'No admin changes yet.' }}</td></tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
    <div v-if="data && data.pages > 1" class="flex items-center gap-2 text-sm">
      <Button variant="outline" size="sm" :disabled="data.page <= 1 || loading" @click="go(data.page - 1)">Previous</Button>
      <span>Page {{ data.page }} of {{ data.pages }} ({{ data.total }} changes)</span>
      <Button variant="outline" size="sm" :disabled="data.page >= data.pages || loading" @click="go(data.page + 1)">Next</Button>
    </div>
  </div>
</template>
