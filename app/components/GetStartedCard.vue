<script setup>
import { ref } from 'vue'
import { Sparkles } from '@lucide/vue'
import { useSettings } from '../composables/useSettings.js'
import { useQuickAdd } from '../composables/useQuickAdd.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import { Button } from '@/components/ui/button/index.js'
import SectionPicker from './SectionPicker.vue'

// Get started (redesign phase 6, D74): shown on the Dashboard of a brand-new device only (no expense yet and not finished or
// skipped before). Three things that make every later screen right: the currency, the day the month starts, and which sections
// to show. Everything can be changed later in Settings.
const { settings, setCurrencySymbol, setCycleResetDay, markSetupDone } = useSettings()
const quick = useQuickAdd()
const currency = ref(settings.currencySymbol)
const day = ref(String(settings.cycleResetDay))
const SYMBOLS = ['₨', 'Rs', '$', '€', '£']

function finish(addFirst = false) {
  setCurrencySymbol(currency.value.trim() || '₨')
  setCycleResetDay(day.value)
  markSetupDone()
  if (addFirst) quick.open()
}
</script>

<template>
  <Card data-testid="get-started">
    <CardContent class="flex flex-col gap-5 p-5">
      <div class="flex items-start gap-3">
        <Sparkles class="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <h2 class="m-0 font-display text-xl">Welcome to Hisaab</h2>
          <p class="m-0 text-sm text-muted-foreground">Three quick choices, then add your first expense. You can change any of them later in Settings.</p>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <label for="gs-currency" class="text-sm font-medium">1. Your currency</label>
        <div class="flex flex-wrap items-center gap-2">
          <button v-for="s in SYMBOLS" :key="s" type="button" class="rounded-full border px-3 py-1 text-sm" :class="currency === s ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'" :aria-pressed="currency === s" @click="currency = s">{{ s }}</button>
          <input id="gs-currency" v-model="currency" type="text" maxlength="4" class="h-8 w-20 rounded-md border border-input bg-transparent px-2 text-sm" aria-describedby="gs-currency-hint" />
          <span id="gs-currency-hint" class="text-xs text-muted-foreground">or type your own</span>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <label for="gs-day" class="text-sm font-medium">2. The day your month starts</label>
        <p class="m-0 text-xs text-muted-foreground">Usually your payday. Budgets and reports count from this day.</p>
        <select id="gs-day" v-model="day" class="h-9 w-32 rounded-md border border-input bg-transparent px-2 text-sm" data-testid="gs-day">
          <option v-for="d in 31" :key="d" :value="String(d)">{{ d }}</option>
        </select>
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-sm font-medium">3. What you want to track</span>
        <p class="m-0 mb-1 text-xs text-muted-foreground">Expenses, income, recurring payments, reports and budgets are always there. Untick what you will not use; it only leaves the menu.</p>
        <SectionPicker />
      </div>

      <div class="flex flex-col gap-2 sm:flex-row">
        <Button size="lg" data-testid="gs-done" @click="finish(true)">Done, add my first expense</Button>
        <Button size="lg" variant="ghost" data-testid="gs-skip" @click="finish(false)">Skip for now</Button>
      </div>
    </CardContent>
  </Card>
</template>
