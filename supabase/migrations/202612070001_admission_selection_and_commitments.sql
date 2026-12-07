alter table public.registration_forms
  add column selection_required boolean not null default false,
  add column selection_instructions text,
  add column commitment jsonb,
  add constraint registration_form_selection_instructions_length
    check (length(selection_instructions) <= 2000),
  add constraint registration_form_commitment_content
    check (commitment is null or (
      jsonb_typeof(commitment) = 'object'
      and jsonb_typeof(commitment->'title') is not distinct from 'string'
      and jsonb_typeof(commitment->'body') is not distinct from 'string'
      and length(btrim(commitment->>'title')) between 1 and 180
      and length(btrim(commitment->>'body')) between 1 and 12000
    ));

alter table public.registration_form_fields
  drop constraint if exists registration_form_fields_field_type_check,
  add column help_text text,
  add constraint registration_form_fields_field_type_check
    check (field_type in ('text','textarea','email','phone','select','file','checkbox','google_drive')),
  add constraint registration_form_field_help_length check (length(help_text) <= 500);

alter table public.applicant_program_choices
  add column registration_form_id uuid references public.registration_forms(id) on delete set null,
  add column selection_required boolean not null default false,
  add column selection_instructions text,
  add column selection_approved_at timestamptz,
  add column commitment_agreement jsonb;

alter table public.applicant_answers add column question_snapshot jsonb;

create or replace function public.enforce_admission_selection()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.review_status in ('draft', 'revision_requested', 'rejected') then
    new.selection_approved_at := null;
  end if;
  if new.review_status = 'accepted' and new.selection_required and new.selection_approved_at is null then
    raise exception 'Luluskan tahap seleksi sebelum menerima pendaftar.';
  end if;
  return new;
end;
$$;

create trigger enforce_admission_selection
before insert or update of review_status, selection_required, selection_approved_at
on public.applicant_program_choices
for each row execute function public.enforce_admission_selection();

