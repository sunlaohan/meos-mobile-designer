import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import * as library from 'meri-mobile';

// The library's Space implementation references the browser Text constructor.
// SSR has no DOM; no DOM operations are performed by this rendering check.
globalThis.Text ??= class Text {};

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'designer-component-styles-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, resolve: { dedupe: ['vue'] }, ssr: { noExternal: ['meri-mobile', '@vant/use'] }, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
const { default: MeriMobile, Uploader: NativeUploader } = await server.ssrLoadModule('meri-mobile');
const { default: Lazyload } = await server.ssrLoadModule('meri-mobile/es/lazyload/index.mjs');
const { componentStyles } = await server.ssrLoadModule('/src/data/componentStyles.ts');
const { getDefinition, createNode } = await server.ssrLoadModule('/src/data/componentCatalog.ts');
const helpers = await server.ssrLoadModule('/src/utils/componentStyles.ts');
const { applyComponentStyle, componentStylePatch, componentStylePreview, componentStyleFrame, selectedComponentStyle, patchChangesComponentStyle, componentPropertyPatch, componentPropertyValue, isComponentPropertyVisible: visible, visibleComponentProperties, initialComponentStateKey } = helpers;
const { default: Renderer } = await server.ssrLoadModule('/src/components/ComponentRenderer.vue');
const { default: Panel } = await server.ssrLoadModule('/src/components/PropertyPanel.vue');
const { toVueSfc, toJson } = await server.ssrLoadModule('/src/utils/exportDesign.ts');
const { duplicateNodes, removeNodes } = await server.ssrLoadModule('/src/utils/nodeTree.ts');
await server.close();
await rm(cacheDir, { recursive: true, force: true });
const render = (node, options = { thumbnail: true, stylePreview: true }) => renderToString(createSSRApp(Renderer, { node, ...options }).use(MeriMobile).use(Lazyload, { lazyComponent: true }));
const nativeUpload = (props) => renderToString(createSSRApp(NativeUploader, props).use(MeriMobile).use(Lazyload, { lazyComponent: true }));
const normalizeUpload = (html) => html.replace(/ data-v-[\w-]+(?:="[^"]*")?/g, '').replace(/van-\d+/g, 'van-ID');
const apply = (node, patch) => ({ ...node, props: { ...node.props, ...patch } });
const persisted = (value) => JSON.parse(JSON.stringify(value));
const styleNamed = (type, name) => {
  const style = componentStyles[type].items.find((item) => item.name === name);
  assert(style, `${type}/${name}`);
  return style.id;
};
const childAppearance = (children) => children?.map(({ type, props, content, children }) => ({ type, props, content, children: childAppearance(children) }));

test('文件上传默认选中原生表单样式，尺寸跟随组件库，不套旧卡片或造文件', async () => {
  const first = componentStyles.uploader.items[0];
  assert.equal(first.name, '表单样式');
  const node = createNode('uploader');
  assert.equal(selectedComponentStyle(node), first.id);
  assert.equal(componentStyleFrame(node), 'uploader-form');
  assert.equal(node.props.label, '图片/视频');
  assert.equal(node.props.accept, 'image/*,video/*');
  assert.equal(node.props.multiple, true);
  assert.equal(node.props.sourcePicker, true);
  assert.equal(node.props.uploadFirst, true);
  assert.equal(node.props.previewSize, undefined);
  assert.equal(node.props.maxCount, 9);
  assert.deepEqual(node.props.modelValue, []);
  const html = await render(node);
  assert.doesNotMatch(html, /designer-uploader/);
  assert.match(html, /van-uploader--form/);
  assert.match(html, /van-uploader__label[^>]*>(?:<!--.*?-->)*图片\/视频/);
  assert.match(html, /van-uploader__upload/);
  assert.doesNotMatch(html, /width:70px;height:70px|width:54px;height:54px/);
  assert.equal(normalizeUpload(html.replace(/^<div[^>]*>/, '').replace(/<\/div>$/, '')), normalizeUpload(await nativeUpload(node.props)), '默认渲染必须与直接使用组件库完全一致');
  assert.doesNotMatch(html, /van-uploader__preview-image|dog1/);
  const thumbnail = componentStylePreview('uploader', first);
  assert.equal(componentStyleFrame(thumbnail), 'uploader-form');
  assert.match(await render(thumbnail), /van-uploader__upload/);
  node.props.modelValue.push({ url: 'user-image.jpg' });
  assert.deepEqual(createNode('uploader').props.modelValue, [], '实例间不共享文件列表');
});

test('上传表单切换、改属性和保存后保持文件、标题和交互，不添加额外卡片', async () => {
  const node = createNode('uploader', { label: '现场附件', modelValue: [{ url: '/actual-attachment.png', isImage: true }] });
  node.actions = { 'click-preview': { type: 'open-panel', targetId: 'preview' } };
  const plain = applyComponentStyle(node, 'docs-1');
  assert.equal(componentStyleFrame(plain), undefined);
  assert.equal(selectedComponentStyle(plain), 'docs-1');
  assert.doesNotMatch(await render(plain), /designer-uploader-card/);
  assert.match(await render(plain), /van-uploader__upload/, '基础样式也不能因 null 上传上限丢失入口');
  const restored = persisted(applyComponentStyle(persisted(plain), 'form'));
  assert.deepEqual(restored.props.modelValue, node.props.modelValue);
  assert.equal(restored.props.label, '现场附件');
  assert.deepEqual(restored.actions, node.actions);
  assert.equal(restored.id, node.id);
  // Mirror App.vue's manual property editing: selected preset ID can be cleared,
  // but changing the upload size must not lose the selected form preset.
  restored.props.previewSize = 80;
  delete restored.styleId;
  assert.equal(componentStyleFrame(restored), 'uploader-form');
  assert.equal(selectedComponentStyle(restored), 'form');
  assert.match(await render(restored), /width:80px;height:80px/);
  assert.doesNotMatch(await render(restored), /designer-uploader/);
  const legacy = { id: 'old-upload', type: 'uploader', props: { label: '原有附件', modelValue: [], maxCount: 5 } };
  assert.equal(componentStyleFrame(legacy), undefined);
  assert.notEqual(selectedComponentStyle(legacy), 'form');
});

test('旧版表单标记只用于选中状态，画布和交互预览均使用原生组件且不改写文档', async () => {
  const old = persisted(createNode('uploader', { label: '现场附件', previewSize: 70, modelValue: [{ url: '/actual.png', isImage: true }] }));
  old.styleFrame = 'uploader-form';
  delete old.styleId;
  old.layout = { paddingLeft: 0, fill: '#eef4ff' };
  old.actions = { 'click-preview': { type: 'open-panel', targetId: 'preview' } };
  const snapshot = JSON.stringify(old);
  assert.equal(selectedComponentStyle(old), 'form');
  for (const options of [{}, { thumbnail: true, stylePreview: true }, { interactive: true }]) {
    const html = await render(old, options);
    assert.doesNotMatch(html, /designer-uploader/);
    assert.match(html, /class="renderer[^>]*style="[^"]*padding-left:0px/);
    assert.match(html, /width:70px;height:70px/);
    assert.equal(normalizeUpload(html.replace(/^<div[^>]*>/, '').replace(/<\/div>$/, '')), normalizeUpload(await nativeUpload(old.props)));
  }
  assert.equal(JSON.stringify(old), snapshot, '打开旧设计不迁移或重置用户数据和外观');
});

test('上传表单的 Vue 和 JSON 导出保留真实参数，单页、多页和旧标记不导出旧卡片覆盖', () => {
  const node = createNode('uploader');
  const vue = toVueSfc('上传表单', [node]);
  assert.match(vue, /<Uploader[^>]*upload-first/);
  assert.match(vue, /source-picker/);
  assert.doesNotMatch(vue, /designer-uploader|\.van-uploader|preview-size=/);
  assert.doesNotMatch(vue, /style-frame=|frame=|style-id=/);
  const json = JSON.parse(toJson('上传表单', [node]));
  assert.equal(componentStyleFrame(json.components[0]), 'uploader-form');
  assert.deepEqual(json.components[0].props.modelValue, []);
  const plain = applyComponentStyle(node, 'docs-1');
  assert.doesNotMatch(toVueSfc('基础上传', [plain]), /designer-uploader/);
  const multi = toVueSfc('多页面', [plain], [
    { id: 'plain', title: '基础页', nodes: [plain] },
    { id: 'form', title: '表单页', nodes: [{ id: 'group', type: 'container-group', props: {}, children: [node] }] },
  ], 'plain');
  assert.match(multi, /<Uploader/);
  assert.doesNotMatch(multi, /designer-uploader|\.van-uploader/);
  node.props.previewSize = 80;
  node.layout = { paddingLeft: 0, fill: '#eef4ff' };
  const custom = toVueSfc('自定义外观', [node]);
  assert.match(custom, /class="designer-component" :style='[^']*"paddingLeft":"0px"/);
  assert.match(custom, /preview-size='80'/);
  assert.match(custom, /"background":"#eef4ff"/);
  assert.doesNotMatch(custom, /designer-uploader|\.van-uploader/);
});

test('所有样式 A → B → A 的根属性和文案一致，往返保存后也不残留其他样式的示例', () => {
  let transitions = 0;
  for (const [type, config] of Object.entries(componentStyles)) {
    for (const first of config.items) {
      const original = applyComponentStyle(createNode(type), first.id);
      for (const second of config.items) {
        const changed = persisted(applyComponentStyle(persisted(original), second.id));
        const restored = applyComponentStyle(changed, first.id);
        assert.deepEqual(persisted(restored.props), persisted(original.props), `${type}: ${first.name} → ${second.name} → ${first.name}`);
        assert.equal(restored.content, original.content, `${type}/${first.name}: content`);
        assert.deepEqual(persisted(childAppearance(restored.children) || []), persisted(childAppearance(original.children) || []), `${type}/${first.name}: child appearance`);
        assert.equal(selectedComponentStyle(restored), first.id);
        transitions += 1;
      }
    }
  }
  assert(transitions > 10000);
});

test('导航、字段展示、信息卡片、单元格和动作栏切回后真实渲染与原样式一致', async () => {
  const normalize = (html) => html.replace(/\s(?:id|for|aria-[\w-]+)="[^"]*"/g, '').replace(/van-\d+/g, 'van-ID');
  for (const [type, first, second] of [
    ['nav-bar', '基础导航', '返回上级'],
    ['label', '跟随回显', '多组回显'],
    ['info-card', '基础信息卡片', '底部展开信息卡片'],
    ['cell', '双行左图标', '扩展元素 5'],
    ['button', '加载状态 1', '加载状态 3'],
  ]) {
    const original = applyComponentStyle(createNode(type), styleNamed(type, first));
    const restored = applyComponentStyle(applyComponentStyle(original, styleNamed(type, second)), styleNamed(type, first));
    assert.equal(normalize(await render(restored)), normalize(await render(original)), `${type}: real component output`);
  }
  const original = applyComponentStyle(createNode('bottom-action-bar'), 'icon');
  const documented = componentStyles['bottom-action-bar'].items.find((item) => item.name === '图标与更多操作' && item.id.startsWith('docs-'));
  const restored = applyComponentStyle(applyComponentStyle(original, documented.id), 'icon');
  assert.equal(restored.props.moreIcon, 'ellipsis');
  assert.equal(normalize(await render(restored)), normalize(await render(original)));
});

test('保留用户文案、数据、图标、交互及子图层，不把样式示例带入业务；编辑后保存仍可切回', () => {
  const nav = createNode('nav-bar', { title: '创建报事', rightText: '提交', background: '#246FE5' });
  nav.actions = { 'click-right': { type: 'open-panel', targetId: 'confirm' } };
  const snapshot = JSON.stringify(nav);
  const right = applyComponentStyle(nav, 'right');
  assert.equal(right.props.rightText, '提交');
  const basic = persisted(applyComponentStyle(right, 'default'));
  assert.equal(basic.props.rightText, '');
  const restored = applyComponentStyle(basic, 'right');
  assert.equal(restored.props.rightText, '提交', '隐藏后再启用应恢复用户文案');
  assert.equal(restored.props.title, '创建报事');
  assert.equal(restored.props.background, '#246FE5');
  assert.deepEqual(restored.actions, nav.actions);
  assert.equal(restored.id, nav.id);
  assert.equal(JSON.stringify(nav), snapshot, '样式切换不能修改输入节点');

  const edited = persisted(right);
  edited.props.rightText = '保存报事';
  assert.equal(applyComponentStyle(applyComponentStyle(edited, 'default'), 'right').props.rightText, '保存报事');
  const cleared = persisted(right);
  cleared.props.rightText = '';
  assert.equal(applyComponentStyle(cleared, 'default').styleState.seeds.rightText.original, '', '主动清空不能恢复旧文案');
  assert.equal(applyComponentStyle(applyComponentStyle(cleared, 'default'), 'right').props.rightText, '', '主动清空后不应再次填入示例');

  const cell = applyComponentStyle(createNode('cell', { title: '报事分类', label: '按实际情况选择', icon: 'setting-o' }), 'double-icon');
  assert.equal(applyComponentStyle(applyComponentStyle(cell, 'single'), 'double-icon').props.icon, 'setting-o');
  assert.equal(applyComponentStyle(applyComponentStyle(cell, 'single'), 'double-icon').props.label, '按实际情况选择');
  const field = applyComponentStyle(createNode('field', { label: '说明', modelValue: '空调漏水' }), 'textarea');
  assert.equal(applyComponentStyle(applyComponentStyle(field, styleNamed('field', '禁用输入框 1')), 'textarea').props.modelValue, '空调漏水');

  const exported = toVueSfc('报事', [restored]);
  assert.match(exported, /right-text="提交"/);
  assert.doesNotMatch(exported, /styleState|style-state|seeds|original=/);
  assert.deepEqual(JSON.parse(toJson('报事', [restored])).components[0].styleState, persisted(restored.styleState));
});

test('旧设计无追踪信息时也清理已知示例残留，不覆盖自定义文字和图标', () => {
  const nav = { ...createNode('nav-bar', { title: '工单详情', leftText: '返回', rightText: '操作' }), styleId: 'default' };
  const fixed = applyComponentStyle(nav, 'default');
  assert.equal(fixed.props.leftText, undefined);
  assert.equal(fixed.props.rightText, '');
  assert.equal(fixed.props.title, '工单详情');
  const label = applyComponentStyle(createNode('label', { contentList: ['C座', 'F9', '空压机房'] }), 'default');
  assert.deepEqual(label.props.contentList, []);
  const custom = applyComponentStyle(createNode('label', { contentList: ['实际位置', '真实设备'] }), 'default');
  assert.deepEqual(custom.props.contentList, ['实际位置', '真实设备']);
  const business = applyComponentStyle(createNode('cell', { title: '标题', value: '处理中', label: '描述信息' }), 'three');
  assert.equal(business.props.title, '标题');
  assert.equal(business.props.value, '处理中', '业务文案恰好与示例相同也不能误删');
  assert.equal(business.props.label, '描述信息');
});

test('组合组件清理自动新增子项，但保留用户编辑、交互、新增及删除操作', () => {
  const grid = applyComponentStyle(createNode('grid'), styleNamed('grid', '基础用法'));
  const six = applyComponentStyle(grid, styleNamed('grid', '自定义列数'));
  assert(six.children.length > grid.children.length);
  assert.equal(applyComponentStyle(persisted(six), grid.styleId).children.length, grid.children.length);

  const edited = persisted(six);
  const extra = edited.children.at(-1);
  extra.props.text = '用户新增入口';
  extra.actions = { click: { type: 'open-panel', targetId: 'custom-panel' } };
  const returned = applyComponentStyle(edited, grid.styleId);
  assert.equal(returned.children.length, grid.children.length + 1);
  assert.equal(returned.children.at(-1).id, extra.id);
  assert.deepEqual(returned.children.at(-1).actions, extra.actions);
  assert.equal(returned.children.at(-1).props.text, '用户新增入口');

  const tabs = applyComponentStyle(createNode('tabs'), componentStyles.tabs.items[0].id);
  const changed = persisted(applyComponentStyle(tabs, styleNamed('tabs', '徽标展示')));
  changed.children[0].props.title = '业务详情';
  changed.children[0].actions = { click: { type: 'open-panel', targetId: 'detail' } };
  const deletedId = changed.children.at(-1).id;
  changed.children.pop();
  const added = createNode('tab', { title: '手动添加' });
  // createNode('tab') aliases to Tabs; a native Tab is a genuine child node.
  added.type = 'tab';
  changed.children.push(added);
  const back = applyComponentStyle(changed, tabs.styleId);
  assert.equal(back.children[0].id, changed.children[0].id);
  assert.equal(back.children[0].props.title, '业务详情');
  assert.deepEqual(back.children[0].actions, changed.children[0].actions);
  assert(back.children.some((child) => child.id === added.id));
  assert(!back.children.some((child) => child.id === deletedId));
});

test('复制组件同步样式备份的身份与交互，删除目标后不能从备份恢复失效关联', () => {
  const grid = createNode('grid');
  grid.children[0].actions = { click: { type: 'open-panel', targetId: 'panel' } };
  const baseline = applyComponentStyle(grid, styleNamed('grid', '基础用法'));
  const expanded = applyComponentStyle(baseline, styleNamed('grid', '自定义列数'));
  const panel = { id: 'panel', type: 'popup', props: {} };
  let nextId = 0;
  const duplicate = duplicateNodes([expanded, panel], [expanded.id, panel.id], () => `duplicate-${++nextId}`);
  const copy = duplicate.nodes.find((node) => node.id === duplicate.selectedIds[0]);
  const copiedPanelId = duplicate.selectedIds[1];
  const restored = applyComponentStyle(copy, baseline.styleId);
  assert.equal(restored.children.length, baseline.children.length);
  assert(restored.children.every((child) => child.id.startsWith('duplicate-')));
  assert.equal(restored.children[0].actions.click.targetId, copiedPanelId);
  assert.notEqual(restored.children[0].id, baseline.children[0].id);
  const snapshot = JSON.stringify(duplicate.nodes);
  const deleted = removeNodes(duplicate.nodes, [copiedPanelId]);
  assert.equal(JSON.stringify(duplicate.nodes), snapshot, '清理备份关联不能修改输入文档');
  const afterDelete = applyComponentStyle(deleted.find((node) => node.id === copy.id), baseline.styleId);
  assert.equal(afterDelete.children[0].actions, undefined);
});

test('全部样式只使用真实组件公开参数，缩略图不依赖业务占位，选中状态与实际属性一致', async () => {
  assert.ok(Object.keys(componentStyles).length >= 20);
  for (const [type, config] of Object.entries(componentStyles)) {
    const definition = getDefinition(config.nativeType || type);
    const api = library[definition.englishName];
    const component = api?.Component || api || Object.values(library).map((entry) => entry?.Component || entry).find((entry) => entry?.name === `van-${config.nativeType || type}`);
    assert(component?.props, `${type} must resolve to its real runtime component`);
    assert.ok(selectedComponentStyle(createNode(type)), `${type} must have a selected initial style`);
    for (const style of config.items) {
      for (const key of [...Object.keys(config.reset), ...Object.keys(style.props), ...Object.keys(style.seeds || {})]) assert(key in component.props, `${type}/${style.id}: unsupported prop ${key}`);
      const node = componentStylePreview(type, style);
      assert.equal(selectedComponentStyle(node), style.id, `${type}/${style.id}: wrong selected thumbnail`);
      const html = await render(node);
      assert.doesNotMatch(html, /configured-component|需要业务数据/);
      assert.match(html, /class="van-/, `${type}/${style.id}: thumbnail must render the component`);
    }
  }
});

test('单元格样式切换保留节点身份、主要业务文字和交互，保存及 Vue 导出使用真实属性', async () => {
  const original = { ...createNode('cell', { title: '设备 AHU-01', value: '处理中', label: '原设备编号' }), actions: { click: { type: 'open-panel', targetId: 'details' } } };
  const snapshot = JSON.stringify(original);
  const three = apply(original, componentStylePatch(original, 'three'));
  assert.equal(three.id, original.id); assert.deepEqual(three.actions, original.actions);
  assert.equal(three.props.title, original.props.title); assert.equal(three.props.value, original.props.value);
  assert.equal(three.props.label, '原设备编号');
  assert.match(await render(three), /van-cell--three-line/);
  assert.match(await render(three), /所在位置：B3 空调机房/);
  assert.match(toVueSfc('样式测试', [three]), /three-line/);
  assert.equal(JSON.parse(toJson('样式测试', [three])).components[0].props.threeLine, true);
  const single = apply(three, componentStylePatch(three, 'single'));
  assert.doesNotMatch(await render(single), /van-cell--three-line|van-cell__description/);
  assert.equal(JSON.stringify(original), snapshot);
  assert.equal(componentStylePatch(original, 'missing'), null);
});

test('单元格显隐开关使用自动显示状态，开启空元素时补齐必要内容而非空开关', async () => {
  const node = createNode('cell');
  assert.equal(componentPropertyValue(node, 'showRightIcon'), true);
  assert.equal(componentPropertyValue(node, 'showIcon'), false);
  for (const [key, expected] of [
    ['showIcon', /van-cell__left-icon/], ['showWrapTags', /van-cell__wrap-tags/],
    ['showTitleTag', /van-cell__title-tag/], ['showTitleIcon', /van-cell__title-icon/],
    ['showMultiLineNotes', /van-cell__multi-line-notes/], ['showLeftSelect', /van-cell__left-select/],
    ['showBadge', /van-cell__badge/], ['showBlueMark', /van-cell__blue-mark/],
    ['showNote', /van-cell__note/], ['showAvatar', /van-cell__left-avatar/],
  ]) {
    const enabled = apply(node, componentPropertyPatch(node, key, true));
    assert.match(await render(enabled), expected, key);
    assert.doesNotMatch(await render(apply(enabled, componentPropertyPatch(enabled, key, false))), expected, key);
  }
  const existing = createNode('cell', { icon: 'smile-o', wrapTags: ['重要设备'], badge: 0 });
  assert.equal(componentPropertyPatch(existing, 'showIcon', true).icon, undefined);
  assert.equal(componentPropertyPatch(existing, 'showWrapTags', true).wrapTags, undefined);
  assert.equal(componentPropertyPatch(existing, 'showBadge', true).badge, undefined);
});

test('样式和内容依赖隐藏无效变量，重新启用后原有内容仍保留', () => {
  const cell = createNode('cell');
  assert.equal(visible(cell, 'description'), false);
  assert.equal(visible(cell, 'descriptionClickable'), false);
  assert.equal(visible(cell, 'wrapTags'), false);
  assert.equal(visible(cell, 'noteBold'), false);
  assert.equal(visible(cell, 'defaultMultiLineNotesCollapsed'), false);
  assert.equal(visible(apply(cell, { threeLine: true }), 'description'), true);
  assert.equal(visible(apply(cell, { showWrapTags: true, wrapTags: ['测试'] }), 'wrapTags'), true);
  assert.equal(visible(apply(cell, { showMultiLineNotes: true, showTitleCollapseIcon: true }), 'defaultMultiLineNotesCollapsed'), true);
  assert.equal(visible(createNode('title-bar', { size: 'mini', showDescription: true }), 'showDescription'), false);
  assert.equal(visible(createNode('title-bar', { size: 'mini', showDescription: true }), 'description'), false);
  assert.equal(visible(createNode('label', { vertical: true }), 'showLeftIcon'), false);
  assert.equal(visible(createNode('label', { contentAlign: 'right' }), 'showLeftIcon'), false);
  assert.equal(visible(createNode('label', { type: 'tag' }), 'content'), false);
  assert.equal(visible(createNode('label', { type: 'tag' }), 'tags'), true);
  assert.equal(visible(createNode('label', { type: 'bold', vertical: true }), 'location'), true);
  assert.equal(visible(createNode('field', { type: 'text' }), 'rows'), false);
  assert.equal(visible(createNode('field', { type: 'textarea' }), 'rows'), true);
  assert.equal(visible(createNode('button', { loading: false }), 'loadingText'), false);
  assert.equal(visible(createNode('button', { loading: true }), 'loadingText'), true);
});

test('初始状态属性变更刷新预览组件，普通文字变更不重置运行状态', async () => {
  const node = apply(createNode('cell'), { ...componentStylePatch(createNode('cell'), 'collapsible-notes'), defaultMultiLineNotesCollapsed: false });
  const collapsed = apply(node, { defaultMultiLineNotesCollapsed: true });
  assert.notEqual(initialComponentStateKey(node), initialComponentStateKey(collapsed));
  assert.equal(initialComponentStateKey(node), initialComponentStateKey(apply(node, { title: '新标题' })));
  assert.match(await render(node), /已完成设备检查/);
  assert.doesNotMatch(await render(collapsed), /已完成设备检查/);
});

test('元数据区分 Cell 与 CellGroup，样式面板回显选中缩略图且不暴露不支持变量', async () => {
  const definition = getDefinition('cell');
  assert(!definition.properties.some(({ key }) => ['inset', 'grayCard'].includes(key)));
  assert.equal(getDefinition('image').properties.some(({ key }) => /3\.6\.3/.test(key)), false);
  const node = createNode('cell');
  const html = await renderToString(createSSRApp(Panel, { node, nodes: [node], selection: [node], canGroup: true, index: 0, total: 1 }).use(MeriMobile));
  assert.match(html, /component-style-grid/);
  assert.match(html, /data-style-id="arrow"/);
  assert.match(html, /aria-pressed="true"[^>]*data-style-id="arrow"/);
  assert.doesNotMatch(html, new RegExp(`id="property-${node.id}-(?:inset|grayCard|description|wrapTags)"`));
});

test('结构化默认值说明不作为字符串传给真实组件，组件库加载不会因缩略图中断', async () => {
  for (const [type, key] of [['index-bar', 'indexList'], ['picker', 'columnsFieldNames'], ['cascader', 'fieldNames']]) {
    const node = createNode(type);
    assert.notEqual(typeof node.props[key], 'string', `${type}.${key}`);
    assert.match(await render(node), /class="van-/);
  }
});

test('选择器按数据结构区分单列、多列、级联及禁用选项，切换后使用兼容数据', async () => {
  const picker = createNode('picker');
  assert.equal(selectedComponentStyle(picker), componentStyles.picker.items[0].id);
  let current = picker;
  for (const name of ['多列选择', '级联选择', '禁用选项', '自定义 Columns 的结构', '基础用法']) {
    const style = componentStyles.picker.items.find((item) => item.name === name);
    assert(style, name);
    current = applyComponentStyle(current, style.id);
    if (name === '多列选择') assert(Array.isArray(current.props.columns[0].values));
    if (name === '级联选择') assert(Array.isArray(current.props.columns[0].children));
    if (name === '禁用选项') assert.equal(current.props.columns[0].disabled, true);
    if (name === '自定义 Columns 的结构') assert.equal(current.props.columnsFieldNames.text, 'cityName');
    if (name === '基础用法') { assert.equal(typeof current.props.columns[0], 'string'); assert.equal(current.props.columnsFieldNames, undefined); }
    assert.match(await render(current), /van-picker-column/);
  }
});

test('组合样式同步原生子组件，保留身份和已编辑文案，清理旧徽标及禁用状态', async () => {
  const tabs = createNode('tabs');
  tabs.children[0].props.title = '设备信息';
  const badge = applyComponentStyle(tabs, componentStyles.tabs.items.find((item) => item.name === '徽标展示').id);
  assert.equal(badge.children[0].id, tabs.children[0].id);
  assert.equal(badge.children[0].props.title, '设备信息');
  assert.equal(badge.children[1].props.badge, 'New');
  assert.equal(badge.children.length, tabs.children.length, '样式切换不能丢掉原有标签');
  const gray = applyComponentStyle(badge, 'docs-type-card-gray');
  assert.equal(gray.props.type, 'card-gray');
  assert.equal(gray.children[1].props.badge, undefined);
  assert.equal(gray.children[2].props.dot, false);
  assert.match(await render(gray), /van-tabs--card-gray/);
  assert.match(toVueSfc('标签页', [gray]), /v-model:active=/);
  assert.match(toVueSfc('标签页', [gray]), /<Tab title="设备信息"/);
});

test('编辑业务内容保留样式选择，结构变化更新选中项，范围开关保持模型类型有效', () => {
  const field = applyComponentStyle(createNode('field'), 'textarea');
  assert.equal(patchChangesComponentStyle(field, { label: '处理说明', modelValue: '业务内容' }), false);
  assert.equal(patchChangesComponentStyle(field, { type: 'text' }), true);
  const slider = createNode('slider', { modelValue: 40 });
  const range = apply(slider, componentPropertyPatch(slider, 'range', true));
  assert.deepEqual(range.props.modelValue, [0, 40]);
  assert.equal(componentPropertyPatch(range, 'range', false).modelValue, 40);
  assert(!visibleComponentProperties(createNode('tabs'), getDefinition('tabs')).some(({ key }) => key === 'beforeChange'));
  assert.equal(getDefinition('slider').properties.find(({ key }) => key === 'reverse').control, 'boolean');
  assert.equal(getDefinition('slider').properties.find(({ key }) => key === 'modelValue').control, 'json');
  assert.equal(selectedComponentStyle(createNode('tabs')), componentStyles.tabs.items[0].id);
  assert.equal(visible(createNode('tabs', { type: 'card-gray' }), 'lineWidth'), false);
  assert.equal(visible(createNode('tabs', { more: false }), 'moreOptions'), false);
  assert.equal(visible(createNode('picker', { columns: [{ values: ['第一列'] }, { values: ['第二列'] }] }), 'defaultIndex'), false);
});
