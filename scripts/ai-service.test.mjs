import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { createAiService, normalizeModels, parseModelJson, selectDefaultModel, selectRecommendedModels, validatePage } from '../server/ai-core.mjs';

const catalog = JSON.parse(await fs.readFile(new URL('../server/component-catalog.json', import.meta.url), 'utf8'));
const node = (id, type, props = {}, extra = {}) => ({ id, type, props, ...extra });
const page = (...nodes) => ({ title: '设备详情', nodes });

test('网关模型去重并排除非对话类型，默认选择 Gemini，优先保留服务端配置', () => {
  const models = normalizeModels({ data: [{ id: 'deepseek-v4-flash' }, { id: 'gemini-3.8-flash' }, { id: 'gemini-3.7-flash' }, { id: 'gemini-3.8-flash' }, { id: 'kinfra-text-embedding-4b' }] });
  assert.equal(models.length, 3);
  assert.equal(selectDefaultModel(models, ''), 'gemini-3.8-flash');
  assert.equal(selectDefaultModel(models, 'gemini-3.7-flash'), 'gemini-3.7-flash');
  assert.equal(models[1].family, 'Gemini');
});

test('每个厂家只留一个精选型号，排除翻译、同厂重复版本和高价旗舰，保留 Gemini 默认', () => {
  const ids = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.1-pro-preview', 'deepseek-v4-flash', 'deepseek-v4.1-flash', 'deepseek-v4-pro', 'qwen3.5-flash', 'qwen3.8-max', 'gpt-5.6-luna', 'gpt-5.6-sol', 'claude-sonnet-4-6', 'claude-opus-5', 'glm-5-turbo', 'glm-5.3', 'kimi-k2.6', 'kimi-k3', 'hy3', 'hy-mt2-lite', 'minimax-m3', 'minimax-m2.7', 'mimo-v2.5-pro'];
  const models = selectRecommendedModels(normalizeModels({ data: ids.map((id) => ({ id })) }));
  assert.equal(models.length, 10);
  assert.equal(new Set(models.map((model) => model.family)).size, 10);
  assert.ok(models.every((model) => model.label.includes(' · ')));
  assert.equal(selectDefaultModel(models, 'gemini-3.7-flash'), 'gemini-3.8-flash');
  assert.ok(models.some((model) => model.id === 'deepseek-v4-flash'));
  assert.ok(models.some((model) => model.id === 'minimax-m2.7'));
  assert.ok(!models.some((model) => /^(?:claude-opus|qwen.*-max|hy-mt|gpt.*-sol|deepseek-v4-pro)/.test(model.id)));
  const fallback = selectRecommendedModels(normalizeModels({ data: [{ id: 'gemini-3.7-flash' }, { id: 'unreviewed-new-model' }] }));
  assert.deepEqual(fallback.map((model) => model.id), ['gemini-3.7-flash']);
});

test('解析 fenced JSON，但拒绝截断或夹杂代码的模型响应', () => {
  assert.deepEqual(parseModelJson('```json\n{"nodes":[]}\n```'), { nodes: [] });
  assert.throws(() => parseModelJson('这里是页面 {"nodes":[]}'), /完整 JSON/);
  assert.throws(() => parseModelJson(null), /没有返回文本/);
});

test('校验真实公开属性、类型、选项，拒绝自绘或不存在的组件和属性', () => {
  assert.ok(validatePage(page(node('a', 'nav-bar', { title: '设备详情', leftArrow: true })), catalog).nodes.length);
  for (const invalid of [node('a', 'config-provider'), node('a', 'custom-html'), node('a', 'button', { fabricated: true }), node('a', 'nav-bar', { leftArrow: 'true' }), node('a', 'button', { type: 'invented' }), node('a', 'button', { style: 'color:red' })]) assert.throws(() => validatePage(page(invalid), catalog));
  assert.throws(() => validatePage(page(node('a', 'button', {}, { children: [node('b', 'tag')] })), catalog), /子组件插槽/);
});

test('拒绝 HTML、脚本 URL、原型污染和重复 ID', () => {
  for (const value of ['<img src=x onerror=alert(1)>', 'javascript:alert(1)', 'data:text/html,test']) assert.throws(() => validatePage(page(node('a', 'button', { text: value })), catalog), /HTML|脚本/);
  assert.throws(() => validatePage(JSON.parse('{"title":"x","nodes":[],"__proto__":{}}'), catalog), /不安全/);
  assert.throws(() => validatePage(page(node('a', 'tag'), node('a', 'tag')), catalog), /重复/);
});

test('重新分配节点 ID，并重连合法面板入口；面板初始隐藏', () => {
  const result = validatePage(page(node('trigger', 'cell', { title: '编辑', rightIcon: 'arrow' }, { actions: { click: { type: 'open-panel', targetId: 'panel' } } }), node('panel', 'form-panel', { title: '编辑设备', show: true }, { children: [node('form', 'form', {}, { children: [node('field', 'field', { label: '名称', type: 'textarea', rows: 1 })] })] })), catalog);
  assert.notEqual(result.nodes[0].id, 'trigger');
  assert.equal(result.nodes[0].actions.click.targetId, result.nodes[1].id);
  assert.equal(result.nodes[1].props.show, false);
  assert.throws(() => validatePage(page(node('a', 'cell', {}, { actions: { click: { type: 'open-panel', targetId: 'missing' } } })), catalog), /目标无效/);
});

test('AI 关联校验使用与编辑器相同的全量控件清单，楼层选择等行内控件不会被当作弹层', async () => {
  const { canvasPanelTypes } = await import('../shared/association-controls.mjs');
  for (const type of canvasPanelTypes) {
    const result = validatePage(page(node('trigger', 'cell', {}, { actions: { click: { type: 'open-panel', targetId: 'target' } } }), node('target', type)), catalog);
    assert.equal(result.nodes[1].props.show, false, type);
    assert.equal(result.nodes[0].actions.click.targetId, result.nodes[1].id, type);
  }
  assert.throws(() => validatePage(page(node('trigger', 'cell', {}, { actions: { click: { type: 'open-panel', targetId: 'inline' } } }), node('inline', 'floor-select')), catalog), /目标无效/);
});

