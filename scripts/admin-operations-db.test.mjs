import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export async function operationsDatabase(beforeOperations) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, email_confirmed_at timestamptz, last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;`);
  for (const name of ['202610210001_accounts.sql', '202610210002_scrub_activation_metadata.sql', '202610210003_document_validation.sql', '202610210004_netlify_jobs.sql', '202611120001_admin_operations.sql']) {
    if (name.startsWith('20261112') && beforeOperations) await beforeOperations(db);
    await db.exec(await fs.readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'));
  }
  return db;
}
export async function seedOperations(db) {
  // Synthetic disposable data only. Does not connect to Supabase or production.
  await db.exec(`insert into public.activation_codes(code, note) values ('MEOS-AAAAAAAA-AAAAAAAA', 'QA Alice'), ('MEOS-BBBBBBBB-BBBBBBBB', 'QA Bob'), ('MEOS-CCCCCCCC-CCCCCCCC', 'QA unused');
    insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at) values
      ('10000000-0000-0000-0000-000000000001','alice@example.test','{"activation_code":"MEOS-AAAAAAAA-AAAAAAAA"}',now(),now()),
      ('10000000-0000-0000-0000-000000000002','bob@example.test','{"activation_code":"MEOS-BBBBBBBB-BBBBBBBB"}',null,null);
    insert into public.design_pages(id,user_id,title) values
      ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','设备详情'),
      ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','=危险标题'),
      ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','旧设计');
    update public.design_pages set deleted_at = now() where id = '20000000-0000-0000-0000-000000000003';
    insert into public.generation_jobs(id,user_id,request) values
      ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','{"inputMode":"image","model":"gemini-3.8-flash","prompt":"PRIVATE PROMPT","attachments":["PRIVATE ATTACHMENT"]}'),
      ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','{"model":"gpt-test"}'),
      ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','{"model":"gpt-test"}');
    select public.claim_generation('30000000-0000-0000-0000-000000000001');
    update public.generation_jobs set status='completed', result='{"report":{"generation":{"actualModel":"gemini-3.8-flash"}},"nodes":["PRIVATE RESULT"]}' where id='30000000-0000-0000-0000-000000000001';
    update public.generation_jobs set status='failed', error='生成已超时 PRIVATE ERROR' where id='30000000-0000-0000-0000-000000000002';
    update public.generation_jobs set status='cancelled' where id='30000000-0000-0000-0000-000000000003';`);
}
async function report(db, section, status = 'all', search = '', page = 1, days = 7) {
  return (await db.query('select public.designer_admin_report($1, $2, $3, $4, $5) as report', [section, days, search, status, page])).rows[0].report;
}
test('operations migration executes on PostgreSQL; totals, filters, task lifecycle and privacy are correct', async () => {
  const db = await operationsDatabase();
  try {
    await seedOperations(db);
    const overview = await report(db, 'overview');
    assert.deepEqual(overview.totals, { users: 2, verified: 1, pages: 2, deletedPages: 1, unusedCodes: 1 });
    assert.equal(overview.window.jobs, 3); assert.equal(overview.window.completed, 1); assert.equal(overview.window.failed, 1); assert.equal(overview.window.cancelled, 1); assert.equal(overview.window.activeCreators, 2);
    assert.equal(overview.trend.length, 7); assert.equal(overview.trend.at(-1).jobs, 3);
    assert.equal((await report(db, 'users', 'pending')).items[0].email, 'bob@example.test');
    assert.equal((await report(db, 'pages', 'active', '设备')).total, 1);
    assert.equal((await report(db, 'pages', 'deleted')).total, 1);
    assert.equal((await report(db, 'pages', 'all', '%')).total, 0, 'search wildcard characters are literals');
    assert.equal((await report(db, 'users', 'all', "' or 1=1 --")).total, 0);
    const jobs = await report(db, 'jobs');
    assert.equal(jobs.items.find(j => j.status === 'completed').input_mode, 'image', 'claim clearing request must not erase mode');
    assert.equal(jobs.items.find(j => j.status === 'failed').failure_category, 'timeout');
    assert(!JSON.stringify(jobs).includes('PRIVATE'));
    const metricColumns = (await db.query("select column_name from information_schema.columns where table_name='generation_metrics'")).rows.map(r => r.column_name);
    for (const forbidden of ['request', 'result', 'prompt', 'attachments', 'error']) assert(!metricColumns.includes(forbidden));
    await db.exec('delete from public.generation_jobs;');
    assert.equal((await report(db, 'jobs')).total, 3, 'result cleanup must not erase operational history');
    assert.equal((await report(db, 'jobs', 'failed')).total, 1);
    assert.equal((await report(db, 'users', 'all', '', 2)).items.length, 0);
    await assert.rejects(report(db, 'jobs', 'deleted'));
    await assert.rejects(report(db, 'jobs', 'all', '', 1, 365));
  } finally { await db.close(); }
});
test('ordinary users and anonymous callers cannot execute admin RPC or read metrics', async () => {
  const db = await operationsDatabase();
  try {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(report(db, 'overview'), /permission denied/);
      await assert.rejects(db.query('select * from public.generation_metrics'), /permission denied/);
      await assert.rejects(db.query('select * from public.admin_metric_state'), /permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal((await report(db, 'overview')).totals.users, 0);
    await db.exec('reset role');
  } finally { await db.close(); }
});
test('migration backfills surviving jobs without inventing timing; pagination is complete above 1000 rows', async () => {
  const db = await operationsDatabase(seedOperations);
  try {
    const jobs = await report(db, 'jobs');
    assert.equal(jobs.total, 3);
    assert(jobs.items.every(j => j.seconds === null));
    assert.equal(jobs.items.find(j => j.status === 'completed').input_mode, 'unknown');
    await db.exec(`insert into public.design_pages(user_id,title) select '10000000-0000-0000-0000-000000000001'::uuid, 'Page ' || n from generate_series(1, 1005) n`);
    const first = await report(db, 'pages', 'active', '', 1);
    const second = await report(db, 'pages', 'active', '', 2);
    assert.equal(first.total, 1007); assert.equal(first.items.length, 25); assert.equal(second.items.length, 25);
    assert(!first.items.some(a => second.items.some(b => a.id === b.id)));
    assert.equal((await report(db, 'pages', 'active', '', 41)).items.length, 7);
    assert.equal((await report(db, 'overview')).totals.pages, 1007);
  } finally { await db.close(); }
});
