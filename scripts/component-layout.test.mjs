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

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'compose-component-layout-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, resolve: { dedupe: ['vue'] }, ssr: { noExternal: ['meri-mobile', '@vant/use'] }, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let layout, appearance, catalog, styles, tree, boards, drafts, exports, Renderer, Panel, MeriMobile, tokens;
try {
  MeriMobile = (await server.ssrLoadModule('meri-mobile')).default;
  tokens = await server.ssrLoadModule('/src/utils/designTokens.ts');
  layout = await server.ssrLoadModule('/src/utils/componentLayout.ts');
  appearance = await server.ssrLoadModule('/src/utils/resetAppearance.ts');
  catalog = await server.ssrLoadModule('/src/data/componentCatalog.ts');
  styles = await server.ssrLoadModule('/src/utils/componentStyles.ts');
  tree = await server.ssrLoadModule('/src/utils/nodeTree.ts');
  boards = await server.ssrLoadModule('/src/utils/artboards.ts');
  drafts = await server.ssrLoadModule('/src/utils/designDrafts.ts');
  exports = await server.ssrLoadModule('/src/utils/exportDesign.ts');
  Renderer = (await server.ssrLoadModule('/src/components/ComponentRenderer.vue')).default;
  Panel = (await server.ssrLoadModule('/src/components/PropertyPanel.vue')).default;
} finally { await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
const render = (node, options = {}) => renderToString(createSSRApp(Renderer, { node, ...options }).use(MeriMobile));

test('单组件只提供一组四向边距与外观，不显示外边距且不改写组件公开属性', async () => {
  for (const type of ['uploader', 'cell', 'button', 'grid']) {
    const node = catalog.createNode(type), before = JSON.stringify(node);
    const html = await renderToString(createSSRApp(Panel, { node, nodes: [node], selection: [node], canGroup: true, index: 0, total: 1 }).use(MeriMobile));
    for (const name of ['外观', '边距']) assert(html.includes(`<h3>${name}</h3>`));
    assert.equal((html.match(/<h3>边距<\/h3>/g) || []).length, 1);
    assert.doesNotMatch(html, /<h3>(?:内边距|外边距|自动布局)<\/h3>/);
    for (const side of ['Left', 'Right', 'Top', 'Bottom']) {
      assert(html.includes(`id="component-layout-${node.id}-padding${side}"`));
      assert(!html.includes(`id="component-layout-${node.id}-margin${side}"`));
    }
    assert.equal(JSON.stringify(node), before);
  }
});

test('布局随保存和复制保留，自动保存识别变化，样式切换及恢复默认不覆盖业务属性', () => {
  const original = catalog.createNode('uploader');
  const changed = layout.patchComponentLayout(original, { paddingLeft: 0, paddingRight: 'var(--van-padding-md)', marginTop: -4, borderRadius: 12 });
  assert.equal(original.layout, undefined);
  assert.deepEqual(changed.props, original.props);
  const before = boards.artboardDocument('报事', [{ id: 'main', title: '报事', nodes: [original] }], 'main');
  const doc = boards.artboardDocument('报事', [{ id: 'main', title: '报事', nodes: [changed] }], 'main');
  assert.notEqual(drafts.designContentKey(doc), drafts.designContentKey(before));
  assert.deepEqual(boards.designArtboards(JSON.parse(JSON.stringify(doc)))[0].nodes[0], JSON.parse(JSON.stringify(changed)));
  const duplicate = tree.duplicateNodes([changed], [changed.id], () => 'copy').nodes[1];
  assert.deepEqual(duplicate.layout, changed.layout);
  duplicate.layout.paddingLeft = 99; assert.equal(changed.layout.paddingLeft, 0);
  const variant = styles.applyComponentStyle(changed, 'form');
  assert.deepEqual(variant.layout, changed.layout);
  const reset = layout.patchComponentLayout(variant, { paddingLeft: undefined });
  assert.equal(reset.layout.paddingLeft, undefined);
  assert.equal(reset.layout.paddingRight, 'var(--van-padding-md)');
  assert.equal(reset.styleId, variant.styleId);
  const empty = layout.patchComponentLayout(reset, { paddingRight: undefined, marginTop: undefined, borderRadius: undefined });
  assert.equal(empty.layout, undefined);
  assert.deepEqual(empty.props, reset.props);
});

test('编辑与预览覆盖上传表单留白，支持单位、变量并兼容已保存布局，不传入业务 Props', async () => {
  for (const type of ['uploader', 'cell', 'button']) {
    const node = layout.patchComponentLayout(catalog.createNode(type), { paddingLeft: 0, paddingRight: 'var(--van-padding-md)', paddingTop: '1rem', marginLeft: -4, fill: '#eef4ff', borderRadius: 12 });
    for (const options of [{}, { interactive: true }]) {
      const html = await render(node, options);
      for (const declaration of ['padding-left:0px', 'padding-right:var(--van-padding-md)', 'padding-top:1rem', 'margin-left:-4px', 'width:auto', 'background:#eef4ff']) assert(html.includes(declaration));
      assert.doesNotMatch(html, / layout=| fill=| paddingleft=| margintop=/i);
      if (type === 'uploader') assert.match(html, /class="renderer[^>]*style="[^"]*padding-left:0px/);
    }
  }
  assert.deepEqual(layout.getComponentLayoutStyle(catalog.createNode('cell')), {});
});

test('原生子组件样式作用于自身，保留栅格的原生插槽结构', async () => {
  const node = { id: 'col', type: 'col', props: { span: 12 }, content: '内容', layout: { paddingLeft: 8 } };
  const html = await render(node, { nativeSlot: true });
  assert.match(html, /<div(?=[^>]*class="van-col)(?=[^>]*style="[^"]*padding-left:8px)/);
  assert.doesNotMatch(html, /class="renderer[^"]*"[^>]*style="[^"]*padding-left/);
});

test('JSON、Vue 与说明导出保留布局，普通、表单、原生子组件及多页输出均可编译', () => {
  const nodes = ['cell', 'uploader', 'button'].map(type => layout.patchComponentLayout(catalog.createNode(type), { paddingLeft: 0, marginRight: 16, fill: 'transparent', borderRadius: 'var(--van-border-radius-md)' }));
  nodes.push({ id: 'row', type: 'row', props: {}, children: [{ id: 'col', type: 'col', props: { span: 12 }, layout: { paddingLeft: 8 }, content: '布局' }] });
  assert.deepEqual(JSON.parse(exports.toJson('布局', nodes)).components, JSON.parse(JSON.stringify(nodes)));
  assert.match(exports.toMarkdown('布局', nodes), /padding-left: 0px/);
  for (const artboards of [undefined, [{ id: 'a', title: '布局', nodes }, { id: 'b', title: '第二页', nodes: [] }]]) {
    const code = exports.toVueSfc('布局', nodes, artboards, 'a');
    assert.match(code, /class="designer-component" :style='[^']*"paddingLeft":"0px"/);
    assert.match(code, /class="designer-padded" :style='[^']*"paddingLeft":"0px"/);
    assert.match(code, /<Col[^>]*:style='[^']*"paddingLeft":"8px"/);
    assert.doesNotMatch(code, / layout=| padding-left="/);
    const { descriptor, errors } = parse(code); assert.deepEqual(errors, []);
    const script = compileScript(descriptor, { id: 'component-layout' });
    assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: 'Layout.vue', id: 'component-layout', compilerOptions: { bindingMetadata: script.bindings } }).errors, []);
  }
});

test('四向边距只提供单值规范变量，不将多值简写绑定到单边样式', () => {
  const schema = { key: 'paddingLeft', label: '左边距', control: 'text', tokenKind: 'spacing', min: 0 };
  const options = tokens.tokensForProperty('uploader', schema);
  assert(options.some(token => token.name === '--van-padding-md'));
  assert(!options.some(token => token.name === '--van-uploader-file-name-padding'));
  assert(tokens.tokensForProperty('uploader', { ...schema, key: 'padding' }).some(token => token.name === '--van-uploader-file-name-padding'));
});

test('统一恢复默认清除全部布局覆盖，并还原当前样式的外观参数，保留文案、数据和交互', async () => {
  const original = styles.applyComponentStyle(catalog.createNode('uploader', { label: '现场附件', modelValue: [{ url: '/actual.png' }], maxCount: 5, maxSize: 2048 }), 'form');
  original.actions = { 'click-preview': { type: 'open-panel', targetId: 'preview' } };
  original.props.previewSize = 100;
  const edited = layout.patchComponentLayout(original, { fill: '#123456', borderRadius: 24, paddingLeft: 0, paddingRight: 32, marginTop: -8 });
  const snapshot = JSON.stringify(edited);
  assert.equal(appearance.canResetNodeAppearance(edited), true);
  const reset = appearance.resetNodeAppearance(edited);
  assert.equal(reset.layout, undefined);
  assert.equal(reset.props.previewSize, undefined);
  for (const key of ['label', 'modelValue', 'maxCount', 'maxSize']) assert.deepEqual(reset.props[key], original.props[key], key);
  for (const key of ['id', 'type', 'actions', 'styleId', 'styleFrame', 'styleState']) assert.deepEqual(reset[key], original[key], key);
  assert.equal(JSON.stringify(edited), snapshot, '恢复不能修改输入或撤销快照');
  assert.equal(appearance.canResetNodeAppearance(reset), false);
  assert.deepEqual(appearance.resetNodeAppearance(reset), reset);
  const html = await render(reset);
  assert.match(html, /van-uploader--form/);
  assert.doesNotMatch(html, /designer-uploader|width:70px;height:70px|width:100px;height:100px/);
  assert.doesNotMatch(html, /padding-right:32px|margin-top:-8px|background:#123456/);
  const saved = JSON.parse(exports.toJson('恢复默认', [reset])).components[0];
  assert.equal(saved.layout, undefined);
  assert.deepEqual(saved.props.modelValue, original.props.modelValue);
  assert.doesNotMatch(exports.toVueSfc('恢复默认', [reset]), /paddingRight.*32px/);
});

test('恢复保留样式变体、表单类型和子层，仅还原样式参数，兼容原生子组件', () => {
  const button = styles.applyComponentStyle(catalog.createNode('button'), 'round');
  button.props.color = '#ff0000'; button.props.size = 'large'; button.content = '提交现场报事';
  const resetButton = appearance.resetNodeAppearance(button);
  assert.equal(resetButton.styleId, 'round');
  assert.equal(resetButton.props.round, true);
  assert.equal(resetButton.props.color, undefined);
  assert.equal(resetButton.props.size, 'normal');
  assert.equal(resetButton.content, button.content);
  const field = styles.applyComponentStyle(catalog.createNode('field', { modelValue: '现场描述' }), 'textarea');
  field.props.labelWidth = 200; field.props.disabled = true;
  const resetField = appearance.resetNodeAppearance(field);
  assert.equal(resetField.props.type, 'textarea');
  assert.equal(resetField.props.modelValue, '现场描述');
  assert.equal(resetField.props.disabled, true);
  assert.equal(resetField.props.labelWidth, undefined);
  const grid = catalog.createNode('grid');
  grid.props.gutter = 32;
  grid.children[0].layout = { paddingTop: 24 };
  const resetGrid = appearance.resetNodeAppearance(grid);
  assert.equal(styles.componentPropertyValue(resetGrid, 'gutter'), 0);
  assert.deepEqual(resetGrid.children, grid.children, '只重置当前组件，子层保留自己的样式');
  const col = { id: 'native-col', type: 'col', props: { span: 12 }, content: '原生列', layout: { paddingLeft: 8 } };
  assert.deepEqual(appearance.resetNodeAppearance(col), { id: col.id, type: col.type, props: col.props, content: col.content });
});

test('容器与旧背景恢复四向边距、间距和默认尺寸，保留结构、扩展及主题', () => {
  const child = catalog.createNode('cell');
  const container = tree.groupNodes([child], [child.id], 'container').group;
  container.props.name = '现场记录'; container.props.fill = '#fff'; container.props.gap = 16;
  container.props.paddingTop = 20; container.props.marginLeft = -8;
  Object.assign(container.props, { widthMode: 'fixed', heightMode: 'fill', width: 240, height: 300 });
  container.extensions = { sticky: { enabled: true, props: { offsetTop: 20 } } };
  const reset = appearance.resetNodeAppearance(container);
  assert.equal(reset.props.name, '现场记录');
  assert.equal(reset.props.fill, 'transparent');
  assert.equal(reset.props.gap, 0); assert.equal(reset.props.paddingTop, 0); assert.equal(reset.props.marginLeft, 0);
  assert.equal(reset.props.widthMode, 'fill'); assert.equal(reset.props.heightMode, 'hug');
  assert.equal(reset.props.width, undefined); assert.equal(reset.props.height, undefined);
  assert.deepEqual(reset.children, container.children); assert.deepEqual(reset.extensions, container.extensions);
  assert.equal(appearance.canResetNodeAppearance(reset), false);
  const background = { id: 'old-background', type: 'background', props: { theme: 'gray', fill: '#fff', paddingLeft: 20, gap: 8 }, children: [child] };
  assert.deepEqual(appearance.resetNodeAppearance(background), { ...background, props: { theme: 'gray' } });
});

test('统一恢复入口在默认外观时禁用，有覆盖时可用，普通组件和容器均展示', async () => {
  for (const definition of catalog.componentCatalog) {
    const node = catalog.createNode(definition.type);
    assert.equal(appearance.canResetNodeAppearance(node), false, `${definition.type}: 新组件应为默认外观`);
  }
  const child = catalog.createNode('button');
  const group = tree.groupNodes([child], [child.id], 'group').group;
  for (const node of [catalog.createNode('uploader'), child, group]) {
    const panel = value => renderToString(createSSRApp(Panel, { node: value, nodes: [value], selection: [value], canGroup: true, index: 0, total: 1 }).use(MeriMobile));
    assert.match(await panel(node), /<button(?=[^>]*\sdisabled)(?=[^>]*title="恢复当前样式的默认外观、尺寸与边距，保留内容、数据和交互。")[^>]*>/);
    assert.match(await panel(layout.patchComponentLayout(node, { paddingLeft: 24 })), /<button(?![^>]*\sdisabled)(?=[^>]*title="恢复当前样式的默认外观、尺寸与边距，保留内容、数据和交互。")[^>]*>/);
  }
});
