<script setup lang="ts">
import { computed } from 'vue';
import EditorSelect from './EditorSelect.vue';
import { useI18n } from '../utils/i18n';
import { containerFixedSize, containerSizeMode, containerSizeModePatch } from '../utils/containerSizing';
import type { CanvasNode, ContainerSizeAxis, ContainerSizeMode } from '../types';

const props = defineProps<{ node: CanvasNode }>();
const emit = defineEmits<{ (event: 'patch', value: Record<string, unknown>): void }>();
const { t } = useI18n();
const axes: { key: ContainerSizeAxis; label: string; symbol: string }[] = [
  { key: 'width', label: '宽度', symbol: 'W' }, { key: 'height', label: '高度', symbol: 'H' },
];
const options = computed(() => [
  { value: 'fixed', label: t('Fixed 固定') },
  { value: 'hug', label: t('Hug 撑开') },
  { value: 'fill', label: t('Fill 填充') },
]);
function changeMode(axis: ContainerSizeAxis, mode: ContainerSizeMode) {
  const frame = document.querySelector<HTMLElement>(`.canvas-node:not(.canvas-node--preview)[data-node-id="${CSS.escape(props.node.id)}"]`);
  emit('patch', containerSizeModePatch(props.node, axis, mode, axis === 'width' ? frame?.offsetWidth : frame?.offsetHeight));
}
function changeSize(axis: ContainerSizeAxis, event: Event, commit = false) {
  const input = event.target as HTMLInputElement;
  const value = Number(input.value);
  if (input.value.trim() && Number.isFinite(value) && value >= 0) {
    if (value !== containerFixedSize(props.node, axis)) emit('patch', { [axis]: value });
  } else if (commit) input.value = String(containerFixedSize(props.node, axis) ?? (axis === 'width' ? 320 : 100));
}
</script>

<template>
  <section class="property-group container-size-editor">
    <h3>{{ t('尺寸') }}</h3>
    <div v-for="axis in axes" :key="axis.key" class="container-size-row">
      <label class="property-label" :for="`container-${node.id}-${axis.key}-mode`">{{ t(axis.label) }}</label>
      <div class="container-size-controls">
        <EditorSelect :id="`container-${node.id}-${axis.key}-mode`" :aria-label="t('容器{0}模式', [t(axis.label)])" :model-value="containerSizeMode(node, axis.key)" :options="options" @update:model-value="changeMode(axis.key, $event as ContainerSizeMode)" />
        <label v-if="containerSizeMode(node, axis.key) === 'fixed'" class="container-size-value">
          <span aria-hidden="true">{{ axis.symbol }}</span>
          <input type="number" min="0" step="any" :aria-label="t('容器固定{0}', [t(axis.label)])" :value="containerFixedSize(node, axis.key) ?? (axis.key === 'width' ? 320 : 100)" @input="changeSize(axis.key, $event)" @change="changeSize(axis.key, $event, true)" />
          <span aria-hidden="true">px</span>
        </label>
      </div>
    </div>
    <p class="panel-description">{{ t('Fixed 固定像素尺寸；Hug 随内容撑开；Fill 填充父容器的剩余空间。') }}</p>
    <p v-if="containerSizeMode(node, 'height') === 'fill'" class="panel-description">{{ t('父容器高度撑开时，高度填充随内容布局。') }}</p>
  </section>
</template>
