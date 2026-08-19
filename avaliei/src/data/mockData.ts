import { User, Class, ClassStudent, ExamTemplate, ExamApplication, ExamInstance, CorrectionDraft, CorrectionFinal, SkillPerformance } from "@/types/school";

export const mockTeacher: User = {
  id: "t1",
  name: "Profª. Ana Souza",
  role: "teacher",
  email: "ana.souza@escola.exemplo.br",
};

export const mockStudents: User[] = [
  { id: "s1", name: "Lucas Oliveira", role: "student", email: "lucas@aluno.com", avatar: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=96&h=96&fit=crop&crop=face" },
  { id: "s2", name: "Maria Santos", role: "student", email: "maria@aluno.com" },
  { id: "s3", name: "João Pedro Silva", role: "student", email: "joao@aluno.com" },
  { id: "s4", name: "Ana Clara Souza", role: "student", email: "ana.clara@aluno.com" },
  { id: "s5", name: "Pedro Henrique Lima", role: "student", email: "pedro@aluno.com" },
  { id: "s6", name: "Isabela Costa", role: "student", email: "isabela@aluno.com" },
  { id: "s7", name: "Bruno Ferreira", role: "student", email: "bruno@aluno.com" },
  { id: "s8", name: "Larissa Rodrigues", role: "student", email: "larissa@aluno.com" },
];

export const mockClasses: Class[] = [
  { id: "c1", teacher_id: "t1", name: "1º Ano A", subject: "Física", year: "2026", student_count: 35 },
  { id: "c2", teacher_id: "t1", name: "2º Ano A", subject: "Física", year: "2026", student_count: 32 },
  { id: "c3", teacher_id: "t1", name: "3º Ano A", subject: "Física", year: "2026", student_count: 30 },
  { id: "c4", teacher_id: "t1", name: "1º Ano B", subject: "Física", year: "2026", student_count: 28 },
];

export const mockClassStudents: ClassStudent[] = mockStudents.map((s, i) => ({
  id: `cs${i + 1}`,
  class_id: "c1",
  student_id: s.id,
  student: s,
}));

export const mockExamTemplates: ExamTemplate[] = [
  {
    id: "et1",
    class_id: "c1",
    title: "Avaliação 1 - Cinemática (MRU e MRUV)",
    description: "Avaliação sobre movimento retilíneo uniforme, MRUV, gráficos e problemas contextualizados.",
    created_at: "2026-02-10T10:00:00Z",
    questions: [
      { id: "q1", exam_template_id: "et1", number: 1, question_type: "essay", statement: "Um carro parte do repouso e acelera a 2 m/s² durante 10 s. Calcule a velocidade final e a distância percorrida.", answer_key: "v = 20 m/s; d = 100 m", skill_tags: ["MRUV", "Cinemática"], points: 2 },
      { id: "q2", exam_template_id: "et1", number: 2, question_type: "essay", statement: "Dois móveis partem de um mesmo ponto em sentidos opostos com velocidades de 30 km/h e 50 km/h. Após 2h, qual a distância entre eles?", answer_key: "160 km", skill_tags: ["MRU", "Cinemática"], points: 2 },
      { id: "q3", exam_template_id: "et1", number: 3, question_type: "essay", statement: "Construa o gráfico v×t de um objeto que parte com 10 m/s e desacelera uniformemente até parar em 5 s.", answer_key: "Reta decrescente de (0,10) a (5,0); a = -2 m/s²", skill_tags: ["Gráficos", "MRUV"], points: 3 },
      { id: "q4", exam_template_id: "et1", number: 4, question_type: "multiple_choice", statement: "Qual a unidade de aceleração no SI?", answer_key: "m/s²", options: ["m/s", "m/s²", "km/h", "N"], skill_tags: ["Unidades", "Cinemática"], points: 1.5 },
      { id: "q5", exam_template_id: "et1", number: 5, question_type: "essay", statement: "Um projétil é lançado verticalmente para cima com velocidade de 40 m/s. Calcule a altura máxima atingida (g = 10 m/s²).", answer_key: "H = 80 m", skill_tags: ["Lançamento Vertical", "Cinemática"], points: 1.5 },
    ],
  },
  {
    id: "et2",
    class_id: "c1",
    title: "Avaliação 2 - Leis de Newton",
    description: "Avaliação sobre as três leis de Newton, força resultante e aplicações.",
    created_at: "2026-02-18T10:00:00Z",
    questions: [],
  },
];

export const mockExamApplications: ExamApplication[] = [
  {
    id: "ea1",
    exam_template_id: "et1",
    exam_template: mockExamTemplates[0],
    applied_at: "2026-02-15T08:00:00Z",
    status: "closed",
    class_name: "9º Ano A",
  },
  {
    id: "ea2",
    exam_template_id: "et2",
    exam_template: mockExamTemplates[1],
    applied_at: "2026-02-20T08:00:00Z",
    status: "open",
    class_name: "9º Ano A",
  },
];

export const mockExamInstances: ExamInstance[] = [
  { id: "ei1", exam_application_id: "ea1", student_id: "s1", status: "approved", student: mockStudents[0], exam_application: mockExamApplications[0] },
  { id: "ei2", exam_application_id: "ea1", student_id: "s2", status: "corrected", student: mockStudents[1], exam_application: mockExamApplications[0] },
  { id: "ei3", exam_application_id: "ea1", student_id: "s3", status: "submitted", student: mockStudents[2], exam_application: mockExamApplications[0] },
  { id: "ei4", exam_application_id: "ea2", student_id: "s1", status: "open", student: mockStudents[0], exam_application: mockExamApplications[1] },
];

export const mockCorrectionDraft: CorrectionDraft = {
  id: "cd1",
  exam_instance_id: "ei2",
  total_score: 7.5,
  max_score: 10,
  per_question: [
    { question_number: 1, score: 2, max_score: 2, feedback: "Resolução correta e bem organizada." },
    { question_number: 2, score: 2, max_score: 2, feedback: "Cálculo do discriminante correto." },
    { question_number: 3, score: 1.5, max_score: 3, feedback: "Montou o sistema corretamente mas errou na resolução final." },
    { question_number: 4, score: 1, max_score: 1.5, feedback: "Classificou como reais e iguais mas não justificou pelo Δ=0." },
    { question_number: 5, score: 1, max_score: 1.5, feedback: "Equação correta, mas não mostrou o desenvolvimento." },
  ],
  strengths: ["Domínio da fórmula de Bhaskara", "Boa organização das resoluções", "Cálculos algébricos precisos"],
  weaknesses: ["Resolução de problemas contextualizados", "Justificativa das classificações", "Desenvolvimento completo das soluções"],
  class_needs: ["Reforçar problemas contextualizados", "Praticar justificativas formais"],
  student_note: "Bom desempenho! Atenção aos problemas que exigem interpretação e ao detalhamento das justificativas.",
  teacher_note: "Aluna demonstra domínio técnico mas precisa desenvolver habilidade de contextualização.",
  created_at: "2026-02-16T14:00:00Z",
};

export const mockCorrectionFinal: CorrectionFinal = {
  id: "cf1",
  exam_instance_id: "ei1",
  total_score: 8.5,
  max_score: 10,
  per_question: [
    { question_number: 1, score: 2, max_score: 2, feedback: "Excelente! Resolução completa e organizada." },
    { question_number: 2, score: 2, max_score: 2, feedback: "Perfeito." },
    { question_number: 3, score: 2.5, max_score: 3, feedback: "Boa resolução, mas faltou verificação final." },
    { question_number: 4, score: 1, max_score: 1.5, feedback: "Correto, mas poderia justificar melhor." },
    { question_number: 5, score: 1, max_score: 1.5, feedback: "Correto. Mostre o desenvolvimento da soma e produto." },
  ],
  final_note_to_student: "Ótimo desempenho, Lucas! Continue praticando os problemas contextualizados e detalhando suas justificativas.",
  final_note_to_teacher: "Aluno com bom domínio, mas precisa de mais prática em interpretação de texto matemático.",
  approved_by_teacher_id: "t1",
  approved_at: "2026-02-17T10:00:00Z",
};

export const mockSkillPerformance: SkillPerformance[] = [
  { skill: "Álgebra", score: 85, maxScore: 100 },
  { skill: "Geometria", score: 60, maxScore: 100 },
  { skill: "Resolução de Problemas", score: 55, maxScore: 100 },
  { skill: "Estatística", score: 70, maxScore: 100 },
  { skill: "Funções", score: 75, maxScore: 100 },
  { skill: "Aritmética", score: 90, maxScore: 100 },
];

interface StudentSubjectExam {
  title: string;
  status: string;
  score: number | null;
  maxScore: number;
  date: string;
  applicationStatus: "open" | "closed";
}

interface StudentSubject {
  name: string;
  teacher: string;
  exams: StudentSubjectExam[];
}

export const mockStudentSubjects: StudentSubject[] = [
  {
    name: "Física",
    teacher: "Profª. Ana Souza",
    exams: [
      { title: "Cinemática - MRU e MRUV", status: "approved", score: 8.5, maxScore: 10, date: "15/02/2026", applicationStatus: "closed" },
      { title: "Dinâmica - Leis de Newton", status: "open", score: null, maxScore: 10, date: "20/02/2026", applicationStatus: "open" },
    ],
  },
  {
    name: "Português",
    teacher: "Prof. Carlos Mendes",
    exams: [
      { title: "Interpretação de Texto", status: "approved", score: 9.0, maxScore: 10, date: "12/02/2026", applicationStatus: "closed" },
    ],
  },
  {
    name: "Ciências",
    teacher: "Prof. Mariana Lopes",
    exams: [
      { title: "Célula e Organelas", status: "corrected", score: 7.0, maxScore: 10, date: "14/02/2026", applicationStatus: "closed" },
    ],
  },
];