function fakeService(responses, overrides = {}) {
  const calls = [];
  const documents = [];
  const service = createAiService({
    baseUrl: 'https://gateway.example/v1', apiKey: 'private-test-key', preferredModel: 'gemini-3.8-flash', catalog,
    loadSkill: async () => 'Real installed Skill text', loadComponentDocs: async (types) => { documents.push(types); return 'Actual selected component README and demo'; },
    ...overrides,
    fetchImpl: async (url, options) => { calls.push({ url, options }); const response = responses.shift(); return new Response(JSON.stringify(response.body), { status: response.status || 200 }); },
  });
  return { service, calls, documents };
}
const modelList = { body: { data: [{ id: 'gemini-3.8-flash' }] } };
const completion = (body) => ({ body: { model: 'gemini-3.8-flash', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(body) } }], usage: { total_tokens: 25 } } });

test('AI 接受编辑器全部真实入口事件，拒绝组件不支持的事件与打开父面板', async () => {
  const { triggerEventOptions } = await import('../shared/association-controls.mjs');
  for (const [type, events] of Object.entries(triggerEventOptions)) for (const { value: event } of events) {
    const result = validatePage(page(node('source', type, {}, { actions: { [event]: { type: 'open-panel', targetId: 'panel' } } }), node('panel', 'content-panel')), catalog);
    assert.equal(result.nodes[0].actions[event].targetId, result.nodes[1].id, `${type}.${event}`);
  }
  for (const [type, event] of [['button', 'confirm'], ['bottom-action-bar', 'click'], ['nav-bar', 'click'], ['background', 'click']]) {
    assert.throws(() => validatePage(page(node('source', type, {}, { actions: { [event]: { type: 'open-panel', targetId: 'panel' } } }), node('panel', 'content-panel')), catalog), /事件或目标无效/);
  }
  assert.throws(() => validatePage(page(node('panel', 'form-panel', {}, { children: [node('child', 'button', {}, { actions: { click: { type: 'open-panel', targetId: 'panel' } } })] })), catalog), /父面板/);
});

test('无入口面板及封闭的面板循环被拒绝；从页面逐级打开的嵌套交互有效', () => {
  assert.throws(() => validatePage(page(node('panel', 'radio-panel')), catalog), /没有可从页面触发/);
  const panels = [
    node('a', 'form-panel', {}, { children: [node('open-b', 'button', {}, { actions: { click: { type: 'open-panel', targetId: 'b' } } })] }),
    node('b', 'form-panel', {}, { children: [node('open-a', 'button', {}, { actions: { click: { type: 'open-panel', targetId: 'a' } } })] }),
  ];
  assert.throws(() => validatePage(page(...panels), catalog), /没有可从页面触发/);
  const result = validatePage(page(node('entry', 'cell', {}, { actions: { click: { type: 'open-panel', targetId: 'a' } } }), ...panels), catalog);
  assert.equal(result.nodes[1].children[0].actions.click.targetId, result.nodes[2].id);
  assert.equal(result.nodes[2].children[0].actions.click.targetId, result.nodes[1].id);
  assert.equal(result.nodes[1].props.show, false);
});

const interactionPlan = {
  recipeId: 'form', title: '创建报事工单',
  elements: [
    { id: 'nav', element: '导航栏', component: 'nav-bar' },
    { id: 'category', element: '报事分类入口', component: 'cell' },
    { id: 'category-panel', element: '报事分类选择', component: 'radio-panel' },
    { id: 'priority', element: '优先级入口', component: 'cell' },
    { id: 'priority-panel', element: '优先级选择', component: 'radio-panel' },
  ],
  interactions: [
    { sourceId: 'category', event: 'click', targetId: 'category-panel' },
    { sourceId: 'priority', event: 'click', targetId: 'priority-panel' },
  ],
};
const interactivePage = () => page(
  node('nav', 'nav-bar'),
  node('category', 'cell', { title: '报事分类' }),
  node('category-panel', 'radio-panel', { title: '选择分类', show: true }),
  node('priority', 'cell', { title: '优先级' }),
  node('priority-panel', 'radio-panel', { title: '选择优先级', show: true }),
);

test('生成节点漏写 actions 时按规划自动绑定，同类字段和面板精确区分，报告保存真实关系', async () => {
  const { service, calls } = fakeService([modelList, completion(interactionPlan), completion(interactivePage())]);
  const result = await service.generate({ prompt: '报事分类和优先级分别打开各自选择面板' });
  assert.equal(calls.length, 3, '自动绑定不需要额外模型调用');
  assert.equal(result.nodes[1].actions.click.targetId, result.nodes[2].id);
  assert.equal(result.nodes[3].actions.click.targetId, result.nodes[4].id);
  assert.notEqual(result.nodes[2].id, result.nodes[4].id);
  assert.equal(result.nodes[2].props.show, false);
  assert.equal(result.report.interactions.length, 2);
  assert.deepEqual(result.report.interactions[0], { sourceId: result.nodes[1].id, source: '报事分类', event: 'click', targetId: result.nodes[2].id, target: '选择分类' });
  assert.match(result.summary, /2 条交互/);
  const planningPrompt = JSON.parse(calls[1].options.body).messages[0].content;
  assert.match(planningPrompt, /triggerEvents/);
  assert.match(planningPrompt, /click-action/);
  assert.match(planningPrompt, /sourceId/);
});

test('规划使用错误事件或重复绑定时只修正一次，仍无效则拒绝且不读取组件文档', async () => {
  for (const interactions of [
    [{ sourceId: 'category', event: 'confirm', targetId: 'category-panel' }],
    [...interactionPlan.interactions, { sourceId: 'category', event: 'click', targetId: 'priority-panel' }],
  ]) {
    const { service, calls, documents } = fakeService([modelList, completion({ ...interactionPlan, interactions }), completion({ ...interactionPlan, interactions })]);
    await assert.rejects(service.generate({ prompt: '分类选择' }), /交互规划修正后仍无效.*未写入画板/);
    assert.equal(calls.length, 3);
    assert.equal(documents.length, 0);
    assert.match(JSON.parse(calls[2].options.body).messages.at(-1).content, /category/);
  }
});

