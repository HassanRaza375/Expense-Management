<script setup>
import { computed } from 'vue'
import { useSettings } from '@/composables/useSettings.js'
import { formatCurrency } from '../utils/currency.js'

// A line chart for money over time: several series (a missing value is a gap), each solid or dashed, and an optional
// horizontal reference line (a budget). Presentation only; the figure carries a written summary for screen readers.
const props = defineProps({
  labels: { type: Array, required: true }, // x-axis labels, already formatted
  series: { type: Array, required: true }, // [{ name, data: [number | null], color, dash: 0 | n }]
  reference: { type: Number, default: null }, // a horizontal line, for example the budget
  referenceLabel: { type: String, default: '' },
  height: { type: Number, default: 260 },
  ariaLabel: { type: String, required: true },
})

const { settings } = useSettings()
const money = (v) => formatCurrency(v, settings.currencySymbol)
const compact = (v) => {
  const n = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (n >= 1e6) return sign + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
  if (n >= 1e3) return sign + (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k'
  return sign + Math.round(n)
}

const apexSeries = computed(() => props.series.map((s) => ({ name: s.name, data: s.data })))
// at most about 6 labels on the axis, so they never run into each other on a phone; the tooltip still names each point
const step = computed(() => Math.max(1, Math.ceil(props.labels.length / 6)))
const axisLabels = computed(() => props.labels.map((l, i) => (i % step.value === 0 ? l : '')))
const options = computed(() => ({
  chart: { type: 'line', background: 'transparent', toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: false }, fontFamily: 'inherit' },
  colors: props.series.map((s) => s.color || 'var(--primary)'),
  stroke: { width: props.series.map((s) => (s.dash ? 2 : 3)), dashArray: props.series.map((s) => s.dash || 0), curve: 'straight' },
  markers: { size: 0, hover: { size: 4 } },
  xaxis: { categories: axisLabels.value, labels: { style: { colors: 'var(--muted-foreground)' }, rotate: 0 }, axisBorder: { show: false }, axisTicks: { show: false }, tooltip: { enabled: false } },
  yaxis: { labels: { style: { colors: 'var(--muted-foreground)' }, formatter: compact }, min: 0 },
  grid: { borderColor: 'var(--border)', strokeDashArray: 3 },
  legend: { show: true, position: 'bottom', labels: { colors: 'var(--muted-foreground)' }, markers: { size: 6 } },
  dataLabels: { enabled: false },
  tooltip: { theme: settings.theme, shared: true, intersect: false, x: { formatter: (_v, o) => props.labels[o?.dataPointIndex] ?? '' }, y: { formatter: (v) => (v === null || v === undefined ? '—' : money(v)) } },
  annotations:
    props.reference === null
      ? {}
      : { yaxis: [{ y: props.reference, borderColor: 'var(--status-over)', strokeDashArray: 4, label: { text: props.referenceLabel, borderWidth: 0, style: { background: 'transparent', color: 'var(--muted-foreground)', fontSize: '11px' } } }] },
}))
</script>

<template>
  <!-- a figure with a caption for screen readers, not role="img": the chart's legend is interactive, and an image cannot contain controls -->
  <figure class="m-0" :style="{ minHeight: height + 'px' }">
    <figcaption class="sr-only">{{ ariaLabel }}</figcaption>
    <apexchart class="w-full" type="line" :height="height" :options="options" :series="apexSeries" />
  </figure>
</template>
