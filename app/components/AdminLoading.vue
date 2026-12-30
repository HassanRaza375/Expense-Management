<script setup>
import { LoaderCircle } from '@lucide/vue'
import { Card, CardContent } from '@/components/ui/card/index.js'

// The admin pages' loading state. The first load shows a skeleton shaped like the page that is coming (stat tiles, a table,
// or an account's detail), so the layout does not jump when the data arrives. A reload of data already on screen (a filter,
// the next page, after a change) shows only a thin bar above the content ("bar"). One live status line tells screen readers.
// The shimmer stops for people who ask for reduced motion.
defineProps({
  variant: { type: String, default: 'table' }, // 'stats' | 'table' | 'detail' | 'bar'
  label: { type: String, default: 'Loading' },
  rows: { type: Number, default: 6 },
  columns: { type: Number, default: 5 },
})
</script>

<template>
  <div v-if="variant === 'bar'" class="admin-bar" role="status" data-testid="admin-refreshing">
    <span class="sr-only">{{ label }}…</span>
    <span class="admin-bar-fill" aria-hidden="true" />
  </div>

  <div v-else class="flex flex-col gap-4" role="status" aria-live="polite" data-testid="admin-loading">
    <div class="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle class="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      <span>{{ label }}…</span>
    </div>

    <div v-if="variant === 'stats'" class="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden="true">
      <Card v-for="n in 6" :key="n">
        <CardContent class="flex flex-col gap-2 pt-6">
          <span class="sk h-3 w-24" />
          <span class="sk h-7 w-16" />
        </CardContent>
      </Card>
    </div>

    <Card v-if="variant === 'stats' || variant === 'table'" aria-hidden="true">
      <CardContent class="flex flex-col gap-3 pt-6">
        <div class="flex gap-4">
          <span v-for="c in columns" :key="c" class="sk h-3 flex-1 opacity-70" />
        </div>
        <div v-for="r in rows" :key="r" class="flex gap-4 border-t border-border pt-3">
          <span v-for="c in columns" :key="c" class="sk h-4 flex-1" :style="{ maxWidth: c === 1 ? '40%' : '18%' }" />
        </div>
      </CardContent>
    </Card>

    <template v-if="variant === 'detail'">
      <Card aria-hidden="true">
        <CardContent class="flex flex-col gap-3 pt-6">
          <span class="sk h-5 w-64 max-w-full" />
          <span class="sk h-3 w-96 max-w-full" />
          <div class="flex flex-wrap gap-3 pt-2">
            <span class="sk h-9 w-56" />
            <span class="sk h-9 w-64" />
            <span class="sk h-9 w-32" />
          </div>
          <div class="flex gap-2 pt-1">
            <span class="sk h-9 w-20" />
            <span class="sk h-9 w-52" />
          </div>
        </CardContent>
      </Card>
      <Card v-for="n in 2" :key="n" aria-hidden="true">
        <CardContent class="flex flex-col gap-2 pt-6">
          <span class="sk h-4 w-40" />
          <span class="sk h-3 w-3/4" />
          <span class="sk h-3 w-1/2" />
        </CardContent>
      </Card>
    </template>
  </div>
</template>

<style scoped>
.sk {
  display: block;
  border-radius: 0.375rem;
  background: linear-gradient(90deg, var(--muted) 25%, color-mix(in oklab, var(--muted), var(--foreground) 7%) 50%, var(--muted) 75%);
  background-size: 200% 100%;
  animation: admin-shimmer 1.4s ease-in-out infinite;
}
.admin-bar {
  position: relative;
  height: 3px;
  overflow: hidden;
  border-radius: 9999px;
  background: var(--muted);
}
.admin-bar-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 35%;
  border-radius: 9999px;
  background: var(--primary);
  animation: admin-slide 1.1s ease-in-out infinite;
}
@keyframes admin-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
@keyframes admin-slide {
  from { transform: translateX(-100%); }
  to { transform: translateX(300%); }
}
@media (prefers-reduced-motion: reduce) {
  .sk { animation: none; }
  .admin-bar-fill { animation: none; width: 100%; opacity: 0.5; }
}
</style>
