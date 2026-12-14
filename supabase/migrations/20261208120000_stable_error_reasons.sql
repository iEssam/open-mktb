CREATE OR REPLACE FUNCTION public.add_workspace_place(w uuid, place_name text)
 RETURNS public.workspace_places
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare clean text:=btrim(regexp_replace(coalesce(place_name,''),'\s+',' ','g')); p public.workspace_places;
begin
 if not private.workspace_member(w) then raise exception 'workspace member required' using errcode='42501'; end if;
 if length(clean) not between 1 and 40 then raise exception 'invalid place name' using errcode='22023',detail='{"reason":"invalid_place_name"}'; end if;
 if (select count(*) from public.workspace_places where workspace_id=w)>=50 then raise exception 'too many places' using errcode='P0001',detail='{"reason":"place_limit"}'; end if;
 insert into public.workspace_places(workspace_id,name,created_by) values(w,clean,auth.uid()) returning * into p;
 return p;
exception when unique_violation then raise exception 'place already exists' using errcode='23505';
end $function$;

CREATE OR REPLACE FUNCTION public.rename_workspace_place(w uuid, place uuid, place_name text)
 RETURNS public.workspace_places
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare clean text:=btrim(regexp_replace(coalesce(place_name,''),'\s+',' ','g')); p public.workspace_places;
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'workspace admin required' using errcode='42501'; end if;
 if length(clean) not between 1 and 40 then raise exception 'invalid place name' using errcode='22023',detail='{"reason":"invalid_place_name"}'; end if;
 update public.workspace_places set name=clean where id=place and workspace_id=w returning * into p;
 if not found then raise exception 'place not found' using errcode='P0002'; end if;
 return p;
exception when unique_violation then raise exception 'place already exists' using errcode='23505';
end $function$;

