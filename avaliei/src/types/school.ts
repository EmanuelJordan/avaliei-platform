export type UserRole = "teacher" | "student";

export interface User {
  id: string;
  name: string;
  role: UserRole;
  email: string;
  avatar?: string;
}

export interface TeacherProfile {
  user_id: string;
  school_name?: string;
  subjects: string[];
}

export interface StudentProfile {
  user_id: string;
  class_id: string;
  enrollment?: string;
  grade_level?: string;
}

export interface Class {
  id: string;
  teacher_id: string;
  name: string;
  subject: string;
  year: string;
  student_count: number;
}

export interface ClassStudent {
  id: string;
  class_id: string;
  student_id: string;
  student: User;
}

export interface ExamTemplate {
  id: string;
  class_id: string;
  title: string;
  description: string;
  created_at: string;
  questions: ExamQuestion[];
}

export type QuestionType = "essay" | "multiple_choice" | "multiple_select" | "true_false";

export interface ExamQuestion {
  id: string;
  exam_template_id: string;
  number: number;
  question_type: QuestionType;
  statement: string;
  answer_key: string;
  options?: string[];
  skill_tags: string[];
  points: number;
  image_url?: string;
}

export type ExamApplicationStatus = "draft" | "open" | "closed";
export type ExamInstanceStatus = "open" | "submitted" | "corrected" | "approved";

export interface ExamApplication {
  id: string;
  exam_template_id: string;
  exam_template?: ExamTemplate;
  applied_at: string;
  status: ExamApplicationStatus;
  class_name?: string;
}

export interface ExamInstance {
  id: string;
  exam_application_id: string;
  student_id: string;
  student?: User;
  status: ExamInstanceStatus;
  exam_application?: ExamApplication;
}

export interface AnswerSheet {
  id: string;
  exam_instance_id: string;
  submitted_at: string;
  answers: Record<string, string>;
}

export interface QuestionCorrection {
  question_number: number;
  score: number;
  max_score: number;
  feedback: string;
}

export interface CorrectionDraft {
  id: string;
  exam_instance_id: string;
  total_score: number;
  max_score: number;
  per_question: QuestionCorrection[];
  strengths: string[];
  weaknesses: string[];
  class_needs: string[];
  student_note: string;
  teacher_note: string;
  created_at: string;
}

export interface CorrectionFinal {
  id: string;
  exam_instance_id: string;
  total_score: number;
  max_score: number;
  per_question: QuestionCorrection[];
  final_note_to_student: string;
  final_note_to_teacher: string;
  approved_by_teacher_id: string;
  approved_at: string;
}

export interface SkillPerformance {
  skill: string;
  score: number;
  maxScore: number;
}

// ============================================
// ESSAY (Redação)
// ============================================

export type EssayStatus = "draft" | "published" | "closed";
export type EssaySubmissionStatus = "submitted" | "correcting" | "corrected" | "reviewed";

export interface EssayTemplate {
  id: string;
  teacher_id: string;
  class_id: string;
  subject_id: string;
  title: string;
  theme: string;
  instructions?: string;
  max_grade: number;
  deadline?: string;
  status: EssayStatus;
  created_at: string;
  updated_at: string;
}

export interface EssaySubmission {
  id: string;
  essay_template_id: string;
  student_id: string;
  file_url: string;
  file_type: string;
  file_name?: string;
  status: EssaySubmissionStatus;
  submitted_at: string;
  created_at: string;
  updated_at: string;
}
