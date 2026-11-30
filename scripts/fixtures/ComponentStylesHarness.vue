<script setup lang="ts">
import { ref } from 'vue';
import { Uploader } from 'meri-mobile';
import ComponentStylePicker from '../../src/components/ComponentStylePicker.vue';
import ComponentRenderer from '../../src/components/ComponentRenderer.vue';
import LayoutStyleEditor from '../../src/components/LayoutStyleEditor.vue';
import { createNode, getDefinition } from '../../src/data/componentCatalog';
import { applyComponentStyle } from '../../src/utils/componentStyles';
const types = ['nav-bar', 'cell', 'label', 'info-card', 'bottom-action-bar', 'button', 'grid', 'empty', 'tabs', 'uploader', 'background'];
const node = ref(createNode('nav-bar'));
function choose(type: string) { node.value = createNode(type, type === 'background' ? { paddingLeft: 16, paddingRight: 16, paddingTop: 12, paddingBottom: 0, marginTop: 8, marginLeft: -4 } : {}); }
// Mirror App.vue: style mutations operate on a document clone, not Vue proxies.
function select(id: string) { node.value = JSON.parse(JSON.stringify(applyComponentStyle(JSON.parse(JSON.stringify(node.value)), id))); }
function savedUpload() {
  const saved = createNode('uploader', { label: '现场附件', previewSize: 80, modelValue: [{ url: '/dog1.jpg', isImage: true }, { url: '/dog2.jpg', isImage: true }] });
  saved.styleFrame = 'uploader-form';
  delete saved.styleId;
  node.value = saved;
}
</script>
<template>
  <main class="style-harness">
    <header><h1>样式切换回归</h1><p>隔离示例 · 不连接账号、不修改已保存设计</p></header>
    <nav aria-label="测试组件"><button v-for="type in types" :key="type" :aria-pressed="node.type === type" @click="choose(type)">{{ getDefinition(type).name }}</button></nav>
    <div class="style-harness-columns"><section aria-label="实际组件预览"><h2>{{ getDefinition(node.type).name }} · 设计器渲染</h2><div class="style-harness-preview"><ComponentRenderer :node="node" thumbnail style-preview /></div><template v-if="node.type === 'uploader'"><h2>组件库原生渲染 · 相同参数</h2><div class="style-harness-preview style-harness-native"><Uploader v-bind="node.props" /></div><nav aria-label="上传兼容性测试"><button @click="choose('uploader')">新建表单</button><button @click="savedUpload">加载旧表单与自定义尺寸</button></nav></template><p>当前样式：{{ node.styleId || '初始样式' }}</p><pre aria-label="当前属性">{{ JSON.stringify(node.props, null, 2) }}</pre></section><aside><LayoutStyleEditor v-if="node.type === 'background'" :node="node" @patch="Object.assign(node.props, $event)" /><ComponentStylePicker v-else :node="node" @select="select" /></aside></div>
  </main>
</template>
<style>
.style-harness{height:100%;overflow:auto;background:var(--bg);color:var(--text);padding:24px 36px;box-sizing:border-box}.style-harness h1{font-size:22px;margin:0 0 8px}.style-harness header p,.style-harness section>p{color:var(--text-3);font-size:13px}.style-harness nav{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.style-harness nav button{background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:8px 12px}.style-harness nav button[aria-pressed=true]{color:#246fe5;border-color:#246fe5}.style-harness-columns{display:grid;grid-template-columns:minmax(300px,1fr) minmax(350px,500px);gap:28px}.style-harness-columns h2{font-size:16px}.style-harness-preview{background:#f3f6f8;color:#2e3742;padding:24px 0;border-radius:8px;min-height:120px}.style-harness pre{font-size:12px;white-space:pre-wrap;max-height:450px;overflow:auto;color:var(--text-3)}.style-harness aside{background:var(--panel);border:1px solid var(--line);border-radius:10px}
</style>
