import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import LoginPage from "./pages/LoginPage";
import NotFound from "./pages/NotFound";
import TeacherLayout from "./layouts/TeacherLayout";
import StudentLayout from "./layouts/StudentLayout";
import TeacherProfile from "./pages/teacher/TeacherProfile";
import ClassDashboard from "./pages/teacher/ClassDashboard";
import StudentDashboard from "./pages/teacher/StudentDashboard";
import ExamCreate from "./pages/teacher/ExamCreate";
import ExamApplied from "./pages/teacher/ExamApplied";
import ExamPrint from "./pages/teacher/ExamPrint";
import ExamUploadScans from "./pages/teacher/ExamUploadScans";
import CorrectionReview from "./pages/teacher/CorrectionReview";
import CorrectionWorkspace from "./pages/teacher/CorrectionWorkspace";
import EssayCreate from "./pages/teacher/EssayCreate";
import EssayReviewList from "@/pages/teacher/EssayReviewList";
import EssayReviewDetail from "@/pages/teacher/EssayReviewDetail";
import StudentProfilePage from "./pages/student/StudentProfilePage";
import StudentSubjects from "./pages/student/StudentSubjects";
import StudentEssays from "./pages/student/StudentEssays";
import StudentEssaySubmit from "./pages/student/StudentEssaySubmit";
import StaffLayout from "./layouts/StaffLayout";
import StaffProfilePage from "./pages/staff/StaffProfilePage";
import StaffDashboard from "./pages/staff/StaffDashboard";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000, // 5 min — dashboard data doesn't change every second
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Teacher routes */}
            <Route path="/teacher" element={<ProtectedRoute allowedRoles={["teacher"]}><TeacherLayout /></ProtectedRoute>}>
              <Route index element={<Navigate to="/teacher/profile" replace />} />
              <Route path="profile" element={<TeacherProfile />} />
              <Route path="class/:classId/dashboard" element={<ClassDashboard />} />
              <Route path="student/:studentId/dashboard" element={<StudentDashboard />} />
              <Route path="exams/create" element={<ExamCreate />} />
              <Route path="exams/:templateId/edit" element={<ExamCreate />} />
              <Route path="exams/applied" element={<ExamApplied />} />
              <Route path="exams/applications/:applicationId/print" element={<ExamPrint />} />
              <Route path="exams/applications/:applicationId/upload-scans" element={<ExamUploadScans />} />
              <Route path="corrections" element={<CorrectionReview />} />
              <Route path="corrections/:applicationId" element={<CorrectionWorkspace />} />
              <Route path="essays/create" element={<EssayCreate />} />
              <Route path="essays/review" element={<EssayReviewList />} />
              <Route path="essays/review/:submissionId" element={<EssayReviewDetail />} />
            </Route>

            {/* Student routes */}
            <Route path="/student" element={<ProtectedRoute allowedRoles={["student"]}><StudentLayout /></ProtectedRoute>}>
              <Route index element={<Navigate to="/student/profile" replace />} />
              <Route path="profile" element={<StudentProfilePage />} />
              <Route path="subjects" element={<StudentSubjects />} />
              <Route path="essays" element={<StudentEssays />} />
              <Route path="essay/:essayId" element={<StudentEssaySubmit />} />
            </Route>

            {/* Staff routes */}
            <Route path="/staff" element={<ProtectedRoute allowedRoles={["staff"]}><StaffLayout /></ProtectedRoute>}>
              <Route index element={<Navigate to="/staff/dashboard" replace />} />
              <Route path="dashboard" element={<StaffDashboard />} />
              <Route path="profile" element={<StaffProfilePage />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
