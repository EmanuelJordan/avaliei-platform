
-- Allow students to view questions for their exam instances
CREATE POLICY "Student can view questions for their exams"
ON public.exam_questions FOR SELECT
USING (
  EXISTS (
    SELECT 1
    FROM exam_instances ei
    JOIN exam_applications ea ON ea.id = ei.exam_application_id
    WHERE ea.exam_template_id = exam_questions.exam_template_id
      AND ei.student_id = auth.uid()
  )
);
