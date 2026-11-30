-- Run after 202610210004_netlify_jobs.sql. No design documents or AI inputs are copied.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
create table public.admin_metric_state (
  id integer primary key check (id = 1),
  collecting_since timestamptz not null default now()
);
insert into public.admin_metric_state (id) values (1);
create table public.generation_metrics (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('queued', 'running', 'completed', 'failed', 'cancelled')),
  input_mode text not null default 'requirements' check (input_mode in ('requirements', 'image', 'unknown')),
  model text,
  created_at timestamptz not null,
  started_at timestamptz,
  finished_at timestamptz,
  failure_category text
);
create index generation_metrics_created on public.generation_metrics (created_at desc, id);
create index generation_metrics_owner on public.generation_metrics (user_id, created_at desc);
create index design_pages_admin_updated on public.design_pages (updated_at desc, id);
create index design_pages_admin_created on public.design_pages (created_at);
create index profiles_admin_created on public.profiles (created_at);
alter table public.admin_metric_state enable row level security;
alter table public.generation_metrics enable row level security;
revoke all on public.admin_metric_state, public.generation_metrics from public, anon, authenticated;
grant all on public.admin_metric_state, public.generation_metrics to service_role;

create function public.record_generation_metric() returns trigger
language plpgsql security definer set search_path = '' as $$
declare category text;
begin
  -- Classifications only: do not persist raw provider errors, prompts, uploads or results.
  if new.status = 'failed' then
    category := case
      when new.error like '%超时%' then 'timeout'
      when new.error like '%启动失败%' then 'launch'
      when new.error ~ '校验|有效|格式|不支持|无法解析' then 'validation'
      when new.error ~ '网络|连接|服务|模型' then 'upstream'
      else 'unknown' end;
  end if;
  insert into public.generation_metrics (id, user_id, status, input_mode, model, created_at, started_at, finished_at, failure_category)
  values (new.id, new.user_id, new.status,
    case when coalesce(new.result#>>'{report,generation,inputMode}', new.request->>'inputMode') = 'image' then 'image' else 'requirements' end,
    left(coalesce(new.result#>>'{report,generation,actualModel}', new.request->>'model'), 120),
    new.created_at,
    case when new.status = 'running' then clock_timestamp() end,
    case when new.status in ('completed', 'failed', 'cancelled') then clock_timestamp() end, category)
  on conflict (id) do update set status = excluded.status,
    model = coalesce(excluded.model, public.generation_metrics.model),
    started_at = coalesce(public.generation_metrics.started_at, excluded.started_at),
    finished_at = coalesce(public.generation_metrics.finished_at, excluded.finished_at),
    failure_category = excluded.failure_category;
  return new;
end;
$$;
revoke all on function public.record_generation_metric() from public, anon, authenticated;
create trigger record_generation_metric after insert or update of status, result on public.generation_jobs
  for each row execute function public.record_generation_metric();
-- Only surviving old jobs can be backfilled; old timestamps/durations cannot be reconstructed.
insert into public.generation_metrics (id, user_id, status, input_mode, model, created_at, failure_category)
  select id, user_id, status, case coalesce(result#>>'{report,generation,inputMode}', request->>'inputMode') when 'image' then 'image' when 'requirements' then 'requirements' else 'unknown' end,
    left(coalesce(result#>>'{report,generation,actualModel}', request->>'model'), 120), created_at,
    case when status = 'failed' then 'unknown' end from public.generation_jobs;

create function public.designer_admin_report(p_section text, p_days integer default 30, p_search text default '', p_status text default 'all', p_page integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  since_at timestamptz := ((now() at time zone 'Asia/Shanghai')::date - (p_days - 1))::timestamp at time zone 'Asia/Shanghai';
  query text := lower(trim(p_search));
  offset_rows integer;
  payload jsonb;
begin
  if p_days not in (7, 30, 90) or p_page not between 1 and 100000 or char_length(p_search) > 100
    or p_section not in ('overview', 'users', 'pages', 'jobs') or p_status is null
    or p_section is null or p_days is null or p_page is null or p_search is null then
    raise exception 'Invalid admin query';
  end if;
  offset_rows := (p_page - 1) * 25;
  if p_section = 'overview' then
    select jsonb_build_object(
      'asOf', now(), 'collectingSince', (select collecting_since from public.admin_metric_state where id = 1),
      'totals', jsonb_build_object(
        'users', (select count(*) from public.profiles),
        'verified', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null),
        'pages', (select count(*) from public.design_pages where deleted_at is null),
        'deletedPages', (select count(*) from public.design_pages where deleted_at is not null),
        'unusedCodes', (select count(*) from public.activation_codes where used_at is null and deleted_at is null)),
      'window', jsonb_build_object(
        'newUsers', (select count(*) from public.profiles where created_at >= since_at),
        'activeCreators', (select count(distinct owner) from (
          select user_id as owner from public.design_pages where updated_at >= since_at and deleted_at is null
          union select user_id from public.generation_metrics where created_at >= since_at) a),
        'newPages', (select count(*) from public.design_pages where created_at >= since_at),
        'jobs', (select count(*) from public.generation_metrics where created_at >= since_at),
        'completed', (select count(*) from public.generation_metrics where created_at >= since_at and status = 'completed'),
        'failed', (select count(*) from public.generation_metrics where created_at >= since_at and status = 'failed'),
        'cancelled', (select count(*) from public.generation_metrics where created_at >= since_at and status = 'cancelled'),
        'activeJobs', (select count(*) from public.generation_metrics where status in ('queued', 'running')),
        'averageSeconds', (select round(avg(extract(epoch from (finished_at - started_at)))::numeric, 1)
          from public.generation_metrics where created_at >= since_at and status = 'completed' and started_at is not null and finished_at >= started_at)),
      'trend', (select jsonb_agg(jsonb_build_object('day', d.day, 'users',
        (select count(*) from public.profiles where created_at >= d.day::timestamp at time zone 'Asia/Shanghai' and created_at < (d.day + 1)::timestamp at time zone 'Asia/Shanghai'), 'pages',
        (select count(*) from public.design_pages where created_at >= d.day::timestamp at time zone 'Asia/Shanghai' and created_at < (d.day + 1)::timestamp at time zone 'Asia/Shanghai'), 'jobs',
        (select count(*) from public.generation_metrics where created_at >= d.day::timestamp at time zone 'Asia/Shanghai' and created_at < (d.day + 1)::timestamp at time zone 'Asia/Shanghai')) order by d.day)
        from (select ((now() at time zone 'Asia/Shanghai')::date - n) as day from generate_series(0, p_days - 1) n) d),
      'models', (select coalesce(jsonb_agg(m order by m.jobs desc), '[]'::jsonb) from (
        select coalesce(model, 'unknown') as model, count(*) as jobs, count(*) filter (where status = 'completed') as completed,
          count(*) filter (where status = 'failed') as failed from public.generation_metrics where created_at >= since_at
          group by model) m)
    ) into payload;
  elsif p_section = 'users' then
    if p_status not in ('all', 'verified', 'pending') then raise exception 'Invalid user status'; end if;
    with filtered as (
      select p.id, p.email, p.created_at, u.email_confirmed_at, u.last_sign_in_at
      from public.profiles p join auth.users u on u.id = p.id
      where (query = '' or strpos(lower(p.email), query) > 0 or strpos(p.id::text, query) > 0)
        and (p_status = 'all' or (p_status = 'verified') = (u.email_confirmed_at is not null))
    ), selected as (select * from filtered order by created_at desc, id limit 25 offset offset_rows),
    decorated as (
      select s.*,
        (select count(*) from public.design_pages d where d.user_id = s.id and d.deleted_at is null) as pages,
        (select max(d.updated_at) from public.design_pages d where d.user_id = s.id and d.deleted_at is null) as last_design_at
      from selected s
    ) select jsonb_build_object('total', (select count(*) from filtered), 'items',
        coalesce((select jsonb_agg(r order by r.created_at desc, r.id) from decorated r), '[]'::jsonb)) into payload;
  elsif p_section = 'pages' then
    if p_status not in ('all', 'active', 'deleted') then raise exception 'Invalid page status'; end if;
    with filtered as (
      select d.id, d.title, d.user_id, p.email, d.created_at, d.updated_at, d.deleted_at
      from public.design_pages d join public.profiles p on p.id = d.user_id
      where (query = '' or strpos(lower(d.title || ' ' || p.email || ' ' || d.id::text), query) > 0)
        and (p_status = 'all' or (p_status = 'active') = (d.deleted_at is null))
    ) select jsonb_build_object('total', (select count(*) from filtered), 'items',
        coalesce((select jsonb_agg(r) from (select * from filtered order by updated_at desc, id limit 25 offset offset_rows) r), '[]'::jsonb)) into payload;
  else
    if p_status not in ('all', 'queued', 'running', 'completed', 'failed', 'cancelled') then raise exception 'Invalid job status'; end if;
    with filtered as (
      select m.id, m.user_id, p.email, m.status, m.input_mode, m.model, m.created_at, m.failure_category,
        case when m.started_at is not null and m.finished_at >= m.started_at
          then round(extract(epoch from (m.finished_at - m.started_at))::numeric, 1) end as seconds,
        (m.status in ('queued', 'running') and m.created_at < now() - interval '10 minutes') as stale
      from public.generation_metrics m join public.profiles p on p.id = m.user_id
      where m.created_at >= since_at and (p_status = 'all' or m.status = p_status)
        and (query = '' or strpos(lower(p.email || ' ' || coalesce(m.model, '') || ' ' || m.id::text), query) > 0)
    ) select jsonb_build_object('total', (select count(*) from filtered), 'items',
        coalesce((select jsonb_agg(r) from (select * from filtered order by created_at desc, id limit 25 offset offset_rows) r), '[]'::jsonb)) into payload;
  end if;
  return payload;
end;
$$;
revoke all on function public.designer_admin_report(text, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.designer_admin_report(text, integer, text, text, integer) to service_role;
notify pgrst, 'reload schema';
commit;
