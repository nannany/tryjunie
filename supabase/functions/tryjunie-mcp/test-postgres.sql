-- Run only against an isolated PostgreSQL database. No production data required.
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.tasks (id uuid primary key, user_id uuid, task_date date, title text,
  description text, estimated_minute int,task_order int,start_time timestamptz,end_time timestamptz,updated_at timestamptz);
create table public.integration_keys(user_id uuid,key text unique,is_active boolean);
grant select,update on public.tasks, public.integration_keys to service_role;
\ir ../../migrations/20270101063904_add_mcp_task_tracking.sql
insert into public.integration_keys values
 ('00000000-0000-4000-8000-000000000001','a',true),
 ('00000000-0000-4000-8000-000000000002','b',true),
 ('00000000-0000-4000-8000-000000000001','inactive',false);
insert into public.tasks(id,user_id,title,task_date)
select gen_random_uuid(),user_id,'task '||n,'2027-01-01' from public.integration_keys cross join generate_series(1,2)n where is_active;
set local role service_role;
do $$
declare
 d jsonb := '{"date":"2027-01-01"}';
 items jsonb := public.mcp_task_action('a','search_tasks_per_day',d)->'tasks';
 a jsonb := jsonb_build_object('id',items->0->'id');
 b jsonb := jsonb_build_object('id',items->1->'id');
 r jsonb;
begin
 assert not has_function_privilege('authenticated','public.mcp_task_action(text,text,jsonb)','execute');
 assert not has_table_privilege('anon','public.task_pauses','select');
 assert jsonb_array_length(items)=2;
 assert public.mcp_task_action('inactive','search_tasks_per_day',d)->>'error'='access_denied';
 assert public.mcp_task_action('b','start_task',a)->>'error'='task_unavailable';
 assert public.mcp_task_action('a','finish_task',a)->>'error'='invalid_transition';
 assert public.mcp_task_action('a','start_task',a)->'task'->>'status'='running';
 assert public.mcp_task_action('a','start_task',a)->>'error'='invalid_transition';
 assert public.mcp_task_action('a','start_task',b)->>'error'='pause_or_finish_running_task';
 assert public.mcp_task_action('a','pause_task',a)->'task'->>'status'='paused';
 assert public.mcp_task_action('a','pause_task',a)->>'error'='invalid_transition';
 assert public.mcp_task_action('a','start_task',b)->'task'->>'status'='running';
 assert public.mcp_task_action('a','resume_task',a)->>'error'='pause_or_finish_running_task';
 assert public.mcp_task_action('a','finish_task',b)->'task'->>'status'='finished';
 assert public.mcp_task_action('a','resume_task',a)->'task'->>'status'='running';
 update public.tasks set start_time=clock_timestamp()-interval '10 minutes' where id=(a->>'id')::uuid;
 update public.task_pauses set paused_at=clock_timestamp()-interval '5 minutes',resumed_at=clock_timestamp()-interval '2 minutes' where task_id=(a->>'id')::uuid;
 assert public.mcp_task_action('a','pause_task',a)->'task'->>'status'='paused';
 r:=public.mcp_task_action('a','finish_task',a)->'task';
 assert r->>'status'='finished' and (r->>'active_seconds')::int between 419 and 421;
 assert public.mcp_task_action('a','resume_task',a)->>'error'='invalid_transition';
 assert public.mcp_task_action('a','reorder_tasks',d||jsonb_build_object('ids',jsonb_build_array(a->'id',a->'id')))->>'error'='refresh_daily_list';
 r:=public.mcp_task_action('a','reorder_tasks',d||jsonb_build_object('ids',jsonb_build_array(b->'id',a->'id')));
 assert r->'tasks'->0->'id'=b->'id';
end $$;
rollback;
