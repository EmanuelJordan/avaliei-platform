export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      answer_sheets: {
        Row: {
          answers_json: Json
          attachments: Json | null
          created_at: string
          exam_instance_id: string
          id: string
          submitted_at: string | null
          updated_at: string
        }
        Insert: {
          answers_json?: Json
          attachments?: Json | null
          created_at?: string
          exam_instance_id: string
          id?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          answers_json?: Json
          attachments?: Json | null
          created_at?: string
          exam_instance_id?: string
          id?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "answer_sheets_exam_instance_id_fkey"
            columns: ["exam_instance_id"]
            isOneToOne: true
            referencedRelation: "exam_instances"
            referencedColumns: ["id"]
          },
        ]
      }
      class_students: {
        Row: {
          class_id: string
          created_at: string
          enrolled_at: string
          id: string
          status: Database["public"]["Enums"]["enrollment_status"]
          student_id: string
          updated_at: string
        }
        Insert: {
          class_id: string
          created_at?: string
          enrolled_at?: string
          id?: string
          status?: Database["public"]["Enums"]["enrollment_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          class_id?: string
          created_at?: string
          enrolled_at?: string
          id?: string
          status?: Database["public"]["Enums"]["enrollment_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_students_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_students_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classes: {
        Row: {
          created_at: string
          deleted_at: string | null
          grade_level: string | null
          id: string
          name: string
          school_id: string
          shift: string | null
          updated_at: string
          year: number
        }
        Insert: {
          created_at?: string
          deleted_at?: string | null
          grade_level?: string | null
          id?: string
          name: string
          school_id: string
          shift?: string | null
          updated_at?: string
          year: number
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          grade_level?: string | null
          id?: string
          name?: string
          school_id?: string
          shift?: string | null
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "classes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      essay_corrections: {
        Row: {
          id: string
          essay_submission_id: string
          status: Database["public"]["Enums"]["essay_correction_status"]
          ai_score: number | null
          ai_score_normalized: number | null
          ai_feedback_json: Json | null
          illegible_parts: string[] | null
          reading_confidence: number | null
          needs_human_review: boolean
          final_score: number | null
          teacher_feedback: string | null
          error_message: string | null
          corrected_at: string | null
          finalized_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          essay_submission_id: string
          status?: Database["public"]["Enums"]["essay_correction_status"]
          ai_score?: number | null
          ai_score_normalized?: number | null
          ai_feedback_json?: Json | null
          illegible_parts?: string[] | null
          reading_confidence?: number | null
          needs_human_review?: boolean
          final_score?: number | null
          teacher_feedback?: string | null
          error_message?: string | null
          corrected_at?: string | null
          finalized_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          essay_submission_id?: string
          status?: Database["public"]["Enums"]["essay_correction_status"]
          ai_score?: number | null
          ai_score_normalized?: number | null
          ai_feedback_json?: Json | null
          illegible_parts?: string[] | null
          reading_confidence?: number | null
          needs_human_review?: boolean
          final_score?: number | null
          teacher_feedback?: string | null
          error_message?: string | null
          corrected_at?: string | null
          finalized_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "essay_corrections_essay_submission_id_fkey"
            columns: ["essay_submission_id"]
            isOneToOne: true
            referencedRelation: "essay_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      essay_submissions: {
        Row: {
          created_at: string
          essay_template_id: string
          file_name: string | null
          file_type: string
          file_url: string
          id: string
          status: Database["public"]["Enums"]["essay_submission_status"]
          student_id: string
          submitted_at: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          essay_template_id: string
          file_name?: string | null
          file_type: string
          file_url: string
          id?: string
          status?: Database["public"]["Enums"]["essay_submission_status"]
          student_id: string
          submitted_at?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          essay_template_id?: string
          file_name?: string | null
          file_type?: string
          file_url?: string
          id?: string
          status?: Database["public"]["Enums"]["essay_submission_status"]
          student_id?: string
          submitted_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "essay_submissions_essay_template_id_fkey"
            columns: ["essay_template_id"]
            isOneToOne: false
            referencedRelation: "essay_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "essay_submissions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      essay_templates: {
        Row: {
          class_id: string
          created_at: string
          deadline: string | null
          id: string
          instructions: string | null
          max_grade: number
          status: Database["public"]["Enums"]["essay_status"]
          subject_id: string
          teacher_id: string
          theme: string
          title: string
          updated_at: string
        }
        Insert: {
          class_id: string
          created_at?: string
          deadline?: string | null
          id?: string
          instructions?: string | null
          max_grade?: number
          status?: Database["public"]["Enums"]["essay_status"]
          subject_id: string
          teacher_id: string
          theme: string
          title: string
          updated_at?: string
        }
        Update: {
          class_id?: string
          created_at?: string
          deadline?: string | null
          id?: string
          instructions?: string | null
          max_grade?: number
          status?: Database["public"]["Enums"]["essay_status"]
          subject_id?: string
          teacher_id?: string
          theme?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "essay_templates_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "essay_templates_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "essay_templates_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      correction_drafts: {
        Row: {
          created_at: string
          exam_instance_id: string
          id: string
          per_question_json: Json | null
          strengths_json: Json | null
          student_note: string | null
          teacher_note: string | null
          total_score: number | null
          updated_at: string
          weaknesses_json: Json | null
        }
        Insert: {
          created_at?: string
          exam_instance_id: string
          id?: string
          per_question_json?: Json | null
          strengths_json?: Json | null
          student_note?: string | null
          teacher_note?: string | null
          total_score?: number | null
          updated_at?: string
          weaknesses_json?: Json | null
        }
        Update: {
          created_at?: string
          exam_instance_id?: string
          id?: string
          per_question_json?: Json | null
          strengths_json?: Json | null
          student_note?: string | null
          teacher_note?: string | null
          total_score?: number | null
          updated_at?: string
          weaknesses_json?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "correction_drafts_exam_instance_id_fkey"
            columns: ["exam_instance_id"]
            isOneToOne: true
            referencedRelation: "exam_instances"
            referencedColumns: ["id"]
          },
        ]
      }
      correction_finals: {
        Row: {
          approved_at: string
          approved_by_teacher_id: string
          created_at: string
          exam_instance_id: string
          final_note_to_student: string | null
          final_note_to_teacher: string | null
          id: string
          per_question_json: Json | null
          total_score: number
          updated_at: string
        }
        Insert: {
          approved_at?: string
          approved_by_teacher_id: string
          created_at?: string
          exam_instance_id: string
          final_note_to_student?: string | null
          final_note_to_teacher?: string | null
          id?: string
          per_question_json?: Json | null
          total_score: number
          updated_at?: string
        }
        Update: {
          approved_at?: string
          approved_by_teacher_id?: string
          created_at?: string
          exam_instance_id?: string
          final_note_to_student?: string | null
          final_note_to_teacher?: string | null
          id?: string
          per_question_json?: Json | null
          total_score?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "correction_finals_approved_by_teacher_id_fkey"
            columns: ["approved_by_teacher_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "correction_finals_exam_instance_id_fkey"
            columns: ["exam_instance_id"]
            isOneToOne: true
            referencedRelation: "exam_instances"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_applications: {
        Row: {
          applied_at: string
          applied_by_teacher_id: string
          created_at: string
          exam_template_id: string
          id: string
          status: Database["public"]["Enums"]["exam_application_status"]
          updated_at: string
        }
        Insert: {
          applied_at?: string
          applied_by_teacher_id: string
          created_at?: string
          exam_template_id: string
          id?: string
          status?: Database["public"]["Enums"]["exam_application_status"]
          updated_at?: string
        }
        Update: {
          applied_at?: string
          applied_by_teacher_id?: string
          created_at?: string
          exam_template_id?: string
          id?: string
          status?: Database["public"]["Enums"]["exam_application_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_applications_applied_by_teacher_id_fkey"
            columns: ["applied_by_teacher_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_applications_exam_template_id_fkey"
            columns: ["exam_template_id"]
            isOneToOne: false
            referencedRelation: "exam_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_instances: {
        Row: {
          created_at: string
          exam_application_id: string
          id: string
          opened_at: string | null
          status: Database["public"]["Enums"]["exam_instance_status"]
          student_id: string
          submitted_at: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          exam_application_id: string
          id?: string
          opened_at?: string | null
          status?: Database["public"]["Enums"]["exam_instance_status"]
          student_id: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          exam_application_id?: string
          id?: string
          opened_at?: string | null
          status?: Database["public"]["Enums"]["exam_instance_status"]
          student_id?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_instances_exam_application_id_fkey"
            columns: ["exam_application_id"]
            isOneToOne: false
            referencedRelation: "exam_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_instances_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_questions: {
        Row: {
          answer_key: string | null
          answer_key_image_url: string | null
          created_at: string
          exam_template_id: string
          id: string
          image_url: string | null
          number: number
          points: number
          skill_tags: Json | null
          statement: string
          updated_at: string
        }
        Insert: {
          answer_key?: string | null
          answer_key_image_url?: string | null
          created_at?: string
          exam_template_id: string
          id?: string
          image_url?: string | null
          number: number
          points?: number
          skill_tags?: Json | null
          statement: string
          updated_at?: string
        }
        Update: {
          answer_key?: string | null
          answer_key_image_url?: string | null
          created_at?: string
          exam_template_id?: string
          id?: string
          image_url?: string | null
          number?: number
          points?: number
          skill_tags?: Json | null
          statement?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_questions_exam_template_id_fkey"
            columns: ["exam_template_id"]
            isOneToOne: false
            referencedRelation: "exam_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_templates: {
        Row: {
          class_id: string
          created_at: string
          created_by_teacher_id: string
          deleted_at: string | null
          description: string | null
          id: string
          status: Database["public"]["Enums"]["exam_template_status"]
          subject_id: string
          title: string
          updated_at: string
        }
        Insert: {
          class_id: string
          created_at?: string
          created_by_teacher_id: string
          deleted_at?: string | null
          description?: string | null
          id?: string
          status?: Database["public"]["Enums"]["exam_template_status"]
          subject_id: string
          title: string
          updated_at?: string
        }
        Update: {
          class_id?: string
          created_at?: string
          created_by_teacher_id?: string
          deleted_at?: string | null
          description?: string | null
          id?: string
          status?: Database["public"]["Enums"]["exam_template_status"]
          subject_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_templates_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_templates_created_by_teacher_id_fkey"
            columns: ["created_by_teacher_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_templates_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      schools: {
        Row: {
          address: string | null
          cnpj: string | null
          created_at: string
          deleted_at: string | null
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          cnpj?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          cnpj?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      staff_permissions: {
        Row: {
          can_message: boolean
          can_view_dashboards: boolean
          can_view_notes: boolean
          class_id: string | null
          created_at: string
          id: string
          scope: Database["public"]["Enums"]["permission_scope"]
          staff_id: string
          student_id: string | null
          updated_at: string
        }
        Insert: {
          can_message?: boolean
          can_view_dashboards?: boolean
          can_view_notes?: boolean
          class_id?: string | null
          created_at?: string
          id?: string
          scope: Database["public"]["Enums"]["permission_scope"]
          staff_id: string
          student_id?: string | null
          updated_at?: string
        }
        Update: {
          can_message?: boolean
          can_view_dashboards?: boolean
          can_view_notes?: boolean
          class_id?: string | null
          created_at?: string
          id?: string
          scope?: Database["public"]["Enums"]["permission_scope"]
          staff_id?: string
          student_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_permissions_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_permissions_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_permissions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_profiles: {
        Row: {
          bio: string | null
          created_at: string
          phone: string | null
          staff_type: Database["public"]["Enums"]["staff_type"]
          updated_at: string
          user_id: string
        }
        Insert: {
          bio?: string | null
          created_at?: string
          phone?: string | null
          staff_type: Database["public"]["Enums"]["staff_type"]
          updated_at?: string
          user_id: string
        }
        Update: {
          bio?: string | null
          created_at?: string
          phone?: string | null
          staff_type?: Database["public"]["Enums"]["staff_type"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      student_profiles: {
        Row: {
          created_at: string
          enrollment_code: string
          grade_level: string | null
          school_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          enrollment_code: string
          grade_level?: string | null
          school_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enrollment_code?: string
          grade_level?: string | null
          school_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_profiles_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          code: string | null
          created_at: string
          deleted_at: string | null
          external_id: number
          id: string
          name: string
          school_id: string
          updated_at: string
        }
        Insert: {
          code?: string | null
          created_at?: string
          deleted_at?: string | null
          external_id?: number
          id?: string
          name: string
          school_id: string
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          deleted_at?: string | null
          external_id?: number
          id?: string
          name?: string
          school_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subjects_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_assignments: {
        Row: {
          class_id: string
          created_at: string
          id: string
          role: Database["public"]["Enums"]["assignment_role"]
          subject_id: string
          teacher_id: string
          updated_at: string
        }
        Insert: {
          class_id: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["assignment_role"]
          subject_id: string
          teacher_id: string
          updated_at?: string
        }
        Update: {
          class_id?: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["assignment_role"]
          subject_id?: string
          teacher_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_assignments_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_assignments_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_profiles: {
        Row: {
          academic_info: string | null
          bio: string | null
          created_at: string
          updated_at: string
          user_id: string
        }
        Insert: {
          academic_info?: string | null
          bio?: string | null
          created_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          academic_info?: string | null
          bio?: string | null
          created_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          avatar_url: string | null
          created_at: string
          deleted_at: string | null
          email: string
          id: string
          name: string
          role: Database["public"]["Enums"]["app_role"]
          school_id: string
          status: Database["public"]["Enums"]["user_status"]
          updated_at: string
          correction_criteria: string | null
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          email: string
          id: string
          name: string
          role: Database["public"]["Enums"]["app_role"]
          school_id: string
          status?: Database["public"]["Enums"]["user_status"]
          updated_at?: string
          correction_criteria?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          email?: string
          id?: string
          name?: string
          role?: Database["public"]["Enums"]["app_role"]
          school_id?: string
          status?: Database["public"]["Enums"]["user_status"]
          updated_at?: string
          correction_criteria?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "users_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      belongs_to_school: {
        Args: { _school_id: string; _user_id: string }
        Returns: boolean
      }
      get_class_school_id: { Args: { _class_id: string }; Returns: string }
      get_user_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      get_user_school_id: { Args: { _user_id: string }; Returns: string }
      is_admin_of_school: {
        Args: { _school_id: string; _user_id: string }
        Returns: boolean
      }
      is_student_in_class: {
        Args: { _class_id: string; _student_id: string }
        Returns: boolean
      }
      is_teacher_of_class: {
        Args: { _class_id: string; _teacher_id: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin_school" | "teacher" | "student" | "staff"
      assignment_role: "main" | "assistant"
      enrollment_status: "active" | "transferred" | "inactive"
      essay_status: "draft" | "published" | "closed"
      essay_correction_status: "pending" | "correcting" | "corrected" | "reviewing" | "finalized" | "failed"
      essay_submission_status: "submitted" | "correcting" | "corrected" | "reviewed" | "reviewing" | "finalized"
      exam_application_status: "draft" | "open" | "closed"
      exam_instance_status: "open" | "submitted" | "corrected" | "approved"
      exam_template_status: "draft" | "published"
      permission_scope: "school" | "class" | "student"
      staff_type:
        | "coordinator"
        | "pedagogue"
        | "psychologist"
        | "secretary"
        | "other"
      user_status: "active" | "inactive"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin_school", "teacher", "student", "staff"],
      assignment_role: ["main", "assistant"],
      enrollment_status: ["active", "transferred", "inactive"],
      essay_correction_status: ["pending", "correcting", "corrected", "reviewing", "finalized", "failed"],
      essay_status: ["draft", "published", "closed"],
      essay_submission_status: ["submitted", "correcting", "corrected", "reviewed", "reviewing", "finalized"],
      exam_application_status: ["draft", "open", "closed"],
      exam_instance_status: ["open", "submitted", "corrected", "approved"],
      exam_template_status: ["draft", "published"],
      permission_scope: ["school", "class", "student"],
      staff_type: [
        "coordinator",
        "pedagogue",
        "psychologist",
        "secretary",
        "other",
      ],
      user_status: ["active", "inactive"],
    },
  },
} as const
