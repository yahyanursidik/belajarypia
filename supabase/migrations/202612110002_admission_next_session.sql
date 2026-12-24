-- A reserved place belongs to one program choice. Enrollment is created only
-- when staff activate that place through the normal placement transaction.
alter table public.applicant_program_choices
  drop constraint applicant_choice_review_status_check,
  add constraint applicant_choice_review_status_check check (
    review_status in ('draft','submitted','under_review','revision_requested','accepted','accepted_next','rejected')
  );
alter table public.applicants
  drop constraint if exists applicants_status_check,
  add constraint applicants_status_check check (
    status in ('draft','submitted','under_review','revision_requested','accepted','accepted_next','rejected')
  );

create or replace function public.admin_review_application(
  p_choice_id uuid, p_status text, p_notes text, p_expected_status text, p_expected_updated_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.applicant_program_choices%rowtype;
  test public.admission_pretest_assignments%rowtype;
begin
  if auth.uid() is null or not (public.is_super_admin() or public.has_role('admin')) then
    raise exception 'Hanya administrator yang dapat meninjau pendaftaran.';
  end if;
  select * into c from public.applicant_program_choices where id = p_choice_id;
  if not found or not public.can_access_program(c.program_id) then
    raise exception 'Pendaftaran tidak tersedia dalam cakupan Anda.';
  end if;
  perform id from public.applicants where id = c.applicant_id for update;
  select * into c from public.applicant_program_choices where id = p_choice_id for update;
  if not found or c.review_status is distinct from p_expected_status or c.review_updated_at is distinct from p_expected_updated_at then
    raise exception 'Pendaftaran sudah berubah. Muat ulang sebelum melanjutkan.';
  end if;
  if p_status is null or (p_status not in ('under_review','revision_requested','rejected','accepted','accepted_next') and p_status <> c.review_status) then
    raise exception 'Keputusan tidak valid.';
  end if;
  if c.review_status = 'accepted' and p_status <> 'accepted' then
    raise exception 'Pendaftaran sudah diterima. Kelola enrollment melalui profil peserta.';
  end if;
  if p_status = 'accepted' and c.review_status <> 'accepted' then
    raise exception 'Gunakan alur penerimaan untuk membuat peserta dan enrollment.';
  end if;
  if c.review_status in ('rejected','accepted_next') and p_status not in ('under_review',c.review_status) then
    raise exception 'Buka kembali review sebelum mengubah keputusan akhir.';
  end if;
  if p_status in ('revision_requested','rejected') and nullif(btrim(p_notes),'') is null then
    raise exception 'Catatan keputusan wajib diisi.';
  end if;
  if length(coalesce(p_notes,'')) > 4000 then raise exception 'Catatan maksimal 4.000 karakter.'; end if;

  if p_status = 'accepted_next' then
    if not public.can_manage_admission_pretest(c.program_id) then
      raise exception 'Pendaftaran tidak tersedia dalam cakupan Anda.';
    end if;
    if c.review_status not in ('submitted','under_review','revision_requested','accepted_next')
      or c.participant_id is not null or c.enrollment_id is not null then
      raise exception 'Pengajuan tidak tersedia untuk sesi berikutnya.';
    end if;
    if c.review_status <> 'accepted_next' and not exists (
      select 1 from public.programs where id = c.program_id and status = 'active'
    ) then raise exception 'Program belum aktif.'; end if;
    select * into test from public.admission_pretest_assignments where choice_id = c.id for update;
    if not found then raise exception 'Keputusan sesi berikutnya hanya untuk pendaftaran dengan pre-test.'; end if;
    if test.score is null then raise exception 'Tunggu pendaftar mengirim pre-test.'; end if;
    if test.purpose = 'selection' and test.status <> 'passed' then
      raise exception 'Pendaftar harus memenuhi nilai minimum pre-test.';
    end if;
    if c.selection_required and c.selection_approved_at is null then
      raise exception 'Luluskan tahap seleksi sebelum menerima pendaftar.';
    end if;
  end if;

  update public.applicant_program_choices set review_status = p_status, notes = nullif(btrim(p_notes),''),
    review_updated_at = clock_timestamp() where id = c.id returning * into c;
  update public.applicants set status = p_status where id = c.applicant_id and not exists (
    select 1 from public.applicant_program_choices where applicant_id = c.applicant_id and review_status <> p_status
  );
  insert into public.audit_logs(user_id,action,entity_type,entity_id,details)
    values(auth.uid(),'admission.review','applicant_program_choice',c.id,
      jsonb_build_object('program_id',c.program_id,'previous_status',p_expected_status,'status',p_status));
  return jsonb_build_object('choice_id',c.id,'status',c.review_status,'review_updated_at',c.review_updated_at,
    'participant_id',c.participant_id,'enrollment_id',c.enrollment_id,'selection_approved_at',c.selection_approved_at);
end;
$$;

-- submit_program_application already serializes registrations by email and
-- program. Keep its existing validation and reject duplicates of reserved places.
create function public.guard_reserved_admission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.applicants a
    join public.applicants earlier on lower(btrim(earlier.email)) = lower(btrim(a.email))
    join public.applicant_program_choices c on c.applicant_id = earlier.id
    where a.id = new.applicant_id and c.program_id = new.program_id and c.review_status = 'accepted_next'
  ) then raise exception 'Pendaftaran untuk program ini sudah tercatat dan sedang diproses.'; end if;
  return new;
