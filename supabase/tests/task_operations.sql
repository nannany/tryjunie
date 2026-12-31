-- Run with psql -v ON_ERROR_STOP=1 against a local migrated Supabase database.
begin;

select set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
insert into auth.users (id) values (auth.uid());

-- Force only the continuation insert to fail.
alter table public.tasks add constraint test_continuation_failure
  check (title <> 'simulate failure' or start_time is not null) not valid;

set local role authenticated;

do $$
declare
  running uuid;
  result jsonb;
  a uuid;
  b uuid;
  c uuid;
  day date := '2026-01-01';
  ids uuid[];
begin
  insert into public.tasks (user_id, title, start_time, estimated_minute, description, task_date)
  values (auth.uid(), 'simulate failure', now(), 30, 'notes', day)
  returning id into running;

  begin
    perform public.pause_task(running);
    raise exception 'Expected continuation insert to fail';
  exception when check_violation then null;
  end;
  assert (select end_time is null from public.tasks where id = running);

  update public.tasks set title = 'running' where id = running;
  result := public.pause_task(running);
  assert result->>'end_time' is not null;
  assert (select title = 'running' and estimated_minute = 30 and description = 'notes'
          and task_date = day and start_time is null and end_time is null
          from public.tasks where id = (result->'task'->>'id')::uuid);
  begin
    perform public.pause_task(running);
    raise exception 'Duplicate pause succeeded';
  exception when no_data_found then null;
  end;
  assert (select count(*) = 2 from public.tasks where title = 'running');

  day := day + 1;
  insert into public.tasks (user_id, title, task_date, task_order)
    values (auth.uid(), 'A', day, 1000) returning id into a;
  insert into public.tasks (user_id, title, task_date, task_order)
    values (auth.uid(), 'B', day, 2000) returning id into b;
  insert into public.tasks (user_id, title, task_date, task_order)
    values (auth.uid(), 'C', day, 3000) returning id into c;
  perform public.reorder_pending_tasks(day, array[c,a,b]);
  assert (select array_agg(id order by task_order) from public.tasks where task_date = day) = array[c,a,b];

  update public.tasks set task_order = case when id = a then null else 1 end where task_date = day;
  foreach ids slice 1 in array array[[a,c,b],[b,a,c],[c,b,a],[b,a,c]] loop
    perform public.reorder_pending_tasks(day, ids);
    assert (select array_agg(id order by task_order) from public.tasks where task_date = day) = ids;
  end loop;

  begin
    perform public.reorder_pending_tasks(day, array[c,a,running]);
    assert false, 'Accepted a task from another date';
  exception when raise_exception then null;
  end;
  assert (select array_agg(id order by task_order) from public.tasks where task_date = day) = array[b,a,c];
end;
$$;

rollback;