test('行内日期选择器作为错误面板目标时，保留选择器并补上真实外层面板', async () => {
  const planned = { recipeId: 'form', title: '预约报事', elements: [
    { id: 'nav', component: 'nav-bar' }, { id: 'appointment', component: 'cell' }, { id: 'date', component: 'datetime-picker' },
  ], interactions: [{ sourceId: 'appointment', event: 'click', targetId: 'date' }] };
  const corrected = { ...planned, elements: [...planned.elements, { id: 'date-panel', component: 'content-panel' }], interactions: [{ sourceId: 'appointment', event: 'click', targetId: 'date-panel' }] };
  const generated = page(node('nav', 'nav-bar'), node('appointment', 'cell', { title: '预约时间' }), node('date-panel', 'content-panel', {}, { children: [node('date', 'datetime-picker')] }));
  const { service, calls } = fakeService([modelList, completion(planned), completion(corrected), completion(generated)]);
  const result = await service.generate({ prompt: '预约时间点击打开时间选择器' });
  assert.equal(calls.length, 4);
  assert.equal(result.nodes[1].actions.click.targetId, result.nodes[2].id);
  assert.equal(result.nodes[2].children[0].type, 'datetime-picker');
  assert.match(JSON.parse(calls[2].options.body).messages.at(-1).content, /datetime-picker.*不是可独立打开/);
  const deleted = fakeService([modelList, completion(planned), completion({ ...corrected, elements: corrected.elements.filter(item => item.id !== 'date') })]);
  await assert.rejects(deleted.service.generate({ prompt: '预约时间' }), /不能删除画板或已有字段/);
});

test('错误事件可被同一模型修正，修正前所有画板先校验且不生成部分页面', async () => {
  const broken = { ...interactionPlan, interactions: [{ sourceId: 'category', event: 'confirm', targetId: 'category-panel' }, interactionPlan.interactions[1]] };
  const { service, calls } = fakeService([modelList, completion(broken), completion(interactionPlan), completion(interactivePage())]);
  assert.equal((await service.generate({ prompt: '分类选择' })).report.interactions.length, 2);
  assert(calls.slice(1).every(call => JSON.parse(call.options.body).model === 'gemini-3.8-flash'));
  const missing = { ...broken, interactions: [{ sourceId: 'missing', event: 'click', targetId: 'category-panel' }] };
  const multiple = fakeService([modelList, completion({ title: '报事', artboards: [interactionPlan, missing] }), completion({ title: '报事', artboards: [interactionPlan, missing] })]);
  await assert.rejects(multiple.service.generate({ prompt: '两个报事页面' }), /sourceId 和 targetId/);
  assert.equal(multiple.documents.length, 0, '不能先生成第一个画板再检查第二个画板的规划');
});

test('规划修正明确保留合法绑定，不能删掉已支持的交互；非数组关系也能按错误反馈修正', async () => {
  const invalid = { ...interactionPlan, interactions: [{ sourceId: 'category', event: 'confirm', targetId: 'category-panel' }, interactionPlan.interactions[1]] };
  const deleted = fakeService([modelList, completion(invalid), completion({ ...interactionPlan, interactions: [interactionPlan.interactions[0]] })]);
  await assert.rejects(deleted.service.generate({ prompt: '分类与优先级都可以选择' }), /不能移除或更改已有合法交互/);
  const feedback = JSON.parse(deleted.calls[2].options.body).messages.at(-1).content;
  assert(feedback.includes(JSON.stringify([[interactionPlan.interactions[1]]])));
  assert.match(feedback, /datetime-picker.*不能作为 click 入口/);
  const malformed = fakeService([modelList, completion({ ...interactionPlan, interactions: {} }), completion(interactionPlan), completion(interactivePage())]);
  assert.equal((await malformed.service.generate({ prompt: '分类与优先级都可以选择' })).report.interactions.length, 2);
});

test('遗漏规划面板时自动修正一次并补齐绑定，不能删除面板绕过校验', async () => {
  const missing = interactivePage();
  missing.nodes = missing.nodes.filter((item) => item.id !== 'category-panel');
  const { service, calls } = fakeService([modelList, completion(interactionPlan), completion(missing), completion(interactivePage())]);
  const result = await service.generate({ prompt: '分类和优先级选择' });
  assert.equal(calls.length, 4);
  assert.equal(result.nodes[1].actions.click.targetId, result.nodes[2].id);
  const retry = JSON.parse(calls[3].options.body).messages;
  assert.match(retry.at(-1).content, /category-panel/);
  assert.match(retry.at(-1).content, /不能删除/);
  const failed = fakeService([modelList, completion(interactionPlan), completion(missing), completion(missing)]);
  await assert.rejects(failed.service.generate({ prompt: '分类和优先级选择' }), /仍不完整.*未写入画板/);
  assert.equal(failed.calls.length, 4, '修正次数有明确上限');
});

test('输出包含未读文档的组件时明确反馈并只修正一次，不能跳过文档检查写入画板', async () => {
  const planned = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar' }] };
  const invalid = page(node('nav', 'nav-bar'), node('extra', 'tag'));
  const corrected = fakeService([modelList, completion(planned), completion(invalid), completion(page(node('nav', 'nav-bar')))]);
  assert.equal((await corrected.service.generate({ prompt: '设备详情' })).nodes.length, 1);
  assert.match(JSON.parse(corrected.calls[3].options.body).messages.at(-1).content, /未查阅文档的组件：tag/);
  const failed = fakeService([modelList, completion(planned), completion(invalid), completion(invalid)]);
  await assert.rejects(failed.service.generate({ prompt: '设备详情' }), /页面结构修正后仍无效.*未查阅文档/);
  assert.equal(failed.calls.length, 4);
});