end;
$$;
revoke all on function public.guard_reserved_admission() from public, anon, authenticated;
create trigger guard_reserved_admission before insert on public.applicant_program_choices
  for each row execute function public.guard_reserved_admission();

create function public.admin_activate_next_session(
  p_choice_id uuid, p_notes text, p_expected_status text, p_expected_updated_at timestamptz,
  p_batch_id uuid default null, p_class_id uuid default null, p_halaqah_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare reviewed jsonb;
begin
  if p_expected_status is distinct from 'accepted_next' then raise exception 'Pendaftaran belum diterima untuk sesi berikutnya.'; end if;
  -- Both RPCs check staff access and lock the same choice. Placement errors
  -- roll the whole activation back, including the reservation and audit log.
  reviewed := public.admin_review_application(p_choice_id,'under_review',p_notes,p_expected_status,p_expected_updated_at);
  return public.admin_accept_application(p_choice_id,p_notes,'under_review',(reviewed->>'review_updated_at')::timestamptz,
    p_batch_id,p_class_id,p_halaqah_id);
end;
$$;
revoke all on function public.admin_activate_next_session(uuid,text,text,timestamptz,uuid,uuid,uuid) from public, anon;
grant execute on function public.admin_activate_next_session(uuid,text,text,timestamptz,uuid,uuid,uuid) to authenticated;
revoke all on function public.admin_review_application(uuid,text,text,text,timestamptz) from public, anon;
grant execute on function public.admin_review_application(uuid,text,text,text,timestamptz) to authenticated;

-- The signed-in status check must follow per-program decisions and only read the caller's identity.
create or replace function public.check_user_program_registration(p_user_id uuid,p_email text,p_program_id uuid)
returns table(already_enrolled boolean,enrollment_status text,already_applied boolean,application_status text)
language plpgsql security definer set search_path=public as $$
declare v_enroll_status text; v_app_status text; v_email text;
begin
 if auth.uid() is null or p_user_id is distinct from auth.uid() then raise exception 'Status pendaftaran hanya tersedia untuk akun Anda sendiri.'; end if;
 select lower(btrim(email)) into v_email from public.profiles where id=auth.uid();
 if v_email is null then raise exception 'Profil akun belum tersedia.'; end if;
 if p_email is not null and lower(btrim(p_email))<>v_email then raise exception 'Email tidak sesuai dengan akun yang masuk.'; end if;
 select e.enrollment_status into v_enroll_status from public.enrollments e join public.participants p on p.id=e.participant_id
 where p.user_id=auth.uid() and e.program_id=p_program_id and e.enrollment_status<>'cancelled' order by e.started_at desc nulls last,e.id limit 1;
 select c.review_status into v_app_status from public.applicants a join public.applicant_program_choices c on c.applicant_id=a.id
 where lower(btrim(a.email))=v_email and c.program_id=p_program_id and c.review_status in ('submitted','under_review','revision_requested','accepted','accepted_next') order by a.created_at desc,c.created_at desc,c.id desc limit 1;
 return query select v_enroll_status is not null,coalesce(v_enroll_status,''),v_app_status is not null,coalesce(v_app_status,'');
end;
$$;
revoke all on function public.check_user_program_registration(uuid,text,uuid) from public,anon;
grant execute on function public.check_user_program_registration(uuid,text,uuid) to authenticated;
