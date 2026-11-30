import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'compose-color-controls-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let Control, tokens, exports;
try {
  Control = (await server.ssrLoadModule('/src/components/DesignTokenControl.vue')).default;
  tokens = await server.ssrLoadModule('/src/utils/designTokens.ts');
  exports = await server.ssrLoadModule('/src/utils/exportDesign.ts');
} finally { await server.close(); await rm(cacheDir, { recursive: true, force: true }); }

const colorSchema = { key: 'background', label: '背景颜色', control: 'text', tokenKind: 'color' };
async function renderControl(modelValue, { schema = colorSchema, componentType = 'tab', query = '' } = {}) {
  let state;
  const values = [];
  const context = {};
  const html = await renderToString(createSSRApp({
    ...Control,
    setup(props, setupContext) {
      state = Control.setup(props, setupContext);
      state.mode.value = 'tokens';
      state.query.value = query;
      return state;
    },
  }, { id: 'color-control-test', schema, componentType, modelValue, 'onUpdate:modelValue': value => values.push(value) }), context);
  return { state, values, html, popup: context.teleports?.body || '' };
}
const optionTags = popup => [...popup.matchAll(/<button\b[^>]*role="option"[\s\S]*?<\/button>/g)].map(match => match[0]);

test('所有颜色选择器在默认之后提供无填充，显示透明预览并保留规范变量', async () => {
  for (const [componentType, key] of [['tab', 'background'], ['button', 'color'], ['container-group', 'fill']]) {
    const { state, popup } = await renderControl(undefined, { componentType, schema: { ...colorSchema, key } });
    const options = optionTags(popup);
    assert.match(options[0], />默认</);
    assert.match(options[1], />无填充</);
    assert.match(options[1], /transparent · 固定值/);
    assert.match(options[1], /token-swatch/);
    assert.match(options[1], /aria-selected="false"/);
    assert(options.length > 2);
    assert.deepEqual(state.previewStyle('transparent'), {}, '透明预览不能覆盖棋盘格');
    assert.deepEqual(state.previewStyle('#246FE5'), { background: '#246FE5' });
  }
});

test('无填充与默认各自回显，选择保存 transparent，恢复默认发送 undefined', async () => {
  const defaults = await renderControl(undefined);
  assert.equal(defaults.state.isDefault.value, true);
  assert.equal(defaults.state.isNoFill.value, false);
  defaults.state.choose('transparent');
  assert.deepEqual(defaults.values, ['transparent']);
  assert.equal(defaults.state.mode.value, null);
  const transparent = await renderControl('transparent');
  assert.equal(transparent.state.isDefault.value, false);
  assert.equal(transparent.state.isNoFill.value, true);
  assert.equal(transparent.state.currentDisplayValue.value, '无填充');
  assert.match(optionTags(transparent.popup)[0], /aria-selected="false"/);
  assert.match(optionTags(transparent.popup)[1], /aria-selected="true"/);
  assert.doesNotMatch(transparent.html, /class="token-custom-button active"/);
  transparent.state.choose('transparent');
  assert.deepEqual(transparent.values, [], '重复选择不产生额外修改');
  transparent.state.choose(undefined);
  assert.equal(transparent.values.length, 1);
  assert.equal(transparent.values[0], undefined);
});

test('无填充支持中文和英文搜索，尺寸字段不提供无填充且保留零间距', async () => {
  for (const query of ['无填充', '透明', 'transparent', 'no fill', 'TRANSPARENT']) {
    const { popup } = await renderControl('#fff', { query });
    assert.match(popup, />无填充</, query);
    assert.doesNotMatch(popup, /token-no-results/);
  }
  assert.doesNotMatch((await renderControl('#fff', { query: 'not-a-color-12345' })).popup, />无填充</);
  for (const tokenKind of ['spacing', 'font-size', 'radius', 'dimension']) {
    const { popup } = await renderControl(0, { schema: { ...colorSchema, key: 'gap', tokenKind } });
    assert.doesNotMatch(popup, />无填充</, tokenKind);
    if (tokenKind === 'spacing') assert.match(popup, />0px</);
  }
});

test('透明规范变量仍保留原绑定，不误选无填充；设计 JSON 与 Vue 导出保留透明值', async () => {
  const token = tokens.designTokens.find(token => token.kind === 'color' && token.value === 'transparent');
  assert(token);
  const binding = `var(${token.name})`;
  const control = await renderControl(binding, { componentType: token.scope });
  assert.equal(control.state.isNoFill.value, false);
  assert.equal(control.state.selectedToken.value.name, token.name);
  assert.match(optionTags(control.popup)[1], /aria-selected="false"/);
  const node = { id: 'tabs-no-fill', type: 'tabs', props: { background: 'transparent' } };
  assert.equal(JSON.parse(exports.toJson('无填充测试', [node])).components[0].props.background, 'transparent');
  assert.match(exports.toVueSfc('无填充测试', [node]), /background="transparent"/);
});