test('上传组件公开 border 属性直接通过校验，错误类型仍被拒绝', async () => {
  const planned = { recipeId: 'form', title: '图片上传', elements: [{ id: 'nav', component: 'nav-bar' }, { id: 'upload', component: 'uploader' }] };
  for (const border of [false, true]) {
    const valid = page(node('nav', 'nav-bar'), node('upload', 'uploader', { label: '图片/视频', border }));
    const { service, calls } = fakeService([modelList, completion(planned), completion(valid)]);
    assert.equal((await service.generate({ prompt: '图片上传' })).nodes.at(-1).props.border, border);
    assert.equal(calls.length, 3, '公开属性不应触发自动修正');
  }
  assert.throws(() => validatePage(page(node('upload', 'uploader', { border: 'false' })), catalog), /uploader.border 必须是布尔值/);
});

test('上传组件混入虚构属性时，一次反馈全部错误并用同一模型修正，保留合法 border、字段与交互', async () => {
  const planned = { ...interactionPlan, elements: [...interactionPlan.elements,
    { id: 'description', element: '事项描述', component: 'field' },
    { id: 'upload', element: '图片/视频', component: 'uploader' },
  ] };
  const invalid = interactivePage();
  invalid.nodes.push(node('description', 'field', { label: '事项描述', type: 'textarea', maxlength: 200 }),
    node('upload', 'uploader', { label: '图片/视频', border: false, fabricatedUploadOption: true, multiple: 'true', maxCount: '9', accept: 'image/*,video/*', resultType: 'invalid' }));
  const fixed = structuredClone(invalid);
  const upload = fixed.nodes.at(-1);
  delete upload.props.fabricatedUploadOption; upload.props.multiple = true; upload.props.resultType = 'dataUrl';
  const { service, calls } = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
  const result = await service.generate({ prompt: '新建用户报事：事项描述200字，图片/视频最多9个，分类和优先级点击选择' });
  assert.equal(calls.length, 4);
  assert(calls.slice(1).every(call => JSON.parse(call.options.body).model === 'gemini-3.8-flash'));
  const feedback = JSON.parse(calls[3].options.body).messages.at(-1).content;
  for (const message of ['uploader 的属性 fabricatedUploadOption', 'uploader.multiple 必须是布尔值', 'uploader.resultType 使用了未公开的选项']) assert(feedback.includes(message));
  assert.match(feedback, /"allowed":\[/);
  assert.match(feedback, /其他有效属性、字段文案、组件 id\/type 和已有交互保持不变/);
  assert.equal(result.nodes.at(-2).props.maxlength, 200);
  assert.deepEqual(result.nodes.at(-1).props, upload.props);
  assert.equal(result.report.interactions.length, 2);
  assert(!('fabricatedUploadOption' in result.nodes.at(-1).props));
  assert.equal(result.nodes.at(-1).props.border, false, '新版公开属性必须保留');
  assert.equal(invalid.nodes.at(-1).props.fabricatedUploadOption, true, '不能靠静默删除输入属性绕过模型修正');
});

test('属性修正仍失败时停止，不接受非法属性，也不能删除组件或改写有效字段绕过校验', async () => {
  const planned = { recipeId: 'form', title: '创建报事工单', elements: [
    { id: 'nav', component: 'nav-bar' }, { id: 'upload', component: 'uploader' },
  ] };
  const invalid = page(node('nav', 'nav-bar'), node('upload', 'uploader', { label: '图片/视频', border: false, fabricatedUploadOption: true, maxCount: '9' }));
  const unchanged = fakeService([modelList, completion(planned), completion(invalid), completion(invalid)]);
  await assert.rejects(unchanged.service.generate({ prompt: '图片最多9个' }), /组件属性修正后仍无效，未写入画板.*uploader 的属性 fabricatedUploadOption/);
  assert.equal(unchanged.calls.length, 4);
  for (const [fixed, reason] of [
    [page(node('nav', 'nav-bar')), /缺少规划字段或组件 upload/],
    [page(node('nav', 'nav-bar'), node('upload', 'uploader', { label: '图片/视频', border: false, maxCount: '1' })), /属性修正不能更改原有有效字段/],
  ]) {
    const failed = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
    await assert.rejects(failed.service.generate({ prompt: '图片最多9个' }), error => /页面结构修正后仍无效，未写入画板/.test(error.message) && reason.test(error.message));
    assert.equal(failed.calls.length, 4);
  }
});

test('属性修正不能移除已有入口绑定；HTML、脚本和自定义样式不进入属性自动修正', async () => {
  const planned = { ...interactionPlan, interactions: [], elements: [...interactionPlan.elements, { id: 'upload', component: 'uploader' }] };
  const invalid = interactivePage();
  invalid.nodes[1].actions = { click: { type: 'open-panel', targetId: 'category-panel' } };
  invalid.nodes[3].actions = { click: { type: 'open-panel', targetId: 'priority-panel' } };
  invalid.nodes.push(node('upload', 'uploader', { border: false, fabricatedUploadOption: true }));
  const fixed = structuredClone(invalid); delete fixed.nodes.at(-1).props.fabricatedUploadOption;
  fixed.nodes[1].actions.click.targetId = 'priority-panel';
  fixed.nodes[3].actions.click.targetId = 'category-panel';
  const removed = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
  await assert.rejects(removed.service.generate({ prompt: '保留分类面板入口' }), /属性修正不能移除或更改原有交互/);
  for (const props of [{ style: 'color:red' }, { class: 'custom' }, { onClick: 'custom' }, { innerHTML: 'custom' }, { label: '<img src=x onerror=alert(1)>' }]) {
    const blocked = fakeService([modelList, completion(planned), completion(page(node('nav', 'nav-bar'), node('upload', 'uploader', { border: false, ...props })))]);
    await assert.rejects(blocked.service.generate({ prompt: '上传图片' }), /公开 API|HTML|脚本/);
    assert.equal(blocked.calls.length, 3, '安全和自定义样式限制不走自动放宽');
  }
});

test('一次反馈漏掉的所有规划字段和虚构业务动作，补齐描述上传后才返回页面', async () => {
  const planned = { ...interactionPlan, elements: [...interactionPlan.elements,
    { id: 'description', element: '事项描述200字', component: 'field' },
    { id: 'upload', element: '图片/视频最多9个', component: 'uploader' },
    { id: 'submit', element: '底部提交', component: 'bottom-action-bar' },
  ] };
  const invalid = interactivePage();
  invalid.nodes[0].actions = { 'click-left': { type: 'navigate-back' } };
  invalid.nodes.push(node('submit', 'bottom-action-bar', { confirmText: '提交' }, { actions: { confirm: { type: 'submit' } } }));
  const fixed = structuredClone(invalid);
  delete fixed.nodes[0].actions; delete fixed.nodes.at(-1).actions;
  fixed.nodes.push(node('description', 'field', { label: '事项描述', type: 'textarea', maxlength: 200 }), node('upload', 'uploader', { label: '图片/视频', maxCount: '9' }));
  const repaired = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
  const result = await repaired.service.generate({ prompt: '新建用户报事：描述200字，图片视频9个，底部提交校验' });
  const feedback = JSON.parse(repaired.calls[3].options.body).messages.at(-1).content;
  for (const expected of ['description(field)', 'upload(uploader)', 'navigate-back', '"type":"submit"', 'actions 仅支持 open-panel']) assert(feedback.includes(expected));
  assert.equal(result.nodes.find(node => node.type === 'uploader').props.maxCount, '9');
  assert.equal(result.nodes.find(node => node.type === 'field').props.maxlength, 200);
  const stillMissing = fakeService([modelList, completion(planned), completion(page(node('nav', 'nav-bar'))), completion(page(node('nav', 'nav-bar')))]);
  await assert.rejects(stillMissing.service.generate({ prompt: '必须包含描述和上传' }), /未写入画板/);
  assert.equal(stillMissing.calls.length, 4);
});

test('上传属性修正时也可移除虚构的返回和提交动作，已支持的真实面板绑定仍保留', async () => {
  const planned = { ...interactionPlan, elements: [...interactionPlan.elements, { id: 'upload', component: 'uploader' }] };
  const invalid = interactivePage();
  invalid.nodes[0].actions = { 'click-left': { type: 'navigate-back' } };
  invalid.nodes.push(node('upload', 'uploader', { label: '图片/视频', maxCount: '9', border: false, fabricatedUploadOption: true }));
  const fixed = structuredClone(invalid);
  delete fixed.nodes[0].actions; delete fixed.nodes.at(-1).props.fabricatedUploadOption;
  const repaired = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
  const result = await repaired.service.generate({ prompt: '上传图片与分类选择' });
  assert.equal(result.report.interactions.length, 2);
  assert.equal(result.nodes.at(-1).props.maxCount, '9');
});

test('图片美化修正允许合并布局容器、重建 gap 留白，仍保留字段值、图片输入和面板关系', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jg1kAAAAASUVORK5CYII=';
  const image = { id: 'image', name: '页面.png', kind: 'image', mimeType: 'image/png', size: Buffer.from(png.split(',')[1], 'base64').length, content: png };
  const planned = { ...interactionPlan, elements: [...interactionPlan.elements,
    { id: 'description', component: 'field' }, { id: 'upload', component: 'uploader' },
  ] };
  const invalid = interactivePage();
  invalid.nodes.push(node('wrapper', 'container-group', { name: '表单卡片', gap: 8 }, { children: [
    node('description', 'field', { label: '事项描述', type: 'textarea', maxlength: 200 }),
    node('upload', 'uploader', { label: '图片/视频', maxCount: '9', border: false, fabricatedUploadOption: true }),
  ] }), node('gap', 'container-group', { name: '留白', paddingTop: 16 }));
  const fixed = interactivePage();
  fixed.nodes.push(node('description', 'field', { label: '事项描述', type: 'textarea', maxlength: 200 }),
    node('upload', 'uploader', { label: '图片/视频', maxCount: '9', border: false }),
    node('footer-spacer', 'container-group', { name: '页面末尾留白', paddingTop: 24, gap: 0 }, { layoutRole: 'spacer' }));
  const { service, calls } = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
  const result = await service.generate({ prompt: '', inputMode: 'image', attachments: [image] });
  assert.equal(calls.length, 4, '只用一次自动修正');
  assert.equal(result.report.generation.imageAction, 'beautify');
  assert.equal(result.nodes.find(item => item.type === 'field').props.maxlength, 200);
  assert.equal(result.nodes.find(item => item.type === 'uploader').props.maxCount, '9');
  assert.equal(result.report.interactions.length, 2);
  for (const call of calls.slice(1)) assert.equal(JSON.parse(call.options.body).messages[1].content[1].image_url.url, png);
});

