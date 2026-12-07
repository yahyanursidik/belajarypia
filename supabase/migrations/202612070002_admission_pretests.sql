create table public.admission_pretests (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete cascade,
  title text not null,
  instructions text not null default '',
  purpose text not null check (purpose in ('selection', 'diagnostic')),
  passing_score integer check (passing_score between 1 and 100),
  questions jsonb not null,
  published_at timestamptz not null default clock_timestamp(),
  retired_at timestamptz,
  check ((purpose = 'selection') = (passing_score is not null))
);
create unique index admission_pretests_active_program_idx on public.admission_pretests(program_id) where retired_at is null;
create index admission_pretests_program_history_idx on public.admission_pretests(program_id, published_at desc);

create table public.admission_pretest_assignments (
  choice_id uuid primary key references public.applicant_program_choices(id) on delete cascade,
  pretest_id uuid not null references public.admission_pretests(id),
  purpose text not null check (purpose in ('selection', 'diagnostic')),
  access_hash text check (access_hash ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending' check (status in ('pending','in_progress','passed','below_minimum','completed')),
  score numeric(5,2),
  attempt_no integer not null default 1,
  draft jsonb not null default '{}',
  updated_at timestamptz not null default clock_timestamp()
);
create unique index admission_pretest_access_hash_idx on public.admission_pretest_assignments(access_hash) where access_hash is not null;
create index admission_pretest_assignments_version_idx on public.admission_pretest_assignments(pretest_id);

create table public.admission_pretest_attempts (
  choice_id uuid not null references public.admission_pretest_assignments(choice_id) on delete cascade,
  attempt_no integer not null,
  answers jsonb not null,
  score numeric(5,2) not null check (score between 0 and 100),
  status text not null check (status in ('passed','below_minimum','completed')),
  submitted_at timestamptz not null default clock_timestamp(),
  primary key (choice_id, attempt_no)
);

alter table public.admission_pretests enable row level security;
alter table public.admission_pretest_assignments enable row level security;
alter table public.admission_pretest_attempts enable row level security;
revoke all on public.admission_pretests, public.admission_pretest_assignments, public.admission_pretest_attempts from public, anon, authenticated;

create function public.can_manage_admission_pretest(p_program_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles where id = auth.uid() and status = 'active'
  ) and (public.is_super_admin() or (public.has_role('admin') and public.can_access_program(p_program_id)));
$$;
revoke all on function public.can_manage_admission_pretest(uuid) from public, anon, authenticated;
grant execute on function public.can_manage_admission_pretest(uuid) to authenticated;

grant select (choice_id, purpose, status, score) on public.admission_pretest_assignments to authenticated;
create policy admission_pretest_admin_queue on public.admission_pretest_assignments for select to authenticated using (
  exists (select 1 from public.applicant_program_choices c
    where c.id = choice_id and public.can_manage_admission_pretest(c.program_id))
);

create function public.assign_admission_pretest() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.admission_pretest_assignments(choice_id, pretest_id, purpose)
    select new.id, t.id, t.purpose from public.admission_pretests t
    where t.program_id = new.program_id and t.retired_at is null;
  return new;
end;
$$;
-- Submission holds a share lock on the program, so it sees one published version.
create trigger assign_admission_pretest after insert on public.applicant_program_choices
for each row when (new.registration_form_id is not null) execute function public.assign_admission_pretest();

create function public.guard_pretest_registration_mode() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.feature_flags->>'use_direct_enrollment' = 'true' and exists (
    select 1 from public.admission_pretests where program_id = new.id and retired_at is null
  ) then
    raise exception 'Nonaktifkan pre-test sebelum mengubah program ke Daftar langsung.';
  end if;
  return new;
end;
$$;
create trigger guard_pretest_registration_mode before update of feature_flags on public.programs
for each row execute function public.guard_pretest_registration_mode();

create or replace function public.enforce_admission_selection() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.review_status in ('draft', 'revision_requested', 'rejected') then
    new.selection_approved_at := null;
  end if;
  if new.review_status = 'accepted' and new.selection_required and new.selection_approved_at is null then
    raise exception 'Luluskan tahap seleksi sebelum menerima pendaftar.';
  end if;
  if (new.selection_approved_at is not null and old.selection_approved_at is distinct from new.selection_approved_at
      or new.review_status = 'accepted' and old.review_status is distinct from 'accepted')
    and exists (select 1 from public.admission_pretest_assignments
      where choice_id = new.id and purpose = 'selection' and status <> 'passed') then
    raise exception 'Pendaftar harus memenuhi nilai minimum pre-test sebelum seleksi disetujui atau pendaftaran diterima.';
  end if;
  return new;
end;
$$;
revoke all on function public.assign_admission_pretest(), public.guard_pretest_registration_mode(), public.enforce_admission_selection() from public, anon, authenticated;

create function public.admin_get_admission_pretest(p_program_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_manage_admission_pretest(p_program_id) then
    raise exception 'Anda tidak memiliki akses ke pre-test program ini.';
  end if;
  return (select to_jsonb(t) from public.admission_pretests t where t.program_id = p_program_id
    order by t.published_at desc, t.id desc limit 1);
end;
$$;

create function public.admin_publish_admission_pretest(
  p_program_id uuid, p_expected_id uuid, p_expected_retired_at timestamptz, p_config jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  program public.programs%rowtype;
  previous public.admission_pretests%rowtype;
  version public.admission_pretests%rowtype;
  item jsonb;
  options jsonb;
  questions jsonb := '[]';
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
    if jsonb_array_length(p_config->'questions') not between 1 and 50 then
      raise exception 'Pre-test harus berisi 1 sampai 50 soal.';
    end if;
    for item in select value from jsonb_array_elements(p_config->'questions') loop
      if jsonb_typeof(item) is distinct from 'object'
        or jsonb_typeof(item->'prompt') is distinct from 'string'
        or length(btrim(item->>'prompt')) not between 1 and 1500
        or length(coalesce(item->>'topic', '')) > 100
        or coalesce(item->>'points', '') !~ '^[1-9][0-9]{0,2}$'
        or (item->>'points')::integer not between 1 and 100
        or jsonb_typeof(item->'options') is distinct from 'array' then
        raise exception 'Periksa soal ke-%. Isi pertanyaan, pilihan jawaban, dan bobot dari 1 sampai 100.', jsonb_array_length(questions) + 1;
      end if;
      if jsonb_array_length(item->'options') not between 2 and 5
        or coalesce(item->>'correct', '') !~ '^[0-4]$'
        or (item->>'correct')::integer >= jsonb_array_length(item->'options')
        or exists (select 1 from jsonb_array_elements(item->'options') o
          where jsonb_typeof(o) <> 'string' or length(btrim(o #>> '{}')) not between 1 and 400)
        or (select count(*) <> count(distinct lower(btrim(o))) from jsonb_array_elements_text(item->'options') o) then
        raise exception 'Periksa soal ke-%. Isi 2 sampai 5 pilihan berbeda dan tentukan kunci jawaban.', jsonb_array_length(questions) + 1;
      end if;
      select jsonb_agg(btrim(o) order by n) into options from jsonb_array_elements_text(item->'options') with ordinality as x(o,n);
      questions := questions || jsonb_build_array(jsonb_build_object('prompt', btrim(item->>'prompt'),
        'topic', btrim(coalesce(item->>'topic', '')), 'points', (item->>'points')::integer,
        'options', options, 'correct', (item->>'correct')::integer));
    end loop;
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

create function public.get_public_admission_pretest(p_program_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('title',t.title,'purpose',t.purpose,'passing_score',t.passing_score,
    'question_count',jsonb_array_length(t.questions))
  from public.admission_pretests t join public.programs p on p.id = t.program_id
  where t.program_id = p_program_id and t.retired_at is null and p.status = 'active'
    and p.feature_flags->>'use_direct_enrollment' is distinct from 'true';
$$;

create function public.submit_program_application_with_pretest(
  p_program_id uuid, p_full_name text, p_email text, p_phone text, p_city text,
  p_gender text, p_birth_date date, p_answers jsonb, p_submitter_id uuid, p_submitter_email text,
  p_form_id uuid, p_form_updated_at timestamptz, p_commitment_accepted boolean, p_pretest_access_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  applicant uuid;
  choice uuid;
  receipt text;
  receipt_hash text := p_pretest_access_hash;
begin
  if p_pretest_access_hash is not null and p_pretest_access_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Tautan pre-test tidak valid. Buka ulang formulir.';
  end if;
  applicant := public.submit_program_application(p_program_id,p_full_name,p_email,p_phone,p_city,
    p_gender,p_birth_date,p_answers,p_submitter_id,p_submitter_email,p_form_id,p_form_updated_at,p_commitment_accepted);
  select a.choice_id into choice from public.admission_pretest_assignments a
    join public.applicant_program_choices c on c.id = a.choice_id
    where c.applicant_id = applicant and c.program_id = p_program_id;
  if choice is not null and p_submitter_id is null then
    if receipt_hash is null then
      receipt := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      receipt_hash := encode(sha256(convert_to(receipt, 'UTF8')), 'hex');
    end if;
    update public.admission_pretest_assignments set access_hash = receipt_hash where choice_id = choice;
  end if;
  return jsonb_build_object('applicant_id',applicant,'pretest_choice_id',choice,'pretest_access_key',receipt);
end;
$$;

create function public.admission_pretest_candidate(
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
  result_score numeric(5,2);
  outcome text;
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
  select p.name into program_name from public.programs p where p.id = choice.program_id;
  can_work := choice.review_status in ('submitted','under_review','revision_requested')
    and assignment.status in ('pending','in_progress');

  if p_action in ('save','submit') and can_work then
    if assignment.updated_at is distinct from p_expected_at then
      raise exception 'Draf pre-test sudah berubah. Muat ulang untuk melanjutkan.';
    end if;
    if jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text) > 4000 then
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
      if (select count(*) from jsonb_object_keys(p_answers)) <> jsonb_array_length(version.questions) then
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
  return jsonb_build_object('choice_id',choice.id,'program_name',program_name,'title',version.title,
    'purpose',version.purpose,'passing_score',version.passing_score,'instructions',version.instructions,
    'questions',questions,'question_count',jsonb_array_length(version.questions),'can_work',can_work,
    'answers',case when can_work then assignment.draft end,'status',assignment.status,'score',assignment.score,
    'attempt_no',assignment.attempt_no,'updated_at',assignment.updated_at);
end;
$$;

create function public.admin_manage_admission_pretest_attempt(
  p_choice_id uuid, p_action text, p_expected_at timestamptz, p_reason text, p_access_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  choice public.applicant_program_choices%rowtype;
  assignment public.admission_pretest_assignments%rowtype;
  version public.admission_pretests%rowtype;
  owned boolean;
  history jsonb;
begin
  select * into choice from public.applicant_program_choices where id = p_choice_id;
  if not found or not public.can_manage_admission_pretest(choice.program_id) then
    raise exception 'Pendaftaran tidak tersedia dalam cakupan Anda.';
  end if;
  select * into choice from public.applicant_program_choices where id = p_choice_id for update;
  if not found then raise exception 'Pendaftaran tidak ditemukan.'; end if;
  select * into assignment from public.admission_pretest_assignments where choice_id = p_choice_id for update;
  if not found then return null; end if;
  select a.submitted_by_user_id is not null into owned from public.applicants a where id = choice.applicant_id;
  if p_action in ('retry','receipt') then
    if assignment.updated_at is distinct from p_expected_at then raise exception 'Pre-test sudah berubah. Muat ulang hasilnya.'; end if;
    if choice.review_status not in ('submitted','under_review','revision_requested') then raise exception 'Buka kembali tinjauan pendaftaran terlebih dahulu.'; end if;
    if p_action = 'retry' then
      if assignment.status <> 'below_minimum' then raise exception 'Kesempatan ulang tersedia setelah hasil di bawah nilai minimum.'; end if;
      if length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then raise exception 'Isi alasan pemberian kesempatan ulang hingga 1.000 karakter.'; end if;
      update public.admission_pretest_assignments set status = 'pending', attempt_no = attempt_no + 1,
        score = null, draft = '{}', updated_at = clock_timestamp() where choice_id = p_choice_id returning * into assignment;
    else
      if owned or coalesce(p_access_hash,'') !~ '^[a-f0-9]{64}$' then raise exception 'Tautan baru hanya tersedia untuk pendaftaran tanpa akun.'; end if;
      update public.admission_pretest_assignments set access_hash = p_access_hash, updated_at = clock_timestamp()
        where choice_id = p_choice_id returning * into assignment;
    end if;
    insert into public.audit_logs(user_id,action,entity_type,entity_id,details)
      values(auth.uid(),'admission.pretest.' || p_action,'applicant_program_choice',choice.id,
        jsonb_build_object('program_id',choice.program_id,'attempt_no',assignment.attempt_no,
          'reason',case when p_action = 'retry' then btrim(p_reason) end));
  elsif p_action is distinct from 'view' then
    raise exception 'Aksi pre-test tidak valid.';
  end if;
  select * into version from public.admission_pretests where id = assignment.pretest_id;
  select coalesce(jsonb_agg(jsonb_build_object('attempt_no',a.attempt_no,'answers',a.answers,'score',a.score,
    'status',a.status,'submitted_at',a.submitted_at) order by a.attempt_no desc),'[]') into history
    from public.admission_pretest_attempts a where a.choice_id = choice.id;
  return jsonb_build_object('status',assignment.status,'score',assignment.score,'updated_at',assignment.updated_at,
    'attempt_no',assignment.attempt_no,'title',version.title,'purpose',version.purpose,'passing_score',version.passing_score,
    'questions',version.questions,'history',history,'guest',not owned,
    'can_update',choice.review_status in ('submitted','under_review','revision_requested'));
end;
$$;

-- The email/phone status search exposes progress only. Scores and access keys are private.
drop function public.check_applicant_status(text,text);
create function public.check_applicant_status(p_email text,p_phone text)
returns table(id uuid,full_name text,status text,program_name text,selection_required boolean,selection_approved_at timestamptz,
  program_id uuid,choice_id uuid,pretest_progress text)
language plpgsql stable security definer set search_path = ''
as $$
declare normalized_phone text;
begin
  begin
    normalized_phone := public.normalize_admission_phone(p_phone);
  exception when others then return;
  end;
  return query select a.id, a.full_name, c.review_status, p.name, c.selection_required, c.selection_approved_at,
    p.id, c.id, case when s.score is not null then 'submitted' when s.choice_id is not null then 'pending' end
    from public.applicants a join public.applicant_program_choices c on c.applicant_id = a.id
    join public.programs p on p.id = c.program_id left join public.admission_pretest_assignments s on s.choice_id = c.id
    where lower(btrim(a.email)) = lower(btrim(p_email))
      and (case when left(regexp_replace(a.phone,'[^0-9]','','g'),1) = '0'
        then '62' || substring(regexp_replace(a.phone,'[^0-9]','','g') from 2)
        else regexp_replace(a.phone,'[^0-9]','','g') end) = replace(normalized_phone,'+','')
    order by a.created_at desc, c.created_at desc, c.id;
end;
$$;

revoke all on function public.admin_get_admission_pretest(uuid), public.admin_publish_admission_pretest(uuid,uuid,timestamptz,jsonb),
  public.admin_manage_admission_pretest_attempt(uuid,text,timestamptz,text,text) from public, anon, authenticated;
grant execute on function public.admin_get_admission_pretest(uuid), public.admin_publish_admission_pretest(uuid,uuid,timestamptz,jsonb),
  public.admin_manage_admission_pretest_attempt(uuid,text,timestamptz,text,text) to authenticated;
revoke all on function public.get_public_admission_pretest(uuid), public.admission_pretest_candidate(uuid,uuid,text,text,jsonb,timestamptz),
  public.check_applicant_status(text,text) from public, anon, authenticated;
grant execute on function public.get_public_admission_pretest(uuid), public.admission_pretest_candidate(uuid,uuid,text,text,jsonb,timestamptz),
  public.check_applicant_status(text,text) to anon, authenticated;
revoke all on function public.submit_program_application_with_pretest(uuid,text,text,text,text,text,date,jsonb,uuid,text,uuid,timestamptz,boolean,text)
  from public, anon, authenticated;
grant execute on function public.submit_program_application_with_pretest(uuid,text,text,text,text,text,date,jsonb,uuid,text,uuid,timestamptz,boolean,text) to service_role;
