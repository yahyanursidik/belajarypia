import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useOutlet, useParams, useNavigate } from "react-router-dom";
import {
  BookOpen,
  Upload,
  Send,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  Trash2,
  Loader2,
  FileText,
  Check,
  ClipboardCheck,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardDescription,
} from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { PretestReceiptLink } from "../../components/admission/PretestReceiptLink";
import {
  admissionCommitmentPath,
  applicantStatusLabels,
  getRegistrationWindowState,
  googleDriveShareLink,
  isRegistrationOpen,
  normalizeGroupSettings,
  type ApplicantStatus,
  type RegistrationForm,
  type RegistrationFormField,
} from "../../lib/admission";
import { loadPublicProgramAdmission } from "../../lib/admissionData";
import { getPretestReceipt, pretestKeyPattern, pretestPath, pretestReceipt, savePretestReceipt, type PublicPretest } from "../../lib/admissionPretest";
import { loadPublicPretest } from "../../lib/admissionPretestData";
import { formatWibDateTime, wibDateKey } from "../../lib/dateRange";
import { validHttpLink } from "../../lib/admissionWorkspace";
import type { Program } from "../../lib/organization";
import { supabase } from "../../lib/supabase";
import { useAuthSession } from "../../app/providers/authSessionContext";

const allowedAdmissionExtensions = [
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "jpg",
  "jpeg",
  "png",
  "webp",
];
const allowedAdmissionAccept = ".pdf,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.webp";
const maxAdmissionFileSize = 10 * 1024 * 1024;
const emptyStandardData = {
  full_name: "",
  email: "",
  phone: "",
  city: "",
  gender: "",
  birth_date: "",
};

function getFileValidationError(file: File) {
  if (file.type.startsWith("audio/") || file.type.startsWith("video/"))
    return "Unggah dokumen atau gambar. Audio dan video tidak didukung.";
  if (file.size > maxAdmissionFileSize) {
    return "Ukuran file maksimal adalah 10MB.";
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!allowedAdmissionExtensions.includes(extension)) {
    return "Format file tidak didukung. Gunakan PDF, DOCX, XLSX, PPTX, JPG, PNG, atau WebP.";
  }

  return null;
}

function normalizeWhatsappNumber(value: string) {
  const normalized = value.replace(/[^0-9+]/g, "");
  const withoutPlus = normalized.startsWith("+")
    ? normalized.slice(1)
    : normalized;

  if (withoutPlus.startsWith("0")) {
    return `+62${withoutPlus.slice(1)}`;
  }

  if (withoutPlus.startsWith("62")) {
    return `+${withoutPlus}`;
  }

  return normalized;
}

async function getAdmissionErrorMessage(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "context" in error &&
    error.context instanceof Response
  ) {
    try {
      const payload = (await error.context.clone().json()) as {
        error?: string;
      };
      if (payload.error) {
        return payload.error;
      }
    } catch {
      // Use the generic message below when the function returned a non-JSON response.
    }
  }

  return error instanceof Error
    ? error.message
    : "Terjadi kesalahan saat memproses pendaftaran.";
}

