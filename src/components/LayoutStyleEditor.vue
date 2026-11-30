<script setup lang="ts">
import { useI18n } from '../utils/i18n';
const { t } = useI18n();
import { computed } from 'vue';
import DesignTokenControl from './DesignTokenControl.vue';
import type { CanvasNode, DesignTokenKind, PropertySchema } from '../types';
import { isContainer } from '../utils/nodeTree';

const props = defineProps<{ node: CanvasNode }>();
const emit = defineEmits<{ (event: 'patch', value: Record<string, unknown>): void }>();
const background = computed(() => props.node.type === 'background');
const component = computed(() => !background.value && !isContainer(props.node));
const values = computed<Record<string, unknown>>(() => component.value ? { ...props.node.layout } : props.node.props);
const prefix = computed(() => background.value ? t('背景') : component.value ? t('组件') : t('容器'));
const idPrefix = computed(() => `${background.value ? 'background' : component.value ? 'component-layout' : 'container'}-${props.node.id}`);
const tokenScope = computed(() => component.value ? props.node.type : 'container-group');
const sides = [{ key: 'Left', label: '左' }, { key: 'Right', label: '右' }, { key: 'Top', label: '上' }, { key: 'Bottom', label: '下' }];

function schema(key: string, label: string, tokenKind: DesignTokenKind): PropertySchema {
  return { key, label, control: 'text', tokenKind, allowGradient: key === 'fill', min: key === 'fill' ? undefined : 0 };
}
</script>

<template>
  <section class="property-group">
    <div v-if="$slots['heading-actions']" class="component-style-heading"><h3>{{ t("外观") }}</h3><slot name="heading-actions" /></div>
    <h3 v-else>{{ t("外观") }}</h3>
    <div class="property-row">
      <span class="property-label">{{ background ? t('背景颜色') : t('填充颜色') }}</span>
      <DesignTokenControl :id="`${idPrefix}-fill`" :schema="schema('fill', background ? t('背景颜色') : t('填充颜色'), 'color')" :component-type="tokenScope" :model-value="values.fill" @update:model-value="emit('patch', { fill: $event })" />
    </div>
    <div class="property-row">
      <span class="property-label">{{ t("圆角") }}</span>
      <DesignTokenControl :id="`${idPrefix}-borderRadius`" :schema="schema('borderRadius', t('{0}圆角', [prefix]), 'radius')" :component-type="tokenScope" :model-value="values.borderRadius" @update:model-value="emit('patch', { borderRadius: $event })" />
    </div>
  </section>
  <section class="property-group">
    <h3>{{ t("边距") }}</h3>
    <div class="container-edge-grid">
      <div v-for="side in sides" :key="side.key" class="property-row">
        <span class="property-label">{{ t(side.label) }}</span>
        <DesignTokenControl :id="`${idPrefix}-padding${side.key}`" :schema="schema(`padding${side.key}`, t('{0}{1}边距', [prefix, t(side.label)]), 'spacing')" :component-type="tokenScope" :model-value="values[`padding${side.key}`]" @update:model-value="emit('patch', { [`padding${side.key}`]: $event })" />
      </div>
    </div>
  </section>
  <section v-if="!component" class="property-group">
    <h3>{{ t("自动布局") }}</h3>
    <div class="property-row">
      <span class="property-label">{{ t("组件之间间距") }}</span>
      <DesignTokenControl :id="`${idPrefix}-gap`" :schema="schema('gap', t('{0}组件间距', [prefix]), 'spacing')" component-type="container-group" :model-value="node.props.gap" @update:model-value="emit('patch', { gap: $event })" />
    </div>
    <p class="panel-description">{{ t('子组件从上至下排列，间距仅作用于本{0}的直接子图层。', [prefix]) }}</p>
  </section>
</template>