test('允许删除纯布局不能导致容器内的业务字段或文本内容丢失', async () => {
  const planned = { recipeId: 'form', title: '创建报事工单', elements: [
    { id: 'nav', component: 'nav-bar' }, { id: 'upload', component: 'uploader' }, { id: 'description', component: 'field' },
  ] };
  const base = () => page(node('nav', 'nav-bar'), node('description', 'field', { label: '事项描述' }), node('upload', 'uploader', { maxCount: '9', border: false, fabricatedUploadOption: true }));
  for (const [layout, reason] of [
    [node('section-title', 'container-group', { name: '标题容器' }, { content: '联系人信息' }), /section-title\(container-group\)/],
    [node('field-wrapper', 'container-group', { name: '联系人容器' }, { children: [node('reporter', 'field', { label: '报事人' })] }), /reporter\(field\)/],
  ]) {
    const invalid = base(); invalid.nodes.push(layout);
    const fixed = base(); delete fixed.nodes[2].props.fabricatedUploadOption;
    const { service, calls } = fakeService([modelList, completion(planned), completion(invalid), completion(fixed)]);
    await assert.rejects(service.generate({ prompt: '保留联系人信息和字段' }), error => /未写入画板.*属性修正不能删除/.test(error.message) && reason.test(error.message));
    assert.equal(calls.length, 4);
  }
});

