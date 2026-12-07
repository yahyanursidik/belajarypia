create or replace function public.admin_publish_admission_pretest(
  p_program_id uuid, p_expected_id uuid, p_expected_retired_at timestamptz, p_config jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  program public.programs%rowtype;
  previous public.admission_pretests%rowtype;
  version public.admission_pretests%rowtype;
  item jsonb;
  question_number bigint;
  questions jsonb;
  passing_score integer;
begin
  if not public.can_manage_admission_pretest(p_program_id) then
    raise exception 'Anda tidak memiliki akses ke pre-test program ini.';
  end if;
  select * into program from public.programs where id = p_program_id for update;
  if not found then raise exception 'Program tidak ditemukan.'; end if;
  select * into previous from public.admission_pretests where program_id = p_program_id order by published_at desc, id desc limit 1;
  if previous.id is distinct from p_expected_id or previous.retired_at is distinct from p_expected_retired_at then
    raise exception 'Pre-test sudah berubah. Muat ulang pengaturan sebelum menyimpan.';
  end if;

  if p_config is null then
    if previous.id is null or previous.retired_at is not null then raise exception 'Tidak ada pre-test aktif.'; end if;
    update public.admission_pretests set retired_at = clock_timestamp() where id = previous.id returning * into version;
  else
    if program.feature_flags->>'use_direct_enrollment' = 'true' then
      raise exception 'Pilih Formulir & review di pengaturan pendaftaran sebelum menerbitkan pre-test.';
    end if;
    if jsonb_typeof(p_config) is distinct from 'object'
      or jsonb_typeof(p_config->'title') is distinct from 'string'
      or length(btrim(p_config->>'title')) not between 1 and 120
      or length(coalesce(p_config->>'instructions','')) > 2000
      or coalesce(p_config->>'purpose','') not in ('diagnostic','selection')
      or jsonb_typeof(p_config->'questions') is distinct from 'array' then
      raise exception 'Lengkapi judul, tujuan, dan soal pre-test.';
    end if;
    if p_config->>'purpose' = 'selection' then
      if coalesce(p_config->>'passing_score','') !~ '^[1-9][0-9]{0,2}$'
        or (p_config->>'passing_score')::integer not between 1 and 100 then
        raise exception 'Nilai minimum harus bilangan bulat dari 1 sampai 100.';
      end if;
      passing_score := (p_config->>'passing_score')::integer;
    end if;
    if jsonb_array_length(p_config->'questions') = 0 then
      raise exception 'Tambahkan sedikitnya satu soal pre-test.';
    end if;
    for item, question_number in
      select q.value, q.n from jsonb_array_elements(p_config->'questions') with ordinality q(value,n)
    loop
      if jsonb_typeof(item) is distinct from 'object'
        or jsonb_typeof(item->'prompt') is distinct from 'string'
        or length(btrim(item->>'prompt')) not between 1 and 1500
        or length(coalesce(item->>'topic', '')) > 100
        or coalesce(item->>'points', '') !~ '^[1-9][0-9]{0,2}$'
        or (item->>'points')::integer not between 1 and 100
        or jsonb_typeof(item->'options') is distinct from 'array' then
        raise exception 'Periksa soal ke-%. Isi pertanyaan, pilihan jawaban, dan bobot dari 1 sampai 100.', question_number;
      end if;
      if jsonb_array_length(item->'options') not between 2 and 5
        or coalesce(item->>'correct', '') !~ '^[0-4]$'
        or (item->>'correct')::integer >= jsonb_array_length(item->'options')
        or exists (select 1 from jsonb_array_elements(item->'options') o
          where jsonb_typeof(o) <> 'string' or length(btrim(o #>> '{}')) not between 1 and 400)
        or (select count(*) <> count(distinct lower(btrim(o))) from jsonb_array_elements_text(item->'options') o) then
        raise exception 'Periksa soal ke-%. Isi 2 sampai 5 pilihan berbeda dan tentukan kunci jawaban.', question_number;
      end if;
    end loop;

    select jsonb_agg(jsonb_build_object(
      'prompt', btrim(q.value->>'prompt'), 'topic', btrim(coalesce(q.value->>'topic', '')),
      'points', (q.value->>'points')::integer, 'correct', (q.value->>'correct')::integer,
      'options', (select jsonb_agg(btrim(o.value) order by o.n)
        from jsonb_array_elements_text(q.value->'options') with ordinality o(value,n))
    ) order by q.n) into questions
      from jsonb_array_elements(p_config->'questions') with ordinality q(value,n);
    update public.admission_pretests set retired_at = clock_timestamp() where program_id = p_program_id and retired_at is null;
    insert into public.admission_pretests(program_id,title,instructions,purpose,passing_score,questions)
      values (p_program_id,btrim(p_config->>'title'),btrim(coalesce(p_config->>'instructions','')),
        p_config->>'purpose',passing_score,questions) returning * into version;
  end if;
  insert into public.audit_logs(user_id,action,entity_type,entity_id,details)
    values(auth.uid(), case when p_config is null then 'admission.pretest.retire' else 'admission.pretest.publish' end,
      'admission_pretest',version.id,jsonb_build_object('program_id',p_program_id,'purpose',version.purpose));
  return to_jsonb(version);
end;
$$;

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
begin
  if p_access_key ~ '^[a-f0-9]{64}$' then
    access_digest := encode(sha256(convert_to(p_access_key, 'UTF8')), 'hex');
  end if;
  select c.* into choice from public.applicant_program_choices c
    join public.applicants a on a.id = c.applicant_id
    join public.admission_pretest_assignments s on s.choice_id = c.id
    where c.program_id = p_program_id and (p_choice_id is null or c.id = p_choice_id)
      and ((auth.uid() = a.submitted_by_user_id and exists (select 1 from public.profiles where id = auth.uid() and status = 'active'))
        or (a.submitted_by_user_id is null and s.access_hash = access_digest))
    order by c.created_at desc, c.id desc limit 1 for update of c;
  if not found then return null; end if;
  select * into assignment from public.admission_pretest_assignments where choice_id = choice.id for update;
  -- Recheck the receipt after locking, in case an administrator replaced it.
  if not exists (select 1 from public.applicants where id = choice.applicant_id and submitted_by_user_id = auth.uid())
    and (access_digest is null or assignment.access_hash is distinct from access_digest) then return null; end if;
  select * into version from public.admission_pretests where id = assignment.pretest_id;
  question_count := jsonb_array_length(version.questions);
  select p.name into program_name from public.programs p where p.id = choice.program_id;
  can_work := choice.review_status in ('submitted','under_review','revision_requested')
    and assignment.status in ('pending','in_progress');

  if p_action in ('save','submit') and can_work then
    if assignment.updated_at is distinct from p_expected_at then
      raise exception 'Draf pre-test sudah berubah. Muat ulang untuk melanjutkan.';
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
      update public.admission_pretest_assignments set status = outcome, score = result_score, draft = '{}', updated_at = clock_timestamp()
        where choice_id = choice.id returning * into assignment;
      insert into public.audit_logs(user_id,action,entity_type,entity_id,details)
        values(auth.uid(),'admission.pretest.submit','applicant_program_choice',choice.id,
          jsonb_build_object('program_id',choice.program_id,'attempt_no',assignment.attempt_no,'status',outcome));
      can_work := false;
    else
      update public.admission_pretest_assignments set draft = p_answers, status = 'in_progress', updated_at = clock_timestamp()
        where choice_id = choice.id returning * into assignment;
    end if;
  elsif p_action = 'view' or (p_action = 'submit' and assignment.score is not null) then
    null;
  else
    raise exception 'Pengerjaan pre-test ini sudah ditutup.';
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
    'status',case when assignment.score is not null and result_mode = 'hidden' then 'completed' else assignment.status end,
    'score',case when result_mode <> 'hidden' then assignment.score end,
    'submitted',assignment.score is not null,'result_mode',result_mode,'report',report,
    'attempt_no',assignment.attempt_no,'updated_at',assignment.updated_at);
end;
$$;
