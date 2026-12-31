<script setup>
import { computed, ref, watch } from 'vue'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Badge } from '@/components/ui/badge/index.js'
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from '@/components/ui/dialog/index.js'
import { toast } from '@/components/ui/sonner/index.js'
import AdminNav from '../components/AdminNav.vue'
import AdminLoading from '../components/AdminLoading.vue'
import { adminGet, adminPatch, useAdminLoad, when } from '../composables/useAdmin'
import { useAccount } from '../composables/useAccount'
import { friendly } from '../lib/account/api'
import { formatBytes } from '../utils/receipts.js'

const search = ref('')
const role = ref('')
const status = ref('')
const page = ref(1)
const qs = () => new URLSearchParams({ ...(search.value ? { search: search.value } : {}), ...(role.value ? { role: role.value } : {}), ...(status.value ? { status: status.value } : {}), page: String(page.value) }).toString()
const { data, error, loading, load } = useAdminLoad(() => adminGet('/api/admin/users?' + qs()))

let timer = null
watch([search, role, status], () => {
  page.value = 1
  clearTimeout(timer)
  timer = setTimeout(load, 300)
})
function go(p) {
  page.value = p
  load()
}

// Quick actions from the list: disable / enable and super admin / ordinary user, each after a confirmation that says what will
// happen. They use the same PATCH route as the account's own page, so the server's rules are the same (audited, the admin cannot
// change themself, the last super admin stays) and its refusal is shown in the dialog. The admin's own row has no actions.
const account = useAccount()
const myId = computed(() => account.profile?.id ?? '')
const ACTIONS = {
  disable: { patch: { disabled: true }, title: (u) => `Disable ${u.email}?`, body: 'They are signed out on every device at once and cannot sign in until the account is enabled again. Nothing they stored is removed.', confirm: 'Disable account', variant: 'destructive', done: 'Account disabled' },
  enable: { patch: { disabled: false }, title: (u) => `Enable ${u.email}?`, body: 'They can sign in again with their own password.', confirm: 'Enable account', variant: 'default', done: 'Account enabled' },
  promote: { patch: { role: 'superadmin' }, title: (u) => `Make ${u.email} a super admin?`, body: 'They will see this admin panel and can change, disable and delete other accounts. Like you, they still cannot read anyone\'s notes, receipts or Vault.', confirm: 'Make super admin', variant: 'destructive', done: 'Now a super admin' },
  demote: { patch: { role: 'user' }, title: (u) => `Make ${u.email} an ordinary user?`, body: 'They lose access to the admin panel at once. Their own data is not touched.', confirm: 'Make ordinary user', variant: 'default', done: 'Now an ordinary user' },
}
const pendingAction = ref(null) // { user, kind }
const acting = ref(false)
const actionError = ref('')
const action = computed(() => (pendingAction.value ? ACTIONS[pendingAction.value.kind] : null))
function ask(user, kind) {
  actionError.value = ''
  pendingAction.value = { user, kind }
}
function closeDialog(open) {
  if (!open && !acting.value) pendingAction.value = null
}
async function confirmAction() {
  if (!pendingAction.value || acting.value) return
  const { user, kind } = pendingAction.value
  acting.value = true
  actionError.value = ''
  try {
    await adminPatch('/api/admin/users/' + encodeURIComponent(user.id), ACTIONS[kind].patch)
    pendingAction.value = null
    toast(ACTIONS[kind].done)
    await load()
  } catch (e) {
    actionError.value = friendly(e)
  } finally {
    acting.value = false
  }
}
</script>