test('规划未列明绑定但生成了孤立面板时，要求模型补上真实入口；不能把待接入说明当作绑定', async () => {
  const planned = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar' }, { component: 'button' }, { component: 'content-panel' }] };
  const unbound = page(node('nav', 'nav-bar'), node('open', 'button', { text: '查看说明' }), node('panel', 'content-panel', { title: '设备说明' }));
  unbound.warnings = ['说明按钮交互待接入'];
  const bound = structuredClone(unbound);
  bound.nodes[1].actions = { click: { type: 'open-panel', targetId: 'panel' } };
  const { service, calls } = fakeService([modelList, completion(planned), completion(unbound), completion(bound)]);
  const result = await service.generate({ prompt: '点击按钮显示设备说明' });
  assert.equal(result.nodes[1].actions.click.targetId, result.nodes[2].id);
  assert.equal(calls.length, 4);
  const deleted = fakeService([modelList, completion(planned), completion(unbound), completion(page(node('nav', 'nav-bar'), node('open', 'button')))]);
  await assert.rejects(deleted.service.generate({ prompt: '点击按钮显示设备说明' }), /仍不完整.*未写入画板/);
});

test('真实两阶段工作流按选择的模型请求，并加载选中组件文档，密钥只在服务端请求头', async () => {
  const { service, calls, documents } = fakeService([modelList, completion({ recipeId: 'detail', title: '设备详情', elements: [{ element: '导航', component: 'nav-bar', variant: '基础用法' }], warnings: [] }), completion(page(node('nav', 'nav-bar', { title: '设备详情' })))]);
  const result = await service.generate({ prompt: '设备详情页', model: 'gemini-3.8-flash' });
  assert.equal(result.report.generation.actualModel, 'gemini-3.8-flash');
  assert.deepEqual(documents, [['nav-bar']]);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.options.headers.Authorization === 'Bearer private-test-key'));
  assert.ok(calls.slice(1).every((call) => JSON.parse(call.options.body).model === 'gemini-3.8-flash'));
  assert.ok(calls.slice(1).every((call) => !Object.hasOwn(JSON.parse(call.options.body), 'thinking')));
  assert.ok(calls.slice(1).every((call) => JSON.parse(call.options.body).reasoning_effort === 'low'));
  assert.ok(calls.slice(1).every((call) => JSON.parse(call.options.body).response_format.type === 'json_object'));
  assert.ok(!JSON.stringify(result).includes('private-test-key'));
  assert.ok(JSON.parse(calls[2].options.body).messages[0].content.includes('Actual selected component README'));
  await service.models();
  assert.equal(calls.length, 3, 'Model list should be cached');
});

test('上游权限/限流错误如实显示并脱敏，不静默切换模型或离线结果', async () => {
  const { service, calls } = fakeService([modelList, { status: 403, body: { error: 'bad private-test-key' } }]);
  await assert.rejects(service.generate({ prompt: '设备详情', model: 'gemini-3.8-flash' }), (error) => error.status === 403 && error.message.includes('没有此模型') && !error.message.includes('private-test-key'));
  assert.equal(calls.length, 2);
  const timeout = fakeService([modelList, { status: 504, body: { message: '上游模型接口请求超时（120s）' } }]);
  await assert.rejects(timeout.service.generate({ prompt: '设备详情' }), error => error.status === 504 && /模型网关等待上游响应超时/.test(error.message) && /120s/.test(error.message));
  assert.equal(timeout.calls.length, 2, '网关超时不能被当作 JSON 格式错误反复调用');
});

test('仅根据描述生成标题、类型和状态，导航与页面标题一致，忽略旧手填配置', async () => {
  const planned = { recipeId: 'detail', state: 'empty', title: '设备档案', elements: [{ element: '导航', component: 'nav-bar', variant: '基础用法' }] };
  const { service, calls } = fakeService([modelList, completion(planned), completion({ title: '错误的页面标题', nodes: [node('nav', 'nav-bar', { title: '旧导航标题' })] })]);
  const result = await service.generate({ prompt: '做一个设备档案页，展示暂无数据', title: '旧手填标题', recipeId: 'form', state: 'disabled' });
  assert.equal(result.title, '设备档案');
  assert.equal(result.nodes[0].props.title, result.title);
  assert.equal(result.report.recipeId, 'detail');
  assert.equal(result.report.state, 'empty');
  const sent = JSON.parse(JSON.parse(calls[1].options.body).messages[1].content);
  assert.deepEqual(sent, { prompt: '做一个设备档案页，展示暂无数据' });
});

test('图片与代码附件进入两阶段上下文，仅附件也可生成；结果仅保留附件元信息', async () => {
  const content = '<template><h1>参考设备档案</h1></template>';
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jg1kAAAAASUVORK5CYII=';
  const attachments = [
    { id: 'image', name: 'reference.png', kind: 'image', mimeType: 'image/png', size: Buffer.from(png.split(',')[1], 'base64').length, content: png },
    { id: 'code', name: 'page.vue', kind: 'code', mimeType: 'text/plain', size: Buffer.byteLength(content), content },
  ];
  const { service, calls } = fakeService([modelList, completion({ recipeId: 'detail', title: '设备档案', elements: [{ element: '导航', component: 'nav-bar', variant: '基础用法' }] }), completion(page(node('nav', 'nav-bar')))]);
  const result = await service.generate({ prompt: '', attachments });
  for (const call of calls.slice(1)) {
    const user = JSON.parse(call.options.body).messages[1].content;
    assert.equal(user[1].image_url.url, png);
    assert.ok(user[0].text.includes('codeAttachments'));
    assert.ok(user[0].text.includes('参考设备档案'));
  }
  assert.equal(result.report.attachments.length, 2);
  assert.ok(!JSON.stringify(result).includes(png));
  assert.ok(!JSON.stringify(result).includes(content));
});

