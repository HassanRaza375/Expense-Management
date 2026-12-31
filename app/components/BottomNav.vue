<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { LayoutDashboard, Receipt, ChartPie, Menu, Plus } from '@lucide/vue'
import { useSidebar } from '../composables/useSidebar.js'
import { useQuickAdd } from '../composables/useQuickAdd.js'
import { cn } from '@/lib/utils.js'

// The phone's main navigation (D69): the four places people go every day and, in the middle, Add expense. "More" opens the full
// menu (the sidebar drawer). Hidden from tablet width up, where the sidebar stays open.
const props = defineProps({ pendingCount: { type: Number, default: 0 } })
const route = useRoute()
const sidebar = useSidebar()
const quick = useQuickAdd()

const tabs = [
  { to: '/dashboard', label: 'Home', icon: LayoutDashboard, match: ['/dashboard'] },
  { to: '/expenses', label: 'Expenses', icon: Receipt, match: ['/expenses'] },
  { to: '/spending', label: 'Reports', icon: ChartPie, match: ['/spending', '/insights'] },
]
const isActive = (t) => t.match.some((p) => route.path === p || route.path.startsWith(p + '/'))
const left = computed(() => tabs.slice(0, 2))
const right = computed(() => tabs.slice(2))
const item = 'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50'
</script>

<template>
  <nav aria-label="Main" class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" data-testid="bottom-nav">
    <ul class="m-0 grid list-none grid-cols-5 p-0">
      <li v-for="t in left" :key="t.to">
        <RouterLink :to="t.to" :aria-current="isActive(t) ? 'page' : undefined" :class="cn(item, isActive(t) ? 'font-semibold text-primary' : 'text-muted-foreground')">
          <component :is="t.icon" class="h-5 w-5" aria-hidden="true" />
          {{ t.label }}
        </RouterLink>
      </li>
      <li class="flex items-center justify-center">
        <button type="button" class="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg outline-none ring-4 ring-background focus-visible:ring-ring/60" aria-label="Add expense" data-testid="bottom-add" @click="quick.open()">
          <Plus class="h-6 w-6" aria-hidden="true" />
        </button>
      </li>
      <li v-for="t in right" :key="t.to">
        <RouterLink :to="t.to" :aria-current="isActive(t) ? 'page' : undefined" :class="cn(item, isActive(t) ? 'font-semibold text-primary' : 'text-muted-foreground')">
          <component :is="t.icon" class="h-5 w-5" aria-hidden="true" />
          {{ t.label }}
        </RouterLink>
      </li>
      <li>
        <button type="button" :class="cn(item, 'relative w-full', sidebar.state.mobileOpen ? 'font-semibold text-primary' : 'text-muted-foreground')" :aria-expanded="sidebar.state.mobileOpen" aria-label="More: the full menu" data-testid="bottom-more" @click="sidebar.toggle()">
          <Menu class="h-5 w-5" aria-hidden="true" />
          More
          <span v-if="props.pendingCount > 0" class="absolute right-1/2 top-2 mr-[-14px] h-2 w-2 rounded-full bg-status-warn" aria-hidden="true" />
          <span v-if="props.pendingCount > 0" class="sr-only">, {{ props.pendingCount }} to confirm</span>
        </button>
      </li>
    </ul>
  </nav>
</template>