CREATE OR REPLACE FUNCTION public.delete_workspace_place(w uuid, place uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'workspace admin required' using errcode='42501'; end if;
 delete from public.workspace_places where id=place and workspace_id=w;
 if not found then raise exception 'place not found' using errcode='P0002'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.configure_git_automation(p_project uuid, p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ev text; e jsonb; clean jsonb:='{}'; w uuid;
begin
 if not private.can_manage_project(p_project) then raise exception 'project manager required' using errcode='42501'; end if;
 if jsonb_typeof(p_config) is distinct from 'object' or jsonb_typeof(p_config->'events') is distinct from 'object' then raise exception 'invalid automation' using errcode='22023'; end if;
 foreach ev in array array['branch_created','draft_opened','opened','ready','pushed','merged','closed'] loop
  e:=p_config->'events'->ev;
  if jsonb_typeof(e) is distinct from 'object' or jsonb_typeof(e->'enabled') is distinct from 'boolean'
   or coalesce(e->>'status','') not in ('todo','doing','review','blocked','done') then raise exception 'invalid automation event %',ev using errcode='22023'; end if;
  clean:=clean||jsonb_build_object(ev,jsonb_build_object('enabled',e->'enabled','status',e->>'status'));
 end loop;
 if coalesce(p_config->>'completion','') not in ('closing_keywords','branch_title','any_reference')
  or coalesce(p_config->>'manual','') not in ('respect','override')
  or coalesce(p_config->>'multiple','') not in ('all_required','first')
  or jsonb_typeof(p_config->'protectDone') is distinct from 'boolean' or jsonb_typeof(p_config->'protectBlocked') is distinct from 'boolean' then raise exception 'invalid automation policy' using errcode='22023'; end if;
 select workspace_id into w from public.projects where id=p_project;
 insert into public.project_git_automation(project_id,workspace_id,config)
 values(p_project,w,jsonb_build_object('events',clean,'completion',p_config->>'completion','manual',p_config->>'manual','multiple',p_config->>'multiple',
  'protectDone',p_config->'protectDone','protectBlocked',p_config->'protectBlocked'))
 on conflict(project_id) do update set config=excluded.config,updated_at=now(),legacy=false;
 return private.git_automation_config(p_project)||jsonb_build_object('legacy',false);
end $function$;

CREATE OR REPLACE FUNCTION public.configure_integration(p_id uuid, p_project uuid, p_provider text, p_base text, p_repository text, p_path text, p_mode text, p_secret text, p_version integer, p_enabled boolean, p_review boolean, p_done boolean)
 RETURNS public.integration_connections
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.integration_connections; w uuid;
begin
 if not private.can_manage_project(p_project) then raise exception 'project manager required' using errcode='42501'; end if;
 if p_provider not in ('gitlab','github') or p_mode not in ('signing','secret') or (p_provider='github' and p_mode<>'signing') or p_repository !~ '^[1-9][0-9]{0,15}$'
 or length(p_base)>256 or p_base !~ '^https://[^/]+$' or length(p_path)>256 or p_path !~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
 then raise exception 'invalid connection' using errcode='22023'; end if;
 if p_secret is not null and (length(p_secret)>4096 or p_secret !~ '^v1\.') then raise exception 'invalid protected secret' using errcode='22023'; end if;
 select * into c from public.integration_connections where id=p_id for update;
 if found then
  if c.project_id<>p_project or c.provider<>p_provider or c.base_url<>p_base or c.repository_id<>p_repository or c.repository_path<>p_path then raise exception 'connection identity is immutable' using errcode='22023'; end if;
  if c.credential_version is distinct from p_version then raise exception 'connection changed; reload' using errcode='PT409'; end if;
  if not p_enabled or (p_mode<>c.auth_mode and p_secret is null) then delete from private.integration_credentials where connection_id=p_id; end if;
  update public.integration_connections set auth_mode=p_mode,enabled=p_enabled,auto_review=p_review,auto_done=p_done,credential_version=credential_version+1,
   last_received_at=case when p_secret is not null or not p_enabled or not c.enabled or p_mode<>c.auth_mode then null else last_received_at end,
   last_outcome=case when p_secret is not null or not p_enabled or not c.enabled or p_mode<>c.auth_mode then null else last_outcome end
  where id=p_id;
 else
  if p_version<>0 then raise exception 'connection not found' using errcode='P0002'; end if;
  select workspace_id into w from public.projects where id=p_project;
  insert into public.integration_connections(id,project_id,workspace_id,provider,base_url,repository_id,repository_path,auth_mode,enabled,auto_review,auto_done)
  values(p_id,p_project,w,p_provider,p_base,p_repository,p_path,p_mode,p_enabled,p_review,p_done);
 end if;
 if p_secret is not null and p_enabled then
  insert into private.integration_credentials(connection_id,ciphertext) values(p_id,p_secret)
  on conflict(connection_id) do update set ciphertext=excluded.ciphertext;
 end if;
 update public.integration_connections set configured=exists(select 1 from private.integration_credentials where connection_id=p_id) where id=p_id returning * into c;
 return c;
end $function$;

CREATE OR REPLACE FUNCTION public.receive_integration_event(p_id uuid, p_version integer, p_delivery text, p_digest text, p_event jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.integration_connections; item public.integration_items; previous_digest text; outcome text:='ignored'; k text; eid text; occurred timestamptz;
 prev_state text; new_state text; trig text; cfg jsonb; ids uuid[];
  branch_subtask_key text; branch_parent_key text; branch_position bigint;
  branch_task uuid; branch_subtask uuid; had_subtask_link boolean;
begin
 select * into c from public.integration_connections where id=p_id and enabled and configured for update;
 if not found or c.credential_version is distinct from p_version then raise exception 'connection disabled or changed' using errcode='PT409',detail='{"reason":"connection_changed"}'; end if;
 if length(p_delivery)>200 or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid receipt' using errcode='22023'; end if;
 select digest into previous_digest from public.integration_deliveries where connection_id=p_id and delivery_id=p_delivery;
 if found then
  return case when previous_digest<>p_digest then 'conflict' else 'duplicate' end;
 end if;
 if p_event is not null then
  k:=p_event->>'kind';eid:=p_event->>'externalId';occurred:=(p_event->>'occurredAt')::timestamptz;
  if k not in ('merge_request','pipeline','deployment','branch') or (k<>'branch' and eid !~ '^[1-9][0-9]{0,15}$') or occurred>now()+interval '5 minutes'
   or left(p_event->>'url',length(c.base_url||'/'||c.repository_path||'/'))<>c.base_url||'/'||c.repository_path||'/' then raise exception 'invalid normalized event' using errcode='22023'; end if;
  branch_subtask_key := p_event->>'subtaskKey';
  if branch_subtask_key is not null then
    if k not in ('branch', 'merge_request') or branch_subtask_key !~ '^[A-Z][A-Z0-9]{0,19}-[1-9][0-9]{0,9}-[1-9][0-9]{0,9}$'
      then raise exception 'invalid normalized subtask key' using errcode='22023'; end if;
    branch_parent_key := regexp_replace(branch_subtask_key, '-[0-9]+$', '');
    branch_position := substring(branch_subtask_key from '[0-9]+$')::bigint - 1;
  end if;
  if k='branch' and branch_subtask_key is not null then
    if exists(select 1 from public.tasks t join public.subtasks s on s.task_id=t.id
      where t.project_id=c.project_id and upper(t.key)=branch_parent_key and s.position=branch_position)
      then outcome:='processed';
      else outcome:='unmatched';
    end if;
  elsif k='branch' then
   -- A new branch has no stored item; it only drives the branch-created rule for tasks named in the branch.
   select coalesce(array_agg(t.id),'{}'::uuid[]) into ids from public.tasks t where t.project_id=c.project_id
    and upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)));
   if cardinality(ids)=0 then outcome:='unmatched';
   else
    outcome:='processed';
    perform private.apply_git_automation(c,private.git_automation_config(c.project_id),'branch_created','branch',ids,null,p_event->>'url');
   end if;
  else
   select * into item from public.integration_items where connection_id=p_id and kind=k and external_id=eid for update;
   prev_state:=item.state;
   if found and (occurred<item.occurred_at or (item.state='merged' and k='merge_request' and p_event->>'state'<>'merged')
    or (k in ('pipeline','deployment') and occurred=item.occurred_at and item.state in ('passed','failed','canceled','skipped') and p_event->>'state' in ('running','pending','manual'))
    or (k in ('pipeline','deployment') and item.state='running' and p_event->>'state'='pending')) then outcome:='stale';
   else
    insert into public.integration_items(connection_id,project_id,workspace_id,kind,external_id,url,state,review,environment,sha,related_merge_request_id,occurred_at)
    values(c.id,c.project_id,c.workspace_id,k,eid,p_event->>'url',p_event->>'state',p_event->>'review',p_event->>'environment',p_event->>'sha',p_event->>'relatedMergeRequestId',occurred)
    on conflict(connection_id,kind,external_id) do update set state=excluded.state,review=coalesce(excluded.review,public.integration_items.review),environment=excluded.environment,sha=coalesce(excluded.sha,public.integration_items.sha),related_merge_request_id=coalesce(excluded.related_merge_request_id,public.integration_items.related_merge_request_id),occurred_at=excluded.occurred_at
    returning * into item;
    if branch_subtask_key is not null then
      select t.id into branch_task from public.tasks t
      where t.project_id=c.project_id and upper(t.key)=branch_parent_key for no key update;
      select s.id into branch_subtask from public.subtasks s
      where s.task_id=branch_task and s.position=branch_position;
      -- Reclassify links made before subtask routing was available, once a current event names the branch.
      delete from public.integration_task_links
      where item_id=item.id and (branch_subtask is null or task_id<>branch_task);
      if branch_subtask is not null then
        select exists(select 1 from public.integration_task_links where item_id=item.id and subtask_id=branch_subtask)
        into had_subtask_link;
        insert into public.integration_task_links(item_id,task_id,project_id,workspace_id,subtask_id,closing,in_title)
        values(item.id,branch_task,c.project_id,c.workspace_id,branch_subtask,
          coalesce(p_event->'closingKeys','[]'::jsonb) ?| array[branch_subtask_key,branch_parent_key],true)
        on conflict(item_id,task_id) do update set subtask_id=excluded.subtask_id,closing=excluded.closing,in_title=true,
          last_subtask_status=case when public.integration_task_links.subtask_id=excluded.subtask_id
            then public.integration_task_links.last_subtask_status end;
        if not had_subtask_link and prev_state='open' and item.state='open' then prev_state:=null; end if;
      end if;
    else
      insert into public.integration_task_links(item_id,task_id,project_id,workspace_id,closing,in_title)
      select item.id,t.id,c.project_id,c.workspace_id,
       upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'closingKeys','[]'::jsonb))),
       upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'titleKeys','[]'::jsonb)))
      from public.tasks t where t.project_id=c.project_id and (
       upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)))
       or exists(select 1 from public.integration_task_links l join public.integration_items i on i.id=l.item_id
         where l.task_id=t.id and i.connection_id=c.id and (k<>'merge_request' or l.subtask_id is null)
          and ((item.sha is not null and i.sha=item.sha)
          or (i.kind='merge_request' and i.external_id=p_event->>'relatedMergeRequestId')))
      ) on conflict(item_id,task_id) do update set closing=excluded.closing,in_title=excluded.in_title
        where k='merge_request' and public.integration_task_links.subtask_id is null;
    end if;
    -- Backfill related events that arrived before the merge request or its task link.
    insert into public.integration_task_links(item_id,task_id,project_id,workspace_id)
    select other.id,l.task_id,c.project_id,c.workspace_id from public.integration_items other
    join public.integration_task_links l on l.item_id=item.id
    where other.connection_id=c.id and ((item.sha is not null and other.sha=item.sha)
     or (item.kind='merge_request' and other.related_merge_request_id=item.external_id)) on conflict do nothing;
    outcome:=case when exists(select 1 from public.integration_task_links where item_id=item.id) then 'processed' else 'unmatched' end;
    if k='merge_request' then
     -- Only a real lifecycle transition drives status; repeated webhooks for the same state change nothing.
     new_state:=p_event->>'state';
     trig:=case
      when new_state='merged' and prev_state is distinct from 'merged' then 'merged'
      when new_state='closed' and prev_state is distinct from 'closed' then 'closed'
      when new_state='draft' and (prev_state is null or prev_state='closed') then 'draft_opened'
      when new_state='open' and prev_state='draft' then 'ready'
      when new_state='draft' and prev_state='open' then 'converted_to_draft'
      when new_state='open' and (prev_state is null or prev_state='closed') then 'opened'
      when new_state='open' and prev_state='open' and coalesce((p_event->>'pushed')::boolean,false) then 'pushed'
      else null end;
     if trig is not null then
      cfg:=private.git_automation_config(c.project_id);
      if branch_subtask is not null then
        perform private.apply_subtask_git_automation(item.id,branch_subtask,trig,prev_state,cfg);
      elsif branch_subtask_key is null and trig<>'converted_to_draft' then
        if trig='merged' then ids:=private.git_completion_tasks(cfg->>'completion',cfg->>'multiple',item.id);
        else
          select coalesce(array_agg(l.task_id),'{}'::uuid[]) into ids from public.integration_task_links l
          where l.item_id=item.id and l.subtask_id is null;
        end if;
        perform private.apply_git_automation(c,cfg,trig,item.id::text,ids,item.external_id,item.url);
      end if;
     end if;
    end if;
   end if;
  end if;
 end if;
 insert into public.integration_deliveries(connection_id,delivery_id,digest,project_id,workspace_id,outcome) values(c.id,p_delivery,p_digest,c.project_id,c.workspace_id,outcome);
 update public.integration_connections set last_received_at=now(),last_outcome=outcome where id=c.id;
 return outcome;
