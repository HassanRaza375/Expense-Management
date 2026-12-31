<script setup>
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ShieldCheck, UserRound, LayoutDashboard, Receipt, Banknote, Landmark, Scale, PiggyBank, ReceiptText, Repeat, Tags, Target, Lock, Package, Bike, HandCoins, ChartCandlestick, Settings, Sun, Moon, BookText, ChartPie, Lightbulb } from '@lucide/vue'
import { useSettings } from '../composables/useSettings.js'
import { accountsEnabled, useAccount, refresh as refreshAccount } from '../composables/useAccount'
import { isUserCacheActive } from '../utils/storage.js'
import { useSidebar } from '../composables/useSidebar.js'
import { cn } from '@/lib/utils.js'
import { Button } from '@/components/ui/button/index.js'
import { Badge } from '@/components/ui/badge/index.js'

defineProps({
  pendingRecurringCount: { type: Number, default: 0 },
})

const { settings, toggleTheme, isHidden } = useSettings()
const sidebar = useSidebar()
const route = useRoute()

watch(
  () => route.path,
  () => sidebar.closeMobile()
)

const accountsOn = accountsEnabled()

// The menu in groups (D69): what you do daily first, then understanding, planning, what you own, and setup. Every page is still one
// tap away; on a phone this is the drawer behind "More" in the bottom bar.
const baseSections = [
  { label: '', items: [{ path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] },
  { label: 'Track', items: [
    { path: '/expenses', label: 'Expenses', icon: Receipt },
    { path: '/income', label: 'Income', icon: Banknote },
    { path: '/recurring', label: 'Recurring', icon: Repeat },
    { path: '/bills', label: 'Bills', icon: ReceiptText },
  ] },
  { label: 'Understand', items: [
    { path: '/spending', label: 'Spending', icon: ChartPie },
    { path: '/insights', label: 'Insights', icon: Lightbulb },
    { path: '/budget', label: 'Budget', icon: Target },
  ] },
  { label: 'Wealth', items: [
    { path: '/accounts', label: 'Accounts', icon: Landmark },
    { path: '/net-worth', label: 'Net worth', icon: Scale },
    { path: '/goals', label: 'Goals', icon: PiggyBank },
    { path: '/investments', label: 'Investments', icon: ChartCandlestick },
    { path: '/assets', label: 'Assets', icon: Package },
    { path: '/lending', label: 'Lending', icon: HandCoins },
  ] },
  { label: 'Tools', items: [
    { path: '/vehicles', label: 'Vehicles', icon: Bike },
    { path: '/vault', label: 'Vault', icon: Lock },
  ] },
  { label: 'Setup', items: [
    { path: '/categories', label: 'Categories', icon: Tags },
    { path: '/settings', label: 'Settings', icon: Settings },
  ] },
]
// the Account entry exists only while accounts are turned on (guest mode: the sidebar is exactly what it was)
const accountState = useAccount()
// in account mode the page asks who is signed in; only a super admin sees the Admin entry (everyone else is told nothing: the pages answer as unknown addresses)
if (accountsOn && isUserCacheActive()) refreshAccount()
const sections = computed(() => {
  let list = baseSections
  if (accountsOn) {
    const extra = [{ path: '/account', label: 'Account', icon: UserRound }]
    if (accountState.profile?.role === 'superadmin') extra.push({ path: '/admin', label: 'Admin', icon: ShieldCheck })
    list = list.map((s) => (s.label === 'Setup' ? { ...s, items: [s.items[0], ...extra, s.items[1]] } : s))
  }
  // sections the person hid in Settings (D74) leave the menu; their pages still work by address
  return list.map((s) => ({ ...s, items: s.items.filter((i) => !isHidden(i.path)) })).filter((s) => s.items.length)
})
const isActive = (path) => route.path === path || route.path.startsWith(path + '/')
</script>

<template>
  <div
    v-if="sidebar.state.mobileOpen"
    class="fixed inset-0 z-40 bg-black/50 md:hidden"
    @click="sidebar.closeMobile()"
  />

  <aside
    :class="
      cn(
        'fixed inset-y-0 left-0 top-0 z-50 h-screen w-64 overflow-hidden border-r border-border bg-card transition-all duration-200 ease-in-out md:sticky md:z-auto',
        sidebar.state.mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
        sidebar.state.open ? 'md:w-64' : 'md:w-0 md:border-r-0'
      )
    "
  >
    <div class="flex h-full w-64 flex-col">
      <div class="flex items-center gap-2 px-5 pb-4 pt-6">
        <BookText class="h-5 w-5 shrink-0 text-primary" />
        <span class="font-display text-lg font-bold text-primary">Hisaab</span>
      </div>

      <nav aria-label="All pages" class="flex flex-1 flex-col gap-3 overflow-y-auto px-2 pb-2">
        <div v-for="s in sections" :key="s.label || 'home'" class="flex flex-col gap-0.5">
          <span v-if="s.label" class="px-3 pb-0.5 pt-1 text-xs font-medium text-muted-foreground">{{ s.label }}</span>
          <RouterLink
            v-for="item in s.items"
            :key="item.path"
            :to="item.path"
            :aria-current="isActive(item.path) ? 'page' : undefined"
            :class="
              cn(
                'flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
                isActive(item.path) && 'bg-accent font-medium text-primary'
              )
            "
          >
            <component :is="item.icon" class="h-4 w-4 shrink-0" aria-hidden="true" />
            <span class="flex-1 text-left">{{ item.label }}</span>
            <Badge v-if="item.path === '/recurring' && pendingRecurringCount > 0" variant="warn" class="px-1.5">
              {{ pendingRecurringCount }}
            </Badge>
          </RouterLink>
        </div>
      </nav>

      <div class="border-t border-border p-3">
        <Button variant="outline" size="sm" class="w-full" @click="toggleTheme">
          <Sun v-if="settings.theme === 'dark'" class="h-4 w-4" />
          <Moon v-else class="h-4 w-4" />
          {{ settings.theme === 'dark' ? 'Light' : 'Dark' }}
        </Button>
      </div>
    </div>
  </aside>
</template>
