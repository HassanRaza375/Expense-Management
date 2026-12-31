<script setup>
import { OPTIONAL_SECTIONS } from '../utils/sections.js'
import { useSettings } from '../composables/useSettings.js'

// Which optional sections show in the menu (D74). A ticked box = shown. Changing it only hides or shows menu entries: no data is
// touched, and a hidden page still opens by its address.
const { isHidden, setHiddenSections, settings } = useSettings()
function toggle(path, shown) {
  const hidden = new Set(settings.hiddenSections || [])
  if (shown) hidden.delete(path)
  else hidden.add(path)
  setHiddenSections([...hidden])
}
</script>

<template>
  <fieldset class="m-0 grid grid-cols-1 gap-2 border-0 p-0 sm:grid-cols-2" data-testid="section-picker">
    <legend class="mb-2 p-0 text-sm font-medium">Show in the menu</legend>
    <label v-for="s in OPTIONAL_SECTIONS" :key="s.path" class="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2 text-sm hover:bg-accent/40">
      <input type="checkbox" class="mt-0.5 h-4 w-4 accent-[var(--primary)]" :checked="!isHidden(s.path)" @change="(e) => toggle(s.path, e.target.checked)" />
      <span><span class="font-medium">{{ s.label }}</span><span class="block text-xs text-muted-foreground">{{ s.hint }}</span></span>
    </label>
  </fieldset>
</template>
