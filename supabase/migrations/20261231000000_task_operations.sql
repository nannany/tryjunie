-- The conditional update locks the running row. A concurrent pause cannot
-- create a second continuation, and an insert failure rolls back the update.
create or replace function public.pause_task(p_id uuid)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  original public.tasks;
  continuation public.tasks;
begin
  update public.tasks
  set end_time = now(), updated_at = now()
  where id = p_id and user_id = auth.uid()
    and start_time is not null and end_time is null
  returning * into strict original;

  insert into public.tasks
    (user_id, title, description, estimated_minute, category_id, task_date)
  values
    (original.user_id, original.title, original.description,
     original.estimated_minute, original.category_id, original.task_date)
  returning * into continuation;

  return jsonb_build_object('end_time', original.end_time, 'task', continuation);
end;
$$;

-- Renumber the displayed rows, including legacy nulls and ties.
create or replace function public.reorder_pending_tasks(p_date date, p_ids uuid[])
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  changed integer;
begin
  update public.tasks t
  set task_order = positions.rank, updated_at = now()
  from unnest(p_ids) with ordinality as positions(id, rank)
  where t.id = positions.id and t.user_id = auth.uid()
    and t.task_date = p_date and t.start_time is null;

  get diagnostics changed = row_count;
  if changed <> cardinality(p_ids) then
    raise exception 'Task list changed. Reload before reordering.';
  end if;
end;
$$;
