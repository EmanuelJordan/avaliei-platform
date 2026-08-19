-- ============================================================================
-- RLS: Permitir que staff (coordenadores) leia exam_instances e
--      correction_finals para o Dashboard da Coordenação
-- ============================================================================
-- Contexto: as policies originais dessas duas tabelas só permitem SELECT
-- para o aluno dono ou para o professor da turma. Staff com
-- staff_permissions(can_view_dashboards = true) não tinha acesso, fazendo
-- o StaffDashboard mostrar tudo zerado mesmo com dados no banco.
--
-- Estas policies novas respeitam o escopo do staff_permissions:
--   • scope='school'  → vê tudo da escola dele
--   • scope='class'   → vê apenas a(s) turma(s) atribuída(s)
--   • scope='student' → vê apenas o(s) aluno(s) atribuído(s)
-- ============================================================================

DROP POLICY IF EXISTS "Staff with dashboard scope can view instances" ON public.exam_instances;
CREATE POLICY "Staff with dashboard scope can view instances" ON public.exam_instances
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.staff_permissions sp
      JOIN public.exam_applications ea ON ea.id = exam_instances.exam_application_id
      JOIN public.exam_templates    et ON et.id = ea.exam_template_id
      JOIN public.classes           c  ON c.id  = et.class_id
      JOIN public.users staff_user     ON staff_user.id = sp.staff_id
      WHERE sp.staff_id = auth.uid()
        AND sp.can_view_dashboards = true
        AND staff_user.school_id = c.school_id
        AND (
          sp.scope = 'school'
          OR (sp.scope = 'class'   AND sp.class_id   = c.id)
          OR (sp.scope = 'student' AND sp.student_id = exam_instances.student_id)
        )
    )
  );

DROP POLICY IF EXISTS "Staff with dashboard scope can view finals" ON public.correction_finals;
CREATE POLICY "Staff with dashboard scope can view finals" ON public.correction_finals
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.staff_permissions sp
      JOIN public.exam_instances    ei ON ei.id = correction_finals.exam_instance_id
      JOIN public.exam_applications ea ON ea.id = ei.exam_application_id
      JOIN public.exam_templates    et ON et.id = ea.exam_template_id
      JOIN public.classes           c  ON c.id  = et.class_id
      JOIN public.users staff_user     ON staff_user.id = sp.staff_id
      WHERE sp.staff_id = auth.uid()
        AND sp.can_view_dashboards = true
        AND staff_user.school_id = c.school_id
        AND (
          sp.scope = 'school'
          OR (sp.scope = 'class'   AND sp.class_id   = c.id)
          OR (sp.scope = 'student' AND sp.student_id = ei.student_id)
        )
    )
  );
