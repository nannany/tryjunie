-- Only the MCP edge function can call this RPC. No key or user id is returned.
create table public.task_pauses (
  task_id uuid not null references public.tasks(id) on delete cascade,
  paused_at timestamptz not null,
  resumed_at timestamptz check (resumed_at >= paused_at),
  primary key (task_id, paused_at)
);
create unique index task_pauses_one_open on public.task_pauses(task_id) where resumed_at is null;
alter table public.task_pauses enable row level security;
revoke all on public.task_pauses from public, anon, authenticated;
grant select, insert, update on public.task_pauses to service_role;

create function public.mcp_task_action(p_key text, p_action text, p_args jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid;
  target public.tasks%rowtype;
  at_time timestamptz;
  day_date date;
  ids uuid[];
  paused boolean;
  result jsonb;
begin
  select user_id into owner_id from public.integration_keys
    where key = p_key and is_active for share;
  if owner_id is null then return '{"error":"access_denied"}'; end if;

  if p_action = 'authorize' then return '{"authorized":true}'; end if;

  -- Serialize transitions across all keys belonging to the same account.
  if p_action <> 'search_tasks_per_day' then
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  end if;
  if p_action in ('search_tasks_per_day','reorder_tasks') then
    day_date := (p_args->>'date')::date;
    if p_action = 'reorder_tasks' then
      select array_agg(value::uuid order by ord) into ids
        from jsonb_array_elements_text(p_args->'ids') with ordinality as a(value,ord);
      perform 1 from public.tasks where user_id = owner_id and task_date = day_date
        order by id for update;
      if ids is null or cardinality(ids) <> (select count(*) from public.tasks
          where user_id = owner_id and task_date = day_date)
        or cardinality(ids) <> (select count(*) from public.tasks
          where user_id = owner_id and task_date = day_date and id = any(ids))
      then return '{"error":"refresh_daily_list"}'; end if;
      update public.tasks t set task_order = x.ord - 1, updated_at = clock_timestamp()
        from unnest(ids) with ordinality as x(id,ord)
        where t.id = x.id and t.user_id = owner_id and t.task_date = day_date;
    end if;
  elsif p_action in ('start_task','pause_task','resume_task','finish_task') then
    select * into target from public.tasks
      where id = (p_args->>'id')::uuid and user_id = owner_id for update;
    if not found then return '{"error":"task_unavailable"}'; end if;
    at_time := clock_timestamp();
    select exists(select 1 from public.task_pauses where task_id=target.id
      and resumed_at is null and paused_at >= target.start_time) into paused;
    if target.end_time is not null or target.start_time > at_time
      or (p_action = 'start_task') <> (target.start_time is null)
      or (p_action = 'pause_task' and paused)
      or (p_action = 'resume_task' and not paused)
    then return '{"error":"invalid_transition"}'; end if;

    if p_action in ('start_task','resume_task') and exists (
      select 1 from public.tasks t where t.user_id = owner_id and t.id <> target.id
        and t.task_date = target.task_date and t.start_time is not null and t.end_time is null
        and not exists (select 1 from public.task_pauses p where p.task_id=t.id
          and p.paused_at >= t.start_time and p.resumed_at is null)
    ) then return '{"error":"pause_or_finish_running_task"}'; end if;

    if p_action = 'start_task' then
      update public.tasks set start_time = at_time, updated_at = at_time where id = target.id;
    elsif p_action = 'pause_task' then
      -- The original clients can reset start_time outside MCP.
      update public.task_pauses set resumed_at=target.start_time
        where task_id=target.id and paused_at<target.start_time and resumed_at is null;
      insert into public.task_pauses(task_id,paused_at) values(target.id,at_time);
    else
      if paused then
        update public.task_pauses set resumed_at = at_time
          where task_id=target.id and resumed_at is null;
      end if;
      if p_action = 'finish_task' then
        update public.tasks set end_time = at_time, updated_at = at_time where id = target.id;
      end if;
    end if;
  else return '{"error":"unknown_action"}';
  end if;

  at_time := clock_timestamp();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',t.id,'title',t.title,'description',t.description,'task_date',t.task_date,
    'estimated_minute',t.estimated_minute,'task_order',t.task_order,
    'start_time',t.start_time,'end_time',t.end_time,
    'status',case when t.end_time is not null then 'finished'
      when t.start_time is null then 'pending' when breaks.open then 'paused' else 'running' end,
    'active_seconds',floor(greatest(0,extract(epoch from (coalesce(t.end_time,at_time)-t.start_time))
      - coalesce(breaks.seconds,0)))
    ) order by t.task_order nulls last,t.id),'[]'::jsonb) into result
    from public.tasks t left join lateral (
      select bool_or(p.resumed_at is null) as open,
        sum(extract(epoch from (least(p.resumed_at,coalesce(t.end_time,at_time))-p.paused_at))) as seconds
        from public.task_pauses p where p.task_id=t.id and p.paused_at>=t.start_time
          and p.paused_at<=coalesce(t.end_time,at_time)
    ) breaks on true
    where t.user_id=owner_id and
      (t.id=target.id or (target.id is null and t.task_date=day_date));
  if target.id is null then return jsonb_build_object('tasks',result); end if;
  return jsonb_build_object('task',result->0);
end;
$$;
revoke all on function public.mcp_task_action(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mcp_task_action(text,text,jsonb) to service_role;
