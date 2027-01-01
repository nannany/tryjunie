-- psql -v ON_ERROR_STOP=1 -f dots.sql in an empty, disposable PostgreSQL database.
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
create table public.tasks (id uuid primary key, user_id uuid, task_date date, title text,
 description text, estimated_minute int,task_order int,start_time timestamptz,end_time timestamptz,updated_at timestamptz);
create table public.integration_keys(user_id uuid,key text unique,is_active boolean);
grant select,update on public.tasks,public.integration_keys to service_role;
\ir ../migrations/20270101063904_add_mcp_task_tracking.sql
\ir ../migrations/20270101093256_dots_task_actions.sql
insert into public.integration_keys values ('00000000-0000-4000-8000-000000000001','sample',true);
insert into public.tasks(id,user_id,title,task_date,description) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','sample','2027-01-01','personal'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','other','2027-01-01','private');
set local role authenticated;
do $$
declare
 a uuid:='10000000-0000-4000-8000-000000000001';
 b uuid:='10000000-0000-4000-8000-000000000002';
 r jsonb;
begin
 assert not has_function_privilege('anon','public.dots_task_action(text,date,uuid)','execute');
 assert not has_function_privilege('authenticated','tryjunie_private.task_action_for_user(uuid,text,jsonb)','execute');
 assert public.dots_task_action('search_tasks_per_day','2027-01-01')->>'error'='access_denied';
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 r:=public.dots_task_action('search_tasks_per_day','2027-01-01')->'tasks';
 assert jsonb_array_length(r)=1 and not ((r->0) ? 'description');
 assert public.dots_task_action('start_task',null,b)->>'error'='task_unavailable';
 assert public.dots_task_action('reorder_tasks',null,a)->>'error'='unknown_action';
 assert public.dots_task_action('start_task',null,a)->'task'->>'status'='running';
 assert public.dots_task_action('pause_task',null,a)->'task'->>'status'='paused';
end $$;
set local role service_role;
do $$
begin
 assert public.mcp_task_action('sample','search_tasks_per_day','{"date":"2027-01-01"}')->'tasks'->0->>'status'='paused';
 assert public.mcp_task_action('sample','resume_task','{"id":"10000000-0000-4000-8000-000000000001"}')->'task'->>'status'='running';
end $$;
set local role authenticated;
do $$
begin
 assert public.dots_task_action('finish_task',null,'10000000-0000-4000-8000-000000000001')->'task'->>'status'='finished';
end $$;
rollback;