end $function$;

CREATE OR REPLACE FUNCTION public.poker_command(operation_id uuid, task_id uuid, action text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who uuid:=(select auth.uid()); t public.tasks; s public.poker_sessions; receipt private.poker_receipts;
  request jsonb:=jsonb_build_object('taskId',task_id,'action',action,'payload',payload);
  members uuid[]; chosen integer;
begin
  if operation_id is null or not private.is_active_member() then raise exception 'active account required' using errcode='42501',detail='{"reason":"inactive"}'; end if;
  perform 1 from public.profiles where id=who for update;
  select * into t from public.tasks where id=poker_command.task_id for update;
  if not found or not private.is_project_member(t.project_id) then raise exception 'task unavailable' using errcode='42501',detail='{"reason":"task_unavailable"}'; end if;
  select * into receipt from private.poker_receipts where actor=who and poker_receipts.operation_id=poker_command.operation_id;
  if found then
    if receipt.request is distinct from request then raise exception 'operation id reused' using errcode='22023',detail='{"reason":"operation_reused"}'; end if;
    return public.poker_snapshot(receipt.session_id);
  end if;
  if exists(select 1 from public.projects where id=t.project_id and status='buried') or
     exists(select 1 from public.sprints where id=t.sprint_id and status='done') then raise exception 'task is read only' using errcode='P0001',detail='{"reason":"read_only"}'; end if;
  if action='open' then
    select * into s from public.poker_sessions where poker_sessions.task_id=t.id and status in ('voting','revealed') for update;
    if not found then
      -- Only developers estimate. Supervisors watch and run the session (can_control), but never vote.
      select coalesce(array_agg(m.user_id order by m.user_id),'{}') into members from public.project_members m
        join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=t.project_id and m.role='developer';
      insert into public.poker_sessions(task_id,project_id,created_by,participant_ids) values(t.id,t.project_id,who,members) returning * into s;
    end if;
  else
    select * into s from public.poker_sessions where id=(payload->>'sessionId')::uuid and poker_sessions.task_id=t.id for update;
    if not found or s.status not in ('voting','revealed') or (payload->>'round')::integer is distinct from s.round then
      raise sqlstate 'PT409' using message='session changed',detail='{"reason":"session_changed"}';
    end if;
    if action='vote' then
      chosen:=(payload->>'points')::integer;
      -- participant_ids holds developers only, so a supervisor's vote is refused here.
      if s.status<>'voting' or not (who=any(s.participant_ids)) or chosen is null or chosen not in (1,2,3,5,8,13) then raise exception 'invalid vote' using errcode='22023',detail='{"reason":"invalid_vote"}'; end if;
      insert into private.poker_votes(session_id,round,user_id,points) values(s.id,s.round,who,chosen)
        on conflict(session_id,round,user_id) do update set points=excluded.points;
    else
      if s.created_by<>who and not private.can_manage_project(s.project_id) then raise exception 'host or supervisor required' using errcode='42501',detail='{"reason":"control_required"}'; end if;
      if (payload->>'revision')::integer is distinct from s.revision then raise sqlstate 'PT409' using message='session changed',detail='{"reason":"session_changed"}'; end if;
      if action='reveal' then
        if s.status<>'voting' then raise exception 'already revealed' using errcode='P0001',detail='{"reason":"already_revealed"}'; end if;
        if not coalesce((payload->>'allowEarly')::boolean,false) and exists(
          select 1 from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded
          where m.project_id=s.project_id and m.user_id=any(s.participant_ids) and not exists(
            select 1 from private.poker_votes v where v.session_id=s.id and v.round=s.round and v.user_id=m.user_id)) then
          raise exception 'confirm early reveal' using errcode='P0001',detail='{"reason":"confirm_early"}';
        end if;
        s.status:='revealed';
      elsif action='restart' then
        s.status:='voting';s.round:=s.round+1;
        -- A new round re-reads who may vote: developers as they are now.
        select coalesce(array_agg(m.user_id order by m.user_id),'{}') into s.participant_ids from public.project_members m
          join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=s.project_id and m.role='developer';
      elsif action='cancel' then s.status:='cancelled';
      elsif action='approve' then
        chosen:=(payload->>'points')::integer;
        if s.status<>'revealed' or chosen is null or chosen not in (1,2,3,5,8,13) then raise exception 'reveal before approval' using errcode='P0001',detail='{"reason":"reveal_first"}'; end if;
        if (payload->>'taskRevision')::integer is distinct from t.revision then raise sqlstate 'PT409' using message='task changed',detail='{"reason":"task_changed"}'; end if;
        -- Points are public metadata. Preserve ciphertext bytes and their authenticated field revisions.
        -- The codec explicitly permits a field revision below the enclosing row revision.
        update public.tasks set points=chosen,revision=revision+1 where id=t.id;
        if chosen is distinct from t.points then
          insert into public.activity(task_id,actor_id,kind,meta) values(t.id,who,'points',jsonb_build_object('points',chosen));
        end if;
        s.status:='closed';
      else raise exception 'invalid poker action' using errcode='22023'; end if;
    end if;
    update public.poker_sessions set status=s.status,round=s.round,participant_ids=s.participant_ids,revision=revision+1,updated_at=now() where id=s.id;
  end if;
  insert into private.poker_receipts(actor,operation_id,request,session_id) values(who,operation_id,request,s.id);
  return public.poker_snapshot(s.id);
end $function$;

CREATE OR REPLACE FUNCTION public.poker_snapshot(session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.poker_sessions; who uuid:=(select auth.uid()); participants jsonb;
begin
  select * into s from public.poker_sessions where id=session_id;
  if not found or not private.is_project_member(s.project_id) then raise exception 'session unavailable' using errcode='42501',detail='{"reason":"session_unavailable"}'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('userId',m.user_id,'hasVoted',v.user_id is not null,
    'value',case when s.status in ('revealed','closed') or m.user_id=who then v.points else null end) order by m.user_id),'[]')
    into participants from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded
    left join private.poker_votes v on v.session_id=s.id and v.round=s.round and v.user_id=m.user_id
    where m.project_id=s.project_id and m.user_id=any(s.participant_ids);
  return to_jsonb(s) || jsonb_build_object('participants',participants,'can_control',s.created_by=who or private.can_manage_project(s.project_id));
