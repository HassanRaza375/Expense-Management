<script setup>
import { computed } from 'vue'
import { useSettings } from '@/composables/useSettings.js'
import { formatCurrency } from '../utils/currency.js'

// A bar chart for money: one series, or several stacked (month by month per category). Presentation only.
// The figure carries a written summary (ariaLabel) for screen readers; the numbers are also in the page's own text.
const props = defineProps({
  labels: { type: Array, required: true }, // x-axis labels, already formatted
  series: { type: Array, required: true }, // [{ name, data: [numbers], color }]
  stacked: { type: Boolean, default: false },
  horizontal: { type: Boolean, default: false },
  height: { type: Number, default: 260 },
  ariaLabel: { type: String, required: true },
  emptyText: { type: String, default: 'Nothing to show for this period' },
  // how a value is written in the tooltip (default: money in the person's currency; the admin passes plain numbers)
  format: { type: Function, default: null },
})

const { settings } = useSettings()

const hasData = computed(() => props.series.some((s) => s.data.some((v) => v !== 0)))
const money = (v) => (props.format ? props.format(v) : formatCurrency(v, settings.currencySymbol))
// axis labels stay short: 12,500 -> 12.5k
const compact = (v) => {
  const n = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (n >= 1e6) return sign + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
  if (n >= 1e3) return sign + (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k'
  return sign + Math.round(n)
}

const apexSeries = computed(() => props.series.map((s) => ({ name: s.name, data: s.data })))

const options = computed(() => ({
  chart: { type: 'bar', stacked: props.stacked, background: 'transparent', toolbar: { show: false }, animations: { enabled: false }, fontFamily: 'inherit' },
  plotOptions: { bar: { horizontal: props.horizontal, borderRadius: 3, borderRadiusApplication: 'end', borderRadiusWhenStacked: 'last', columnWidth: '60%', barHeight: '65%' } },
  colors: props.series.map((s) => s.color || 'var(--primary)'),
  xaxis: {
    categories: props.labels,
    labels: { style: { colors: 'var(--muted-foreground)' }, ...(props.horizontal ? { formatter: compact } : {}) },
    axisBorder: { show: false },
    axisTicks: { show: false },
  },
  yaxis: { labels: { style: { colors: 'var(--muted-foreground)' }, ...(props.horizontal ? {} : { formatter: compact }) } },
  grid: { borderColor: 'var(--border)', strokeDashArray: 3 },
  dataLabels: { enabled: false },
  legend: { show: props.series.length > 1, position: 'bottom', labels: { colors: 'var(--muted-foreground)' }, markers: { size: 6 } },
  tooltip: { theme: settings.theme, shared: props.stacked, intersect: false, y: { formatter: money } },
  stroke: { show: props.stacked, width: 1, colors: ['var(--card)'] },
  states: { hover: { filter: { type: 'darken', value: 0.9 } } },
}))
</script>

<template>
  <!-- a figure with a caption for screen readers, not role="img": the chart's legend is interactive, and an image cannot contain controls -->
  <figure class="m-0 flex items-center justify-center" :style="{ minHeight: height + 'px' }">
    <figcaption class="sr-only">{{ ariaLabel }}</figcaption>
    <apexchart v-if="hasData" class="w-full" type="bar" :height="height" :options="options" :series="apexSeries" />
    <div v-else class="text-sm text-muted-foreground">{{ emptyText }}</div>
  </figure>
</template>
