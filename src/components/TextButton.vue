<script lang="ts">
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  href?: string;
  type?: 'button' | 'submit' | 'reset';
  tone?: 'accent' | 'muted';
  disabled?: boolean;
  loading?: boolean;
}>(), { type: 'button', tone: 'accent', disabled: false, loading: false });
const emit = defineEmits<{ (event: 'click', value: MouseEvent): void }>();
const isLink = computed(() => props.href !== undefined);
const unavailable = computed(() => props.disabled || props.loading);
function click(event: MouseEvent) {
  if (unavailable.value) { event.preventDefault(); event.stopPropagation(); return; }
  emit('click', event);
}
</script>

<template>
  <component
    :is="isLink ? 'a' : 'button'"
    v-bind="$attrs"
    class="text-action"
    :class="{ 'text-action--muted': tone === 'muted', 'is-unavailable': unavailable, 'is-loading': loading }"
    :href="isLink && !unavailable ? href : undefined"
    :type="!isLink ? type : undefined"
    :disabled="!isLink && unavailable ? true : undefined"
    :aria-disabled="unavailable ? true : undefined"
    :role="isLink && unavailable ? 'link' : undefined"
    :aria-busy="loading ? true : undefined"
    :tabindex="isLink && unavailable ? -1 : undefined"
    @click="click"
  >
    <span class="text-action-content"><slot /></span>
    <span v-if="loading" class="text-action-spinner" aria-hidden="true" />
  </component>
</template>

<style scoped>
.text-action { position: relative; display: inline-flex; width: max-content; max-width: 100%; flex: none; align-items: center; justify-content: center; gap: 6px; margin: 0; padding: 3px 0; border: 0; border-radius: 2px; background: transparent; color: var(--accent-text); font: inherit; font-size: 12px; font-weight: 500; line-height: 1.5; vertical-align: middle; text-align: start; text-decoration: none; text-underline-offset: 4px; text-decoration-thickness: 1px; cursor: pointer; transition: color .15s ease; }
.text-action--muted { color: var(--ui-text-2, var(--text-2)); }
.text-action:not(.is-unavailable):not(:disabled):hover { color: color-mix(in srgb, var(--accent-text) 75%, var(--text)); }
.text-action:not(.is-unavailable):not(:disabled):active { color: var(--accent); }
.text-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.text-action.is-unavailable, .text-action:disabled { color: var(--ui-text-3, var(--text-3)); cursor: not-allowed; opacity: .65; text-decoration: none; }
.text-action.is-loading { cursor: progress; }
.text-action-content { display: inline-flex; min-width: 0; align-items: center; justify-content: inherit; gap: inherit; }
.is-loading .text-action-content { opacity: 0; }
.text-action-spinner { position: absolute; left: calc(50% - 6px); top: calc(50% - 6px); width: 12px; height: 12px; border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: text-action-spin .7s linear infinite; }
@keyframes text-action-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .text-action { transition: none; } .text-action-spinner { animation-duration: 1.6s; } }
</style>