create or replace function public.admin_approve_admission_selection(
  p_choice_id uuid, p_notes text, p_expected_status text, p_expected_updated_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  choice public.applicant_program_choices%rowtype;
  result jsonb;
  approved_at timestamptz;
begin
  if auth.uid() is null or not (public.is_super_admin() or public.has_role('admin')) then
    raise exception 'Hanya administrator yang dapat menyetujui seleksi.';
  end if;
  select * into choice from public.applicant_program_choices where id = p_choice_id;
  if not found or not public.can_access_program(choice.program_id) then
    raise exception 'Pendaftaran tidak tersedia dalam cakupan Anda.';
  end if;
  if not choice.selection_required then raise exception 'Pendaftaran ini tidak memiliki tahap seleksi.'; end if;
  if choice.selection_approved_at is not null then raise exception 'Seleksi sudah disetujui. Muat ulang pendaftaran.'; end if;
  if choice.review_status not in ('submitted', 'under_review', 'revision_requested') then
    raise exception 'Buka tinjauan pendaftaran sebelum menyetujui seleksi.';
  end if;

  result := public.admin_review_application(p_choice_id, 'under_review', p_notes, p_expected_status, p_expected_updated_at);
  approved_at := (result->>'review_updated_at')::timestamptz;
  update public.applicant_program_choices set selection_approved_at = approved_at where id = p_choice_id;
  insert into public.audit_logs(user_id, action, entity_type, entity_id, details)
    values(auth.uid(), 'admission.selection.approve', 'applicant_program_choice', p_choice_id,
      jsonb_build_object('program_id', choice.program_id));
  return result || jsonb_build_object('selection_approved_at', approved_at);
end;
$$;

revoke all on function public.admin_approve_admission_selection(uuid,text,text,timestamptz) from public, anon;
grant execute on function public.admin_approve_admission_selection(uuid,text,text,timestamptz) to authenticated;

-- The form row is locked while its fields and the visible commitment version are read.
create or replace function public.submit_program_application(
  p_program_id uuid, p_full_name text, p_email text, p_phone text, p_city text,
  p_gender text, p_birth_date date, p_answers jsonb, p_submitter_id uuid, p_submitter_email text,
  p_form_id uuid, p_form_updated_at timestamptz, p_commitment_accepted boolean
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  form public.registration_forms%rowtype;
  applicant_id_value uuid;
  actor_id uuid := coalesce(auth.uid(), p_submitter_id);
  actor_email text := lower(coalesce(nullif(auth.jwt()->>'email',''), nullif(btrim(p_submitter_email),'')));
  email_value text := lower(btrim(coalesce(p_email, '')));
  full_name_value text := btrim(coalesce(p_full_name, ''));
  phone_value text;
  field record;
  answer_text text;
  answer_json jsonb;
begin
  perform 1 from public.programs where id = p_program_id and status = 'active' for share;
  if not found then raise exception 'Program pendaftaran tidak tersedia.'; end if;

  select rf.* into form from public.registration_forms rf
    where rf.status = 'active'
      and (rf.program_id = p_program_id or rf.program_id is null)
      and (rf.registration_open_at is null or now() >= rf.registration_open_at)
      and (rf.registration_close_at is null or now() <= rf.registration_close_at)
    order by (rf.program_id is not null) desc, rf.created_at desc, rf.id desc
    limit 1 for share;
  if not found then raise exception 'Pendaftaran belum dibuka atau sudah ditutup.'; end if;
  if (form.commitment is not null or p_form_id is not null or p_form_updated_at is not null)
    and (p_form_id is distinct from form.id or p_form_updated_at is distinct from form.updated_at) then
    raise exception 'Formulir telah diperbarui. Buka ulang formulir sebelum mengirim.';
  end if;
  if form.commitment is not null and p_commitment_accepted is distinct from true then
    raise exception 'Baca dan setujui komitmen program sebelum mengirim.';
  end if;
  if char_length(full_name_value) < 3 then raise exception 'Nama lengkap minimal 3 karakter.'; end if;
  email_value := coalesce(actor_email, email_value);
  if email_value !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Email aktif tidak valid.';
  end if;
  phone_value := public.normalize_admission_phone(p_phone);
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) > 100 then
    raise exception 'Jawaban formulir tidak valid.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_answers) answer
    left join public.registration_form_fields question
      on question.form_id = form.id and question.field_key = answer->>'field_key'
    where question.id is null
  ) then raise exception 'Formulir berisi pertanyaan yang tidak tersedia.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_answers) answer group by answer->>'field_key' having count(*) > 1
  ) then raise exception 'Formulir memuat jawaban ganda yang tidak valid.'; end if;

  for field in
    select question.*, answer.value as answer
    from public.registration_form_fields question
    left join lateral jsonb_array_elements(p_answers) answer on answer.value->>'field_key' = question.field_key
    where question.form_id = form.id
  loop
    answer_text := nullif(btrim(field.answer->>'value_text'), '');
    answer_json := nullif(field.answer->'value_json', 'null'::jsonb);
    if field.field_type = 'checkbox' then
      if answer_text is not null or (answer_json is not null and jsonb_typeof(answer_json) <> 'boolean') then
        raise exception 'Jawaban kotak centang "%" tidak valid.', field.label;
      end if;
      if field.is_required and answer_json is distinct from 'true'::jsonb then
        raise exception 'Centang "%" sebelum mengirim.', field.label;
      end if;
    elsif field.field_type = 'google_drive' then
      if answer_json is not null or (answer_text is not null and (
        length(answer_text) > 2048
        or answer_text !~* '^https://(drive|docs)[.]google[.]com/[^[:space:]]+$'
        or strpos(answer_text, chr(92)) > 0
      )) then
        raise exception 'Isi "%" dengan tautan HTTPS dari Google Drive atau Google Docs.', field.label;
      end if;
      if field.is_required and answer_text is null then
        raise exception 'Isian "%" wajib diisi.', field.label;
      end if;
    elsif field.is_required and answer_text is null and answer_json is null then
      raise exception 'Isian "%" wajib diisi.', field.label;
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended(email_value || ':' || p_program_id::text, 0));
  if exists (
    select 1 from public.applicants applicant
    join public.applicant_program_choices choice on choice.applicant_id = applicant.id
    where lower(applicant.email) = email_value and choice.program_id = p_program_id
      and coalesce(choice.review_status, applicant.status) in ('submitted','under_review','revision_requested','accepted')
  ) then raise exception 'Pendaftaran untuk program ini sudah tercatat dan sedang diproses.'; end if;

  insert into public.applicants(full_name,email,phone,city,gender,birth_date,status,submitted_by_user_id)
    values(full_name_value,email_value,phone_value,nullif(btrim(p_city),''),nullif(btrim(p_gender),''),
      p_birth_date,'submitted',actor_id)
    returning id into applicant_id_value;
  insert into public.applicant_program_choices(
    applicant_id, program_id, registration_form_id, selection_required, selection_instructions, commitment_agreement
  ) values (
    applicant_id_value, p_program_id, form.id, form.selection_required,
    case when form.selection_required then form.selection_instructions end,
    case when form.commitment is not null then form.commitment ||
      jsonb_build_object('agreed_at', clock_timestamp(), 'form_updated_at', form.updated_at) end
  );
  insert into public.applicant_answers(applicant_id,form_field_key,value_text,value_json,question_snapshot)
    select applicant_id_value, question.field_key,
      case when question.field_type = 'google_drive' then nullif(btrim(answer->>'value_text'),'')
        else nullif(answer->>'value_text','') end,
      nullif(answer->'value_json','null'::jsonb),
      jsonb_build_object('label',question.label,'field_type',question.field_type,'order_no',question.order_no)
    from jsonb_array_elements(p_answers) answer
    join public.registration_form_fields question on question.form_id = form.id and question.field_key = answer->>'field_key'
    order by question.order_no, question.id;
  if actor_id is not null then
    update public.profiles set full_name = full_name_value, phone = phone_value, updated_at = now() where id = actor_id;
  end if;
  return applicant_id_value;
