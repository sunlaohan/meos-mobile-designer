<script setup lang="ts">
import DesignTokenControl from './DesignTokenControl.vue';
import EditorSelect from './EditorSelect.vue';
import type { PageBackground, PageSystemBars, PropertySchema } from '../types';
import { pageBackgroundThemes } from '../utils/pageBackground';
import { useI18n } from '../utils/i18n';
const { t } = useI18n();
defineProps<{ background?: PageBackground; systemBars?: PageSystemBars; pageId: string }>();
const emit = defineEmits<{
  (event: 'update', background: PageBackground): void;
  (event: 'system-bars', settings: PageSystemBars): void;
}>();
const schema: PropertySchema = { key: 'fill', label: '页面背景颜色', control: 'text', tokenKind: 'color', allowGradient: true };
const themes = ['默认', '浅色', '灰色', '纯色', '样式一', '样式二', '样式三'];
const systemBarOptions = [{ key: 'showStatusBar', label: '显示状态栏' }, { key: 'showHomeIndicator', label: '显示底部 Home 区' }] as const;
</script>

<template>
  <section class="property-group">
    <h3>{{ t('页面背景') }}</h3>
    <div class="property-row">
      <span class="property-label">{{ t('背景颜色') }}</span>
      <DesignTokenControl :id="`page-${pageId}-background`" :schema="schema" component-type="background" :model-value="background?.fill" @update:model-value="emit('update', { ...background, fill: $event ? String($event) : undefined })" />
    </div>
    <label v-if="background?.theme" class="property-row">
      <span class="property-label">{{ t('内置背景主题') }}</span>
      <EditorSelect :model-value="background.theme" :options="pageBackgroundThemes.map((value, i) => ({ value, label: t(themes[i]) }))" :aria-label="t('内置背景主题')" @update:model-value="emit('update', { theme: String($event) })" />
    </label>
  </section>
  <section class="property-group">
    <h3>{{ t('系统区域') }}</h3>
    <div v-for="option in systemBarOptions" :key="option.key" class="property-row control-boolean">
      <label class="property-label" :for="`page-${pageId}-${option.key}`">{{ t(option.label) }}</label>
      <button :id="`page-${pageId}-${option.key}`" type="button" role="switch" class="property-switch" :class="{ checked: systemBars?.[option.key] === true }" :aria-label="t(option.label)" :aria-checked="systemBars?.[option.key] === true" @click="emit('system-bars', { ...systemBars, [option.key]: systemBars?.[option.key] !== true })"><span /></button>
    </div>
  </section>
</template>