test('图片默认按美化进入规划与生成上下文；兼容旧请求且纯图片可生成组件', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jg1kAAAAASUVORK5CYII=';
  const image = { id: 'image', name: '页面.png', kind: 'image', mimeType: 'image/png', size: Buffer.from(png.split(',')[1], 'base64').length, content: png };
  for (const imageAction of [undefined, 'beautify', 'recreate']) {
    const expectedAction = imageAction ?? 'beautify';
    const planned = { recipeId: 'detail', title: '设备档案', elements: [{ element: '导航', component: 'nav-bar', variant: '基础用法' }] };
    const { service, calls } = fakeService([modelList, completion(planned), completion(page(node('nav', 'nav-bar')))]);
    const result = await service.generate({ prompt: '', inputMode: 'image', imageAction, attachments: [image] });
    for (const call of calls.slice(1)) {
      const messages = JSON.parse(call.options.body).messages;
      assert.match(messages[0].content, expectedAction === 'beautify' ? /图片智能美化.*保留主要内容/ : /图片还原布局.*可见文案/);
      assert.equal(messages[1].content[1].image_url.url, png);
      assert.match(messages[1].content[0].text, new RegExp(`"imageAction":"${expectedAction}"`));
    }
    assert.equal(result.report.generation.imageAction, expectedAction);
    assert.equal(result.report.generation.inputMode, 'image');
    assert.equal(result.nodes[0].type, 'nav-bar');
    assert.ok(!JSON.stringify(result).includes(png), '参考图不能充当生成页面');
  }
});

test('图片模式在调用模型前拒绝无图、混入文档和无效处理方式', async () => {
  const { service, calls } = fakeService([]);
  for (const request of [
    { prompt: '只有描述', inputMode: 'image' },
    { prompt: '描述', inputMode: 'unknown' },
    { prompt: '描述', inputMode: 'image', imageAction: 'unknown' },
    { prompt: '描述', inputMode: 'requirements', imageAction: 'beautify' },
  ]) await assert.rejects(service.generate(request), error => error.status === 400);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jg1kAAAAASUVORK5CYII=';
  const image = { id: 'img', name: '页面.png', kind: 'image', mimeType: 'image/png', size: Buffer.from(png.split(',')[1], 'base64').length, content: png };
  const document = { id: 'prd', name: '需求.md', kind: 'code', mimeType: 'text/plain', size: 3, content: 'PRD' };
  await assert.rejects(service.generate({ prompt: '', inputMode: 'image', attachments: [image, document] }), /图片模式仅支持图片/);
  assert.equal(calls.length, 0);
});

test('不支持图片的模型明确拒绝，文件校验失败不向网关发送内容', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jg1kAAAAASUVORK5CYII=';
  const attachment = { id: 'image', name: 'reference.png', kind: 'image', mimeType: 'image/png', size: Buffer.from(png.split(',')[1], 'base64').length, content: png };
  const { service, calls } = fakeService([{ body: { data: [{ id: 'glm-5-turbo' }] } }]);
  await assert.rejects(service.generate({ prompt: '参考图片', model: 'glm-5-turbo', attachments: [attachment] }), /暂未接入图片/);
  assert.equal(calls.length, 1);
  await assert.rejects(service.generate({ prompt: '参考图片', attachments: [{ ...attachment, size: -1 }] }), /大小校验/);
  assert.equal(calls.length, 1);
});

test('拒绝不存在的模型、空需求及输出被截断，避免将不完整结果送入画布', async () => {
  const { service, calls } = fakeService([modelList]);
  await assert.rejects(service.generate({ prompt: '' }), /页面需求/);
  await assert.rejects(service.generate({ prompt: '设备详情', model: 'unknown' }), /刷新模型/);
  assert.equal(calls.length, 1);
  const truncated = { body: { choices: [{ finish_reason: 'length', message: { content: '{' } }] } };
  const short = fakeService([modelList, truncated, truncated]);
  await assert.rejects(short.service.generate({ prompt: '设备详情' }), /长度限制/);
  assert.equal(short.calls.length, 3, '截断最多重试一次');
});

test('DeepSeek 使用非思考 JSON 输出；推理耗尽额度时只完整重试一次，不回传推理内容', async () => {
  const planned = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar' }] };
  const truncated = { body: { choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'test-only hidden reasoning' } }] } };
  const { service, calls } = fakeService([
    { body: { data: [{ id: 'deepseek-v4-flash' }] } }, truncated, completion(planned), completion(page(node('nav', 'nav-bar'))),
  ]);
  const result = await service.generate({ prompt: '设备详情', model: 'deepseek-v4-flash' });
  const requests = calls.slice(1).map(call => JSON.parse(call.options.body));
  assert.deepEqual(requests.map(request => request.max_tokens), [6000, 12000, 10000]);
  assert(requests.every(request => request.model === 'deepseek-v4-flash' && request.thinking.type === 'disabled' && request.reasoning_effort === 'none' && request.response_format.type === 'json_object'));
  assert.deepEqual(requests[0].messages, requests[1].messages, '重试从原始输入完整生成，不能拼接被截断输出');
  assert.equal(result.nodes[0].type, 'nav-bar');
  assert(!JSON.stringify(result).includes('hidden reasoning'));
});

test('页面 JSON 被截断后扩大该阶段额度重试；完整结果仍必须通过组件校验', async () => {
  const planned = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar' }] };
  const truncated = { body: { choices: [{ finish_reason: 'length', message: { content: '{"nodes":[' } }] } };
  const { service, calls } = fakeService([modelList, completion(planned), truncated, completion(page(node('nav', 'nav-bar')))]);
  assert.equal((await service.generate({ prompt: '设备详情' })).nodes.length, 1);
  assert.deepEqual(calls.slice(1).map(call => JSON.parse(call.options.body).max_tokens), [6000, 10000, 20000]);
  const invalid = fakeService([modelList, completion(planned), truncated, completion(page(node('unsafe', 'custom-html')))]);
  await assert.rejects(invalid.service.generate({ prompt: '设备详情' }), /不支持的组件/);
});

test('网关标记 stop 但 JSON 格式损坏时，规划与生成阶段均完整重试一次，不拼接或宽松解析', async () => {
  const planned = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar' }] };
  const malformed = { body: { choices: [{ finish_reason: 'stop', message: { content: '{"nodes":[ // invalid JSON' } }] } };
  for (const [responses, retryIndex] of [
    [[modelList, malformed, completion(planned), completion(page(node('nav', 'nav-bar')))], 2],
    [[modelList, completion(planned), malformed, completion(page(node('nav', 'nav-bar')))], 3],
  ]) {
    const { service, calls } = fakeService(responses);
    assert.equal((await service.generate({ prompt: '设备详情' })).nodes.length, 1);
    assert.equal(calls.length, 4);
    const retry = JSON.parse(calls[retryIndex].options.body);
    assert.match(retry.messages.at(-1).content, /上次输出未通过 JSON 解析.*完整、合法/);
    assert(!JSON.stringify(retry.messages).includes('// invalid JSON'), '不能把损坏的片段拼回上下文');
  }
  for (const first of [malformed, { body: { choices: [{ finish_reason: 'length', message: { content: '{' } }] } }]) {
    const failed = fakeService([modelList, first, malformed]);
    await assert.rejects(failed.service.generate({ prompt: '设备详情' }), /完整 JSON/);
    assert.equal(failed.calls.length, 3, '格式与超长重试共用该阶段上限');
    assert.equal(failed.documents.length, 0);
  }
});

