import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, Outlet } from "react-router-dom";
import { FullPageLoader } from "../components/ui/full-page-loader";
import { DashboardRedirect, ProtectedRoute } from "./ProtectedRoute";

const AssignmentsPage = lazy(() => import("./shared/AssignmentsPage").then(m => ({default:m.AssignmentsPage})));
const AssignmentDetailPage = lazy(() => import("./shared/AssignmentsPage").then(m => ({default:m.AssignmentDetailPage})));

const GuardianDashboardPage = lazy(() => import('./guardian/GuardianDashboardPage').then(m=>({default:m.GuardianDashboardPage})));
const LearnerQuranPage = lazy(() => import('./learner/LearnerQuranPage').then(m=>({default:m.LearnerQuranPage})));
const StaffHomePage = lazy(() => import('./shared/StaffHomePage').then(m=>({default:m.StaffHomePage})));
const ContentAccessPage = lazy(() => import('./shared/StaffHomePage').then(m=>({default:m.ContentAccessPage})));
const AgendaPage = lazy(() => import("./shared/AgendaPage").then((m) => ({ default: m.AgendaPage })));

const AdminLayout = lazy(() =>
  import("../layouts/AdminLayout").then((module) => ({ default: module.AdminLayout })),
);
const LearnerLayout = lazy(() =>
  import("../layouts/LearnerLayout").then((module) => ({ default: module.LearnerLayout })),
);
const PublicLayout = lazy(() =>
  import("../layouts/PublicLayout").then((module) => ({ default: module.PublicLayout })),
);
const SuperAdminLayout = lazy(() =>
  import("../layouts/SuperAdminLayout").then((module) => ({
    default: module.SuperAdminLayout,
  })),
);
const TeacherLayout = lazy(() =>
  import("../layouts/TeacherLayout").then((module) => ({ default: module.TeacherLayout })),
);
const LoginPage = lazy(() =>
  import("./auth/LoginPage").then((module) => ({ default: module.LoginPage })),
);
const LearnerAuthCallbackPage = lazy(() =>
  import("./auth/LearnerAuthCallbackPage").then((module) => ({
    default: module.LearnerAuthCallbackPage,
  })),
);
const UpdatePasswordPage = lazy(() =>
  import("./auth/UpdatePasswordPage").then((module) => ({
    default: module.UpdatePasswordPage,
  })),
);
const NoRolePage = lazy(() =>
  import("./auth/NoRolePage").then((module) => ({ default: module.NoRolePage })),
);
const AdminDashboardPage = lazy(() =>
  import("./admin/AdminDashboardPage").then((module) => ({
    default: module.AdminDashboardPage,
  })),
);
const AdminPlaceholderPage = lazy(() =>
  import("./admin/AdminPlaceholderPage").then((module) => ({
    default: module.AdminPlaceholderPage,
  })),
);
const AdminApplicantListPage = lazy(() =>
  import("./admin/AdminApplicantListPage").then((module) => ({
    default: module.AdminApplicantListPage,
  })),
);
const AdminProgramListPage = lazy(() =>
  import("./admin/AdminProgramListPage").then((module) => ({
    default: module.AdminProgramListPage,
  })),
);
const AdminParticipantListPage = lazy(() =>
  import("./admin/AdminParticipantListPage").then((module) => ({
    default: module.AdminParticipantListPage,
  })),
);
const AdminParticipantDetailPage = lazy(() =>
  import("./admin/AdminParticipantDetailPage").then((module) => ({
    default: module.AdminParticipantDetailPage,
  })),
);
const AdminTranscriptPage = lazy(() =>
  import("./admin/AdminTranscriptPage").then((module) => ({
    default: module.AdminTranscriptPage,
  })),
);
const ProgramBuilderPage = lazy(() =>
  import("./admin/ProgramBuilderPage").then((module) => ({
    default: module.ProgramBuilderPage,
  })),
);
const AdminProgramReportPage = lazy(() =>
  import("./admin/AdminProgramReportPage").then((module) => ({
    default: module.AdminProgramReportPage,
  })),
);
const AdminFinancePage = lazy(() =>
  import("./admin/AdminFinancePage").then((module) => ({
    default: module.AdminFinancePage,
  })),
);
const AdminProfilePage = lazy(() =>
  import("./admin/AdminProfilePage").then((module) => ({
    default: module.AdminProfilePage,
  })),
);
const AdminAnnouncementsPage = lazy(() =>
  import("./admin/AdminAnnouncementsPage").then((module) => ({
    default: module.AdminAnnouncementsPage,
  })),
);
const CertificateTemplatesPage = lazy(() =>
  import("./admin/certificates/CertificateTemplatesPage").then((module) => ({
    default: module.CertificateTemplatesPage,
  })),
);
const CertificateEligibilityPage = lazy(() =>
  import("./admin/certificates/CertificateEligibilityPage").then((module) => ({
    default: module.CertificateEligibilityPage,
  })),
);
const CertificateQueuePage = lazy(() =>
  import("./admin/certificates/CertificateQueuePage").then((module) => ({
    default: module.CertificateQueuePage,
  })),
);
const LearnerDashboardPage = lazy(() =>
  import("./learner/LearnerPortalHomePage").then((module) => ({
    default: module.LearnerPortalHomePage,
  })),
);
const LearnerTranscriptPage = lazy(() =>
  import("./learner/LearnerTranscriptPage").then((module) => ({
    default: module.LearnerTranscriptPage,
  })),
);
const LearnerProfilePage = lazy(() =>
  import("./learner/LearnerPortalHomePage").then((module) => ({
    default: module.LearnerPortalProfilePage,
  })),
);
const LearnerProgressPage = lazy(() => import("./learner/LearnerProgressPage").then(module => ({ default: module.LearnerProgressPage })));
const LearnerProgramLessonsPage = lazy(() =>
  import("./learner/LearnerProgramLessonsPage").then((module) => ({
    default: module.LearnerProgramLessonsPage,
  })),
);
const LearnerProgramDetailPage = lazy(() =>
  import("./learner/LearnerProgramDetailPage").then((module) => ({
    default: module.LearnerProgramDetailPage,
  })),
);
const LearnerLessonPage = lazy(() =>
  import("./learner/LearnerLessonPage").then((module) => ({
    default: module.LearnerLessonPage,
  })),
);
const LearnerQuizPage = lazy(() =>
  import("./learner/LearnerQuizPage").then((module) => ({
    default: module.LearnerQuizPage,
  })),
);
const LearnerPlaceholderPage = lazy(() =>
  import("./learner/LearnerPlaceholderPage").then((module) => ({
    default: module.LearnerPlaceholderPage,
  })),
);
const LearnerHelpPage = lazy(() =>
  import("./learner/LearnerHelpPage").then((module) => ({
    default: module.LearnerHelpPage,
  })),
);
const LearnerFinancePage = lazy(() =>
  import("./learner/LearnerFinancePage").then((module) => ({
    default: module.LearnerFinancePage,
  })),
);
const TeacherSyllabusPage = lazy(() =>
  import("./teacher/TeacherSyllabusPage").then((module) => ({
    default: module.TeacherSyllabusPage,
  })),
);
const ProgramCatalogPage = lazy(() => import("./public/ProgramCatalogPage").then(m=>({default:m.ProgramCatalogPage})));
const AdmissionPortalPage = lazy(() =>
  import("./public/AdmissionPortalPage").then((module) => ({
    default: module.AdmissionPortalPage,
  })),
);
const AdmissionCommitmentPage = lazy(() =>
  import("./public/AdmissionCommitmentPage").then((module) => ({
    default: module.AdmissionCommitmentPage,
  })),
);
const AdmissionPretestPage = lazy(() =>
  import("./public/AdmissionPretestPage").then((module) => ({ default: module.AdmissionPretestPage })),
);
const ProgramDetailPage = lazy(() =>
  import("./public/ProgramDetailPage").then((module) => ({
    default: module.ProgramDetailPage,
  })),
);
const AdmissionStatusPage = lazy(() =>
  import("./public/AdmissionStatusPage").then((module) => ({
    default: module.AdmissionStatusPage,
  })),
);
const SuperAdminDashboardPage = lazy(() =>
  import("./superadmin/SuperAdminDashboardPage").then((module) => ({
    default: module.SuperAdminDashboardPage,
  })),
);
const SuperAdminPlaceholderPage = lazy(() =>
  import("./superadmin/SuperAdminPlaceholderPage").then((module) => ({
    default: module.SuperAdminPlaceholderPage,
  })),
);
const GlobalSettingsPage = lazy(() =>
  import("./superadmin/GlobalSettingsPage").then((module) => ({
    default: module.GlobalSettingsPage,
  })),
);
const UnitGovernancePage = lazy(() =>
  import("./superadmin/UnitGovernancePage").then((module) => ({
    default: module.UnitGovernancePage,
  })),
);
const SystemAuditPage = lazy(() =>
  import("./superadmin/SystemAuditPage").then((module) => ({
    default: module.SystemAuditPage,
  })),
);
const SystemHelpdeskPage = lazy(() =>
  import("./superadmin/SystemHelpdeskPage").then((module) => ({
    default: module.SystemHelpdeskPage,
  })),
);
const SystemContentReviewPage = lazy(() =>
  import("./superadmin/SystemContentReviewPage").then((module) => ({
    default: module.SystemContentReviewPage,
  })),
);
const SystemUsersPage = lazy(() =>
  import("./superadmin/SystemUsersPage").then((module) => ({
    default: module.SystemUsersPage,
  })),
);
const TeacherPortalHomePage = lazy(() =>
  import("./teacher/TeacherPortalHomePage").then((module) => ({
    default: module.TeacherPortalHomePage,
  })),
);
const MentorHalaqahPage = lazy(() =>
  import("./teacher/MentorHalaqahPage").then((module) => ({
    default: module.MentorHalaqahPage,
  })),
);
const MentorQuranPage = lazy(() =>
  import("./teacher/MentorQuranPage").then((module) => ({
    default: module.MentorQuranPage,
  })),
);
const TeacherPlaceholderPage = lazy(() =>
  import("./teacher/TeacherPlaceholderPage").then((module) => ({
    default: module.TeacherPlaceholderPage,
  })),
);
const TeacherClassPage = lazy(() =>
  import("./teacher/TeacherClassPage").then((module) => ({
    default: module.TeacherClassPage,
  })),
);
const TeacherClassDashboardPage = lazy(() =>
  import("./teacher/TeacherClassDashboardPage").then((module) => ({
    default: module.TeacherClassDashboardPage,
  })),
);
const TeacherProgressPage = lazy(() => import("./teacher/TeacherProgressPage").then(m => ({ default: m.TeacherProgressPage })));
const TeacherContentPage = lazy(() =>
  import("./teacher/TeacherContentPage").then((module) => ({
    default: module.TeacherContentPage,
  })),
);
const TeacherReviewPage = lazy(() =>
  import("./teacher/TeacherReviewPage").then((module) => ({
    default: module.TeacherReviewPage,
  })),
);
const QuizEssayReviewPage = lazy(() =>
  import("./teacher/QuizEssayReviewPage").then((module) => ({
    default: module.QuizEssayReviewPage,
  })),
);
const TeacherProfilePage = lazy(() =>
  import("./teacher/TeacherProfilePage").then((module) => ({
    default: module.TeacherProfilePage,
  })),
);
const LessonBoardEditorPage = lazy(() =>
  import("./teacher/LessonBoardEditorPage").then((module) => ({
    default: module.LessonBoardEditorPage,
  })),
);