end;
$$;

-- Older clients still submit forms without a commitment through the original signature.
create or replace function public.submit_program_application(
  p_program_id uuid, p_full_name text, p_email text, p_phone text, p_city text default null,
  p_gender text default null, p_birth_date date default null, p_answers jsonb default '[]'::jsonb,
  p_submitter_id uuid default null, p_submitter_email text default null
) returns uuid
language sql security definer set search_path = public
as $$
  select public.submit_program_application(p_program_id,p_full_name,p_email,p_phone,p_city,
    p_gender,p_birth_date,p_answers,p_submitter_id,p_submitter_email,null::uuid,null::timestamptz,false);
$$;

revoke all on function public.submit_program_application(uuid,text,text,text,text,text,date,jsonb,uuid,text,uuid,timestamptz,boolean)
  from public, anon, authenticated;
grant execute on function public.submit_program_application(uuid,text,text,text,text,text,date,jsonb,uuid,text,uuid,timestamptz,boolean)
  to service_role;

drop function public.check_applicant_status(text,text);
create function public.check_applicant_status(p_email text,p_phone text)
returns table(id uuid,full_name text,status text,program_name text,selection_required boolean,selection_approved_at timestamptz)
language plpgsql security definer set search_path = public
as $$
declare normalized_phone text;
begin
  begin
    normalized_phone := public.normalize_admission_phone(p_phone);
  exception when others then return;
  end;
  return query select a.id, a.full_name, c.review_status, p.name, c.selection_required, c.selection_approved_at
    from public.applicants a
    join public.applicant_program_choices c on c.applicant_id = a.id
    join public.programs p on p.id = c.program_id
    where lower(btrim(a.email)) = lower(btrim(p_email))
      and (
        case when left(regexp_replace(a.phone,'[^0-9]','','g'),1) = '0'
          then '62' || substring(regexp_replace(a.phone,'[^0-9]','','g') from 2)
          else regexp_replace(a.phone,'[^0-9]','','g')
        end
      ) = replace(normalized_phone,'+','')
    order by a.created_at desc, c.created_at desc, c.id;
end;
$$;
revoke all on function public.check_applicant_status(text,text) from public;
grant execute on function public.check_applicant_status(text,text) to anon, authenticated;

