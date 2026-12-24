-- Keep the existing six-argument RPC and old save/submit clients working.
-- Neither column is in the column-level SELECT grant for the admin queue.
alter table public.admission_pretest_assignments
  add column draft_index integer check (draft_index >= 0),
  add column draft_sync jsonb;

-- A new link or attempt, including a retry by an admin, invalidates queued work.
create function public.reset_admission_pretest_sync() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.draft_sync := null;
  if new.attempt_no is distinct from old.attempt_no then new.draft_index := null; end if;
  return new;
end;
$$;
revoke all on function public.reset_admission_pretest_sync() from public, anon, authenticated;
create trigger reset_admission_pretest_sync before update of access_hash, attempt_no
  on public.admission_pretest_assignments for each row execute function public.reset_admission_pretest_sync();

create or replace function public.admission_pretest_candidate(
  p_program_id uuid, p_choice_id uuid, p_access_key text, p_action text, p_answers jsonb, p_expected_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  assignment public.admission_pretest_assignments%rowtype;
  version public.admission_pretests%rowtype;
  choice public.applicant_program_choices%rowtype;
  access_digest text;
  program_name text;
  can_work boolean;
  questions jsonb;
  question_count integer;
  result_score numeric(5,2);
  outcome text;
  result_mode text;
  report jsonb;
  position_index integer;
  owner_id uuid;
  background boolean := p_action = 'sync';
  request_ticket boolean := p_action in ('view','autosave') and p_answers->'background_sync' = 'true'::jsonb;
  ticket jsonb;
begin
  if p_access_key ~ '^[a-f0-9]{64}$' then
    access_digest := encode(sha256(convert_to(p_access_key, 'UTF8')), 'hex');
  end if;
  select c.* into choice from public.applicant_program_choices c
    join public.applicants a on a.id = c.applicant_id
    join public.admission_pretest_assignments s on s.choice_id = c.id
    where c.program_id = p_program_id and (p_choice_id is null or c.id = p_choice_id)
      and ((background and c.id = p_choice_id and s.draft_sync->>'token' = p_access_key)
        or (not background and ((auth.uid() = a.submitted_by_user_id and exists (select 1 from public.profiles where id = auth.uid() and status = 'active'))
        or (a.submitted_by_user_id is null and s.access_hash = access_digest))))
    order by c.created_at desc, c.id desc limit 1 for update of c;
  if not found then return null; end if;
  select * into assignment from public.admission_pretest_assignments where choice_id = choice.id for update;
  select submitted_by_user_id into owner_id from public.applicants where id = choice.applicant_id;
  -- Recheck after locking. A background ticket is write-only for one revision. It
  -- cannot open the test, submit answers, fetch a result or obtain another ticket.
  if background then
    if assignment.draft_sync is null or p_access_key is null
      or assignment.draft_sync->>'token' is distinct from p_access_key
      or (assignment.draft_sync->>'expires_at')::timestamptz <= clock_timestamp()
      or (assignment.draft_sync->>'owner')::uuid is distinct from owner_id
      or (owner_id is not null and not exists (select 1 from public.profiles where id = owner_id and status = 'active'))
      then return null; end if;
  elsif (owner_id is null or owner_id is distinct from auth.uid())
    and (access_digest is null or assignment.access_hash is distinct from access_digest) then return null; end if;
  select * into version from public.admission_pretests where id = assignment.pretest_id;
  question_count := jsonb_array_length(version.questions);
  select p.name into program_name from public.programs p where p.id = choice.program_id;
  can_work := choice.review_status in ('submitted','under_review','revision_requested')
    and assignment.status in ('pending','in_progress');

  if can_work and request_ticket then
    if p_action = 'view' then ticket := assignment.draft_sync; end if;
    if ticket is null or (ticket->>'expires_at')::timestamptz < clock_timestamp() + interval '1 hour'
        or (ticket->>'owner')::uuid is distinct from owner_id then
      ticket := jsonb_build_object('token',gen_random_uuid(),'owner',owner_id,'expires_at',clock_timestamp() + interval '24 hours');
      if p_action = 'view' then
        update public.admission_pretest_assignments set draft_sync = ticket where choice_id = choice.id;
      end if;
    end if;
  end if;

  if p_action in ('save','autosave','sync','submit') and can_work then
    if assignment.updated_at is distinct from p_expected_at then
      raise exception 'Draf pre-test sudah berubah. Muat ulang untuk melanjutkan.';
    end if;
    if p_action in ('autosave','sync') then
      if jsonb_typeof(p_answers->'index') is distinct from 'number' or (p_answers->>'index') !~ '^(0|[1-9][0-9]{0,8})$' then
        raise exception 'Nomor soal tidak valid.';
      end if;
      position_index := (p_answers->>'index')::integer;
      if position_index >= question_count then raise exception 'Nomor soal tidak valid.'; end if;
      p_answers := p_answers->'answers';
    end if;
    -- A canonical answer contains the decimal question index and one option digit.
    if jsonb_typeof(p_answers) is distinct from 'object'
      or octet_length(p_answers::text) > greatest(4000::bigint, 2 + question_count::bigint * (length((question_count - 1)::text) + 7)) then
      raise exception 'Jawaban pre-test tidak valid.';
    end if;
    if exists (
      select 1 from jsonb_each(p_answers) a
      left join jsonb_array_elements(version.questions) with ordinality q(item, n) on a.key = (q.n - 1)::text
      where q.n is null or jsonb_typeof(a.value) <> 'number' or (a.value #>> '{}') !~ '^[0-4]$'
        or not exists (select 1 from jsonb_array_elements(q.item->'options') with ordinality o(opt, n)
          where to_jsonb(o.n - 1) = a.value)
    ) then raise exception 'Soal atau pilihan jawaban tidak valid.'; end if;

    if p_action in ('autosave','sync') and exists (
      select 1 from jsonb_object_keys(assignment.draft) k where not (p_answers ? k)
    ) then raise exception 'Jawaban yang tersimpan tidak boleh hilang.'; end if;

    if p_action = 'submit' then
      if (select count(*) from jsonb_object_keys(p_answers)) <> question_count then
        raise exception 'Jawab semua soal sebelum mengirim pre-test.';
      end if;
      select round(100.0 * sum(case when p_answers->((n - 1)::text) = item->'correct' then (item->>'points')::integer else 0 end)
        / sum((item->>'points')::integer), 2) into result_score
        from jsonb_array_elements(version.questions) with ordinality q(item,n);
      outcome := case when version.purpose = 'diagnostic' then 'completed'
        when result_score >= version.passing_score then 'passed' else 'below_minimum' end;
      insert into public.admission_pretest_attempts(choice_id,attempt_no,answers,score,status)
        values(choice.id,assignment.attempt_no,p_answers,result_score,outcome);
      update public.admission_pretest_assignments set status = outcome, score = result_score, draft = '{}', draft_sync = null, draft_index = null, updated_at = clock_timestamp()
        where choice_id = choice.id returning * into assignment;
      insert into public.audit_logs(user_id,action,entity_type,entity_id,details)
        values(auth.uid(),'admission.pretest.submit','applicant_program_choice',choice.id,
          jsonb_build_object('program_id',choice.program_id,'attempt_no',assignment.attempt_no,'status',outcome));
      can_work := false;
    else
      update public.admission_pretest_assignments set draft = p_answers, draft_index = position_index,
        draft_sync = ticket, status = 'in_progress', updated_at = clock_timestamp()
        where choice_id = choice.id returning * into assignment;
      if background then return jsonb_build_object('saved',true); end if;
    end if;
  elsif p_action = 'view' or (p_action = 'submit' and assignment.score is not null) then
    null;
  else
    raise exception 'Pengerjaan pre-test ini sudah ditutup.';
  end if;

  -- No need to download all 80/200 questions on every autosave.
  if p_action = 'autosave' then
    return jsonb_build_object('choice_id',choice.id,'attempt_no',assignment.attempt_no,'updated_at',assignment.updated_at,
      'draft_index',position_index,'sync_token',ticket->'token');
  end if;

  if can_work then
    select jsonb_agg(jsonb_build_object('prompt',item->'prompt','topic',item->'topic','options',item->'options') order by n)
      into questions from jsonb_array_elements(version.questions) with ordinality q(item,n);
  end if;
  select mode into result_mode from public.admission_pretest_result_settings where program_id = choice.program_id;
  result_mode := coalesce(result_mode, 'score');
  if assignment.score is not null and result_mode = 'report' then
    with graded as (
      select q.n, coalesce(nullif(btrim(q.item->>'topic'), ''), 'Umum') as label,
        (q.item->>'points')::integer as points, a.answers->((q.n - 1)::text) = q.item->'correct' as correct
      from public.admission_pretest_attempts a
      cross join lateral jsonb_array_elements(version.questions) with ordinality q(item,n)
      where a.choice_id = assignment.choice_id and a.attempt_no = assignment.attempt_no
    ), topics as (
      select min(n) as first_question, (array_agg(label order by n))[1] as label,
        sum(points)::integer as total, coalesce(sum(points) filter (where correct), 0)::integer as earned,
        count(*) filter (where correct) as correct_count
      from graded group by lower(label)
    )
    select jsonb_build_object('correct_count', sum(correct_count)::integer,
      'topics', jsonb_agg(jsonb_build_object('label',label,'earned',earned,'total',total) order by first_question))
    into report from topics having count(*) > 0;
  end if;

  return jsonb_build_object('choice_id',choice.id,'program_name',program_name,'title',version.title,
    'purpose',version.purpose,'passing_score',version.passing_score,'instructions',version.instructions,
    'questions',questions,'question_count',question_count,'can_work',can_work,
    'answers',case when can_work then assignment.draft end,
    'draft_index',case when can_work then assignment.draft_index end,'sync_token',ticket->'token',
    'status',case when assignment.score is not null and result_mode = 'hidden' then 'completed' else assignment.status end,
    'score',case when result_mode <> 'hidden' then assignment.score end,
    'submitted',assignment.score is not null,'result_mode',result_mode,'report',report,
    'attempt_no',assignment.attempt_no,'updated_at',assignment.updated_at);
end;
$$;