end $function$;

CREATE OR REPLACE FUNCTION public.confirm_project_invitation_added(p_id uuid)
 RETURNS public.project_invitations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare inv public.project_invitations;
begin
 select * into inv from public.project_invitations where id=p_id for update;
 if not found or not private.can_manage_project(inv.project_id) then raise exception 'project manager required' using errcode='42501'; end if;
 if inv.status<>'accepted' or not exists(select 1 from public.project_members where project_id=inv.project_id and user_id=inv.invitee_id) then raise exception 'invitation not ready' using errcode='P0001',detail='{"reason":"invitation_not_ready"}'; end if;
 update public.project_invitations set status='added',updated_at=now() where id=p_id returning * into inv;
 return inv;
end $function$;

CREATE OR REPLACE FUNCTION public.approve_identity_reset(p_approver uuid, p_target uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare expiry timestamptz:=now()+interval '24 hours';
begin
  if not exists(select 1 from public.profiles where id=p_approver and active and is_super_admin) then raise exception 'super administrator required' using errcode='42501'; end if;
  if not exists(select 1 from public.user_keys k join public.profiles p on p.id=k.user_id where k.user_id=p_target and k.directory is not null and p.active) then
    raise exception 'target has no device-authority account' using errcode='P0001',detail='{"reason":"no_encryption_account"}'; end if;
  insert into private.identity_reset_approvals(user_id,approved_by,expires_at) values(p_target,p_approver,expiry)
    on conflict(user_id) do update set approved_by=excluded.approved_by,approved_at=now(),expires_at=excluded.expires_at,used_at=null;
  insert into private.admin_audit_log(actor,action,target) values(p_approver,'identity-reset-approved',p_target);
  return expiry;
end $function$;

CREATE OR REPLACE FUNCTION public.commit_device_directory_verified(acting_user uuid, operation_id uuid, expected_root text, expected_directory text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who uuid:=acting_user; prior public.user_keys; receipt private.security_operations; appr private.identity_reset_approvals;
  d jsonb:=payload->'directory'; entry jsonb; existing public.user_devices; result jsonb;
begin
  if who is null or not exists(select 1 from public.profiles p where p.id=who and p.active and p.onboarded) then raise exception 'active account required'; end if;
  -- The profile lock serializes first enrollment as well as subsequent operations.
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=commit_device_directory_verified.operation_id;
  if found then
    if receipt.kind<>'directory' or receipt.request is distinct from jsonb_build_array(expected_root,expected_directory,payload) then raise exception 'operation id reused'; end if;
    return receipt.result;
  end if;
  select * into prior from public.user_keys where user_id=who for update;
  if prior.identity_public_key is distinct from expected_root or prior.directory->>'signature' is distinct from expected_directory then raise sqlstate 'PT409' using message='device directory changed'; end if;
  -- Replacing the root key of an account that already has a device directory is an identity reset:
  -- a stolen login must not be able to do it alone, so it needs a one-time super-administrator approval.
  if prior.directory is not null and prior.identity_public_key is distinct from payload->>'root' then
    select * into appr from private.identity_reset_approvals where user_id=who for update;
    if not found or appr.used_at is not null or appr.expires_at<=now() then raise exception 'identity reset requires administrator approval' using errcode='P0001',detail='{"reason":"admin_approval_required"}'; end if;
    update private.identity_reset_approvals set used_at=now() where user_id=who;
    insert into private.admin_audit_log(actor,action,target) values(who,'identity-reset-used',who);
  end if;
  if d->>'userId' is distinct from who::text or d->>'rootKey' is distinct from payload->>'root'
    or d->>'schema' is distinct from '1' or jsonb_typeof(d->'devices') is distinct from 'array'
    or coalesce(length(d->>'signature'),0)=0 or jsonb_array_length(d->'devices')>256 then raise exception 'invalid directory'; end if;
  if prior.directory is not null and prior.identity_public_key=payload->>'root' then
    if (d->>'revision')::bigint <> (prior.directory->>'revision')::bigint+1 or d->>'previous' is distinct from prior.directory->>'signature' then raise sqlstate 'PT409' using message='directory revision mismatch'; end if;
    if (d->>'revocationEpoch')::bigint is distinct from
      ((prior.directory->>'revocationEpoch')::bigint + case when exists(
        select 1 from jsonb_array_elements(d->'devices') n
        where n->>'revoked'='true' and not exists(
          select 1 from jsonb_array_elements(prior.directory->'devices') o
          where o->>'id'=n->>'id' and o->>'revoked'='true')) then 1 else 0 end)
      then raise exception 'invalid revocation epoch'; end if;
  elsif (d->>'revision')::bigint is distinct from 1 then raise exception 'new root starts at revision one'; end if;
  if (prior.directory is null or prior.identity_public_key is distinct from payload->>'root')
    and (d->>'revocationEpoch')::bigint is distinct from 0 then raise exception 'new root starts at revocation epoch zero'; end if;
  if prior.identity_public_key is not null and
    (prior.identity_public_key is distinct from payload->>'root' or (d->>'revocationEpoch')::bigint>coalesce((prior.directory->>'revocationEpoch')::bigint,0))
    and prior.operation_revision is distinct from (payload->>'expectedHistoryRevision')::bigint
    then raise sqlstate 'PT409' using message='signed history changed; collect and authorize revocation again'; end if;
  if exists(select 1 from jsonb_array_elements(d->'devices') x group by x->>'id' having count(*)>1) then raise exception 'duplicate device'; end if;
  if payload->'device' is not null and payload->'device'<>'null'::jsonb then
    insert into public.user_devices(device_id,user_id,public_key,signing_public_key,label,status)
      values((payload->'device'->>'id')::uuid,who,payload->'device'->>'publicKey',payload->'device'->>'signingPublicKey',coalesce(payload->'device'->>'label',''),'pending')
      on conflict(device_id) do nothing;
  end if;
  for existing in select * from public.user_devices where user_id=who for update loop
    select x into entry from jsonb_array_elements(d->'devices') x where x->>'id'=existing.device_id::text;
    if entry is null then
      if existing.status='active' or existing.status='revoked' then raise exception 'directory must retain device tombstones'; end if;
      continue;
    end if;
    if entry->>'encryptionKey' is distinct from existing.public_key
      or (existing.signing_public_key is not null and entry->>'signingKey' is distinct from existing.signing_public_key)
      or jsonb_typeof(entry->'revoked') is distinct from 'boolean' then raise exception 'device identity mismatch'; end if;
    if existing.status='revoked' and not (entry->>'revoked')::boolean then raise exception 'revoked device cannot return'; end if;
    if existing.status<>'revoked' then
      update public.user_devices set status=case when (entry->>'revoked')::boolean then 'revoked' else 'active' end,
        signing_public_key=entry->>'signingKey',wrapped_identity=null,signature=null where device_id=existing.device_id;
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(d->'devices') x where not exists(select 1 from public.user_devices u where u.device_id=(x->>'id')::uuid and u.user_id=who)) then raise exception 'unknown directory device'; end if;
  insert into public.user_keys(user_id,identity_public_key,recovery_public_key,recovery_signature,directory)
    values(who,payload->>'root',payload->>'recoveryPublic',payload->>'recoverySignature',d)
    on conflict(user_id) do update set identity_public_key=excluded.identity_public_key,recovery_public_key=excluded.recovery_public_key,recovery_signature=excluded.recovery_signature,directory=excluded.directory;
  insert into public.user_recovery(user_id,wrapped_identity) values(who,payload->>'wrappedRecovery')
    on conflict(user_id) do update set wrapped_identity=excluded.wrapped_identity;
  if prior.identity_public_key is distinct from payload->>'root' and prior.identity_public_key is not null then
    -- Keep recovery envelopes and retained historical signatures. Recovery authority
    -- certifies their exact digests; deleting them here would make crashes lose keys.
    delete from public.project_key_grants where recipient_user_id=who and recipient_device_id<>'recovery';
    update public.projects set rotation_required=true where encrypted and id in(select project_id from public.project_members where user_id=who);
  end if;
  result:=jsonb_build_object('directory',d);
  insert into private.security_operations(actor,operation_id,kind,request,result) values(who,operation_id,'directory',jsonb_build_array(expected_root,expected_directory,payload),result);
  return result;
end $function$;

CREATE OR REPLACE FUNCTION private.commit_workspace_project(operation_id uuid, payload jsonb, w uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who uuid:=(select auth.uid()); pid uuid:=(payload->>'projectId')::uuid;
  prior public.projects; patched public.projects; receipt private.security_operations;
  m jsonb:=payload->'policy'; member_id uuid; g jsonb; directory jsonb;
  is_new boolean; removed boolean; required_epoch integer; result jsonb; device jsonb;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=commit_workspace_project.operation_id;
  if found then
    if receipt.kind<>'project' or receipt.request is distinct from payload then raise exception 'operation id reused'; end if;
    return receipt.result;
  end if;
  select * into prior from public.projects where id=pid for update;
  is_new:=not found;
  if not is_new then
    if not private.can_manage_project(pid) or not coalesce(prior.security_manifest->'supervisors' ? who::text,false) then raise exception 'verified supervisor required'; end if;
    if prior.security_manifest->>'signature' is distinct from payload->>'expectedPolicy' or prior.revision is distinct from (payload->>'expectedRevision')::integer then raise sqlstate 'PT409' using message='project changed'; end if;
  elsif payload->>'expectedPolicy' is not null or (payload->>'expectedRevision')::integer is distinct from 0 then raise sqlstate 'PT409' using message='project missing'; end if;
  if m->>'projectId' is distinct from pid::text or ((is_new or m is distinct from prior.security_manifest) and m->>'signer' is distinct from who::text)
    or jsonb_typeof(m->'members') is distinct from 'array' or jsonb_typeof(m->'supervisors') is distinct from 'array'
    or jsonb_array_length(m->'members')=0 or jsonb_array_length(m->'supervisors')=0
    or exists(select 1 from jsonb_array_elements_text(m->'supervisors') s where not (m->'members' ? s))
    or exists(select 1 from jsonb_array_elements_text(m->'members') x group by x having count(*)>1)
    or (is_new and not (m->'supervisors' ? who::text)) then raise exception 'invalid project policy'; end if;
  if exists(select 1 from jsonb_object_keys(coalesce(payload->'patch','{}')) k where k not in ('name','goal','color','mark','status','status_at','buried_at','gitlab','jira')) then raise exception 'invalid project patch'; end if;
  required_epoch:=(m->>'keyVersion')::integer;
  if required_epoch<1 then raise exception 'invalid key version'; end if;
  removed:=not is_new and exists(select 1 from public.project_members where project_id=pid and not (m->'members' ? user_id::text));
  if not is_new and prior.encrypted and (removed or prior.rotation_required) and required_epoch<>prior.key_version+1 then raise exception 'revocation requires the next key epoch'; end if;
  if not is_new and required_epoch not in (prior.key_version,prior.key_version+1) then raise exception 'invalid key epoch transition'; end if;
  if jsonb_typeof(payload->'grants') is distinct from 'array' then raise exception 'grant list required'; end if;
  for member_id in select value::uuid from jsonb_array_elements_text(m->'members') order by value loop
    if not private.workspace_member(w,member_id) or not exists(select 1 from public.profiles where id=member_id and active and onboarded) then raise exception 'active project members required'; end if;
    if (m->>'encrypted')::boolean then
      select k.directory into directory from public.user_keys k where user_id=member_id for share;
      if directory is null or directory->>'signature' is distinct from payload->'directories'->>member_id::text then raise sqlstate 'PT409' using message='verify the latest member device directories',detail='{"reason":"verify_member_directories"}'; end if;
      if m->'authorities'->member_id::text->>'rootKey' is distinct from directory->>'rootKey'
        or m->'authorities'->member_id::text->>'revocationEpoch' is distinct from directory->>'revocationEpoch'
        then raise exception 'project authority does not match device directory'; end if;
      if not is_new and prior.encrypted and prior.security_manifest->'members' ? member_id::text
        and prior.security_manifest->'authorities'->member_id::text is distinct from m->'authorities'->member_id::text
        and required_epoch<>prior.key_version+1 then raise exception 'authority change requires the next key epoch'; end if;
    end if;
  end loop;
  if is_new then
    if required_epoch<>1 then raise exception 'new project starts at epoch one'; end if;
    insert into public.projects(id,name,created_by,encrypted,key_version,security_manifest,workspace_id)
      values(pid,coalesce(payload->'patch'->>'name',''),who,(m->>'encrypted')::boolean,required_epoch,m,w) returning * into prior;
  end if;
  patched:=jsonb_populate_record(prior,coalesce(payload->'patch','{}'));
  delete from public.project_members where project_id=pid and not (m->'members' ? user_id::text);
  for member_id in select value::uuid from jsonb_array_elements_text(m->'members') loop
    insert into public.project_members(project_id,user_id,role) values(pid,member_id,case when m->'supervisors' ? member_id::text then 'supervisor' else 'developer' end)
      on conflict(project_id,user_id) do update set role=excluded.role;
  end loop;
  for g in select value from jsonb_array_elements(payload->'grants') loop
    if g->>'projectId' is distinct from pid::text or g->>'grantedBy' is distinct from who::text
      or not (m->'members' ? (g->>'recipientUserId')) or (g->>'version')::integer not between 1 and required_epoch
      or coalesce(g->>'signature','') not like 'd2.%' or coalesce(length(g->>'wrappedKey'),0)=0 then raise exception 'invalid grant'; end if;
    select k.directory into directory from public.user_keys k where user_id=(g->>'recipientUserId')::uuid;
    if g->>'recipientDeviceId'<>'recovery' and not exists(select 1 from jsonb_array_elements(directory->'devices') x where x->>'id'=g->>'recipientDeviceId' and x->>'revoked'='false') then raise exception 'grant recipient device is not active'; end if;
    insert into public.project_key_grants(project_id,key_version,recipient_user_id,recipient_device_id,wrapped_key,granted_by,signature)
      values(pid,(g->>'version')::integer,(g->>'recipientUserId')::uuid,g->>'recipientDeviceId',g->>'wrappedKey',who,g->>'signature')
      on conflict(project_id,key_version,recipient_user_id,recipient_device_id) do update set wrapped_key=excluded.wrapped_key,granted_by=excluded.granted_by,signature=excluded.signature;
  end loop;
  if (m->>'encrypted')::boolean then
    for member_id in select value::uuid from jsonb_array_elements_text(m->'members') loop
      if not exists(select 1 from public.project_key_grants where project_id=pid and key_version=required_epoch and recipient_user_id=member_id and recipient_device_id='recovery') then raise exception 'recipient recovery grant missing'; end if;
      select k.directory into directory from public.user_keys k where user_id=member_id;
      for device in select value from jsonb_array_elements(directory->'devices') where value->>'revoked'='false' loop
        if not exists(select 1 from public.project_key_grants where project_id=pid and key_version=required_epoch and recipient_user_id=member_id and recipient_device_id=device->>'id') then raise exception 'recipient device grant missing'; end if;
      end loop;
    end loop;
  end if;
  update public.projects set name=patched.name,goal=patched.goal,color=patched.color,mark=patched.mark,status=patched.status,status_at=patched.status_at,
    buried_at=patched.buried_at,gitlab=patched.gitlab,jira=patched.jira,key_version=required_epoch,security_manifest=m,revision=case when is_new then 1 else prior.revision+1 end
    where id=pid returning revision into required_epoch;
  result:=jsonb_build_object('projectId',pid,'revision',required_epoch,'policy',m);
  insert into private.security_operations(actor,operation_id,kind,request,result) values(who,operation_id,'project',payload,result);
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.manage_workspace_member(w uuid, target uuid, new_role text DEFAULT NULL::text, remove_member boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_role text; old_role text; p record;
begin
 perform 1 from public.workspaces where id=w for update;
 actor_role:=private.workspace_role(w);
 select role into old_role from public.workspace_members where workspace_id=w and user_id=target and status='active' for update;
 if old_role is null or actor_role is null or (actor_role<>'owner' and not(actor_role='admin' and old_role='member' and remove_member)) then raise exception 'forbidden' using errcode='42501'; end if;
 if not remove_member and (new_role is null or new_role not in ('owner','admin','member')) then raise exception 'invalid role' using errcode='22023'; end if;
 if old_role='owner' and (remove_member or new_role<>'owner') and not exists(select 1 from public.workspace_members where workspace_id=w and user_id<>target and role='owner' and status='active' and private.workspace_member(w,user_id)) then raise exception 'last owner' using errcode='P0001',detail='{"reason":"last_owner"}'; end if;
 if remove_member then
   update public.workspace_members set status='removed' where workspace_id=w and user_id=target;
   for p in select id,encrypted from public.projects where workspace_id=w and id in(select project_id from public.project_members where user_id=target) order by id for update loop
     if p.encrypted then
       insert into public.workspace_project_removals(project_id,user_id) values(p.id,target) on conflict do nothing;
       delete from public.project_key_grants where project_id=p.id and recipient_user_id=target;
       update public.projects set rotation_required=true,revision=revision+1 where id=p.id;
     else
       delete from public.project_members where project_id=p.id and user_id=target;
       update public.projects set revision=revision+1 where id=p.id;
     end if;
   end loop;
 else update public.workspace_members set role=new_role where workspace_id=w and user_id=target;
 end if;
 update public.workspaces set revision=revision+1 where id=w;
end $function$;

CREATE OR REPLACE FUNCTION public.revoke_workspace_invitation(w uuid, invitation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'forbidden' using errcode='42501'; end if;
 update public.invitations set status='revoked' where id=invitation_id and workspace_id=w and status='pending'
 and (workspace_role='member' or private.workspace_role(w)='owner');
end $function$;

CREATE OR REPLACE FUNCTION public.rename_workspace(w uuid, workspace_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'workspace admin required' using errcode='42501'; end if;
 update public.workspaces set name=btrim(workspace_name),revision=revision+1 where id=w;
end $function$;

CREATE OR REPLACE FUNCTION private.guard_content_tombstone()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid; current_revision integer; epoch integer;
begin
  if new.table_name in ('tasks','sprints') then
    execute format('select project_id,revision from public.%I where id=$1 for update',new.table_name) into pid,current_revision using new.row_id;
  else
    execute format('select t.project_id,r.revision from public.%I r join public.tasks t on t.id=r.task_id where r.id=$1 for update of r',new.table_name) into pid,current_revision using new.row_id;
  end if;
  if pid is distinct from new.project_id or new.revision is distinct from current_revision+1 then raise sqlstate 'PT409' using message='deleted record changed'; end if;
  select key_version into epoch from public.projects where id=pid for share;
  if not private.valid_envelope(new.envelope,epoch) or new.envelope not like 'e3.%' or split_part(new.envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated deletion required' using errcode='P0001',detail='{"reason":"authenticated_deletion_required"}'; end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION private.require_authenticated_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid; managed boolean;
begin
  if tg_table_name in ('tasks','sprints') then pid:=old.project_id;
  else select project_id into pid from public.tasks where id=old.task_id; end if;
  -- A cascaded parent deletion has its own authenticated tombstone; project erasure is a separate access transition.
  if pid is null or not exists(select 1 from public.projects where id=pid) then return old; end if;
  select encrypted and security_manifest is not null into managed from public.projects where id=pid;
  if managed and not exists(select 1 from public.content_tombstones where table_name=tg_table_name and row_id=old.id and revision=old.revision+1) then raise exception 'authenticated deletion required' using errcode='P0001',detail='{"reason":"authenticated_deletion_required"}'; end if;
  return old;
end $function$;
