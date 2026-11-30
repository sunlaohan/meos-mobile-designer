<script setup lang="ts">
import { ref } from 'vue';
import Editor from '../../src/App.vue';
import GlobalNotifications from '../../src/components/GlobalNotifications.vue';
import PhoneCanvas from '../../src/components/PhoneCanvas.vue';
import { createNode } from '../../src/data/componentCatalog';
import type { SavedDesign } from '../../src/types';
const original: SavedDesign = { version: 1, title: '创建用户报事', updatedAt: '2026-11-27T00:00:00Z', nodes: [
  { id: 'nav', type: 'nav-bar', props: { title: '创建用户报事', leftArrow: true } },
  { ...createNode('uploader'), id: 'uploader' },
  { id: 'description', type: 'field', props: { label: '事项描述', placeholder: '请描述现场情况', type: 'textarea', rows: 3 } },
] };
const cloud = ref<SavedDesign>(original), opened = ref<SavedDesign>(original), epoch = ref(0), writes = ref(0);
const preview = ref(false);
const run = crypto.randomUUID();
async function save(document: SavedDesign) {
  const updatedAt = new Date().toISOString();
  cloud.value = { ...JSON.parse(JSON.stringify(document)), updatedAt }; writes.value++;
  return updatedAt;
}
function reopen() { opened.value = JSON.parse(JSON.stringify(cloud.value)); epoch.value++; }
</script>
<template>
  <main class="layout-fixture">
    <header><strong>单组件布局 · 隔离验证</strong><button @click="reopen">重新打开测试页面</button><button @click="preview = !preview">{{ preview ? '返回编辑' : '预览已保存版本' }}</button><output aria-label="模拟保存结果">已保存 {{ writes }} 次 · {{ JSON.stringify(cloud.nodes.find(node => node.id === 'uploader')?.layout || {}) }}</output></header>
    <div v-if="preview" class="layout-fixture-preview"><PhoneCanvas :nodes="cloud.nodes" preview /></div>
    <div v-show="!preview" class="layout-fixture-editor"><Editor :key="epoch" owner-id="component-layout-fixture" :page-id="run" :cloud-design="opened" :save-cloud="save" :save-copy="async () => 'fixture-copy'" @back="reopen" /></div>
    <GlobalNotifications />
  </main>
</template>
<style scoped>
.layout-fixture{height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--text)}.layout-fixture>header{display:flex;align-items:center;gap:16px;min-height:42px;padding:6px 16px;font-size:12px;border-bottom:1px solid var(--line)}.layout-fixture>header button{background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:5px;padding:6px;cursor:pointer}.layout-fixture>header output{margin-left:auto;color:var(--text-3);max-width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.layout-fixture-editor{flex:1;min-height:0}.layout-fixture-preview{flex:1;min-height:0;overflow:auto;display:flex;justify-content:center;padding:24px}
</style>
