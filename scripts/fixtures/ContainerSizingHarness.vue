<script setup lang="ts">
import { ref } from 'vue';
import Editor from '../../src/App.vue';
import GlobalNotifications from '../../src/components/GlobalNotifications.vue';
import type { SavedDesign } from '../../src/types';
const original: SavedDesign = { version: 1, title: '容器尺寸验证', updatedAt: '2026-11-27T00:00:00Z', nodes: [
  { id: 'nav', type: 'nav-bar', props: { title: '容器尺寸验证' } },
  { id: 'stack', type: 'container-group', props: { name: '任务容器', widthMode: 'fill', heightMode: 'fixed', height: 420, fill: '#e8edf2', paddingTop: 16, paddingRight: 16, paddingBottom: 16, paddingLeft: 16, gap: 12 }, children: [
    { id: 'header', type: 'container-group', props: { name: '固定标题', heightMode: 'fixed', height: 40, fill: '#fff' } },
    { id: 'fill-a', type: 'container-group', props: { name: '填充区域一', heightMode: 'fill', fill: '#d7e7ff', paddingTop: 8, paddingBottom: 8 }, children: [{ id: 'cell-a', type: 'cell', props: { title: '巡检任务 A' } }] },
    { id: 'fill-b', type: 'container-group', props: { name: '填充区域二', heightMode: 'fill', fill: '#e2f4e8', paddingTop: 8, paddingBottom: 8 }, children: [{ id: 'cell-b', type: 'cell', props: { title: '巡检任务 B' } }] },
  ] },
  { id: 'hug', type: 'container-group', props: { name: '内容撑开容器', widthMode: 'hug', heightMode: 'hug', fill: '#ffeccc', paddingTop: 8, paddingBottom: 8, paddingLeft: 12, paddingRight: 12, marginTop: 16 }, children: [
    { id: 'fixed-child', type: 'container-group', props: { name: '固定尺寸内容', widthMode: 'fixed', width: 120, heightMode: 'fixed', height: 32, fill: '#f3b35f' } },
  ] },
  { id: 'root-fill', type: 'container-group', props: { name: '页面剩余空间', heightMode: 'fill', fill: '#ede8ff' } },
] };
const cloud = ref<SavedDesign>(original), opened = ref<SavedDesign>(original), epoch = ref(0), writes = ref(0);
const run = crypto.randomUUID();
async function save(document: SavedDesign) {
  const updatedAt = new Date().toISOString();
  cloud.value = { ...JSON.parse(JSON.stringify(document)), updatedAt }; writes.value++;
  return updatedAt;
}
function reopen() { opened.value = JSON.parse(JSON.stringify(cloud.value)); epoch.value++; }
</script>
<template>
  <main class="sizing-fixture">
    <header><strong>容器尺寸 · 隔离验证</strong><button @click="reopen">重新打开测试页面</button><output aria-label="模拟保存结果">已保存 {{ writes }} 次</output></header>
    <div class="sizing-fixture-editor"><Editor :key="epoch" owner-id="sizing-fixture-owner" :page-id="run" :cloud-design="opened" :save-cloud="save" :save-copy="async () => 'fixture-copy'" @back="reopen" /></div>
    <GlobalNotifications />
  </main>
</template>
<style scoped>
.sizing-fixture{height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--text)}.sizing-fixture>header{display:flex;align-items:center;gap:16px;min-height:42px;padding:6px 16px;font-size:12px;border-bottom:1px solid var(--line)}.sizing-fixture>header button{background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:5px;padding:6px;cursor:pointer}.sizing-fixture>header output{margin-left:auto;color:var(--text-3)}.sizing-fixture-editor{flex:1;min-height:0}
</style>
