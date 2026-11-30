<script setup lang="ts">
import { ref } from 'vue';
import Editor from '../../src/App.vue';
import GlobalNotifications from '../../src/components/GlobalNotifications.vue';
import type { SavedDesign } from '../../src/types';
const original: SavedDesign = { version: 1, title: '巡检任务列表', updatedAt: '2026-11-27T00:00:00Z', nodes: [], activeArtboardId: 'tasks', artboards: [
  { id: 'tasks', title: '巡检任务列表', nodes: [
    { id: 'nav', type: 'nav-bar', props: { title: '巡检任务列表', leftArrow: true } },
    { id: 'old-background', type: 'background', props: { theme: 'gray', fill: '#e8edf2', paddingLeft: 16, paddingRight: 16, paddingTop: 12, gap: 8 }, children: [
      { id: 'header', type: 'blue-mark-header', props: { title: '巡检任务' } },
      { id: 'task', type: 'cell', props: { title: '冷却塔清洗保养与运行状态检查', label: 'A座/F3/空调机房', value: '待巡检' } },
    ] },
    { id: 'actions', type: 'bottom-action-bar', props: { confirmText: '新建巡检任务', fixed: true } },
  ] },
  { id: 'detail', title: '独立页面', background: { fill: '#fff7e7' }, nodes: [{ id: 'second-nav', type: 'nav-bar', props: { title: '独立页面' } }] },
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
  <main class="background-fixture">
    <header><strong>隔离验证 · 不修改真实设计</strong><button @click="reopen">重新打开测试页面</button><output aria-label="模拟保存结果">已保存 {{ writes }} 次 · {{ cloud.artboards?.map(board => `${board.title}：状态栏${board.systemBars?.showStatusBar ? '开' : '关'} / Home 区${board.systemBars?.showHomeIndicator ? '开' : '关'}`).join(' · ') }}</output></header>
    <div class="background-fixture-editor"><Editor :key="epoch" owner-id="background-fixture-owner" :page-id="run" :cloud-design="opened" :save-cloud="save" :save-copy="async () => 'fixture-copy'" @back="reopen" /></div>
    <GlobalNotifications />
  </main>
</template>
<style scoped>
.background-fixture{height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--text)}.background-fixture>header{display:flex;align-items:center;gap:16px;min-height:42px;padding:6px 16px;font-size:12px;border-bottom:1px solid var(--line)}.background-fixture>header button{background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:5px;padding:6px;cursor:pointer}.background-fixture>header output{margin-left:auto;color:var(--text-3)}.background-fixture-editor{flex:1;min-height:0}
</style>