test('JSON 格式修正后仍拒绝危险节点；内容拒绝与权限错误不作格式重试', async () => {
  const planned = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar' }] };
  const malformed = { body: { choices: [{ finish_reason: 'stop', message: { content: '{' } }] } };
  const invalid = fakeService([modelList, completion(planned), malformed, completion(page(node('nav', 'nav-bar', { title: '<script>bad</script>' })))]);
  await assert.rejects(invalid.service.generate({ prompt: '设备详情' }), /HTML|脚本/);
  const refused = fakeService([modelList, { body: { choices: [{ finish_reason: 'content_filter', message: { content: '' } }] } }]);
  await assert.rejects(refused.service.generate({ prompt: '设备详情' }), /模型拒绝/);
  assert.equal(refused.calls.length, 2);
});

test('已收到响应头但正文超时也返回模型超时，不能变成通用服务错误', async () => {
  const service = createAiService({ baseUrl: 'https://gateway.example/v1', apiKey: 'test', timeout: 15,
    fetchImpl: async (_url, { signal }) => new Response(new ReadableStream({ start(controller) {
      signal.addEventListener('abort', () => controller.error(new DOMException('Body aborted', 'AbortError')), { once: true });
    } })),
  });
  await assert.rejects(service.models(), error => error.status === 504 && /模型响应超时/.test(error.message));
});

test('总生成预算在模型请求超时之前停止全部阶段，并与用户取消明确区分', async () => {
  let attempts = 0;
  const ai = createAiService({ baseUrl: 'https://gateway.example/v1', apiKey: 'test', catalog,
    timeout: 1000, generationTimeout: 15, loadSkill: async () => '', loadComponentDocs: async () => '',
    fetchImpl: async (url, { signal }) => {
      if (url.endsWith('/models')) return Response.json(modelList.body);
      if (++attempts === 1) return Response.json({ choices: [{ finish_reason: 'length', message: { content: '' } }] });
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    },
  });
  await assert.rejects(ai.generate({ prompt: '设备详情' }), error => error.status === 504 && /生成耗时过长/.test(error.message));
  assert.equal(attempts, 2, '输出截断后的重试不能越过总生成预算');
});

test('取消生成会向上游传递中止信号，失败后不产生页面结果', async () => {
  const controller = new AbortController();
  const { service, calls } = fakeService([modelList]);
  await service.models();
  // A separate service simulates fetch cancellation after model discovery.
  const cancellable = createAiService({ baseUrl: 'https://gateway.example/v1', apiKey: 'test', catalog, loadSkill: async () => '', loadComponentDocs: async () => '', fetchImpl: async (url, options) => {
    if (url.endsWith('/models')) return new Response(JSON.stringify(modelList.body));
    assert.ok(options.signal);
    controller.abort();
    throw new DOMException('Cancelled', 'AbortError');
  } });
  await assert.rejects(cancellable.generate({ prompt: '设备详情' }, controller.signal), /已取消/);
  assert.equal(calls.length, 1);
});

test('Markdown 多页面需求逐画板生成并验证交互，结果保留全部页面且不回传文档内容', async () => {
  const content = '# 设备管理\n## 列表页\n点击分类选择\n## 详情页\n设备详情字段';
  const attachment = { id: 'md', name: '需求.md', kind: 'code', mimeType: 'text/plain', size: Buffer.byteLength(content), content };
  const detailPlan = { recipeId: 'detail', title: '设备详情', elements: [{ id: 'nav', component: 'nav-bar', element: '导航' }] };
  const { service, calls } = fakeService([modelList, completion({ title: '设备管理', artboards: [interactionPlan, detailPlan] }), completion(interactivePage()), completion(page(node('nav', 'nav-bar')))]);
  const result = await service.generate({ prompt: '按照文档生成所有页面', attachments: [attachment] });
  assert.equal(result.title, '设备管理'); assert.equal(result.artboards.length, 2);
  assert.equal(result.artboards[1].title, '设备详情');
  assert.equal(result.artboards[0].report.interactions.length, 2);
  assert.equal(result.artboards[0].nodes[1].actions.click.targetId, result.artboards[0].nodes[2].id);
  assert.notEqual(result.artboards[0].nodes[0].id, result.artboards[1].nodes[0].id);
  assert.equal(calls.length, 4);
  for (const call of calls.slice(1)) assert.ok(JSON.parse(call.options.body).messages[1].content.includes('详情页'));
  assert.match(JSON.parse(calls[1].options.body).messages[0].content, /artboards/);
  assert.ok(!JSON.stringify(result).includes(content));
  assert.deepEqual(result.artboards[1].report.attachments, [{ name: attachment.name, kind: 'code', size: attachment.size }]);
});

test('多画板规划为空或超限时拒绝，任一页面校验失败不返回部分设计', async () => {
  for (const artboards of [[], Array(13).fill({})]) {
    const { service, calls } = fakeService([modelList, completion({ title: '设计', artboards })]);
    await assert.rejects(service.generate({ prompt: '多页面' }), /多画板规划/); assert.equal(calls.length, 2);
  }
  const plan = { recipeId: 'detail', title: '设备详情', elements: [{ component: 'nav-bar', element: '导航' }] };
  const { service } = fakeService([modelList, completion({ title: '设计', artboards: [plan, plan] }), completion(page(node('nav', 'nav-bar'))), completion(page(node('bad', 'invented-component')))]);
  await assert.rejects(service.generate({ prompt: '列表和详情' }), /不支持的组件/);
});
