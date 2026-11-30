import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import MeriMobile from 'meri-mobile';
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'compose-page-background-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let boards, appearance, drafts, exports, Phone, Panel;
try {
  boards = await server.ssrLoadModule('/src/utils/artboards.ts');
  appearance = await server.ssrLoadModule('/src/utils/pageBackground.ts');
  drafts = await server.ssrLoadModule('/src/utils/designDrafts.ts');
  exports = await server.ssrLoadModule('/src/utils/exportDesign.ts');
  Phone = (await server.ssrLoadModule('/src/components/PhoneCanvas.vue')).default;
  Panel = (await server.ssrLoadModule('/src/components/PropertyPanel.vue')).default;
} finally { await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
const legacy = () => ({ title: '巡检', nodes: [
  { id: 'nav', type: 'nav-bar', props: { title: '巡检' } },
  { id: 'background', type: 'background', props: { theme: 'gray', fill: '#e8edf2', paddingLeft: 16, marginTop: 8, gap: 12 }, extensions: { lazyload: { enabled: true, props: {} } }, children: [
    { id: 'cell', type: 'cell', props: { title: '设备' }, actions: { click: { type: 'open-panel', targetId: 'panel' } } },
  ] },
  { id: 'panel', type: 'radio-panel', props: { show: false } },
] });
const compile = code => {
  const { descriptor, errors } = parse(code); assert.deepEqual(errors, []);
  const script = compileScript(descriptor, { id: 'page-background' });
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: 'Page.vue', id: 'page-background', compilerOptions: { bindingMetadata: script.bindings } }).errors, []);
};

test('旧背景提升到页面，保留子图层、布局、关联与扩展；迁移幂等且不改输入', () => {
  const input = legacy(), before = JSON.stringify(input);
  const page = boards.designArtboards(input)[0];
  assert.deepEqual(page.background, { fill: '#e8edf2', theme: 'gray' });
  assert.equal(page.nodes[1].type, 'container-group'); assert.equal(page.nodes[1].props.fill, 'transparent');
  for (const key of ['paddingLeft', 'marginTop', 'gap']) assert.equal(page.nodes[1].props[key], input.nodes[1].props[key]);
  assert.deepEqual(page.nodes[1].children, input.nodes[1].children); assert.deepEqual(page.nodes[1].extensions, input.nodes[1].extensions);
  assert.deepEqual(appearance.migratePageBackground(page), page); assert.equal(JSON.stringify(input), before);
  assert.equal(drafts.designContentKey(input), drafts.designContentKey(boards.artboardDocument(input.title, [page], 'main')));
  const themes = legacy(); delete themes.nodes[1].props.fill;
  assert.deepEqual(boards.designArtboards(themes)[0].background, { theme: 'gray' });
  const many = legacy(); many.nodes.push({ id: 'section', type: 'background', props: { fill: '#fff' } });
  assert.deepEqual(boards.designArtboards(many)[0].nodes, many.nodes);
});

test('页面背景随保存、重新打开、复制保留，各画板独立且颜色变更被自动保存识别', () => {
  const first = boards.designArtboards(legacy())[0], second = { id: 'b', title: '第二页', nodes: [], background: { fill: 'transparent' } };
  const doc = boards.artboardDocument('应用', [first, second], 'main');
  assert.deepEqual(doc.background, first.background);
  assert.deepEqual(boards.designArtboards(JSON.parse(JSON.stringify(doc))), [first, second]);
  const next = boards.artboardDocument('应用', [first, second], 'b');
  assert.equal(drafts.designContentKey(doc), drafts.designContentKey(next));
  next.artboards[0].background.fill = '#246FE5';
  assert.notEqual(drafts.designContentKey(doc), drafts.designContentKey(next));
  assert.equal(doc.artboards[0].background.fill, '#e8edf2');
  assert.equal(next.artboards[1].background.fill, 'transparent');
  const copy = boards.copyArtboard(first, 'copy', '副本');
  assert.deepEqual(copy.background, first.background); copy.background.fill = '#fff'; assert.equal(first.background.fill, '#e8edf2');
  const single = boards.artboardDocument(first.title, [first], first.id);
  const changed = structuredClone(single); changed.artboards[0].background.fill = '#fff';
  assert.notEqual(drafts.designContentKey(single), drafts.designContentKey(changed));
  assert.equal(drafts.designContentKey({ title: '空白', nodes: [], background: { fill: '#fff' } }), drafts.designContentKey(boards.artboardDocument('空白', [{ id: 'main', title: '空白', nodes: [], background: { fill: '#fff' } }], 'main')));
});

test('编辑态与预览将背景绘制在整个手机根节点，状态栏、内容和安全区均透明', async () => {
  for (const preview of [false, true]) {
    const html = await renderToString(createSSRApp(Phone, { nodes: [], background: { fill: '#246FE5' }, systemBars: { showStatusBar: true, showHomeIndicator: true }, preview }).use(MeriMobile));
    assert.match(html, /class="phone-frame[^>]*style="background:#246FE5/);
    assert.match(html, /phone-content/); assert.match(html, /phone-bottom-safe-area/);
  }
  const themed = await renderToString(createSSRApp(Phone, { nodes: [], background: { theme: 'gray' } }).use(MeriMobile));
  assert.match(themed, /class="(?=[^"]*phone-frame)(?=[^"]*van-background--gray)/);
  assert.deepEqual(appearance.pageBackgroundStyle({ fill: 'transparent' }), { background: 'transparent' });
  assert.deepEqual(appearance.pageBackgroundStyle(), { background: '#f7f9fa' });
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.phone-frame > \.status-bar, \.phone-frame > \.phone-content, \.phone-frame > \.phone-bottom-safe-area \{ background: transparent; \}/);
});

test('未选择组件时显示页面背景设置，而不是要求先添加背景图层', async () => {
  const page = { id: 'main', title: '巡检页面', nodes: [], background: { fill: '#e8edf2' } };
  const html = await renderToString(createSSRApp(Panel, { node: null, nodes: [], selection: [], canGroup: false, index: -1, total: 0, page }));
  assert.match(html, /巡检页面/); assert.match(html, /页面背景/); assert.match(html, /#e8edf2/);
  assert.doesNotMatch(html, /选择一个组件/);
});

test('JSON 与 Vue 导出保留页面背景，单页、多页、渐变与无填充均可编译', () => {
  const first = boards.designArtboards(legacy())[0]; delete first.nodes[1].extensions;
  for (const fill of ['#246FE5', 'transparent', "linear-gradient(90deg, #fff, #e8edf2)"]) {
    first.background = { fill };
    const code = exports.toVueSfc('巡检', first.nodes, [first], 'main');
    assert.match(code, /<main[^>]*:style=/); assert.ok(code.includes(fill)); compile(code);
    const json = JSON.parse(exports.toJson('巡检', first.nodes, undefined, [first], 'main'));
    assert.equal(json.background.fill, fill); assert.equal(json.artboards[0].background.fill, fill);
  }
  const second = { id: 'b', title: '灰色页', nodes: [], background: { theme: 'gray' } };
  const multi = exports.toVueSfc('应用', first.nodes, [first, second], 'b');
  assert.match(multi, /van-background--gray/); assert.match(multi, /\[activeArtboard\]/); compile(multi);
  assert.equal(JSON.parse(exports.toJson('应用', [], undefined, [first, { id: 'blank', title: '默认页', nodes: [] }], 'blank')).background, undefined);
});
