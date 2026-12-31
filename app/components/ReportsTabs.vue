<script setup>
import { useRoute } from 'vue-router'
import { cn } from '@/lib/utils.js'

// Spending and Insights are one Reports area (redesign phase 3, D71): the same two tabs at the top of both pages, and the phone's
// bottom bar shows Reports as current on either. Each page keeps its own address, so links and bookmarks keep working.
const route = useRoute()
const tabs = [
  { to: '/spending', label: 'Spending', hint: 'Where it goes' },
  { to: '/insights', label: 'Insights', hint: 'What it means' },
]
</script>

<template>
  <nav aria-label="Reports" class="inline-flex w-full rounded-lg border border-border bg-muted/40 p-1 sm:w-auto" data-testid="reports-tabs">
    <RouterLink
      v-for="t in tabs"
      :key="t.to"
      :to="t.to"
      :aria-current="route.path === t.to ? 'page' : undefined"
      :class="cn('flex flex-1 flex-col items-center rounded-md px-4 py-1.5 text-sm no-underline sm:flex-none', route.path === t.to ? 'bg-card font-semibold text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')"
    >
      {{ t.label }}
      <span class="text-xs font-normal text-muted-foreground">{{ t.hint }}</span>
    </RouterLink>
  </nav>
</template>
