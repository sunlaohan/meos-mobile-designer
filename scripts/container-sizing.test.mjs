import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'designer-container-sizing-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let sizes, tree, exports, Panel, Phone;
try {
  sizes = await server.ssrLoadModule('/src/utils/containerSizing.ts');
  tree = await server.ssrLoadModule('/src/utils/nodeTree.ts');
  exports = await server.ssrLoadModule('/src/utils/exportDesign.ts');
  Panel = (await server.ssrLoadModule('/src/components/PropertyPanel.vue')).default;
  Phone = (await server.ssrLoadModule('/src/components/PhoneCanvas.vue')).default;
} finally { await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
const group = (props = {}, children = []) => ({ id: 'group', type: 'container-group', props, children });

test('新旧容器默认宽度填充、高度撑开，模式切换记住固定尺寸且不改变内容', () => {
  const legacy = group({}, [{ id: 'cell', type: 'cell', props: { title: '原内容' } }]);
  assert.equal(sizes.containerSizeMode(legacy, 'width'), 'fill');
  assert.equal(sizes.containerSizeMode(legacy, 'height'), 'hug');
  const fresh = tree.groupNodes(legacy.children, ['cell'], 'new').group;
  assert.equal(fresh.props.widthMode, 'fill'); assert.equal(fresh.props.heightMode, 'hug');
  assert.deepEqual(sizes.containerSizeModePatch(legacy, 'width', 'fixed', 288.125), { widthMode: 'fixed', width: 288.13 });
  const fixed = group({ widthMode: 'fixed', width: 240, heightMode: 'fixed', height: 0 }, legacy.children);
  assert.deepEqual(sizes.containerSizeModePatch(fixed, 'width', 'hug'), { widthMode: 'hug' });
  assert.deepEqual(sizes.containerSizeModePatch(fixed, 'width', 'fixed', 388), { widthMode: 'fixed' });
  assert.deepEqual(sizes.containerSizeModePatch(fixed, 'height', 'fixed', 88), { heightMode: 'fixed' });
  assert.equal(legacy.props.widthMode, undefined); assert.equal(fixed.children[0].props.title, '原内容');
});

test('非法固定尺寸安全回退，允许零、小数和数值字符串', () => {
  for (const value of [undefined, null, '', ' ', -1, Infinity, NaN, '100%', 'auto', true, []]) {
    assert.equal(sizes.containerFixedSize(group({ width: value }), 'width'), undefined);
    assert.equal(sizes.getContainerSizingStyle(group({ widthMode: 'fixed', width: value })).width, '320px');
  }
  for (const value of [0, 25.5, '120.5']) assert.equal(sizes.containerFixedSize(group({ width: value }), 'width'), Number(value));
  assert.equal(sizes.getContainerSizingStyle(group({ widthMode: 'invalid', heightMode: 'invalid' })).height, 'auto');
});

test('宽高九种组合独立，外边距在尺寸框外，内边距和间距在框内', () => {
  for (const widthMode of ['fixed', 'hug', 'fill']) for (const heightMode of ['fixed', 'hug', 'fill']) {
    const selected = group({ widthMode, width: 240, heightMode, height: 180, paddingLeft: 16, paddingRight: 16, marginLeft: 12, gap: 8 });
    const frame = tree.getContainerFrameStyle(selected), body = tree.getContainerBodyStyle(selected);
    assert.equal(frame.width, widthMode === 'fixed' ? '240px' : widthMode === 'hug' ? 'max-content' : 'auto');
    assert.equal(frame.height, heightMode === 'fixed' ? '180px' : 'auto');
    assert.equal(frame.flex, heightMode === 'fill' ? '1 1 0%' : '0 0 auto');
    assert.equal(frame.marginLeft, '12px'); assert.equal(body.marginLeft, undefined);
    assert.equal(body.paddingLeft, '16px'); assert.equal(body.gap, '8px');
  }
});

test('属性面板将尺寸放在顶部且仅对容器展示，编辑与预览使用相同尺寸框', async () => {
  const selected = group({ widthMode: 'fixed', width: 240, heightMode: 'hug' });
  const html = await renderToString(createSSRApp(Panel, { node: selected, nodes: [selected], selection: [selected], canGroup: true, index: 0, total: 1 }));
  assert.ok(html.indexOf('container-size-editor') < html.indexOf('aria-label="容器扩展"'));
  assert.match(html, /aria-label="容器宽度模式"/); assert.match(html, /aria-label="容器高度模式"/);
  assert.match(html, /aria-label="容器固定宽度" value="240"/); assert.doesNotMatch(html, /aria-label="容器固定高度"/);
  for (const preview of [false, true]) {
    const rendered = await renderToString(createSSRApp(Phone, { nodes: [selected], preview }));
    assert.match(rendered, /designer-container-frame[^>]*width:240px/);
    assert.match(rendered, /canvas-group-body designer-container/);
  }
  const cell = { id: 'cell', type: 'cell', props: {} };
  const ordinary = await renderToString(createSSRApp(Panel, { node: cell, nodes: [cell], selection: [cell], canGroup: true, index: 0, total: 1 }));
  assert.doesNotMatch(ordinary, /container-size-editor/);
});

test('保存、复制和导出保留尺寸；Vue 导出包含同一布局及扩展，可编译', () => {
  const selected = group({ widthMode: 'fixed', width: 280, heightMode: 'fixed', height: 420, paddingTop: 16, gap: 12 }, [
    { ...group({ heightMode: 'fill' }), id: 'fill-a' }, { ...group({ widthMode: 'hug', heightMode: 'hug' }), id: 'hug' },
  ]);
  selected.extensions = { 'pull-refresh': { enabled: true, props: {} } };
  const restored = JSON.parse(exports.toJson('尺寸', [selected])).components;
  assert.deepEqual(restored, [selected]);
  let id = 0; const copied = tree.duplicateNodes(restored, ['group'], () => `copy-${++id}`);
  assert.deepEqual(copied.nodes[1].props, selected.props);
  const code = exports.toVueSfc('尺寸', restored);
  assert.match(code, /"width":"280px"/); assert.match(code, /"height":"420px"/); assert.match(code, /"flex":"1 1 0%"/);
  assert.ok(code.indexOf('class="designer-container-frame"') < code.indexOf('<ContainerBehavior'));
  assert.doesNotMatch(code, /width-mode=|height-mode=/);
  const { descriptor, errors } = parse(code); assert.deepEqual(errors, []);
  const script = compileScript(descriptor, { id: 'sizing-export' });
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: 'Sizing.vue', id: 'sizing-export', compilerOptions: { bindingMetadata: script.bindings } }).errors, []);
  assert.match(exports.toMarkdown('尺寸', restored), /宽度 Fixed 固定 280px；高度 Fixed 固定 420px/);
});
