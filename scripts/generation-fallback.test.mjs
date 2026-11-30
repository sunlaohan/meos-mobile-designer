import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'compose-generation-fallback-'));
const server = await createServer({ configFile: false, cacheDir, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
let generateWithFallback, GenerationFailure;
try { ({ generateWithFallback, GenerationFailure } = await server.ssrLoadModule('/src/utils/generationFallback.ts')); }
finally { await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
const models = [{ id: 'deepseek-direct', supportsImages: true }];
const request = { model: 'gemini-3.8-flash', prompt: '完整报事需求', attachments: [{ id: 'image', kind: 'image', content: 'image-data' }] };
const result = () => ({ title: '报事', nodes: [], report: { generation: { actualModel: 'deepseek-flash' }, warnings: [] } });

test('中转失败先通知原因与切换，再用完整原始需求和附件直连一次，结果记录来源', async () => {
  const events = []; const calls = [];
  const value = await generateWithFallback(request, new AbortController().signal, { models,
    attempt: async payload => { calls.push(structuredClone(payload)); events.push(`request:${payload.model}`); if (calls.length === 1) throw new GenerationFailure('上游模型超时', true); return result(); },
    onFallback: event => { events.push('notice'); assert.equal(event.reason, '上游模型超时'); assert.equal(event.targetModel, 'deepseek-direct'); },
  });
  assert.deepEqual(events, ['request:gemini-3.8-flash', 'notice', 'request:deepseek-direct']);
  assert.deepEqual(calls[1], { ...request, model: 'deepseek-direct' });
  assert.equal(request.model, 'gemini-3.8-flash');
  assert.equal(value.report.generation.fallback.sourceModel, 'gemini-3.8-flash');
  assert.match(value.report.warnings[0], /已自动切换/);
});
test('登录失效、输入校验错误、直连本身失败或没有可用直连时，不自动切换', async () => {
  for (const config of [
    { error: new GenerationFailure('请先登录', false) },
    { error: new GenerationFailure('最多4000字', false) },
    { error: new Error('网络断开') },
    { error: new GenerationFailure('模型超时', true), request: { ...request, model: 'deepseek-direct' } },
    { error: new GenerationFailure('模型超时', true), models: [] },
    { error: new GenerationFailure('模型超时', true), models: [{ id: 'deepseek-direct', supportsImages: false }] },
  ]) {
    let calls = 0;
    await assert.rejects(generateWithFallback(config.request || request, new AbortController().signal, { models: config.models || models, attempt: async () => { calls++; throw config.error; }, onFallback: () => assert.fail('不应通知切换') }));
    assert.equal(calls, 1);
  }
});
test('取消生成不触发直连；切换后取消也不会写回结果', async () => {
  for (const cancelAt of ['first', 'notice', 'second']) {
    const controller = new AbortController(); let calls = 0;
    await assert.rejects(generateWithFallback(request, controller.signal, { models,
      attempt: async () => { calls++; if (calls === 1) { if (cancelAt === 'first') controller.abort(); throw new GenerationFailure('模型超时', true); } controller.abort(); return result(); },
      onFallback: () => { if (cancelAt === 'notice') controller.abort(); },
    }), error => error.name === 'AbortError');
    assert.equal(calls, cancelAt === 'second' ? 2 : 1);
  }
});
test('直连重试仍失败时停止，保留两次原因且不产生无限重试', async () => {
  let calls = 0; let notices = 0;
  await assert.rejects(generateWithFallback(request, new AbortController().signal, { models,
    attempt: async () => { calls++; throw new GenerationFailure(calls === 1 ? '中转超时' : '直连余额不足', true); }, onFallback: () => notices++,
  }), /直连重试也失败.*中转超时.*直连余额不足/);
  assert.equal(calls, 2); assert.equal(notices, 1);
});