function FormSkeleton() {
  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto space-y-8 animate-pulse">
        <div className="flex flex-col items-center">
          <div className="h-16 w-16 bg-slate-200 rounded-2xl mb-6"></div>
          <div className="h-8 w-64 bg-slate-200 rounded mb-3"></div>
          <div className="h-5 w-40 bg-slate-200 rounded"></div>
        </div>
        <Card className="border-0 shadow-lg overflow-hidden">
          <div className="h-2 bg-slate-200"></div>
          <div className="p-8 space-y-6">
            <div className="h-6 w-40 bg-slate-300 rounded mb-4"></div>
            <div className="space-y-4">
              <div className="h-10 bg-slate-100 rounded"></div>
              <div className="grid grid-cols-2 gap-4">
                <div className="h-10 bg-slate-100 rounded"></div>
                <div className="h-10 bg-slate-100 rounded"></div>
              </div>
              <div className="h-10 bg-slate-100 rounded"></div>
            </div>
            <div className="h-12 bg-slate-200 rounded mt-6"></div>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function AdmissionPortalPage() {
  const { programId } = useParams();
  const location = useLocation();
  const commitmentPage = useOutlet();
  const readingCommitment = !!commitmentPage;
  const navigate = useNavigate();
  const { session } = useAuthSession();
  const userId = session?.user?.id;
  const userEmail = session?.user?.email;
  const isLearnerPortal = location.pathname.startsWith("/learner");
  const statusPath = isLearnerPortal ? "/learner/cek-status" : "/cek-status";
  const catalogPath = isLearnerPortal ? "/learner" : "/katalog";

  const [program, setProgram] = useState<Program | null>(null);
  const [formConfig, setFormConfig] = useState<RegistrationForm | null>(null);
  const [publicPretest, setPublicPretest] = useState<PublicPretest | null>(null);
  const [pretestAccess, setPretestAccess] = useState<{ choiceId: string; key: string | null } | null>(null);
  const [fields, setFields] = useState<RegistrationFormField[]>([]);
  const [commitmentAccepted, setCommitmentAccepted] = useState(false);
  const [invalidDriveKey, setInvalidDriveKey] = useState<string | null>(null);
  const commitmentInput = useRef<HTMLInputElement>(null);
  const openedCommitment = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedApplicantId, setSubmittedApplicantId] = useState<
    string | null
  >(null);
  const [isLoadingGroupLink, setIsLoadingGroupLink] = useState(false);
  const [assignedGroup, setAssignedGroup] = useState<{ link: string; name?: string } | null>(null);
  const [groupLinkError, setGroupLinkError] = useState<string | null>(null);

  // Verification states
  const [alreadyEnrolled, setAlreadyEnrolled] = useState(false);
  const [enrollmentStatus, setEnrollmentStatus] = useState("");
  const [alreadyApplied, setAlreadyApplied] = useState(false);
  const [existingAppStatus, setExistingAppStatus] = useState<ApplicantStatus | "">("");

  // File states
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [dragActive, setDragActive] = useState<Record<string, boolean>>({});

  // Standard fields
  const [standardData, setStandardData] = useState(emptyStandardData);

  // Custom fields answers
  const [customAnswers, setCustomAnswers] = useState<Record<string, string | File | boolean>>({});

  useEffect(() => {
    if (readingCommitment) {
      openedCommitment.current = true;
    } else if (openedCommitment.current && !isLoading) {
      commitmentInput.current?.focus();
      openedCommitment.current = false;
    }
  }, [readingCommitment, isLoading]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      setIsLoading(true);
      setLoadError("");
      setErrorMsg(null);
      setAlreadyEnrolled(false);
      setAlreadyApplied(false);
      setIsSuccess(false);
      setSubmittedApplicantId(null);
      setPretestAccess(null);
      setPublicPretest(null);
      setAssignedGroup(null);
      setGroupLinkError(null);
      setStandardData({ ...emptyStandardData, email: userEmail ?? "" });
      setFileErrors({});
      setDragActive({});
      setCustomAnswers({});
      setCommitmentAccepted(false);
      setInvalidDriveKey(null);
      try {
        const { program: nextProgram, form: nextForm } = await loadPublicProgramAdmission(programId, signal);
        if (signal.aborted) return;
        setProgram(nextProgram);
        setFormConfig(nextForm);
        setFields([]);
        if (nextForm && isRegistrationOpen(nextForm)) {
          const [{ data, error }, pretest] = await Promise.all([
            supabase.from("registration_form_fields").select("*").eq("form_id", nextForm.id).order("order_no").abortSignal(signal),
            programId ? loadPublicPretest(programId, signal).catch(() => null) : null,
          ]);
          if (signal.aborted) return;
          if (error) throw new Error("Pertanyaan formulir belum dapat dimuat.");
          setFields(data ?? []);
          setPublicPretest(pretest);
        }
        if (!userId || !nextProgram) return;

        const { data: profileData } = await supabase
          .from("profiles")
          .select(
            `
            full_name,
            email,
            phone,
            participant:participants (
              id,
              gender,
              birth_date,
              city
            )
          `,
          )
          .eq("id", userId)
          .abortSignal(signal)
          .maybeSingle();

        if (signal.aborted) return;
        const participant = Array.isArray(profileData?.participant) ? profileData.participant[0] : profileData?.participant;
        const email = profileData?.email || userEmail || "";
        setStandardData({
          full_name: profileData?.full_name || "",
          email,
          phone: profileData?.phone || "",
          city: participant?.city || "",
          gender: participant?.gender || "",
          birth_date: participant?.birth_date || "",
        });
        const { data: regCheck } = await supabase.rpc("check_user_program_registration", {
          p_user_id: userId,
          p_email: email || null,
          p_program_id: programId,
        }).abortSignal(signal);
        if (signal.aborted) return;
        const result = regCheck?.[0];
        if (result?.already_enrolled) {
          setAlreadyEnrolled(true);
          setEnrollmentStatus(result.enrollment_status);
        } else if (result?.already_applied) {
          setAlreadyApplied(true);
          setExistingAppStatus(result.application_status);
        }
      } catch (problem) {
        if (!signal.aborted) setLoadError(problem instanceof Error ? problem.message : "Formulir pendaftaran belum dapat dimuat.");
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    })();
    return () => controller.abort();
  }, [programId, userId, userEmail, reload]);

  const handleFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    fieldKey: string,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const validationError = getFileValidationError(file);
    if (validationError) {
      setFileErrors((prev) => ({ ...prev, [fieldKey]: validationError }));
      return;
    }

    setFileErrors((prev) => {
      const copy = { ...prev };
      delete copy[fieldKey];
      return copy;
    });

    setCustomAnswers((prev) => ({ ...prev, [fieldKey]: file }));
  };

  const handleDrag = (
    e: React.DragEvent,
    fieldKey: string,
    active: boolean,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive((prev) => ({ ...prev, [fieldKey]: active }));
  };

  const handleDrop = (e: React.DragEvent, fieldKey: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive((prev) => ({ ...prev, [fieldKey]: false }));

    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    const validationError = getFileValidationError(file);
    if (validationError) {
      setFileErrors((prev) => ({ ...prev, [fieldKey]: validationError }));
      return;
    }

    setFileErrors((prev) => {
      const copy = { ...prev };
      delete copy[fieldKey];
      return copy;
    });

    setCustomAnswers((prev) => ({ ...prev, [fieldKey]: file }));
  };

  const removeFile = (fieldKey: string) => {
    setCustomAnswers((prev) => {
      const copy = { ...prev };
      delete copy[fieldKey];
      return copy;
    });
    setFileErrors((prev) => {
      const copy = { ...prev };
      delete copy[fieldKey];
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!formConfig || loadError || !isRegistrationOpen(formConfig)) {
      setErrorMsg("Pendaftaran belum dibuka atau sudah ditutup.");
      return;
    }

    if (formConfig.commitment && !commitmentAccepted) {
      setErrorMsg("Baca dan setujui komitmen program sebelum mengirim.");
      return;
    }
    const invalidDriveField = fields.find((field) => {
      if (field.field_type !== "google_drive") return false;
      const answer = customAnswers[field.field_key];
      return typeof answer === "string" && !!answer.trim() && !googleDriveShareLink(answer);
    });
    if (invalidDriveField) {
      setErrorMsg(null);
      setInvalidDriveKey(invalidDriveField.field_key);
      document.getElementById(`application-field-${invalidDriveField.id}`)?.focus();
      return;
    }

    // Final file checks
    if (Object.keys(fileErrors).length > 0) {
      setErrorMsg(
        "Harap perbaiki kesalahan file sebelum mengirimkan formulir.",
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const normalizedPhone = normalizeWhatsappNumber(standardData.phone);
      if (
        !standardData.full_name.trim() ||
        !standardData.email.trim() ||
        !normalizedPhone
      ) {
        throw new Error("Nama lengkap, email, dan nomor WhatsApp wajib diisi.");
      }

      // 1. Upload files first
      const uploadedPaths: Record<string, string> = {};

      for (const field of fields) {
        if (field.field_type === "file") {
          const file = customAnswers[field.field_key];
          if (file instanceof File) {
            const fileExt = file.name.split(".").pop();
            const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
            const filePath = `applicants/${fileName}`;

            const { error: uploadError } = await supabase.storage
              .from("admission_documents")
              .upload(filePath, file);

            if (uploadError)
              throw new Error(`Gagal mengunggah file: ${file.name}`);
            uploadedPaths[field.field_key] = filePath;
          } else if (field.is_required && !file) {
            throw new Error(`File untuk ${field.label} wajib diunggah`);
          }
        }
      }

      const answersToSubmit = fields.map((f) => {
        const answer = customAnswers[f.field_key];
        let text = typeof answer === "string" ? answer : null;
        if (f.field_type === "google_drive" && text) text = googleDriveShareLink(text);
        if (f.field_type === "file") text = uploadedPaths[f.field_key] ?? null;
        return {
          form_field_key: f.field_key,
          value_text: text,
          value_json: f.field_type === "checkbox" ? answer === true : null,
        };
      });

      const receipt = !userId && programId && crypto.subtle
        ? await pretestReceipt(getPretestReceipt(programId)) : null;
      if (receipt && programId) savePretestReceipt(programId, null, receipt.key);
      const { data: submission, error: submissionError } =
        await supabase.functions.invoke("submit-admission", {
          body: {
            p_program_id: programId,
            p_full_name: standardData.full_name.trim(),
            p_email: standardData.email.trim(),
            p_phone: normalizedPhone,
            p_city: standardData.city.trim() || null,
            p_gender: standardData.gender || null,
            p_birth_date: standardData.birth_date || null,
            p_answers: answersToSubmit,
            p_pretest_access_hash: receipt?.hash ?? null,
            ...(typeof formConfig.selection_required === "boolean" && formConfig.updated_at ? {
              p_form_id: formConfig.id,
              p_form_updated_at: formConfig.updated_at,
              p_commitment_accepted: commitmentAccepted,
            } : {}),
          },
        });

      const applicantId = submission?.applicant_id as string | undefined;

      if (submissionError || !applicantId)
        throw submissionError ?? new Error("Pendaftaran tidak dapat disimpan.");

      setSubmittedApplicantId(applicantId);
      if (programId && typeof submission.pretest_choice_id === "string") {
        const issuedKey = typeof submission.pretest_access_key === "string" && pretestKeyPattern.test(submission.pretest_access_key)
          ? submission.pretest_access_key : null;
        const key = issuedKey ?? receipt?.key ?? null;
        if (key) savePretestReceipt(programId, submission.pretest_choice_id, key);
        setPretestAccess({ choiceId: submission.pretest_choice_id, key });
      }
      setAssignedGroup(null);
      setGroupLinkError(null);
      setStandardData((current) => ({ ...current, phone: normalizedPhone }));

      setIsSuccess(true);
    } catch (err: unknown) {
      setErrorMsg(await getAdmissionErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const prepareAssignedGroupLink = async () => {
    if (!formConfig || !submittedApplicantId || isLoadingGroupLink || assignedGroup) {
      return;
    }

    setIsLoadingGroupLink(true);
    setGroupLinkError(null);
    try {
      const { data, error } = await supabase.rpc("claim_registration_group_link", {
        p_form_id: formConfig.id,
        p_applicant_id: submittedApplicantId,
        p_gender: standardData.gender || null,
      });
      const claim = Array.isArray(data) ? data[0] : data;
      if (error || typeof claim?.group_link !== "string" || !validHttpLink(claim.group_link)) {
        setGroupLinkError(error?.message || "Tautan grup belum tersedia atau semua tautan sudah penuh.");
        return;
      }
      setAssignedGroup({ link: claim.group_link, name: typeof claim.group_name === "string" ? claim.group_name : undefined });
    } catch {
      setGroupLinkError("Undangan grup belum dapat dimuat. Coba lagi.");
    } finally {
      setIsLoadingGroupLink(false);
    }
  };

  if (commitmentPage) return commitmentPage;
  if (isLoading) return <FormSkeleton />;

  if (loadError) return (
    <div className="min-h-[45vh] flex items-center justify-center p-4">
      <Card className="max-w-lg text-center">
        <CardContent className="space-y-4 p-6">
          <h1 className="text-xl font-bold">Formulir belum tersedia</h1>
          <p role="alert" className="text-sm text-muted-foreground">{loadError}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" asChild><Link to={catalogPath}>Kembali ke katalog</Link></Button>
            <Button onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );

  if (!program || !formConfig)
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <Card className="max-w-md text-center shadow-xl border-0">
          <CardContent className="pt-10 pb-10">
            <AlertCircle className="h-16 w-16 text-slate-300 mx-auto mb-4" />
            <h2 className="text-xl font-bold text-slate-800 mb-2">
              Formulir belum tersedia
            </h2>
            <p className="text-slate-500 mb-6">
              Program ini belum memiliki formulir pendaftaran yang dapat diisi.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" asChild><Link to={catalogPath}>Kembali ke katalog</Link></Button>
              <Button asChild><Link to={statusPath}>Cek status pendaftaran</Link></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );

  const registrationState = getRegistrationWindowState(formConfig);

  if (registrationState !== "open" && !alreadyEnrolled && !alreadyApplied) {
    const isUpcoming = registrationState === "upcoming";

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <Card className="max-w-lg text-center shadow-xl border-0">
          <CardContent className="pt-10 pb-10">
            <AlertCircle
              className={`h-16 w-16 mx-auto mb-4 ${isUpcoming ? "text-sky-400" : "text-slate-300"}`}
            />
            <h2 className="text-xl font-bold text-slate-800 mb-2">
              {isUpcoming ? "Pendaftaran Belum Dibuka" : "Pendaftaran Ditutup"}
            </h2>
            <p className="text-slate-500 mb-6">
              {isUpcoming
                ? `Pendaftaran program ini akan dibuka pada ${formatWibDateTime(formConfig.registration_open_at)} WIB.`
                : `Periode pendaftaran program ini berakhir pada ${formatWibDateTime(formConfig.registration_close_at)} WIB.`}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" asChild><Link to={catalogPath}>Kembali ke katalog</Link></Button>
              <Button asChild><Link to={statusPath}>Cek status pendaftaran</Link></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isSuccess)
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary/5 to-white p-4">
        <Card className="max-w-lg text-center shadow-2xl border-0">
          <div className="h-2 w-full bg-emerald-500"></div>
          <CardContent className="pt-10 pb-10 px-6 sm:px-10">
            <CheckCircle2 className="h-20 w-20 text-emerald-500 mx-auto mb-6 animate-in zoom-in duration-500" />
            <h2 className="text-2xl font-bold text-slate-900 mb-3">
              Pendaftaran Berhasil!
            </h2>
            <p className="text-slate-600 mb-8 leading-relaxed">
              Terima kasih, <strong>{standardData.full_name}</strong>.
              Pendaftaran Anda untuk program <strong>{program.name}</strong>{" "}
              sudah tercatat. {pretestAccess ? "Lanjutkan ke pre-test pada bagian di bawah." : formConfig.selection_required
                ? "Pengelola akan meninjau hasil seleksi sebelum menetapkan penerimaan. Pantau perkembangannya melalui Cek Status."
                : "Tim admin akan meninjau pengajuan Anda."}
            </p>

            {pretestAccess && <section className="pretest-success-panel" aria-labelledby="admission-pretest-next">
              <h3 id="admission-pretest-next">Kerjakan pre-test</h3>
              <p>{pretestAccess.key ? "Salin dan simpan tautan pribadi untuk membuka kembali pre-test jika tab tertutup." : "Gunakan akun pendaftaran ini untuk melanjutkan pre-test atau melihat hasil."}</p>
              <Button asChild className="min-h-11"><Link to={pretestPath(program.id, pretestAccess.choiceId, pretestAccess.key)}>Buka pre-test</Link></Button>
              {pretestAccess.key && <PretestReceiptLink path={pretestPath(program.id, pretestAccess.choiceId, pretestAccess.key)} />}
            </section>}

            {/* Group Invitation Link Section */}
            {normalizeGroupSettings(formConfig?.group_settings).platform !==
              "none" && (
              <div className="mb-8 border border-primary/10 rounded-2xl bg-primary/5 overflow-hidden text-left animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="bg-primary/10 px-6 py-4 border-b border-primary/10">
                  <h4 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                    <span>
                      Bergabung dengan Grup{" "}
                      {normalizeGroupSettings(formConfig.group_settings)
                        .platform === "whatsapp"
                        ? "WhatsApp"
                        : "Telegram"}
                    </span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                    Sistem akan memberikan tautan grup yang masih memiliki
                    kuota.
                  </p>
                </div>
                <div className="p-6 flex flex-col gap-3">
                  {groupLinkError && (
                    <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                      {groupLinkError}
                    </div>
                  )}
                  {assignedGroup ? (
                    <>
                      <p role="status" className="text-sm text-slate-700">{assignedGroup.name ? `Undangan untuk ${assignedGroup.name} siap dibuka.` : "Tautan undangan siap dibuka."}</p>
                      <Button asChild className="min-h-11 w-full">
                        <a href={assignedGroup.link} target="_blank" rel="noreferrer">Buka tautan grup</a>
                      </Button>
                    </>
                  ) : (
                    <Button type="button" onClick={() => void prepareAssignedGroupLink()} disabled={isLoadingGroupLink || !submittedApplicantId}
                      className="min-h-11 w-full">
                      {isLoadingGroupLink ? "Menyiapkan tautan…" : "Siapkan tautan grup"}
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 mb-8 inline-block text-left w-full">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                Simpan Informasi Ini
              </p>
              <p className="text-sm font-medium text-slate-800">
                Email: {standardData.email}
              </p>
              <p className="text-sm font-medium text-slate-800">
                No. WA: {standardData.phone}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row justify-center gap-3">
              {isLearnerPortal && (
                <Button
                  onClick={() => navigate("/learner/cek-status")}
                  variant="outline"
                  className="border-primary/20 text-primary hover:bg-primary/5 w-full sm:w-auto"
                >
                  Cek Status Pendaftaran
                </Button>
              )}
              <Button
                onClick={() =>
                  navigate(isLearnerPortal ? "/learner" : "/cek-status")
                }
                className="bg-primary hover:bg-primary/90 w-full sm:w-auto text-white font-bold"
              >
                {isLearnerPortal
                  ? "Kembali ke Dashboard"
                  : "Cek Status Pendaftaran"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );

  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        {/* Back Navigation Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80">
          <Button variant="ghost" className="min-h-11" asChild>
            <Link to={isLearnerPortal ? "/learner" : `/katalog/${program.id}`}><ChevronLeft className="h-4 w-4" />{isLearnerPortal ? "Kembali" : "Detail program"}</Link>
          </Button>
          {!alreadyApplied && <Button variant="outline" className="min-h-11" asChild><Link to={statusPath}>Cek status pendaftaran</Link></Button>}
        </div>

        <div className="text-center">
          <div className="inline-flex items-center justify-center h-16 w-16 rounded-2xl bg-primary/10 text-primary mb-6 shadow-inner">
            <BookOpen className="h-8 w-8" />
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
            {formConfig.title}
          </h1>
          <p className="mt-3 text-lg text-slate-600">{program.name}</p>
        </div>

        {/* Guard for Already Enrolled */}
        {alreadyEnrolled ? (
          <Card className="shadow-lg border-emerald-100 overflow-hidden">
            <div className="h-2 bg-emerald-500"></div>
            <CardContent className="p-8 text-center space-y-6">
              <div className="h-16 w-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <Check className="h-8 w-8" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-slate-800">
                  Anda Sudah Terdaftar
                </h3>
                <p className="text-slate-500 text-sm max-w-md mx-auto leading-relaxed">
                  Anda telah terdaftar secara aktif dalam program{" "}
                  <strong>{program.name}</strong> dengan status kelas/angkatan{" "}
                  <strong>{enrollmentStatus}</strong>.
                </p>
              </div>
              <div className="pt-2">
                <Button
                  onClick={() => navigate(isLearnerPortal ? "/learner" : "/")}
                  className="bg-primary hover:bg-primary/90 text-white font-bold"
                >
                  Kembali ke Dashboard
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : alreadyApplied ? (
          /* Guard for Already Applied */
          <Card className="shadow-lg border-amber-100 overflow-hidden">
            <div className="h-2 bg-amber-500"></div>
            <CardContent className="p-8 text-center space-y-6">
              <div className="h-16 w-16 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto shadow-inner animate-pulse">
                <FileText className="h-8 w-8" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-slate-800">
                  {existingAppStatus ? applicantStatusLabels[existingAppStatus] : "Status pendaftaran"}
                </h3>
                <p className="text-slate-500 text-sm max-w-md mx-auto leading-relaxed">
                  {existingAppStatus === "revision_requested"
                    ? "Periksa WhatsApp atau email yang digunakan saat mendaftar untuk petunjuk perbaikan dari pengelola."
                    : existingAppStatus === "accepted_next"
                      ? "Tempat Anda untuk sesi berikutnya sudah tercatat. Panitia akan menghubungi Anda saat jadwal tersedia."
                    : "Pendaftaran Anda sudah tercatat untuk program ini."}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
                <Button
                  variant="outline"
                  className="border-primary/20 text-primary hover:bg-primary/5"
                  asChild
                >
                  <Link to={statusPath}>Cek status pendaftaran</Link>
                </Button>
                <Button
                  onClick={() => navigate(isLearnerPortal ? "/learner" : "/")}
                  className="bg-primary hover:bg-primary/90 text-white font-bold"
                >
                  Kembali ke Dashboard
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          /* Main Form Card */
          <Card className="shadow-xl border-slate-200 overflow-hidden">
            <div className="h-2 bg-gradient-to-r from-primary via-purple-500 to-pink-500"></div>

            <CardHeader className="bg-white border-b border-slate-100 px-5 py-5 sm:px-8 sm:py-6">
              <CardDescription className="text-base text-slate-600 leading-relaxed whitespace-pre-wrap">
                {formConfig.description ||
                  "Silakan lengkapi formulir di bawah ini dengan data yang sebenar-benarnya."}
              </CardDescription>
            </CardHeader>

            <CardContent className="p-0">
              <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-8">
                {errorMsg && (
                  <div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm font-medium flex gap-3 items-start">
                    <AlertCircle className="h-5 w-5 shrink-0" />
                    <p>{errorMsg}</p>
                  </div>
                )}

                {publicPretest && <section className="admission-selection-panel" aria-label="Pre-test pendaftaran">
                  <ClipboardCheck size={20} aria-hidden="true" />
                  <div>
                    <h4>{publicPretest.title}</h4>
                    <p>Pre-test · {publicPretest.question_count} soal setelah formulir dikirim.</p>
                    <p>{publicPretest.purpose === "selection" ? `Nilai minimum seleksi ${publicPretest.passing_score} dari 100.` : "Panitia menggunakan hasil untuk memetakan pengetahuan awal Anda."}</p>
                  </div>
                </section>}
                {formConfig.selection_required && (
                  <section className="admission-selection-panel" aria-label="Tahap seleksi">
                    <ClipboardCheck size={21} aria-hidden="true" />
                    <div>
                      <h2>Program ini memiliki tahap seleksi</h2>
                      <p>Kirim formulir dan pantau keputusan seleksi melalui Cek Status Pendaftaran.</p>
                      {formConfig.selection_instructions && <p className="admission-commitment-copy">{formConfig.selection_instructions}</p>}
                    </div>
                  </section>
                )}

                {/* Data Diri Standar */}
                <div>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 pb-2 border-b">
                    Data Diri Calon Peserta
                  </h3>

                  {/* Account Info Summary for Logged-in Users */}
                  {session && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 mb-6">
                      <div className="flex items-center gap-2 mb-3">
                        <CheckCircle2 className="h-5 w-5 text-primary animate-in zoom-in" />
                        <h4 className="text-sm font-bold text-slate-800">
                          Mendaftar dengan Akun Terhubung
                        </h4>
                      </div>
                      <p className="text-xs text-slate-500 mb-4 leading-relaxed">
                        Anda sedang masuk ke sistem. Data pendaftaran akan
                        otomatis terhubung dengan profil Anda di bawah ini:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-white p-4 rounded-lg border border-slate-100 shadow-sm">
                        <div>
                          <span className="text-xs text-slate-400 block mb-0.5">
                            Nama Lengkap
                          </span>
                          <span className="font-semibold text-slate-800">
                            {standardData.full_name || (
                              <span className="text-rose-500 font-normal italic text-xs">
                                Belum diatur
                              </span>
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-400 block mb-0.5">
                            Email
                          </span>
                          <span className="font-semibold text-slate-800">
                            {standardData.email || (
                              <span className="text-rose-500 font-normal italic text-xs">
                                Belum diatur
                              </span>
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-400 block mb-0.5">
                            No. WhatsApp / Telepon
                          </span>
                          <span className="font-semibold text-slate-800">
                            {standardData.phone || (
                              <span className="text-rose-500 font-normal italic text-xs">
                                Belum diatur
                              </span>
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-400 block mb-0.5">
                            Jenis Kelamin
                          </span>
                          <span className="font-semibold text-slate-800">
                            {standardData.gender || (
                              <span className="text-rose-500 font-normal italic text-xs">
                                Belum diatur
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-primary mt-3 font-medium">
                        * Periksa dan ubah data bila perlu. Nama dan nomor
                        WhatsApp diperbarui ke profil saat pendaftaran dikirim.
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="sm:col-span-2">
                      <label htmlFor="application-name" className="block text-sm font-semibold text-slate-700 mb-1.5">
                        Nama Lengkap Sesuai KTP{" "}
                        <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        id="application-name"
                        required
                        autoComplete="name"
                        placeholder="Misal: Ahmad Fulan"
                        value={standardData.full_name}
                        onChange={(e) =>
                          setStandardData({
                            ...standardData,
                            full_name: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div>
                      <label htmlFor="application-email" className="block text-sm font-semibold text-slate-700 mb-1.5">
                        Email Aktif <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        id="application-email"
                        required
                        type="email"
                        autoComplete="email"
                        readOnly={Boolean(session)}
                        aria-describedby={
                          session ? "account-email-note" : undefined
                        }
                        className={
                          session ? "bg-slate-50 text-slate-600" : undefined
                        }
                        placeholder="email@contoh.com"
                        value={standardData.email}
                        onChange={(e) =>
                          setStandardData({
                            ...standardData,
                            email: e.target.value,
                          })
                        }
                      />
                      {session && (
                        <p
                          id="account-email-note"
                          className="mt-1.5 text-xs text-slate-500"
                        >
                          Email mengikuti akun yang sedang masuk.
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="application-whatsapp" className="block text-sm font-semibold text-slate-700 mb-1.5">
                        No. WhatsApp <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        id="application-whatsapp"
                        aria-describedby="application-whatsapp-note"
                        required
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        maxLength={18}
                        placeholder="0812xxxxxx"
                        value={standardData.phone}
                        onBlur={(e) =>
                          setStandardData({
                            ...standardData,
                            phone: normalizeWhatsappNumber(e.target.value),
                          })
                        }
                        onChange={(e) =>
                          setStandardData({
                            ...standardData,
                            phone: e.target.value,
                          })
                        }
                      />
                      <p id="application-whatsapp-note" className="mt-1.5 text-xs text-slate-500">Gunakan nomor yang dapat dihubungi pengelola.</p>
                    </div>
                    <div>
                      <label htmlFor="application-gender" className="block text-sm font-semibold text-slate-700 mb-1.5">
                        Jenis Kelamin <span className="text-rose-500">*</span>
                      </label>
                      <select
                        id="application-gender"
                        required
                        className="field-control min-h-11 text-base sm:text-sm"
                        value={standardData.gender}
                        onChange={(e) =>
                          setStandardData({
                            ...standardData,
                            gender: e.target.value,
                          })
                        }
                      >
                        <option value="" disabled>
                          Pilih Jenis Kelamin
                        </option>
                        <option value="Laki-laki">Laki-laki</option>
                        <option value="Perempuan">Perempuan</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="application-birth" className="block text-sm font-semibold text-slate-700 mb-1.5">
                        Tanggal Lahir
                      </label>
                      <Input
                        id="application-birth"
                        type="date"
                        max={wibDateKey(new Date().toISOString())}
                        value={standardData.birth_date}
                        onChange={(e) =>
                          setStandardData({
                            ...standardData,
                            birth_date: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="application-city" className="block text-sm font-semibold text-slate-700 mb-1.5">
                        Kota Domisili
                      </label>
                      <Input
                        id="application-city"
                        placeholder="Misal: Jakarta Selatan"
                        value={standardData.city}
                        onChange={(e) =>
                          setStandardData({
                            ...standardData,
                            city: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Custom Fields */}
                {fields.length > 0 && (
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 mb-4 pb-2 border-b">
                      Informasi Tambahan
                    </h3>
                    <div className="space-y-5">
                      {fields.map((field) => {
                        const value = customAnswers[field.field_key];
                        const textAnswer = typeof value === "string" ? value : "";
                        const inputId = `application-field-${field.id}`;
                        const help = field.help_text || (field.field_type === "google_drive"
                          ? "Gunakan tautan berbagi Google Drive atau Google Docs. Pastikan pengelola memiliki akses baca."
                          : "");
                        const invalidDrive = invalidDriveKey === field.field_key;
                        const describedBy = [help && `${inputId}-help`, (invalidDrive || fileErrors[field.field_key]) && `${inputId}-error`]
                          .filter(Boolean).join(" ") || undefined;
                        const label = <>
                          {field.label}{" "}
                          {field.is_required && <span className="text-rose-600" aria-hidden="true">*</span>}
                        </>;
                        return (
                        <div key={field.id} className="admission-public-question">
                          {field.field_type === "checkbox" ? (
                            <label className="admission-form-toggle">
                              <input id={inputId} type="checkbox" required={field.is_required} aria-describedby={describedBy}
                                checked={value === true} onChange={(event) =>
                                  setCustomAnswers((current) => ({ ...current, [field.field_key]: event.target.checked }))} />
                              <span><strong>{label}</strong></span>
                            </label>
                          ) : (
                          <label htmlFor={inputId} className="block text-sm font-semibold text-slate-700">
                            {label}
                          </label>
                          )}
                          {help && <p id={`${inputId}-help`} className="admission-editor-hint">{help}</p>}

                          {["text", "email", "phone", "google_drive"].includes(
                            field.field_type,
                          ) && (
                            <Input
                              id={inputId}
                              required={field.is_required}
                              aria-describedby={describedBy}
                              aria-invalid={invalidDrive || undefined}
                              type={
                                field.field_type === "google_drive" ? "url" : field.field_type === "email"
                                  ? "email"
                                  : field.field_type === "phone"
                                    ? "tel"
                                    : "text"
                              }
                              inputMode={
                                field.field_type === "phone" ? "tel" : undefined
                              }
                              placeholder={field.field_type === "google_drive" ? "https://drive.google.com/…" : undefined}
                              maxLength={field.field_type === "google_drive" ? 2048 : undefined}
                              className="min-h-11 text-base sm:text-sm"
                              value={textAnswer}
                              onChange={(event) => {
                                setCustomAnswers({ ...customAnswers, [field.field_key]: event.target.value });
                                if (invalidDrive) setInvalidDriveKey(null);
                              }}
                            />
                          )}
                          {invalidDrive && (
                            <p id={`${inputId}-error`} role="alert" className="program-error">Gunakan tautan HTTPS dari Google Drive atau Google Docs.</p>
                          )}

                          {field.field_type === "textarea" && (
                            <textarea
                              id={inputId}
                              required={field.is_required}
                              aria-describedby={describedBy}
                              className="field-control min-h-[100px] text-base sm:text-sm"
                              value={textAnswer}
                              onChange={(e) =>
                                setCustomAnswers({
                                  ...customAnswers,
                                  [field.field_key]: e.target.value,
                                })
                              }
                            />
                          )}

                          {field.field_type === "select" && (
                            <select
                              id={inputId}
                              required={field.is_required}
                              aria-describedby={describedBy}
                              className="field-control min-h-11 text-base sm:text-sm"
                              value={textAnswer}
                              onChange={(e) =>
                                setCustomAnswers({
                                  ...customAnswers,
                                  [field.field_key]: e.target.value,
                                })
                              }
                            >
                              <option value="" disabled={field.is_required}>
                                {field.is_required ? "Pilih jawaban" : "Kosongkan jawaban"}
                              </option>
                              {(field.options_json || []).map((opt: string) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          )}

                          {field.field_type === "file" && (
                            <div className="space-y-1.5">
                              <div
                                className={`border-2 border-dashed rounded-xl p-5 transition-all text-center relative focus-within:ring-2 focus-within:ring-primary ${
                                  dragActive[field.field_key]
                                    ? "border-primary bg-primary/5"
                                    : customAnswers[field.field_key]
                                      ? "border-emerald-200 bg-emerald-50/10"
                                      : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                                }`}
                                onDragOver={(e) =>
                                  handleDrag(e, field.field_key, true)
                                }
                                onDragLeave={(e) =>
                                  handleDrag(e, field.field_key, false)
                                }
                                onDrop={(e) => handleDrop(e, field.field_key)}
                              >
                                <input
                                  id={inputId}
                                  type="file"
                                  accept={allowedAdmissionAccept}
                                  required={
                                    field.is_required &&
                                    !customAnswers[field.field_key]
                                  }
                                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                  aria-invalid={!!fileErrors[field.field_key]}
                                  aria-describedby={describedBy}
                                  onChange={(e) =>
                                    handleFileChange(e, field.field_key)
                                  }
                                />
                                <div className="pointer-events-none flex flex-col items-center gap-2">
                                  {customAnswers[field.field_key] ? (
                                    <>
                                      <div className="h-12 w-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center animate-in zoom-in">
                                        <CheckCircle2 className="h-6 w-6" />
                                      </div>
                                      <span className="text-sm font-semibold text-slate-800 break-all max-w-[280px]">
                                        {value instanceof File ? value.name : "File terunggah"}
                                      </span>
                                      <span className="text-xs text-slate-400">
                                        Klik / seret file untuk mengganti
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <div className="h-12 w-12 bg-slate-200 text-slate-500 rounded-full flex items-center justify-center transition-colors">
                                        <Upload className="h-5 w-5" />
                                      </div>
                                      <span className="text-sm font-medium text-slate-700">
                                        Pilih File atau Tarik ke Sini
                                      </span>
                                      <span className="text-xs text-slate-400">
                                        PDF, Office, JPG, PNG, atau WebP.
                                        Maksimal 10MB.
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Upload control tools if file exists */}
                              {customAnswers[field.field_key] && (
                                <div className="flex justify-end">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => removeFile(field.field_key)}
                                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 flex items-center gap-1.5 h-8 px-2.5 rounded-lg"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" /> Hapus
                                    File
                                  </Button>
                                </div>
                              )}

                              {fileErrors[field.field_key] && (
                                <p id={`application-field-error-${field.id}`} role="alert" className="text-xs font-semibold text-rose-600 mt-1 flex items-center gap-1">
                                  <AlertCircle className="h-3 w-3 shrink-0" />{" "}
                                  {fileErrors[field.field_key]}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {formConfig.commitment && (
                  <fieldset className="admission-editor-fieldset admission-commitment-editor">
                    <legend>Persetujuan komitmen</legend>
                    <Button asChild variant="outline" className="admission-commitment-link">
                      <Link to={admissionCommitmentPath(location.pathname, formConfig)}>
                        <BookOpen size={16} aria-hidden="true" /> Baca {formConfig.commitment.title}
                      </Link>
                    </Button>
                    <label className="admission-form-toggle">
                      <input ref={commitmentInput} type="checkbox" checked={commitmentAccepted} required
                        onChange={(event) => setCommitmentAccepted(event.target.checked)} />
                      <span><strong>Saya sudah membaca dan menyetujui komitmen program.</strong></span>
                    </label>
                  </fieldset>
                )}

                <div className="pt-6 border-t">
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full h-12 text-base font-bold shadow-lg bg-primary hover:bg-primary/90 text-white font-bold transition-colors"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        Memproses Pendaftaran...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        Kirim Pendaftaran <Send className="h-4 w-4" />
                      </span>
                    )}
                  </Button>
                  {!formConfig.commitment && <p className="text-center text-xs text-slate-400 mt-4 leading-normal">
                    Dengan mengirimkan pendaftaran, Anda menyetujui seluruh
                    ketentuan program ini.
                  </p>}
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
