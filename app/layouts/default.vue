<script setup>
import { computed, onMounted, onBeforeUnmount, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { Menu, Plus } from '@lucide/vue'
import { useAppLock } from '../composables/useAppLock.js'
import { useSettings } from '../composables/useSettings.js'
import { useRecurring } from '../composables/useRecurring.js'
import { useSidebar } from '../composables/useSidebar.js'
import { currentCycle } from '../utils/reporting.js'
import { toDateCycle, sanitizeResetDay } from '../utils/budgetMath.js'
import { ensureMeta } from '../utils/storage.js'
import { Toaster } from '../components/ui/sonner/index.js'
import { Button } from '../components/ui/button/index.js'
import AppSidebar from '../components/AppSidebar.vue'
import LockView from '../views/LockView.vue'
import PwaUpdateToast from '../components/PwaUpdateToast.vue'
import SyncStatus from '../components/SyncStatus.vue'
import FirstSignInDialog from '../components/FirstSignInDialog.vue'
import BottomNav from '../components/BottomNav.vue'
import QuickAddDialog from '../components/QuickAddDialog.vue'
import { useQuickAdd } from '../composables/useQuickAdd.js'
import { startSync } from '../composables/useSync'

ensureMeta()

// account mode only: starts the sync engine (nothing happens in guest mode or while accounts are off)
onMounted(() => {
  startSync()
})

// "N" adds an expense from any page (D69), unless the person is typing or a dialog is open
const quick = useQuickAdd()
function onKey(e) {
  if (e.key !== 'n' && e.key !== 'N') return
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
  const t = e.target
  if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
  if (!lockState.isUnlocked || document.querySelector('[role="dialog"]')) return
  e.preventDefault()
  quick.open()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const { state: lockState } = useAppLock()
const { settings } = useSettings()
const { getPending } = useRecurring()
const sidebar = useSidebar()
const route = useRoute()

watchEffect(() => {
  document.documentElement.setAttribute('data-theme', settings.theme)
})

const pendingRecurringCount = computed(() => {
  const cycle = toDateCycle(currentCycle(new Date(), sanitizeResetDay(settings.cycleResetDay)))
  return getPending(cycle).length
})
</script>

<template>
  <div>
  <Toaster />
  <PwaUpdateToast />
  <FirstSignInDialog />
  <LockView v-if="!lockState.isUnlocked" />
  <div v-else class="flex min-h-screen">
    <AppSidebar :pending-recurring-count="pendingRecurringCount" />
    <div class="flex min-w-0 flex-1 flex-col">
      <header class="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-card/95 px-4 py-3 backdrop-blur">
        <Button variant="ghost" size="icon" class="hidden md:inline-flex" aria-label="Open or close the menu" @click="sidebar.toggle()">
          <Menu class="h-5 w-5" />
        </Button>
        <span class="font-display text-base font-semibold">{{ route.meta.title }}</span>
        <span class="flex-1" />
        <SyncStatus />
        <Button v-if="route.path !== '/expenses'" class="hidden md:inline-flex" size="sm" title="Add expense (N)" data-testid="header-add" @click="quick.open()"><Plus class="h-4 w-4" aria-hidden="true" /> Add expense</Button>
      </header>
      <!-- on a phone the bottom bar covers the last 4.5rem: keep the end of every page above it -->
      <main class="min-w-0 flex-1 p-4 pb-28 md:p-8">
        <slot />
      </main>
    </div>
    <BottomNav :pending-count="pendingRecurringCount" />
    <QuickAddDialog />
  </div>
  </div>
</template>
