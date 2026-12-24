-- 21-medication-reminders.sql · 微信用药提醒独立数据层（加密通道 / 一次性订阅配额 / 幂等发送日志）
-- 全部敏感对象隔离在 mi_local schema，不暴露给 PostgREST（anon/authenticated 零权限），仅授权 mi_local_job。

CREATE TABLE mi_local.wechat_push_channels (
  user_id text PRIMARY KEY CHECK (btrim(user_id) <> ''),
  openid_ciphertext bytea NOT NULL,
  openid_iv bytea NOT NULL CHECK (octet_length(openid_iv) = 12),
  openid_tag bytea NOT NULL CHECK (octet_length(openid_tag) = 16),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mi_local.medication_reminder_subscriptions (
  user_id text NOT NULL CHECK (btrim(user_id) <> ''),
  template_id text NOT NULL CHECK (btrim(template_id) <> ''),
  remaining_count integer NOT NULL DEFAULT 0 CHECK (remaining_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, template_id)
);

CREATE TABLE mi_local.medication_reminder_deliveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dose_id bigint NOT NULL REFERENCES public.medication_doses(id) ON DELETE CASCADE,
  recipient_user_id text NOT NULL CHECK (btrim(recipient_user_id) <> ''),
  recipient_role text NOT NULL CHECK (recipient_role IN ('patient', 'admin', 'patient_admin')),
  template_id text NOT NULL CHECK (btrim(template_id) <> ''),
  status text NOT NULL CHECK (status IN ('sending', 'sent', 'failed', 'skipped_no_quota', 'skipped_no_channel')),
  wechat_errcode integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (dose_id, recipient_user_id)
);

CREATE INDEX medication_reminder_deliveries_status_idx
  ON mi_local.medication_reminder_deliveries (status, created_at);

-- 查询到期需要发送微信提醒的服药场次与目标接收人（绑定计划的本人 + 同家庭在册管理员，按 user_id 去重）
CREATE OR REPLACE FUNCTION mi_local.find_due_medication_reminders(
  window_before_minutes integer DEFAULT 5,
  window_after_minutes integer DEFAULT 10
)
RETURNS TABLE (
  dose_id bigint,
  household_id bigint,
  plan_id bigint,
  scheduled_at timestamptz,
  item_name text,
  patient_name text,
  recipient_user_id text,
  recipient_role text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due_doses AS (
    SELECT
      d.id AS dose_id,
      d.household_id,
      d.plan_id,
      d.scheduled_at,
      i.name AS item_name,
      COALESCE(NULLIF(btrim(patient.nickname), ''), '家庭成员') AS patient_name,
      patient.owner_id AS patient_user_id
    FROM public.medication_doses d
    JOIN public.medication_plans p ON p.id = d.plan_id AND p.household_id = d.household_id
    JOIN public.items i ON i.id = p.item_id AND i.household_id = p.household_id
    JOIN public.members patient ON patient.id = p.member_id AND patient.household_id = p.household_id
    WHERE d.status = 'pending'
      AND p.status = 'active'
      AND i.is_deleted = false
      AND patient.left_at IS NULL
      AND d.scheduled_at >= now() - make_interval(mins => GREATEST(0, window_after_minutes))
      AND d.scheduled_at <= now() + make_interval(mins => GREATEST(0, window_before_minutes))
  ),
  raw_recipients AS (
    SELECT
      dd.dose_id,
      dd.household_id,
      dd.plan_id,
      dd.scheduled_at,
      dd.item_name,
      dd.patient_name,
      dd.patient_user_id AS recipient_user_id,
      'patient'::text AS role_kind
    FROM due_doses dd
    WHERE dd.patient_user_id IS NOT NULL AND btrim(dd.patient_user_id) <> ''

    UNION ALL

    SELECT
      dd.dose_id,
      dd.household_id,
      dd.plan_id,
      dd.scheduled_at,
      dd.item_name,
      dd.patient_name,
      admin_m.owner_id AS recipient_user_id,
      'admin'::text AS role_kind
    FROM due_doses dd
    JOIN public.members admin_m
      ON admin_m.household_id = dd.household_id
     AND admin_m.role = 'owner'
     AND admin_m.left_at IS NULL
    WHERE admin_m.owner_id IS NOT NULL AND btrim(admin_m.owner_id) <> ''
  ),
  merged_recipients AS (
    SELECT
      r.dose_id,
      r.household_id,
      r.plan_id,
      r.scheduled_at,
      r.item_name,
      r.patient_name,
      r.recipient_user_id,
      CASE
        WHEN bool_or(r.role_kind = 'patient') AND bool_or(r.role_kind = 'admin') THEN 'patient_admin'
        WHEN bool_or(r.role_kind = 'patient') THEN 'patient'
        ELSE 'admin'
      END AS recipient_role
    FROM raw_recipients r
    GROUP BY
      r.dose_id,
      r.household_id,
      r.plan_id,
      r.scheduled_at,
      r.item_name,
      r.patient_name,
      r.recipient_user_id
  )
  SELECT
    m.dose_id,
    m.household_id,
    m.plan_id,
    m.scheduled_at,
    m.item_name,
    m.patient_name,
    m.recipient_user_id,
    m.recipient_role
  FROM merged_recipients m
  WHERE NOT EXISTS (
    SELECT 1
    FROM mi_local.medication_reminder_deliveries del
    WHERE del.dose_id = m.dose_id
      AND del.recipient_user_id = m.recipient_user_id
      AND del.status IN ('sending', 'sent', 'failed')
  )
  ORDER BY m.scheduled_at ASC, m.dose_id ASC, m.recipient_user_id ASC;
$$;

REVOKE ALL ON TABLE mi_local.wechat_push_channels FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE mi_local.medication_reminder_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE mi_local.medication_reminder_deliveries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE mi_local.medication_reminder_deliveries_id_seq FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION mi_local.find_due_medication_reminders(integer, integer) FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE mi_local.wechat_push_channels TO mi_local_job;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE mi_local.medication_reminder_subscriptions TO mi_local_job;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE mi_local.medication_reminder_deliveries TO mi_local_job;
GRANT USAGE, SELECT ON SEQUENCE mi_local.medication_reminder_deliveries_id_seq TO mi_local_job;
GRANT EXECUTE ON FUNCTION mi_local.find_due_medication_reminders(integer, integer) TO mi_local_job;