<template>
  <div class="flex max-w-6xl flex-col gap-4" data-testid="admin-users">
    <AdminNav />
    <div class="flex flex-wrap items-end gap-3">
      <div class="flex flex-col gap-1">
        <label for="u-search" class="text-xs text-muted-foreground">Search name or email</label>
        <Input id="u-search" v-model="search" type="search" class="w-64" data-testid="user-search" />
      </div>
      <div class="flex flex-col gap-1">
        <label for="u-role" class="text-xs text-muted-foreground">Role</label>
        <select id="u-role" v-model="role" class="h-9 rounded-md border border-input bg-transparent px-2 text-sm" data-testid="user-role">
          <option value="">All</option>
          <option value="user">User</option>
          <option value="superadmin">Super admin</option>
        </select>
      </div>
      <div class="flex flex-col gap-1">
        <label for="u-status" class="text-xs text-muted-foreground">Status</label>
        <select id="u-status" v-model="status" class="h-9 rounded-md border border-input bg-transparent px-2 text-sm" data-testid="user-status">
          <option value="">All</option>
          <option value="enabled">Enabled</option>
          <option value="disabled">Disabled</option>
        </select>
      </div>
    </div>
    <p v-if="error" class="m-0 text-sm text-destructive" role="alert">{{ error }}</p>
    <AdminLoading v-else-if="loading && !data" label="Loading users" :columns="7" :rows="8" />
    <div class="-my-2 h-[3px]"><AdminLoading v-if="loading && data" variant="bar" label="Updating" /></div>
    <Card v-if="data" :class="loading && 'opacity-70 transition-opacity'" :aria-busy="loading">
      <CardContent class="overflow-x-auto pt-6" tabindex="0" role="region" aria-label="Table (scrolls sideways)">
        <table class="block w-full text-sm sm:table">
          <thead class="hidden sm:table-header-group">
            <tr class="text-left text-muted-foreground"><th class="py-1 pr-4">Email</th><th class="pr-4">Name</th><th class="pr-4">Role</th><th class="pr-4">Status</th><th class="pr-4 text-right">Records</th><th class="pr-4 text-right">Stored</th><th class="pr-4">Last sync</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody class="block sm:table-row-group">
            <tr v-for="u in data.users" :key="u.id" class="mb-2 block rounded-md border border-border p-3 sm:mb-0 sm:table-row sm:rounded-none sm:border-0 sm:border-t sm:p-0" data-testid="user-row">
              <td class="flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:py-1.5 sm:pr-4" data-label="Email"><RouterLink :to="'/admin/users/' + u.id" class="text-primary underline-offset-2 hover:underline">{{ u.email }}</RouterLink></td>
              <td class="flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:pr-4" data-label="Name">{{ u.name }}</td>
              <td class="flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:pr-4" data-label="Role"><Badge v-if="u.role === 'superadmin'" variant="secondary">Super admin</Badge><span v-else>User</span></td>
              <td class="flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:pr-4" data-label="Status"><Badge v-if="u.disabled" variant="warn">Disabled</Badge><span v-else>Enabled</span></td>
              <td class="amount flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:pr-4 sm:text-right" data-label="Records">{{ u.records }}</td>
              <td class="amount flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:pr-4 sm:text-right" data-label="Stored">{{ formatBytes(u.bytes) }}</td>
              <td class="flex justify-between gap-3 py-0.5 before:text-muted-foreground before:content-[attr(data-label)] sm:table-cell sm:before:content-none sm:pr-4" data-label="Last sync">{{ when(u.lastSyncAt) }}</td>
              <td class="flex justify-end pt-2 sm:table-cell sm:py-1 sm:text-right sm:whitespace-nowrap">
                <span v-if="u.id === myId" class="text-xs text-muted-foreground">You</span>
                <span v-else class="inline-flex gap-1">
                  <Button size="sm" variant="outline" :aria-label="(u.disabled ? 'Enable ' : 'Disable ') + u.email" :data-testid="u.disabled ? 'quick-enable' : 'quick-disable'" @click="ask(u, u.disabled ? 'enable' : 'disable')">{{ u.disabled ? 'Enable' : 'Disable' }}</Button>
                  <Button size="sm" variant="ghost" :aria-label="(u.role === 'superadmin' ? 'Make user ' : 'Make admin ') + u.email" :data-testid="u.role === 'superadmin' ? 'quick-demote' : 'quick-promote'" @click="ask(u, u.role === 'superadmin' ? 'demote' : 'promote')">{{ u.role === 'superadmin' ? 'Make user' : 'Make admin' }}</Button>
                </span>
              </td>
            </tr>
            <tr v-if="!data.users.length"><td colspan="8" class="py-2 text-muted-foreground">No users match.</td></tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
    <div v-if="data && data.pages > 1" class="flex items-center gap-2 text-sm" data-testid="user-pager">
      <Button variant="outline" size="sm" :disabled="data.page <= 1 || loading" @click="go(data.page - 1)">Previous</Button>
      <span>Page {{ data.page }} of {{ data.pages }} ({{ data.total }} users)</span>
      <Button variant="outline" size="sm" :disabled="data.page >= data.pages || loading" @click="go(data.page + 1)">Next</Button>
    </div>

    <Dialog :open="pendingAction !== null" @update:open="closeDialog">
      <DialogContent v-if="pendingAction && action" class="max-w-md">
        <DialogHeader>
          <DialogTitle>{{ action.title(pendingAction.user) }}</DialogTitle>
          <DialogDescription>{{ action.body }}</DialogDescription>
        </DialogHeader>
        <p v-if="actionError" class="m-0 text-sm text-destructive" role="alert" data-testid="quick-error">{{ actionError }}</p>
        <p class="m-0 text-xs text-muted-foreground">This change is written to the audit log.</p>
        <DialogFooter>
          <Button variant="outline" :disabled="acting" @click="closeDialog(false)">Cancel</Button>
          <Button :variant="action.variant" :disabled="acting" data-testid="quick-confirm" @click="confirmAction">{{ acting ? 'Saving…' : action.confirm }}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
