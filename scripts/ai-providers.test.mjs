import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { createDesignerAiService } from '../server/ai-providers.mjs';

const catalog = JSON.parse(await fs.readFile(new URL('../server/component-catalog.json', import.meta.url), 'utf8'));
const completion = value => Response.json({ model: 'deepseek-flash', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] });
const plan = { recipeId: 'detail', title: '设备详情', elements: [{ id: 'nav', component: 'nav-bar' }] };
const page = { title: '设备详情', nodes: [{ id: 'nav', type: 'nav-bar', props: {} }] };
function makeService(fetchImpl, extra = {}) {
  return createDesignerAiService({ DESIGNER_LLM_BASE_URL: 'https://gateway.example/v1', DESIGNER_LLM_API_KEY: 'gateway-private-key', DESIGNER_LLM_DEEPSEEK_API_KEY: 'direct-private-key', ...extra },
    { catalog, fetchImpl, loadSkill: async () => 'Installed Skill', loadComponentDocs: async () => 'Real docs' });
}
test('直连选项始终追加在精选列表末尾，保留默认模型且不暴露密钥', async () => {
  const service = makeService(async () => Response.json({ data: [{ id: 'gemini-3.8-flash' }, { id: 'deepseek-v4-flash' }] }));
  const result = await service.models();
  assert.deepEqual(result.models.map(model => model.id), ['gemini-3.8-flash', 'deepseek-v4-flash', 'deepseek-direct']);
  assert.equal(result.defaultModel, 'gemini-3.8-flash');
  assert.equal(result.models.at(-1).supportsImages, true);
  assert.match(result.models.at(-1).displayName, /直连/);
  assert(!JSON.stringify(result).includes('private-key'));
});
test('直连两阶段只访问官方域名并使用独立密钥、实际模型 ID；结果保留直连来源', async () => {
  const calls = [];
  const service = makeService(async (url, options) => {
    calls.push({ url, ...options });
    return completion(calls.length === 1 ? plan : page);
  });
  const result = await service.generate({ model: 'deepseek-direct', prompt: '设备详情' });
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.url, 'https://api.deepseek.com/chat/completions');
    assert.equal(call.headers.Authorization, 'Bearer direct-private-key');
    assert.equal(JSON.parse(call.body).model, 'deepseek-flash');
    assert(!call.body.includes('private-key'));
  }
  assert.equal(result.report.generation.requestedModel, 'deepseek-direct');
  assert.equal(result.report.generation.connection, 'direct');
  assert(!JSON.stringify(result).includes('private-key'));
});
test('中转模型保持原路由和密钥；未配置直连时隐藏选项并拒绝猜测路由', async () => {
  const calls = [];
  const service = makeService(async (url, options) => {
    calls.push({ url, ...options });
    return url.endsWith('/models') ? Response.json({ data: [{ id: 'gemini-3.8-flash' }] }) : completion(calls.length === 2 ? plan : page);
  }, { DESIGNER_LLM_DEEPSEEK_API_KEY: '' });
  assert.equal((await service.models()).models.length, 1);
  await service.generate({ model: 'gemini-3.8-flash', prompt: '设备详情' });
  assert(calls.every(call => call.url.startsWith('https://gateway.example/v1/') && call.headers.Authorization === 'Bearer gateway-private-key'));
  await assert.rejects(service.generate({ model: 'deepseek-direct', prompt: '设备详情' }), /直连尚未配置/);
});
test('中转列表失败或未配置中转密钥时，独立直连仍可选择并明确提示列表错误', async () => {
  const service = makeService(async () => Response.json({ error: 'gateway-private-key unavailable' }, { status: 504 }));
  const result = await service.models();
  assert.deepEqual(result.models.map(model => model.id), ['deepseek-direct']);
  assert.equal(result.defaultModel, 'deepseek-direct');
  assert.match(result.warnings[0], /中转模型列表加载失败.*已使用 DeepSeek 直连/);
  assert(!JSON.stringify(result).includes('gateway-private-key'));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(service.models(true, controller.signal), /取消/);
});
test('直连支持保留图片输入，官方错误如实脱敏且不回到中转站', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jg1kAAAAASUVORK5CYII=';
  const attachment = { id: 'image', name: 'reference.png', kind: 'image', mimeType: 'image/png', size: Buffer.from(png.split(',')[1], 'base64').length, content: png };
  let calls = 0;
  const service = makeService(async (_url, options) => {
    assert.equal(JSON.parse(options.body).messages[1].content[1].image_url.url, png);
    return completion(++calls === 1 ? plan : page);
  });
  assert.equal((await service.generate({ model: 'deepseek-direct', inputMode: 'image', prompt: '', attachments: [attachment] })).nodes.length, 1);
  const denied = makeService(async () => Response.json({ error: 'direct-private-key rejected' }, { status: 401 }));
  await assert.rejects(denied.generate({ model: 'deepseek-direct', prompt: '设备详情' }), error => error.status === 401 && !error.message.includes('direct-private-key'));
});
