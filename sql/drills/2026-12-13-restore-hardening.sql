-- 旧快照恢复后的切流前加固（P1，2026-12-13 修订）
-- 用途：把旧备份恢复到隔离栈之后、切换流量之前执行一次。
-- 背景：旧快照会把“快照之后才发生的撤权与邀请码轮换”一起抹掉，
--       旧邀请码与被移除成员会在恢复后重新“看起来有效”，仅轮换邀请码和 JWT 都无法补齐这段差异。
-- 依赖：先应用 sql/18-invite-rotation.sql（提供 rotate_invite_code）。
-- 必填参数（缺任一项即拒绝切流，不允许“没对账也放行”）：
--   psql --set run_id=<本轮恢复标识> --set target=<项目/库标识> --set backup_sha256=<备份密文摘要>
--        --set binding=<本轮上下文摘要> --set started=<恢复时间戳>
--        --set structural_digest=<结构摘要> --set active_count=<在册人数>
--   结构摘要口径（v2，纳入成员 id，逐行 jsonb 数组按 member_id 排序后拼接取 sha256）：
--     jsonb_build_array(m.household_id, m.id, m.owner_id, m.role, h.owner_id)::text
--   jsonb 文本自带类型与转义，不依赖分隔符；按 m.id 排序，成员 id 也参与摘要，避免同名成员换行。
-- 输出约定：PASS 通过；FAIL 必须停止切流；INFO 仅记录。
\set ON_ERROR_STOP on
SET client_min_messages = warning;

-- 0) 依赖自检：缺函数直接中止，避免“空库无家庭”让整套检查假通过
DO $$
BEGIN
  IF to_regprocedure('public.rotate_invite_code(bigint)') IS NULL THEN
    RAISE EXCEPTION 'FAIL dependency: public.rotate_invite_code missing, apply sql/18-invite-rotation.sql first';
  END IF;
END $$;

-- 1) 成员对账凭据必须提供：没有最新可信成员对账，恢复快照后无法排除“快照后被移除者重新具备访问”
SELECT CASE WHEN coalesce(nullif(:'structural_digest', ''), '') = '' OR coalesce(nullif(:'active_count', ''), '') = ''
  THEN 'FAIL reconciliation-missing' ELSE 'PASS reconciliation-provided' END;

SELECT CASE WHEN coalesce(nullif(:'run_id',''), '') = '' OR coalesce(nullif(:'target',''), '') = ''
             OR coalesce(nullif(:'backup_sha256',''), '') = ''
  THEN 'FAIL run-context-missing' ELSE 'PASS run-context-provided' END;

SELECT 'INFO households=' || count(*) FROM public.households;
SELECT 'INFO members=' || count(*) FROM public.members;

-- Rotation runs once on fresh recovery, before publishing the immutable binding.
-- 3) 邀请码仍然唯一且非空
SELECT CASE WHEN count(DISTINCT invite_code) = count(*) AND count(*) = count(invite_code)
  THEN 'PASS invite-unique' ELSE 'FAIL invite-unique' END
FROM public.households;

-- 4) 每户恰一个在册户主，且与 households.owner_id 一致；缺失与重复分别失败
SELECT CASE WHEN count(*) = 0 THEN 'PASS owners-present'
  ELSE 'FAIL owners-missing=' || count(*) END
FROM public.households h
WHERE NOT EXISTS (
  SELECT 1 FROM public.members m
  WHERE m.household_id = h.id AND m.role = 'owner' AND m.left_at IS NULL AND m.owner_id = h.owner_id
);

SELECT CASE WHEN count(*) = 0 THEN 'PASS owners-single'
  ELSE 'FAIL owners-duplicate=' || count(*) END
FROM (
  SELECT h.id FROM public.households h
  JOIN public.members m ON m.household_id = h.id AND m.role = 'owner' AND m.left_at IS NULL
  GROUP BY h.id HAVING count(*) > 1
) dup;

