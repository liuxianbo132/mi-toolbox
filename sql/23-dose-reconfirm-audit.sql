-- 草案（尚未在生产环境执行）：允许可审计的 missed -> taken 重新确认，并记录操作前后状态。
-- 仅在隔离测试库完成回归与人工审批后再执行。

CREATE TABLE IF NOT EXISTS public.dose_transition_audit (
  id bigserial PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  dose_id bigint NOT NULL REFERENCES public.medication_doses(id) ON DELETE CASCADE,
  actor_id text NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_dose_transition_audit_dose
  ON public.dose_transition_audit (dose_id, created_at DESC);

ALTER TABLE public.dose_transition_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.dose_transition_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.dose_transition_audit TO authenticated;

DROP POLICY IF EXISTS dose_transition_audit_select ON public.dose_transition_audit;
CREATE POLICY dose_transition_audit_select ON public.dose_transition_audit
  FOR SELECT USING (household_id IN (SELECT public.my_household_ids()));

CREATE OR REPLACE FUNCTION public.transition_dose(p_dose_id bigint, p_target_status text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_actor text := auth.uid();
  v_plan public.medication_plans%ROWTYPE;
  v_dose public.medication_doses%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RETURN 'not_signed_in'; END IF;
  IF p_target_status IS NULL OR p_target_status NOT IN ('taken', 'missed') THEN RETURN 'invalid_transition'; END IF;

  SELECT p.* INTO v_plan FROM public.medication_plans p
    JOIN public.medication_doses d ON d.plan_id = p.id AND d.household_id = p.household_id
    WHERE d.id = p_dose_id AND p.household_id IN (SELECT public.my_household_ids())
    FOR UPDATE OF p;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  SELECT * INTO v_dose FROM public.medication_doses
    WHERE id = p_dose_id AND plan_id = v_plan.id AND household_id = v_plan.household_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_dose.status = p_target_status THEN RETURN 'ok'; END IF;

  IF p_target_status = 'taken' AND v_dose.status IN ('pending', 'missed') THEN
    IF (v_plan.status = 'cancelled' AND v_dose.scheduled_at > clock_timestamp())
        OR NOT EXISTS (SELECT 1 FROM public.items i JOIN public.members m ON m.household_id = i.household_id
          WHERE i.id = v_plan.item_id AND m.id = v_plan.member_id AND i.household_id = v_plan.household_id
            AND i.category = 'medicine' AND NOT i.is_deleted AND m.left_at IS NULL) THEN
      RETURN 'schedule_changed';
    END IF;
    IF public.has_registered_medication_block(v_plan.household_id, v_plan.item_id, v_plan.member_id) THEN RETURN 'forbidden_allergy'; END IF;
  ELSIF NOT (p_target_status = 'missed' AND v_dose.status = 'taken') THEN
    RETURN 'invalid_transition';
  END IF;

  UPDATE public.medication_doses SET status = p_target_status,
    confirmed_at = CASE WHEN p_target_status = 'taken' THEN clock_timestamp() ELSE NULL END
    WHERE id = v_dose.id;

  INSERT INTO public.dose_transition_audit (household_id, dose_id, actor_id, from_status, to_status)
    VALUES (v_plan.household_id, v_dose.id, v_actor, v_dose.status, p_target_status);
  RETURN 'ok';
END;
$fn$;

REVOKE ALL ON FUNCTION public.transition_dose(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_dose(bigint, text) TO authenticated;
