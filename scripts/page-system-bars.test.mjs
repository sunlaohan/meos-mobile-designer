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

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'compose-system-bars-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let boards, drafts, exports, settings, Phone, Panel;
try {
  boards = await server.ssrLoadModule('/src/utils/artboards.ts');
  drafts = await server.ssrLoadModule('/src/utils/designDrafts.ts');
  exports = await server.ssrLoadModule('/src/utils/exportDesign.ts');
  settings = await server.ssrLoadModule('/src/utils/pageSystemBars.ts');
  Phone = (await server.ssrLoadModule('/src/components/PhoneCanvas.vue')).default;
  Panel = (await server.ssrLoadModule('/src/components/PropertyPanel.vue')).default;
} finally { await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
const both = { showStatusBar: true, showHomeIndicator: true };

test('新旧页面默认不显示系统栏，不创建多余占位或制造草稿变更', () => {
  const old = { title: '报事', nodes: [] }, snapshot = JSON.stringify(old);
  const pages = boards.designArtboards(old);
  assert.equal(pages[0].systemBars, undefined);
  assert.equal(JSON.stringify(old), snapshot);
  assert.deepEqual(settings.pageSystemBarsStyle(), { '--phone-status-bar-height': '0px', '--phone-safe-area-bottom': '0px' });
  assert.equal(drafts.designContentKey(old), drafts.designContentKey(boards.artboardDocument('报事', pages, 'main')));
});

test('两个开关互相独立，画布与预览的元素和视口占位始终一致', async () => {
  for (const preview of [false, true]) {
    for (const showStatusBar of [false, true]) for (const showHomeIndicator of [false, true]) {
      const systemBars = { showStatusBar, showHomeIndicator };
      const html = await renderToString(createSSRApp(Phone, { nodes: [], systemBars, preview }).use(MeriMobile));
      assert.equal(html.includes('class="status-bar"'), showStatusBar);
      assert.equal(html.includes('class="home-indicator"'), showHomeIndicator);
      assert.equal(html.includes('class="phone-bottom-safe-area"'), showHomeIndicator);
      assert(html.includes(`--phone-status-bar-height:${showStatusBar ? 34 : 0}px`));
      assert(html.includes(`--phone-safe-area-bottom:${showHomeIndicator ? 34 : 0}px`));
    }
  }
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /--phone-viewport-height: calc\(var\(--phone-screen-height\) - 2px - var\(--phone-status-bar-height\) - var\(--phone-safe-area-bottom\)\)/);
  assert.match(css, /\.phone-fixed-layer \{[^}]*bottom: var\(--phone-safe-area-bottom\)/);
  assert.match(css, /\.phone-top-fixed-layer \{[^}]*top: var\(--phone-status-bar-height\)/);
});

test('页面属性复用开关样式，默认关闭，已保存设置正确回显且不改变背景', async () => {
  for (const systemBars of [undefined, both]) {
    const page = { id: 'main', title: '报事', nodes: [], background: { fill: '#e8edf2' }, systemBars };
    const before = JSON.stringify(page);
    const html = await renderToString(createSSRApp(Panel, { node: null, nodes: [], selection: [], canGroup: false, index: -1, total: 0, page }));
    for (const label of ['显示状态栏', '显示底部 Home 区']) assert(html.includes(`aria-label="${label}"`));
    assert.equal((html.match(/role="switch"/g) || []).length, 2);
    assert.equal((html.match(new RegExp(`aria-checked="${!!systemBars}"`, 'g')) || []).length, 2);
    assert.match(html, /系统区域/); assert.match(html, /#e8edf2/);
    assert.equal(JSON.stringify(page), before);
  }
});

test('系统区设置随画板保存、复制和 JSON 导出，独立于节点与其他画板', () => {
  const first = { id: 'main', title: '报事', nodes: [], systemBars: { ...both } };
  const second = { id: 'other', title: '另一页', nodes: [] };
  const before = boards.artboardDocument('报事', [{ ...first, systemBars: undefined }], 'main');
  const after = boards.artboardDocument('报事', [first], 'main');
  assert.notEqual(drafts.designContentKey(before), drafts.designContentKey(after));
  assert.deepEqual(boards.designArtboards(JSON.parse(JSON.stringify(after)))[0].systemBars, both);
  const legacy = { title: '报事', nodes: [], systemBars: both };
  assert.deepEqual(boards.designArtboards(legacy)[0].systemBars, both);
  assert.equal(drafts.designContentKey(legacy), drafts.designContentKey(after));
  const multi = boards.artboardDocument('应用', [first, second], 'other');
  assert.equal(multi.systemBars, undefined, '无设置的页面不能继承上一页系统栏');
  const copy = boards.copyArtboard(first, 'copy', '副本');
  assert.deepEqual(copy.systemBars, both);
  copy.systemBars.showStatusBar = false; assert.equal(first.systemBars.showStatusBar, true);
  const json = JSON.parse(exports.toJson('应用', [], undefined, [first, second], 'main'));
  assert.deepEqual(json.systemBars, both); assert.deepEqual(json.artboards[0].systemBars, both);
  assert.equal(JSON.parse(exports.toJson('应用', [], undefined, [first, second], 'other')).systemBars, undefined);
  assert.deepEqual(JSON.parse(exports.toJson('报事', [], undefined, undefined, undefined, undefined, both)).systemBars, both);
  assert.doesNotMatch(exports.toVueSfc('报事', [], [first], 'main'), /status-bar|home-indicator|phone-safe-area|show-status-bar/);
});

test('编辑、预览、截图及独立参考应用均传递页面设置，参考包依赖完整', async () => {
  const app = await readFile(new URL('../src/App.vue', import.meta.url), 'utf8');
  assert.equal((app.match(/:system-bars="activeArtboard.systemBars"/g) || []).length, 2);
  assert.match(app, /@page-system-bars="patchPageSystemBars"/);
  assert.match(app, /function patchPageSystemBars[\s\S]*?commitDocument\(artboardDocument/);
  const capture = await readFile(new URL('../src/components/DeliveryCapture.vue', import.meta.url), 'utf8');
  assert.match(capture, /:system-bars="board.systemBars"/);
  const reference = await readFile(new URL('../src/utils/deliveryReference.ts', import.meta.url), 'utf8');
  assert.match(reference, /:system-bars="board.systemBars"/);
  assert.match(reference, /pageSystemBars/);
});
