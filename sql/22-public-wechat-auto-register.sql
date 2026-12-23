-- 22-public-wechat-auto-register.sql
-- 1) 新微信用户自动注册函数（受后端 MI_WECHAT_AUTO_REGISTER=1 开关控制，默认关闭）
-- 2) AI 识图每用户每日免费配额持久化表（仅 mi_local_job 可读写）
-- 3) 语音只读家庭库存摘要函数（仅 mi_local_job 可执行，用于可选环回窄接口）

CREATE SCHEMA IF NOT EXISTS mi_stage;

CREATE OR REPLACE FUNCTION mi_stage.bind_or_register_wechat_identity(
  current_key text,
  approved_legacy_key text,
  default_display_name text DEFAULT '家庭成员'
)
RETURNS TABLE (user_id text, display_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cand_user_id text;
  cand_display_name text;
  cand_identity_key text;
  cand_legacy_key text;
  matched_user_id text;
  matched_display_name text;
  matched_identity_key text;
  matched_legacy_key text;
  new_user_id text;
  safe_name text;
BEGIN
  IF current_key IS NULL OR current_key !~ '^[0-9a-f]{64}$'
     OR approved_legacy_key IS NULL OR approved_legacy_key !~ '^[0-9a-f]{64}$'
     OR current_key = approved_legacy_key THEN
    RETURN;
  END IF;

  -- 1. 优先命中既有白名单或已注册记录（与 bind_wechat_identity 语义保持一致）
  FOR cand_user_id, cand_display_name, cand_identity_key, cand_legacy_key IN
    SELECT i.user_id, i.display_name, i.identity_key, i.legacy_key
    FROM mi_stage.wechat_identity i
    WHERE i.identity_key = current_key OR i.legacy_key = approved_legacy_key
    ORDER BY i.user_id
    FOR UPDATE
  LOOP
    IF matched_user_id IS NOT NULL THEN
      RETURN;
    END IF;
    matched_user_id := cand_user_id;
    matched_display_name := cand_display_name;
    matched_identity_key := cand_identity_key;
    matched_legacy_key := cand_legacy_key;
  END LOOP;

  IF matched_user_id IS NOT NULL THEN
    IF (matched_legacy_key IS NOT NULL AND matched_legacy_key <> approved_legacy_key)
       OR (matched_identity_key IS NOT NULL AND matched_identity_key <> current_key) THEN
      RETURN;
    END IF;

    IF matched_identity_key IS NULL THEN
      BEGIN
        UPDATE mi_stage.wechat_identity i
        SET identity_key = current_key
        WHERE i.user_id = matched_user_id
        RETURNING i.user_id, i.display_name INTO matched_user_id, matched_display_name;
      EXCEPTION WHEN unique_violation THEN
        RETURN;
      END;
    END IF;

    RETURN QUERY SELECT matched_user_id, matched_display_name;
    RETURN;
  END IF;

  -- 2. 未命中时自动注册新用户（稳定唯一 ID，天然防并发竞态）
  new_user_id := 'wxu-' || substr(current_key, 1, 24);
  safe_name := COALESCE(NULLIF(left(btrim(COALESCE(default_display_name, '')), 32), ''), '家庭成员');

  INSERT INTO mi_stage.wechat_identity (identity_key, legacy_key, user_id, display_name)
  VALUES (current_key, NULL, new_user_id, safe_name)
  ON CONFLICT DO NOTHING;

  SELECT i.user_id, i.display_name
  INTO matched_user_id, matched_display_name
  FROM mi_stage.wechat_identity i
  WHERE i.identity_key = current_key;

  IF matched_user_id IS NOT NULL THEN
    RETURN QUERY SELECT matched_user_id, matched_display_name;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION mi_stage.bind_or_register_wechat_identity(text, text, text) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mi_local_wechat') THEN
    GRANT USAGE ON SCHEMA mi_stage TO mi_local_wechat;
    GRANT EXECUTE ON FUNCTION mi_stage.bind_or_register_wechat_identity(text, text, text) TO mi_local_wechat;
  END IF;
END;
$$;

-- AI 识图每用户每日配额计数表（隔离在 mi_local，仅授权 mi_local_job）
CREATE TABLE mi_local.vision_daily_usage (
  user_id text NOT NULL CHECK (btrim(user_id) <> ''),
  usage_day date NOT NULL,
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_day)
);

REVOKE ALL ON TABLE mi_local.vision_daily_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE mi_local.vision_daily_usage TO mi_local_job;

-- 可选语音只读摘要：仅查询指定家庭未删除且在库的物品汇总（含临期状态）
CREATE OR REPLACE FUNCTION mi_local.voice_household_summary(target_household_id bigint)
RETURNS TABLE (
  item_id bigint,
  name text,
  category text,
  unit text,
  total_quantity numeric,
  locations text[],
  earliest_expiry date,
  expiry_status text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH today_cn AS (
    SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date AS d
  ),
  agg AS (
    SELECT
      i.id AS item_id,
      i.name,
      i.category,
      COALESCE(NULLIF(btrim(i.unit), ''), NULLIF(btrim(MIN(b.unit)), ''), '件') AS unit,
      SUM(b.quantity) AS total_quantity,
      COALESCE(
        ARRAY_AGG(DISTINCT l.name ORDER BY l.name) FILTER (WHERE l.name IS NOT NULL AND btrim(l.name) <> ''),
        ARRAY[]::text[]
      ) AS locations,
      MIN(b.expiry_date) AS earliest_expiry
    FROM public.items i
    JOIN public.batches b
      ON b.item_id = i.id
     AND b.household_id = i.household_id
     AND b.is_deleted = false
     AND b.status = 'active'
     AND b.quantity > 0
    LEFT JOIN public.locations l
      ON l.id = b.location_id
     AND l.household_id = i.household_id
    WHERE i.household_id = target_household_id
      AND i.is_deleted = false
    GROUP BY i.id, i.name, i.category, i.unit
    HAVING SUM(b.quantity) > 0
  )
  SELECT
    a.item_id,
    a.name,
    a.category,
    a.unit,
    a.total_quantity,
    a.locations,
    a.earliest_expiry,
    CASE
      WHEN a.earliest_expiry IS NULL THEN 'ok'
      WHEN a.earliest_expiry < t.d THEN 'expired'
      WHEN a.earliest_expiry <= t.d + 7 THEN 'soon'
      ELSE 'ok'
    END AS expiry_status
  FROM agg a
  CROSS JOIN today_cn t
  ORDER BY
    CASE
      WHEN a.earliest_expiry IS NULL THEN 3
      WHEN a.earliest_expiry < t.d THEN 0
      WHEN a.earliest_expiry <= t.d + 7 THEN 1
      ELSE 2
    END ASC,
    a.earliest_expiry ASC NULLS LAST,
    a.item_id ASC;
$$;

REVOKE ALL ON FUNCTION mi_local.voice_household_summary(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mi_local.voice_household_summary(bigint) TO mi_local_job;