SELECT CASE WHEN count(*) = 0 THEN 'PASS owners-consistent'
  ELSE 'FAIL owners-consistent-mismatch=' || count(*) END
FROM public.households h
WHERE NOT EXISTS (
  SELECT 1 FROM public.members m
  WHERE m.household_id = h.id AND m.role = 'owner' AND m.left_at IS NULL AND m.owner_id = h.owner_id
);

-- 5) 没有任何账号同时持有多个在册身份
SELECT CASE WHEN count(*) = 0 THEN 'PASS single-active-membership'
  ELSE 'FAIL single-active-membership=' || count(*) END
FROM (SELECT owner_id FROM public.members WHERE left_at IS NULL GROUP BY owner_id HAVING count(*) > 1) x;

-- 6) 与提供的可信对账口径逐项比对：人数 + 结构绑定摘要（家庭/账号/角色/户主四元组）
SELECT CASE WHEN coalesce(nullif(:'active_count',''), '')::bigint = (SELECT count(*) FROM public.members WHERE left_at IS NULL)
  THEN 'PASS reconciliation-count' ELSE 'FAIL reconciliation-count' END;

SELECT CASE WHEN encode(digest(coalesce(string_agg(line, E'
' ORDER BY member_id), ''), 'sha256'), 'hex')
             = coalesce(nullif(:'structural_digest',''), '')
  THEN 'PASS reconciliation-structure' ELSE 'FAIL reconciliation-structure' END
FROM (
  SELECT m.id AS member_id,
         jsonb_build_array(m.household_id, m.id, m.owner_id, m.role, h.owner_id)::text AS line
  FROM public.members m JOIN public.households h ON h.id = m.household_id
  WHERE m.left_at IS NULL
) bound;

-- 7) 会话撤销表必须存在：缺失说明恢复的库连撤销记录结构都没有，不能据此切流
SELECT CASE WHEN to_regclass('mi_local.revoked_sessions') IS NULL
  THEN 'FAIL revoked-sessions-table-missing' ELSE 'PASS revoked-sessions-table' END;

-- 7b) 撤销表存在不等于旧会话真的被拒：必须有独立的拒绝探针结果
SELECT CASE WHEN to_regclass('mi_local.restore_attestation') IS NULL
  THEN 'FAIL attestation-table-missing' ELSE 'PASS attestation-table' END;

-- 只认与本轮 run_id、目标、备份摘要三者同时匹配、且服务已就绪、确有拒绝探针的记录；
-- 历史记录、空证明、服务故障都不得算通过。
SELECT CASE WHEN EXISTS (
    SELECT 1 FROM mi_local.restore_attestation a
    WHERE a.run_id = :'run_id' AND a.target = :'target' AND a.backup_sha256 = :'backup_sha256'
      AND a.service_ready IS TRUE AND a.rejected_probe_count >= 1 AND a.checked_at >= to_timestamp(:'started'::bigint)
      AND a.checked_at BETWEEN now() - interval '15 minutes' AND now()
      AND a.session_fingerprint ~ '^[a-f0-9]{64}$'
      AND a.method = 'http-probe:' || encode(digest(:'binding' || ':' || a.session_fingerprint, 'sha256'), 'hex')
  ) THEN 'PASS run-bound-attestation' ELSE 'FAIL run-bound-attestation' END;

SELECT CASE WHEN to_regclass('mi_local.restore_attestation') IS NOT NULL AND EXISTS (
    SELECT 1 FROM mi_local.restore_attestation
    WHERE run_id = :'run_id'
  ) THEN 'PASS run-record-present' ELSE 'FAIL run-record-present' END;

DO $$
DECLARE n bigint;
BEGIN
  IF to_regclass('mi_local.revoked_sessions') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT count(*) FROM mi_local.revoked_sessions' INTO n;
  RAISE NOTICE 'INFO revoked-sessions=%', n;
END $$;

SELECT 'INFO left-members=' || count(*) FROM public.members WHERE left_at IS NOT NULL;
