import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createRenderer, createSSRApp, h, nextTick, reactive } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { compileScript, parse } from '@vue/compiler-sfc';

const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'compose-text-button-'));
const server = await createServer({ configFile: false, plugins: [vue()], cacheDir, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let TextButton;
try { TextButton = (await server.ssrLoadModule('/src/components/TextButton.vue')).default; }
finally { await server.close(); await fs.rm(cacheDir, { recursive: true, force: true }); }
const rawComponent = await fs.readFile(new URL('../src/components/TextButton.vue', import.meta.url), 'utf8');
const compiled = compileScript(parse(rawComponent).descriptor, { id: 'text-button-unit', inlineTemplate: true }).content;
const vueUrl = pathToFileURL(createRequire(import.meta.url).resolve('vue')).href;
const clientJs = ts.transpileModule(compiled, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.ES2022 } }).outputText.replace(/from (['"])vue\1/g, `from ${JSON.stringify(vueUrl)}`);
const ClientButton = (await import(`data:text/javascript;base64,${Buffer.from(clientJs).toString('base64')}`)).default;
const htmlButton = (props, children) => renderToString(createSSRApp({ render: () => h(TextButton, props, { default: () => children }) }));

test('文本按钮使用原生按钮和链接语义，默认不提交表单，保留标签、图标和属性', async () => {
  const action = await htmlButton({ id: 'forgot', 'aria-label': '找回密码' }, ['忘记密码？']);
  assert.match(action, /^<button\b/); assert.match(action, /type="button"/); assert.match(action, /id="forgot"/); assert.match(action, /aria-label="找回密码"/);
  const link = await htmlButton({ href: '/?admin=1&lang=zh', tone: 'muted', target: '_blank', rel: 'noopener' }, [h('svg', { 'aria-hidden': 'true' }), '管理后台']);
  assert.match(link, /^<a\b/); assert.match(link, /href="\/\?admin=1&amp;lang=zh"/); assert.match(link, /text-action--muted/); assert.match(link, /<svg/);
  assert(!link.includes('type="button"')); assert.match(link, /target="_blank"/);
});
test('禁用和加载中的文本入口不能跳转，移出 Tab 顺序且保留可访问名称', async () => {
  for (const state of [{ disabled: true }, { loading: true }]) {
    const link = await htmlButton({ href: '/admin', ...state }, ['管理后台']);
    assert(!link.includes('href=')); assert.match(link, /aria-disabled="true"/); assert.match(link, /tabindex="-1"/); assert.match(link, /role="link"/); assert.match(link, /管理后台/);
    const action = await htmlButton(state, ['重发验证邮件']);
    assert.match(action, /\sdisabled/);
    if (state.loading) { assert.match(action, /aria-busy="true"/); assert.match(action, /text-action-spinner[^>]*aria-hidden="true"/); }
  }
});

function mountButton(props, onClick) {
  const node = (tag, text = '') => ({ tag, text, props: {}, children: [], parent: null });
  const renderer = createRenderer({
    createElement: tag => node(tag), createText: text => node('#text', text), createComment: text => node('#comment', text),
    setText: (el, text) => { el.text = text; }, setElementText: (el, text) => { el.text = text; el.children = []; },
    patchProp: (el, key, _, value) => { el.props[key] = value; },
    insert(el, parent, anchor) { el.parent = parent; const i = anchor ? parent.children.indexOf(anchor) : -1; if (i < 0) parent.children.push(el); else parent.children.splice(i, 0, el); },
    remove(el) { const i = el.parent?.children.indexOf(el); if (i >= 0) el.parent.children.splice(i, 1); },
    parentNode: el => el.parent, nextSibling(el) { return el.parent?.children[el.parent.children.indexOf(el) + 1] || null; },
  });
  const root = node('root');
  const app = renderer.createApp({ render: () => h(ClientButton, { ...props, onClick }, { default: () => ['文字入口'] }) });
  app.mount(root);
  return { element: () => root.children[0], dispose: () => app.unmount() };
}
test('点击只触发一次，禁用和加载会拦截事件，恢复后可再次操作', async () => {
  let clicks = 0, prevented = 0, stopped = 0;
  const state = reactive({ href: '/admin', disabled: false, loading: false });
  const mounted = mountButton(state, () => { clicks++; });
  const event = { preventDefault: () => prevented++, stopPropagation: () => stopped++ };
  try {
    mounted.element().props.onClick(event); assert.equal(clicks, 1); assert.equal(prevented, 0);
    state.disabled = true; await nextTick(); mounted.element().props.onClick(event);
    assert.equal(clicks, 1); assert.equal(prevented, 1); assert.equal(stopped, 1); assert.equal(mounted.element().props.href, undefined);
    state.disabled = false; state.loading = true; await nextTick(); mounted.element().props.onClick(event); assert.equal(clicks, 1);
    state.loading = false; await nextTick(); mounted.element().props.onClick(event); assert.equal(clicks, 2); assert.equal(mounted.element().props.href, '/admin');
  } finally { mounted.dispose(); }
});
test('登录页入口位于右上工具区，文本按钮尺寸、悬停和焦点由公共组件维护', async () => {
  const source = await fs.readFile(new URL('../src/components/TextButton.vue', import.meta.url), 'utf8');
  const style = parse(source).descriptor.styles[0].content;
  assert.match(style, /width:\s*max-content/); assert.match(style, /padding:\s*3px 0/);
  assert.match(style, /:hover\s*\{[^}]*color:/); assert(!/text-decoration:\s*underline/.test(style)); assert.match(style, /:focus-visible\s*\{[^}]*outline:/);
  assert.match(style, /prefers-reduced-motion/);
  const auth = await fs.readFile(new URL('../src/components/AuthScreen.vue', import.meta.url), 'utf8');
  assert.match(auth, /class="auth-form-toolbar"><TextButton[^>]*href=/);
  assert(!auth.includes('admin-entry'));
  for (const file of ['AuthScreen.vue', 'ActivationAdmin.vue', 'AdminOperations.vue', 'DeliveryDialog.vue']) {
    const content = await fs.readFile(new URL(`../src/components/${file}`, import.meta.url), 'utf8');
    assert(content.includes('<TextButton'), file); assert(!content.includes('class="text-button"'), file);
  }
});
