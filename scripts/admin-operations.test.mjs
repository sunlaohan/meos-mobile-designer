import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import ts from 'typescript';
import { adminQuery, createAccountService } from '../server/account-core.mjs';
import { createNetlifyHandler } from '../server/netlify-api.mjs';
import { createGenerationJobs } from '../server/generation-jobs.mjs';

const env = { DESIGNER_SUPABASE_URL: 'https://test.supabase.co', DESIGNER_SUPABASE_SERVICE_KEY: 'private-service-key', DESIGNER_SUPABASE_ANON_KEY: 'public-anon-key', DESIGNER_ADMIN_SESSION_SECRET: 'a'.repeat(32), DESIGNER_ADMIN_PASSWORD_HASH: 'hash', DESIGNER_LLM_API_KEY: 'private-llm-key' };
test('admin queries validate bounds and section-specific filters before database access', () => {
  assert.deepEqual(adminQuery({ section: 'jobs', days: '7', page: '2', search: '  alice  ', status: 'failed' }), { p_section: 'jobs', p_days: 7, p_page: 2, p_search: 'alice', p_status: 'failed' });
  for (const query of [{ section: 'constructor' }, { section: 'toString' }, { section: 'jobs', status: 'deleted' }, { section: 'users', status: 'failed' }, { days: 0 }, { days: 365 }, { page: 0 }, { page: -1 }, { page: 1.2 }, { page: 100001 }, { page: 'NaN' }, { search: 'x'.repeat(101) }]) assert.throws(() => adminQuery(query), { status: 400 });
});
test('admin RPC receives parameterized search and never exposes deployment secrets', async () => {
  const calls = [];
  const service = createAccountService(env, async (url, options) => { calls.push({ url, options }); return Response.json({ asOf: 'now', totals: {}, items: [] }); });
  const data = await service.operations({ section: 'overview' });
  assert.equal(data.service.database, true);
  assert.equal(data.service.runtime, 'local');
  assert(!JSON.stringify(data).includes('private-'));
  await service.operations({ section: 'users', search: '%,&or=(id.neq.null)' });
  assert.equal(calls[1].url, `${env.DESIGNER_SUPABASE_URL}/rest/v1/rpc/designer_admin_report`);
  assert.equal(JSON.parse(calls[1].options.body).p_search, '%,&or=(id.neq.null)');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer private-service-key');
});
test('missing migration is actionable; raw database failures remain private', async () => {
  const service = createAccountService(env, async () => Response.json({ code: 'PGRST202', details: 'private-schema-content' }, { status: 404 }));
  await assert.rejects(service.operations({}), { status: 503, message: /202611120001_admin_operations.sql/ });
  const failed = createAccountService(env, async () => Response.json({ code: 'unknown', message: 'secret' }, { status: 500 }));
  await assert.rejects(failed.operations({}), { status: 502, message: '云端数据操作失败，请检查项目数据库配置。' });
});
test('operational endpoint requires administrator cookie, rejects user JWT and cross-origin reads', async () => {
  const queries = [];
  const handler = createNetlifyHandler({ ...env, DESIGNER_PUBLIC_URL: 'https://public.example' }, { accountService: {
    adminSession: cookie => cookie === 'designer_admin=valid',
    operations: async query => { queries.push(query); return { total: 0, items: [] }; },
  } });
  const call = headers => handler(new Request('https://public.example/api/admin/operations?section=users&page=2', { headers }));
  assert.equal((await call({ Authorization: 'Bearer ordinary-user' })).status, 401);
  assert.equal((await call({ Cookie: 'designer_admin=valid', Origin: 'https://evil.example' })).status, 403);
  assert.equal(queries.length, 0);
  const result = await call({ Cookie: 'designer_admin=valid' });
  assert.equal(result.status, 200); assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual(queries, [{ section: 'users', page: '2' }]);
});
test('CSV safely quotes multiline cells and neutralizes spreadsheet formula injection', async () => {
  const raw = await fs.readFile(new URL('../src/utils/adminOperations.ts', import.meta.url), 'utf8');
  const source = ts.transpileModule(raw, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const { adminCsv } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const csv = adminCsv([['a,"b', 'two\nlines', '=HYPERLINK("evil")', '  +SUM(1)', '@run', '-12', '\ttext', null]]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert(csv.includes('"a,""b"'));
  assert(csv.includes('"\'=HYPERLINK(""evil"")"'));
  assert(csv.includes('"\'  +SUM(1)"'));
  assert(csv.includes('"two\nlines"'));
});
test('scheduled cleanup preserves metrics separately for 90 days and tolerates unapplied migration', async () => {
  const calls = [];
  const jobs = createGenerationJobs(env, async (url, options) => { calls.push({ url, options }); return url.includes('generation_metrics') ? Response.json({}, { status: 404 }) : Response.json([]); });
  await jobs.cleanup();
  const metric = calls.find(c => c.url.includes('generation_metrics'));
  assert.equal(metric.options.method, 'DELETE');
  const cutoff = new URL(metric.url).searchParams.get('created_at').slice(3);
  assert(Math.abs(Date.now() - new Date(cutoff).getTime() - 90 * 86400000) < 5000);
  assert.equal(calls.filter(c => c.url.includes('generation_jobs')).length, 2);
});
