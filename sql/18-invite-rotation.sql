-- 成员移除时原子轮换邀请码（G01 P0-1）
-- 背景：10-membership-history.sql 中 remove_member 只把成员标记 left_at，家庭的 invite_code 不变，
--       被移除的成员仍可用旧邀请码重新加入；并发加入与旧码复用缺少串行化。
-- 本迁移只做增量替换，不改动既有迁移文件：
--   1) 新增内部函数 public.rotate_invite_code(bigint)，对客户端一律不可执行；
--   2) join_household 在选择家庭时对 households 行加共享锁，与轮换串行化；
--   3) remove_member 在同一事务内完成“归档成员 → 轮换邀请码”，任一步失败整体回滚；
--   4) 主动退出 leave_household 语义不变（不轮换，避免影响其余成员）。
BEGIN;

-- 内部轮换函数：仅 SECURITY DEFINER 的 RPC 可调用，不对 anon/authenticated 开放
CREATE OR REPLACE FUNCTION public.rotate_invite_code(p_household_id bigint)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $fn$
DECLARE
  v_code text;
BEGIN
  FOR attempt IN 1..5 LOOP
    SELECT 'HB' || string_agg(substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', floor(random() * 36)::int + 1, 1), '')
      INTO v_code FROM generate_series(1, 6);
    BEGIN
      -- 只接受与旧码不同的结果：新码必须与旧码不同，否则重试
      UPDATE public.households SET invite_code = v_code
        WHERE id = p_household_id AND invite_code <> v_code;
      IF FOUND THEN RETURN v_code; END IF;
    EXCEPTION WHEN unique_violation THEN
      -- 与其它家庭撞码，重试
    END;
  END LOOP;
  RAISE EXCEPTION 'invite_unavailable';
END;
$fn$;
REVOKE ALL ON FUNCTION public.rotate_invite_code(bigint) FROM PUBLIC, anon, authenticated;

-- 加入：对目标家庭行加共享锁。轮换邀请码的 UPDATE 需要排他锁，
-- 因此“读到旧码的加入”要么在轮换前完成，要么在轮换后读到新码并失败，不会插入到已撤销的家庭。
CREATE OR REPLACE FUNCTION public.join_household(p_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_uid text := auth.uid();
  v_hid bigint;
BEGIN
  IF v_uid IS NULL THEN RETURN 'not_signed_in'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid, 10));
  IF EXISTS (SELECT 1 FROM public.members WHERE owner_id = v_uid AND left_at IS NULL) THEN RETURN 'already_joined'; END IF;
  SELECT id INTO v_hid FROM public.households WHERE invite_code = upper(btrim(p_code)) FOR SHARE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  INSERT INTO public.members (household_id, owner_id, role) VALUES (v_hid, v_uid, 'member')
    ON CONFLICT (household_id, owner_id) DO UPDATE SET left_at = NULL, joined_at = clock_timestamp();
  RETURN 'ok';
END;
$fn$;

-- 移除成员：归档成功后立即轮换邀请码，旧码在同一事务内失效。
CREATE OR REPLACE FUNCTION public.remove_member(p_member_id bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_uid text := auth.uid();
  v_hid bigint;
  v_target public.members%ROWTYPE;
  v_result text;
BEGIN
  IF v_uid IS NULL THEN RETURN 'not_signed_in'; END IF;
  SELECT household_id INTO v_hid FROM public.members WHERE owner_id = v_uid AND role = 'owner' AND left_at IS NULL;
  IF NOT FOUND THEN RETURN 'forbidden'; END IF;
  SELECT * INTO v_target FROM public.members WHERE id = p_member_id AND household_id = v_hid AND left_at IS NULL;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_target.role <> 'member' THEN RETURN 'forbidden'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_target.owner_id, 10));
  IF NOT EXISTS (SELECT 1 FROM public.members WHERE id = v_target.id AND left_at IS NULL
    AND joined_at IS NOT DISTINCT FROM v_target.joined_at) THEN RETURN 'not_found'; END IF;
  v_result := public.archive_household_member(v_target.id, v_hid);
  IF v_result <> 'ok' THEN RETURN v_result; END IF;
  -- 轮换邀请码：与 join_household 的共享锁串行化，旧码立即失效
  PERFORM public.rotate_invite_code(v_hid);
  RETURN 'ok';
END;
$fn$;

REVOKE ALL ON FUNCTION public.join_household(text), public.remove_member(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_household(text), public.remove_member(bigint) TO authenticated;

COMMIT;
