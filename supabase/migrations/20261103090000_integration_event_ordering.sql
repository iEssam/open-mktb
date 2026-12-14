create or replace function public.receive_integration_event(p_id uuid,p_version integer,p_delivery text,p_digest text,p_event jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare c public.integration_connections; item public.integration_items; previous_digest text; outcome text:='ignored'; k text; eid text; occurred timestamptz; new_status text;
begin
 select * into c from public.integration_connections where id=p_id and enabled and configured for update;
 if not found or c.credential_version is distinct from p_version then raise exception 'connection disabled or changed'; end if;
 if length(p_delivery)>200 or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid receipt'; end if;
 select digest into previous_digest from public.integration_deliveries where connection_id=p_id and delivery_id=p_delivery;
 if found then
  return case when previous_digest<>p_digest then 'conflict' else 'duplicate' end;
 end if;
 if p_event is not null then
  k:=p_event->>'kind';eid:=p_event->>'externalId';occurred:=(p_event->>'occurredAt')::timestamptz;
  if k not in ('merge_request','pipeline','deployment') or eid !~ '^[1-9][0-9]{0,15}$' or occurred>now()+interval '5 minutes'
   or left(p_event->>'url',length(c.base_url||'/'||c.repository_path||'/-/'))<>c.base_url||'/'||c.repository_path||'/-/' then raise exception 'invalid normalized event'; end if;
  select * into item from public.integration_items where connection_id=p_id and kind=k and external_id=eid for update;
  if found and (occurred<item.occurred_at or (item.state='merged' and k='merge_request' and p_event->>'state'<>'merged')
   or (k in ('pipeline','deployment') and occurred=item.occurred_at and item.state in ('passed','failed','canceled','skipped') and p_event->>'state' in ('running','pending','manual'))
   or (k in ('pipeline','deployment') and item.state='running' and p_event->>'state'='pending')) then outcome:='stale';
  else
   insert into public.integration_items(connection_id,project_id,workspace_id,kind,external_id,url,state,review,environment,sha,related_merge_request_id,occurred_at)
   values(c.id,c.project_id,c.workspace_id,k,eid,p_event->>'url',p_event->>'state',p_event->>'review',p_event->>'environment',p_event->>'sha',p_event->>'relatedMergeRequestId',occurred)
   on conflict(connection_id,kind,external_id) do update set state=excluded.state,review=coalesce(excluded.review,public.integration_items.review),environment=excluded.environment,sha=coalesce(excluded.sha,public.integration_items.sha),related_merge_request_id=coalesce(excluded.related_merge_request_id,public.integration_items.related_merge_request_id),occurred_at=excluded.occurred_at
   returning * into item;
   insert into public.integration_task_links(item_id,task_id,project_id,workspace_id)
   select item.id,t.id,c.project_id,c.workspace_id from public.tasks t where t.project_id=c.project_id and (
    upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)))
    or exists(select 1 from public.integration_task_links l join public.integration_items i on i.id=l.item_id
      where l.task_id=t.id and i.connection_id=c.id and ((item.sha is not null and i.sha=item.sha)
       or (i.kind='merge_request' and i.external_id=p_event->>'relatedMergeRequestId')))
   ) on conflict do nothing;
   -- Backfill related events that arrived before the merge request or its task link.
   insert into public.integration_task_links(item_id,task_id,project_id,workspace_id)
   select other.id,l.task_id,c.project_id,c.workspace_id from public.integration_items other
   join public.integration_task_links l on l.item_id=item.id
   where other.connection_id=c.id and ((item.sha is not null and other.sha=item.sha)
    or (item.kind='merge_request' and other.related_merge_request_id=item.external_id)) on conflict do nothing;
   outcome:=case when exists(select 1 from public.integration_task_links where item_id=item.id) then 'processed' else 'unmatched' end;
   new_status:=case when k='merge_request' and item.state='merged' and c.auto_done then 'done'
     when k='merge_request' and item.state='open' and c.auto_review then 'review' else null end;
   if new_status is not null then
    with changed as (update public.tasks t set status=new_status,done_at=case when new_status='done' then now() else t.done_at end,revision=t.revision+1
    where t.project_id=c.project_id and exists(select 1 from public.integration_task_links l where l.item_id=item.id and l.task_id=t.id)
    and (new_status='done' and t.status<>'done' or new_status='review' and t.status in ('todo','doing'))
    and not exists(select 1 from public.sprints s where s.id=t.sprint_id and s.status='done') returning t.id)
    insert into public.activity(task_id,actor_id,kind,meta,workspace_id)
    select id,null,'status',jsonb_build_object('status',new_status),c.workspace_id from changed;
   end if;
  end if;
 end if;
 insert into public.integration_deliveries(connection_id,delivery_id,digest,project_id,workspace_id,outcome) values(c.id,p_delivery,p_digest,c.project_id,c.workspace_id,outcome);
 update public.integration_connections set last_received_at=now(),last_outcome=outcome where id=c.id;
 return outcome;
end $$;
revoke all on function public.receive_integration_event(uuid,integer,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.receive_integration_event(uuid,integer,text,text,jsonb) to service_role;