create or replace function public.admin_save_admission_form(
  p_program_id uuid, p_form_id uuid, p_expected_updated_at timestamptz, p_payload jsonb, p_fields jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  form public.registration_forms%rowtype;
  program_record public.programs%rowtype;
  field jsonb;
  settings jsonb;
  bucket text;
  group_item jsonb;
  claim record;
  field_id uuid;
  field_ids uuid[] := '{}';
  field_position integer := 0;
  open_at timestamptz;
  close_at timestamptz;
  new_status text;
  direct_mode boolean;
  selection_enabled boolean;
  selection_copy text;
  commitment_content jsonb;
begin
  if auth.uid() is null or not (public.is_super_admin() or public.has_role('admin'))
    or not public.can_access_program(p_program_id) then
    raise exception 'Anda tidak memiliki akses ke pengaturan pendaftaran ini.';
  end if;
  select * into program_record from public.programs where id = p_program_id for update;
  if not found then raise exception 'Program tidak ditemukan.'; end if;
  select * into form from public.registration_forms where program_id = p_program_id
    order by created_at desc, id desc limit 1 for update;
  if p_form_id is null and form.id is not null then raise exception 'Formulir sudah dibuat. Muat ulang sebelum menyimpan.'; end if;
  if p_form_id is not null and (form.id is distinct from p_form_id or form.updated_at is distinct from p_expected_updated_at) then
    raise exception 'Formulir sudah berubah. Muat ulang dan periksa kembali isian Anda.';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or nullif(btrim(p_payload->>'title'),'') is null then
    raise exception 'Judul formulir wajib diisi.';
  end if;
  if length(p_payload->>'title') > 180 or length(coalesce(p_payload->>'description','')) > 4000 then
    raise exception 'Judul maksimal 180 dan instruksi maksimal 4.000 karakter.';
  end if;
  if jsonb_typeof(p_fields) is distinct from 'array' then raise exception 'Daftar pertanyaan tidak valid.'; end if;
  if jsonb_array_length(p_fields) > 100 then raise exception 'Satu formulir dapat memuat hingga 100 pertanyaan tambahan.'; end if;

  direct_mode := coalesce((p_payload->>'direct')::boolean, false);
  new_status := case when direct_mode then 'draft' else p_payload->>'status' end;
  if new_status is null or new_status not in ('draft','active','archived') then raise exception 'Status formulir tidak valid.'; end if;
  if new_status = 'active' and program_record.status <> 'active' then raise exception 'Aktifkan program sebelum membuka formulir.'; end if;
  open_at := nullif(p_payload->>'registration_open_at','')::timestamptz;
  close_at := nullif(p_payload->>'registration_close_at','')::timestamptz;
  if close_at <= open_at then raise exception 'Waktu tutup harus setelah waktu buka.'; end if;

  selection_enabled := coalesce((p_payload->>'selection_required')::boolean, form.selection_required, false);
  selection_copy := case when p_payload ? 'selection_instructions'
    then nullif(btrim(p_payload->>'selection_instructions'),'') else form.selection_instructions end;
  if length(selection_copy) > 2000 then raise exception 'Petunjuk seleksi maksimal 2.000 karakter.'; end if;
  commitment_content := case when p_payload ? 'commitment'
    then nullif(p_payload->'commitment','null'::jsonb) else form.commitment end;
  if commitment_content is not null then
    if jsonb_typeof(commitment_content) is distinct from 'object'
      or jsonb_typeof(commitment_content->'title') is distinct from 'string'
      or jsonb_typeof(commitment_content->'body') is distinct from 'string'
      or length(btrim(commitment_content->>'title')) not between 1 and 180
      or length(btrim(commitment_content->>'body')) not between 1 and 12000 then
      raise exception 'Isi judul komitmen hingga 180 karakter dan isinya hingga 12.000 karakter.';
    end if;
    commitment_content := jsonb_build_object('title', btrim(commitment_content->>'title'), 'body', btrim(commitment_content->>'body'));
  end if;

  settings := p_payload->'group_settings';
  if jsonb_typeof(settings) is distinct from 'object' or coalesce(settings->>'platform','') not in ('none','whatsapp','telegram') then
    raise exception 'Pengaturan grup tidak valid.';
  end if;
  foreach bucket in array array['ikhwan_groups','akhwat_groups','general_groups'] loop
    if jsonb_typeof(settings->bucket) is distinct from 'array' then raise exception 'Daftar tautan grup tidak valid.'; end if;
    if jsonb_array_length(settings->bucket) > 100 then raise exception 'Daftar tautan grup tidak valid.'; end if;
    if settings->>'platform' <> 'none' and (coalesce((settings->>'separated_gender')::boolean,false) or bucket = 'general_groups') then
      for group_item in select value from jsonb_array_elements(settings->bucket) loop
        if nullif(btrim(group_item->>'name'),'') is null or coalesce(group_item->>'link','') !~* '^https?://[^[:space:]/]+[.]?[^[:space:]]*$' then
          raise exception 'Lengkapi nama dan tautan HTTP/HTTPS grup.';
        end if;
        if coalesce(group_item->>'click_limit','') !~ '^[0-9]{1,9}$' then
          raise exception 'Batas pemakaian grup harus bilangan bulat mulai dari 0.';
        end if;
      end loop;
    end if;
  end loop;
  if settings->>'platform' <> 'none' then
    if coalesce((settings->>'separated_gender')::boolean,false) then
      if jsonb_array_length(settings->'ikhwan_groups') + jsonb_array_length(settings->'akhwat_groups') + jsonb_array_length(settings->'general_groups') = 0 then
        raise exception 'Tambahkan tautan grup atau pilih Tanpa grup.';
      end if;
    elsif jsonb_array_length(settings->'general_groups') = 0 then
      raise exception 'Tambahkan tautan grup umum atau pilih Tanpa grup.';
    end if;
  end if;
  -- Claims retain the original bucket and index for each group link.
  for claim in select distinct group_bucket,group_index from public.registration_group_link_claims where form_id = form.id loop
    if (settings->claim.group_bucket->claim.group_index->>'link') is distinct from (form.group_settings->claim.group_bucket->claim.group_index->>'link') then
      raise exception 'Tautan yang sudah dipakai tidak dapat dipindah atau diganti. Tambahkan tautan baru di akhir daftar.';
    end if;
  end loop;

  if exists(select 1 from jsonb_array_elements(p_fields) value group by value->>'field_key' having count(*) > 1) then
    raise exception 'Kode pertanyaan ganda.';
  end if;
  for field in select value from jsonb_array_elements(p_fields) loop
    if coalesce(field->>'field_key','') !~ '^[a-zA-Z0-9_-]{1,100}$'
      or nullif(btrim(field->>'label'),'') is null
      or coalesce(field->>'field_type','') not in ('text','textarea','email','phone','select','file','checkbox','google_drive') then
      raise exception 'Judul atau jenis pertanyaan tidak valid.';
    end if;
    if length(field->>'help_text') > 500 then raise exception 'Petunjuk pertanyaan maksimal 500 karakter.'; end if;
    if field->>'field_type' = 'select' then
      if jsonb_typeof(field->'options_json') is distinct from 'array' then raise exception 'Pilihan jawaban tidak valid.'; end if;
      if jsonb_array_length(field->'options_json') < 2 then raise exception 'Pertanyaan pilihan membutuhkan minimal dua jawaban.'; end if;
      if exists(select 1 from jsonb_array_elements_text(field->'options_json') option_value where btrim(option_value) = '')
        or (select count(*) <> count(distinct lower(btrim(option_value))) from jsonb_array_elements_text(field->'options_json') option_value) then
        raise exception 'Pilihan jawaban harus berbeda dan tidak boleh kosong.';
      end if;
    end if;
    field_id := nullif(field->>'id','')::uuid;
    if field_id is not null and not exists(
      select 1 from public.registration_form_fields where id = field_id and form_id = form.id and field_key = field->>'field_key'
    ) then raise exception 'Pertanyaan bukan milik formulir ini atau kodenya berubah.'; end if;
  end loop;

  if form.id is null then
    insert into public.registration_forms(program_id,title,status)
      values(p_program_id,btrim(p_payload->>'title'),'draft') returning * into form;
  end if;
  update public.registration_forms set
    title = btrim(p_payload->>'title'), description = nullif(btrim(p_payload->>'description'),''),
    status = new_status, registration_open_at = open_at, registration_close_at = close_at,
    group_settings = settings, selection_required = selection_enabled, selection_instructions = selection_copy,
    commitment = commitment_content, updated_at = clock_timestamp()
    where id = form.id returning * into form;
  update public.registration_forms set status = 'archived' where program_id = p_program_id and id <> form.id and status = 'active';
  for field in select value from jsonb_array_elements(p_fields) loop
    field_id := nullif(field->>'id','')::uuid;
    if field_id is null then
      insert into public.registration_form_fields(form_id,field_key,label,field_type,is_required,options_json,order_no,help_text)
        values(form.id,field->>'field_key',btrim(field->>'label'),field->>'field_type',
          coalesce((field->>'is_required')::boolean,false),case when field->>'field_type' = 'select' then field->'options_json' end,
          field_position,nullif(btrim(field->>'help_text'),''))
        returning id into field_id;
    else
      update public.registration_form_fields set
        label = btrim(field->>'label'), field_type = field->>'field_type', is_required = coalesce((field->>'is_required')::boolean,false),
        options_json = case when field->>'field_type' = 'select' then field->'options_json' end, order_no = field_position,
        help_text = case when field ? 'help_text' then nullif(btrim(field->>'help_text'),'') else help_text end
        where id = field_id and form_id = form.id;
    end if;
    field_ids := array_append(field_ids, field_id);
    field_position := field_position + 1;
  end loop;
  delete from public.registration_form_fields where form_id = form.id and not(id = any(field_ids));
  update public.programs set feature_flags = coalesce(feature_flags,'{}'::jsonb) || jsonb_build_object('use_direct_enrollment',direct_mode)
    where id = p_program_id returning * into program_record;
  insert into public.audit_logs(user_id,action,entity_type,entity_id,details)
    values(auth.uid(),'admission.form.save','registration_form',form.id,
      jsonb_build_object('program_id',p_program_id,'status',new_status,'direct',direct_mode,
        'selection_required',selection_enabled,'commitment_required',commitment_content is not null,'questions',field_position));
  return jsonb_build_object('form_id',form.id,'updated_at',form.updated_at,'status',form.status,
    'program_id',p_program_id,'feature_flags',program_record.feature_flags);
end;
$$;

revoke insert, update, delete on public.registration_forms, public.registration_form_fields from anon, authenticated;