const AnnouncementInboxPage=lazy(()=>import('./shared/AnnouncementInboxPage').then(m=>({default:m.AnnouncementInboxPage})));

function RouteFallback() {
  return <FullPageLoader message="Memuat halaman..." />;
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<Navigate to="/auth/login" replace />} />
        <Route path="/admin/login" element={<LoginPage portal="learner" />} />
        <Route path="/teacher/login" element={<LoginPage portal="learner" />} />
        <Route path="/musyrif/login" element={<LoginPage portal="learner" />} />
        <Route path="/mentor/login" element={<Navigate to="/musyrif/login" replace />} />
        <Route path="/learner/login" element={<LoginPage portal="learner" />} />
        <Route path="/learner/auth/callback" element={<LearnerAuthCallbackPage />} />
        <Route path="/auth/update-password" element={<UpdatePasswordPage />} />
        <Route path="/auth/login" element={<LoginPage portal="learner" />} />
        <Route
          path="/auth/no-role"
          element={
            <PublicLayout>
              <NoRolePage />
            </PublicLayout>
          }
        />
        <Route path="/katalog" element={<PublicLayout><ProgramCatalogPage /></PublicLayout>} />
        <Route path="/program" element={<Navigate to="/katalog" replace />} />
        <Route path="/pendaftaran/:programId" element={<PublicLayout><AdmissionPortalPage /></PublicLayout>}>
          <Route path="komitmen" element={<AdmissionCommitmentPage />} />
        </Route>
        <Route path="/pendaftaran/:programId/pre-test" element={<PublicLayout><AdmissionPretestPage /></PublicLayout>} />
        <Route path="/cek-status" element={<PublicLayout><AdmissionStatusPage /></PublicLayout>} />
        <Route path="/katalog/:programId" element={<PublicLayout><ProgramDetailPage /></PublicLayout>} />
        <Route path="/dashboard" element={<DashboardRedirect />} />

        {/* ADMIN ROUTES */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={["admin", "finance", "helpdesk", "content_reviewer"]}>
              <AdminLayout>
                <Outlet />
              </AdminLayout>
            </ProtectedRoute>
          }
        >
          <Route index element={<StaffHomePage><AdminDashboardPage /></StaffHomePage>} />
          <Route path="tugas" element={<ProtectedRoute allowedRoles={["admin"]}><AssignmentsPage /></ProtectedRoute>} />
          <Route path="tugas/:lessonId" element={<ProtectedRoute allowedRoles={["admin"]}><AssignmentDetailPage /></ProtectedRoute>} />
          <Route path="agenda" element={<ProtectedRoute allowedRoles={["admin"]}><AgendaPage /></ProtectedRoute>} />
          <Route
            path="pendaftaran"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminApplicantListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="program"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminProgramListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="peserta"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminParticipantListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="peserta/:participantId"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminParticipantDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="peserta/:participantId/transkrip/:enrollmentId"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminTranscriptPage />
              </ProtectedRoute>
            }
          />
          <Route path="profil" element={<AdminProfilePage />} />
          <Route path="bantuan" element={<LearnerHelpPage />} />
          <Route path="informasi" element={<AnnouncementInboxPage/>}/>

          <Route path="penilaian" element={<ProtectedRoute allowedRoles={["admin"]}><TeacherReviewPage /></ProtectedRoute>} />
          <Route path="penilaian/:attemptId" element={<ProtectedRoute allowedRoles={["admin"]}><QuizEssayReviewPage /></ProtectedRoute>} />
          <Route
            path="pengumuman"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminAnnouncementsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="konten"
            element={
              <ProtectedRoute allowedRoles={["admin", "content_reviewer"]}>
                <ContentAccessPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="program/:programId"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <ProgramBuilderPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="program/:programId/:section"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <ProgramBuilderPage />
              </ProtectedRoute>
            }
          />
          <Route path="program/:programId/report" element={<ProtectedRoute allowedRoles={["admin"]}><AdminProgramReportPage /></ProtectedRoute>} />
          <Route path="board/:lessonId" element={<ProtectedRoute allowedRoles={["admin"]}><LessonBoardEditorPage /></ProtectedRoute>} />
          <Route
            path="keuangan"
            element={
              <ProtectedRoute allowedRoles={["admin", "finance"]}>
                <AdminFinancePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="helpdesk"
            element={
              <ProtectedRoute allowedRoles={["admin", "helpdesk", "finance"]}>
                <SystemHelpdeskPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sertifikat"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <CertificateTemplatesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sertifikat/kelayakan"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <CertificateEligibilityPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sertifikat/antrean"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <CertificateQueuePage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<AdminPlaceholderPage />} />
        </Route>

        {/* TEACHER ROUTES */}
        <Route
          path="/teacher"
          element={
            <ProtectedRoute allowedRoles={["teacher", "mentor"]}>
              <TeacherLayout>
                <Outlet />
              </TeacherLayout>
            </ProtectedRoute>
          }
        >
          <Route index element={<TeacherPortalHomePage />} />
          <Route path="tugas" element={<ProtectedRoute allowedRoles={["teacher"]}><AssignmentsPage /></ProtectedRoute>} />
          <Route path="tugas/:lessonId" element={<ProtectedRoute allowedRoles={["teacher"]}><AssignmentDetailPage /></ProtectedRoute>} />
          <Route path="agenda" element={<ProtectedRoute allowedRoles={["teacher"]}><AgendaPage /></ProtectedRoute>} />
          <Route path="kelas" element={<TeacherClassPage />} />
          <Route path="progres" element={<TeacherProgressPage />} />
          <Route path="kelas/program/:programId" element={<ProgramBuilderPage />} />
          <Route path="kelas/program/:programId/:section" element={<ProgramBuilderPage />} />
          <Route path="board/:lessonId" element={<LessonBoardEditorPage />} />
          <Route path="kelas/:classId" element={<TeacherClassDashboardPage />} />
          <Route path="silabus" element={<TeacherSyllabusPage />} />
          <Route path="halaqah" element={<ProtectedRoute allowedRoles={["mentor"]}><MentorHalaqahPage /></ProtectedRoute>} />
          <Route path="quran" element={<ProtectedRoute allowedRoles={["mentor"]}><MentorQuranPage /></ProtectedRoute>} />
          <Route path="konten" element={<TeacherContentPage />} />
          <Route path="review" element={<TeacherReviewPage />} />
          <Route path="review/quiz/:attemptId" element={<QuizEssayReviewPage />} />
          <Route path="pengumuman" element={<AnnouncementInboxPage/>}/>
          <Route path="bantuan" element={<LearnerHelpPage />} />
          <Route path="profil" element={<TeacherProfilePage />} />
          <Route path="*" element={<TeacherPlaceholderPage />} />
        </Route>

        {/* LEARNER ROUTES */}
        <Route
          path="/learner"
          element={
            <ProtectedRoute allowedRoles={["participant", "guardian", "super_admin", "admin"]}>
              <LearnerLayout>
                <Outlet />
              </LearnerLayout>
            </ProtectedRoute>
          }
        >
          <Route index element={<LearnerDashboardPage />} />
          <Route path="anak-saya" element={<ProtectedRoute allowedRoles={["guardian"]}><GuardianDashboardPage /></ProtectedRoute>} />
          <Route path="quran" element={<ProtectedRoute allowedRoles={["participant"]}><LearnerQuranPage /></ProtectedRoute>} />
          <Route path="tugas" element={<ProtectedRoute allowedRoles={["participant"]}><AssignmentsPage /></ProtectedRoute>} />
          <Route path="tugas/:lessonId" element={<ProtectedRoute allowedRoles={["participant"]}><AssignmentDetailPage /></ProtectedRoute>} />
          <Route path="agenda" element={<ProtectedRoute allowedRoles={["participant"]}><AgendaPage /></ProtectedRoute>} />
          <Route path="program-saya" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerProgramLessonsPage /></ProtectedRoute>} />
          <Route path="progres" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerProgressPage /></ProtectedRoute>} />
          <Route path="program/:programId" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerProgramDetailPage /></ProtectedRoute>} />
          <Route path="program/:programId/:section" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerProgramDetailPage /></ProtectedRoute>} />
          <Route path="lesson/:lessonId" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerLessonPage /></ProtectedRoute>} />
          <Route path="lesson/:lessonId/quiz" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerQuizPage /></ProtectedRoute>} />
          <Route path="transkrip/:enrollmentId" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerTranscriptPage /></ProtectedRoute>} />
          <Route path="profil" element={<LearnerProfilePage />} />
          <Route path="keuangan" element={<ProtectedRoute allowedRoles={["participant", "admin", "super_admin"]}><LearnerFinancePage /></ProtectedRoute>} />
          <Route path="pendaftaran/:programId" element={<AdmissionPortalPage />}>
            <Route path="komitmen" element={<AdmissionCommitmentPage />} />
          </Route>
          <Route path="cek-status" element={<AdmissionStatusPage />} />
          <Route path="pengumuman" element={<AnnouncementInboxPage/>}/>
          <Route path="bantuan" element={<LearnerHelpPage />} />
          <Route path="*" element={<LearnerPlaceholderPage />} />
        </Route>

        {/* SUPER ADMIN ROUTES */}
        <Route
          path="/system"
          element={
            <ProtectedRoute allowedRoles={["super_admin"]}>
              <SuperAdminLayout>
                <Outlet />
              </SuperAdminLayout>
            </ProtectedRoute>
          }
        >
          <Route index element={<SuperAdminDashboardPage />} />
          <Route path="tugas" element={<ProtectedRoute allowedRoles={["super_admin"]}><AssignmentsPage /></ProtectedRoute>} />
          <Route path="tugas/:lessonId" element={<ProtectedRoute allowedRoles={["super_admin"]}><AssignmentDetailPage /></ProtectedRoute>} />
          <Route path="agenda" element={<AgendaPage />} />
          <Route path="pendaftaran" element={<AdminApplicantListPage />} />
          <Route path="peserta" element={<AdminParticipantListPage />} />
          <Route path="peserta/:participantId" element={<AdminParticipantDetailPage />} />
          <Route path="peserta/:participantId/transkrip/:enrollmentId" element={<AdminTranscriptPage />} />
          <Route path="program" element={<AdminProgramListPage />} />
          <Route path="program/:programId" element={<ProgramBuilderPage />} />
          <Route path="program/:programId/report" element={<AdminProgramReportPage />} />
          <Route path="program/:programId/:section" element={<ProgramBuilderPage />} />
          <Route path="board/:lessonId" element={<LessonBoardEditorPage />} />
          <Route path="katalog/:programId" element={<ProgramDetailPage />} />
          <Route path="pendaftaran/:programId" element={<AdmissionPortalPage />}>
            <Route path="komitmen" element={<AdmissionCommitmentPage />} />
          </Route>
          <Route path="cek-status" element={<AdmissionStatusPage />} />
          <Route path="audit" element={<SystemAuditPage />} />
          <Route path="helpdesk" element={<SystemHelpdeskPage />} />
          <Route path="konten" element={<SystemContentReviewPage />} />
          <Route path="penilaian" element={<TeacherReviewPage />} />
          <Route path="penilaian/:attemptId" element={<QuizEssayReviewPage />} />
          <Route path="pengguna" element={<SystemUsersPage />} />
          <Route path="keuangan" element={<AdminFinancePage />} />
          <Route path="profil" element={<AdminProfilePage />} />
          <Route path="pengumuman" element={<AdminAnnouncementsPage />} />
          <Route path="informasi" element={<AnnouncementInboxPage/>}/>
          <Route path="pengaturan" element={<GlobalSettingsPage />} />
          <Route path="unit" element={<UnitGovernancePage />} />
          <Route path="sertifikat" element={<CertificateTemplatesPage />} />
          <Route path="sertifikat/kelayakan" element={<CertificateEligibilityPage />} />
          <Route path="sertifikat/antrean" element={<CertificateQueuePage />} />
          <Route path="*" element={<SuperAdminPlaceholderPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
