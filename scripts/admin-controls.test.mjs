import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import ts from 'typescript';

const raw = await fs.readFile(new URL('../src/components/AdminOperations.vue', import.meta.url), 'utf8');
const { descriptor } = parse(raw);
const dataModule = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const apiUrl = dataModule(`
  export const requests = [];
  export async function adminApi(query) { requests.push(query); return { total: 0, items: [] }; }
  export const accountError = error => error.message;
  export class AdminRequestError extends Error {}
`);
const { requests } = await import(apiUrl);
const vueUrl = pathToFileURL(createRequire(import.meta.url).resolve('vue')).href;
const compiled = compileScript(descriptor, { id: 'admin-controls-unit' }).content;
const script = ts.transpileModule(compiled, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
  .replace(/from (['"])vue\1/g, `from ${JSON.stringify(vueUrl)}`)
  .replace(/import \{([^}]+)\} from ['"]lucide-vue-next['"];?/g, (_, names) => `const {${names}} = new Proxy({}, { get: () => ({}) });`)
  .replace(/import (\w+) from ['"].+\.vue['"];?/g, 'const $1 = {};')
  .replace(/from ['"]\.\.\/utils\/accountClient['"]/g, `from ${JSON.stringify(apiUrl)}`)
  .replace(/import \{[^}]+\} from ['"]\.\.\/utils\/adminOperations['"];?/g, 'const adminCsv = () => "";')
  .replace(/import \{[^}]+\} from ['"]\.\.\/utils\/i18n['"];?/g, 'const useI18n = () => ({ t: text => text }); const formatDate = value => value;');
const Component = (await import(dataModule(script))).default;

async function setupSection(section) {
  let state;
  await renderToString(createSSRApp({
    ...Component,
    setup(props, context) { state = Component.setup(props, context); return state; },
    render: () => null,
  }, { section }));
  return state;
}

test('后台所有选择框复用统一组件，加载时禁用，左侧仅删除辅助说明', async () => {
  const result = compileTemplate({ source: descriptor.template.content, filename: 'AdminOperations.vue', id: 'admin-controls-unit' });
  assert.deepEqual(result.errors, []);
  assert(!raw.includes('<select'));
  assert.match(raw, /<EditorSelect[^>]+:options="periodOptions"[^>]+:disabled="loading"[^>]+@update:model-value="changePeriod"/);
  assert.match(raw, /<EditorSelect[^>]+:options="statusOptions"[^>]+:disabled="loading"[^>]+@update:model-value="changeStatus"/);
  const admin = await fs.readFile(new URL('../src/components/ActivationAdmin.vue', import.meta.url), 'utf8');
  assert(!admin.includes('<select'));
  assert(!admin.includes('admin-navigation-note'));
  assert(!admin.includes('仅管理员可访问'));
  assert(admin.includes('class="admin-navigation"'));
  assert(admin.includes('{{ t(tab.label) }}'));
  assert.match(admin, /<EditorSelect[^>]+:disabled="busy"/);
});

test('统计周期保持数字值，切换后回到第一页并刷新查询', async () => {
  const state = await setupSection('overview');
  assert.deepEqual(state.periodOptions.value, [7, 30, 90].map(value => ({ value, label: `近 ${value} 天` })));
  state.page.value = 4;
  state.changePeriod(7);
  assert.equal(state.days.value, 7);
  assert.equal(state.page.value, 1);
  const query = new URLSearchParams(requests.at(-1).split('?')[1]);
  assert.equal(query.get('days'), '7');
  assert.equal(query.get('page'), '1');
});

test('各页面提供正确状态选项，切换时同步筛选、搜索与分页', async () => {
  for (const [section, values] of Object.entries({ users: ['all', 'verified', 'pending'], pages: ['all', 'active', 'deleted'], jobs: ['all', 'queued', 'running', 'completed', 'failed', 'cancelled'] })) {
    const state = await setupSection(section);
    assert.deepEqual(state.statusOptions.value.map(option => option.value), values);
    assert(state.statusOptions.value.every(option => typeof option.label === 'string'));
    state.search.value = '  example  '; state.page.value = 3;
    state.changeStatus(values.at(-1));
    assert.equal(state.status.value, values.at(-1));
    assert.equal(state.page.value, 1);
    const query = new URLSearchParams(requests.at(-1).split('?')[1]);
    assert.equal(query.get('section'), section);
    assert.equal(query.get('status'), values.at(-1));
    assert.equal(query.get('search'), 'example');
    assert.equal(query.get('page'), '1');
  }
});
