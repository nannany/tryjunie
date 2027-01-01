-- Server-side, opaque credentials. No access to these tables through PostgREST.
create table tryjunie_private.mcp_grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  client text not null,
  audience text not null,
  redirect_uri text not null,
  scope text not null check (scope = 'tasks:manage'),
  challenge text not null,
  code_hash text unique,
  expires_at timestamptz not null default now() + interval '90 seconds',
  access_hash text unique,
  access_until timestamptz,
  refresh_hash text unique
);
create index on tryjunie_private.mcp_grants(owner_id);
create index on tryjunie_private.mcp_grants(expires_at);
create table tryjunie_private.mcp_spent (
  hash text primary key,
  grant_id uuid not null references tryjunie_private.mcp_grants(id) on delete cascade
);
alter table tryjunie_private.mcp_grants enable row level security;
alter table tryjunie_private.mcp_spent enable row level security;
revoke all on tryjunie_private.mcp_grants,tryjunie_private.mcp_spent from public,anon,authenticated;
grant select,insert,update,delete on tryjunie_private.mcp_grants,tryjunie_private.mcp_spent to service_role;

create function public.mcp_oauth(p_op text, p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  g tryjunie_private.mcp_grants%rowtype;
  denied constant jsonb := '{"error":"access_denied"}';
  ok constant jsonb := '{"authorized":true}';
  a jsonb := p->'args';
  t public.tasks%rowtype;
begin
  if p_op = 'issue' then
    delete from tryjunie_private.mcp_grants where expires_at <= now();
    insert into tryjunie_private.mcp_grants(owner_id,client,audience,redirect_uri,scope,challenge,code_hash)
      values ((p->>'owner')::uuid,p->>'client',p->>'audience',p->>'redirect',p->>'scope',p->>'challenge',p->>'hash');
    return ok;
  elsif p_op = 'disconnect' then
    delete from tryjunie_private.mcp_grants where owner_id=(p->>'owner')::uuid
      and client=p->>'client' and audience=p->>'audience';
    return ok;
  elsif p_op in ('authorization_code','refresh_token') then
    select * into g from tryjunie_private.mcp_grants
      where client=p->>'client' and audience=p->>'audience' and scope=p->>'scope'
        and expires_at > now() and
        ((p_op='authorization_code' and code_hash=p->>'hash' and challenge=p->>'challenge'
           and redirect_uri=p->>'redirect') or
         (p_op='refresh_token' and refresh_hash=p->>'hash')) for update;
    if not found then
      -- Replay of a rotated refresh token revokes the entire grant.
      if p_op='refresh_token' then
        delete from tryjunie_private.mcp_grants where client=p->>'client' and audience=p->>'audience'
          and id=(select grant_id from tryjunie_private.mcp_spent where hash=p->>'hash');
      end if;
      return denied;
    end if;
    if p_op='refresh_token' then
      insert into tryjunie_private.mcp_spent values(g.refresh_hash,g.id);
    end if;
    update tryjunie_private.mcp_grants set code_hash=null, access_hash=p->>'access',
      refresh_hash=p->>'refresh', access_until=now()+interval '15 minutes',
      expires_at=case when p_op='authorization_code' then now()+interval '30 days' else expires_at end
      where id=g.id;
    return ok;
  end if;

  select * into g from tryjunie_private.mcp_grants
    where access_hash=p->>'hash' and access_until>now() and expires_at>now()
      and client=p->>'client' and audience=p->>'audience' and scope=p->>'scope' for share;
  if not found then return denied; end if;
  if p_op not in ('task-management','update-task') then
    return tryjunie_private.task_action_for_user(g.owner_id,p_op,a);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(g.owner_id::text,0));
  if p_op='task-management' then
    insert into public.tasks(user_id,title,description,estimated_minute,task_date,task_order)
      select g.owner_id,a->>'title',a->>'description',coalesce((a->>'estimated_minute')::int,0),
        (a->>'task_date')::date,coalesce(max(task_order),-1)+1 from public.tasks
      where user_id=g.owner_id and task_date=(a->>'task_date')::date returning * into t;
  else
    select * into t from public.tasks where user_id=g.owner_id and id=(a->>'id')::uuid for update;
    if not found then return '{"error":"task_unavailable"}'; end if;
    t := jsonb_populate_record(t,a);
    if t.end_time is not null and (t.start_time is null or t.end_time <= t.start_time) then
      return '{"error":"invalid_transition"}';
    end if;
    update public.tasks set title=t.title,description=t.description,estimated_minute=t.estimated_minute,
      task_date=t.task_date,task_order=t.task_order,start_time=t.start_time,end_time=t.end_time,
      updated_at=clock_timestamp() where user_id=g.owner_id and id=t.id returning * into t;
  end if;
  return jsonb_build_object('task',to_jsonb(t)-'user_id');
end;
$$;
revoke all on function public.mcp_oauth(text,jsonb) from public,anon,authenticated;
grant execute on function public.mcp_oauth(text,jsonb) to service_role;
