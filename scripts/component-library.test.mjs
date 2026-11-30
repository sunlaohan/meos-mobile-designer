import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { componentLibraryName, componentLibraryRoot, createAiDocumentation } from '../server/component-library.mjs';
import { createAiService } from '../server/ai-core.mjs';

const catalog = JSON.parse(await fs.readFile(new URL('../server/component-catalog.json', import.meta.url), 'utf8'));

test('组件包、Skill 和目录版本一致，所有生成文档均可从实际安装路径读取', async () => {
  const root = componentLibraryRoot();
  const library = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(library.name, componentLibraryName);
  assert.equal(catalog.skill.name, 'use-meri-mobile');
  assert.equal(catalog.skill.version, library.version);
  const documentation = createAiDocumentation(catalog);
  const skill = await documentation.loadSkill();
  assert.match(skill, /name:\s*use-meri-mobile/);
  for (const file of catalog.skill.sourceFiles) assert(skill.includes(`FILE ${file}\n`), file);
  for (const component of catalog.components) {
    const docs = await documentation.loadComponentDocs([component.type]);
    assert(docs.includes(`FILE ${component.type}/README.zh-CN.md\n`), component.type);
    assert(docs.length > 100, component.type);
  }
});

test('组件文档缺失时给出可操作的安全提示，而不是通用服务器错误', async () => {
  const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'compose-library-missing-'));
  try {
    const documentation = createAiDocumentation(catalog, empty);
    for (const operation of [() => documentation.loadSkill(), () => documentation.loadComponentDocs(['nav-bar'])]) {
      await assert.rejects(operation(), error => error.status === 503 && /pnpm generate:metadata/.test(error.message) && !error.message.includes(empty));
    }
    await assert.rejects(documentation.loadComponentDocs(['not-a-component']), { status: 503 });
  } finally { await fs.rm(empty, { recursive: true, force: true }); }
});

test('真实 Skill 与组件文档贯通模型规划和生成，离线模拟不会调用付费网关', async () => {
  const messages = [];
  const responses = [
    { data: [{ id: 'gemini-3.8-flash' }] },
    { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ recipeId: 'detail', title: '接入验证', elements: [{ id: 'nav', element: '页面导航', component: 'nav-bar' }], interactions: [] }) } }] },
    { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ title: '接入验证', nodes: [{ id: 'nav', type: 'nav-bar', props: { title: '接入验证' } }] }) } }], model: 'gemini-3.8-flash' },
  ];
  const service = createAiService({
    baseUrl: 'https://offline.example/v1', apiKey: 'test-only', catalog,
    ...createAiDocumentation(catalog),
    fetchImpl: async (_url, options) => {
      if (options.body) messages.push(JSON.parse(options.body).messages[0].content);
      assert(responses.length, '不能发生额外网关调用');
      return Response.json(responses.shift());
    },
  });
  const generated = await service.generate({ prompt: '只生成标题为接入验证的导航栏' });
  assert.equal(responses.length, 0);
  assert.equal(generated.title, '接入验证');
  assert.equal(generated.report.skill, 'use-meri-mobile');
  assert(messages.every(message => message.includes('name: use-meri-mobile')));
  assert(messages[1].includes('FILE nav-bar/README.zh-CN.md'));
});
