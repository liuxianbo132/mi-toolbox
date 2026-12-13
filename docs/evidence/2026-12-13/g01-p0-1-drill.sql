-- G01 P0-1 行为演练（隔离库，事务内完成并整体回滚，不改变现有数据）
-- 断言：移除成员后旧码拒绝、原成员失去家庭/物品/照片可见性、新码可加入、主动退出语义不变。
\set ON_ERROR_STOP on
SET client_min_messages = warning;

BEGIN;

-- 准备：一个待移除成员、其家庭、以及一张用于文件访问断言的物品照片
INSERT INTO public.members (household_id, owner_id, role) VALUES (1, 'g01-member-b', 'member') RETURNING id AS b_id \gset
SELECT invite_code AS old_code, owner_id AS owner_uid FROM public.households WHERE id = 1 \gset
SELECT id AS photo_item FROM public.items WHERE household_id = 1 AND NOT is_deleted ORDER BY id LIMIT 1 \gset
INSERT INTO mi_local.item_photos (item_id, image)
  VALUES (:'photo_item', decode('ffd8ffe000104a46494600010100000100010000ffd9','hex'))
  ON CONFLICT (item_id) DO NOTHING;
SELECT count(*) AS photo_rows FROM mi_local.item_photos WHERE item_id = :'photo_item';

-- 户主移除成员
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', :'owner_uid')::text, true) IS NOT NULL AS ok \gset
SELECT CASE WHEN public.remove_member(:b_id) = 'ok' THEN 'PASS remove-member' ELSE 'FAIL remove-member' END;
RESET ROLE;

SELECT CASE WHEN invite_code <> :'old_code' THEN 'PASS rotate-invite' ELSE 'FAIL rotate-invite' END AS rotate_check,
       invite_code AS new_code
  FROM public.households WHERE id = 1 \gset

-- 被移除成员：看不到家庭、看不到物品、读不到照片
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'g01-member-b')::text, true) IS NOT NULL AS ok \gset
SELECT CASE WHEN count(*) = 0 THEN 'PASS removed-no-household' ELSE 'FAIL removed-no-household' END FROM public.my_household_ids();
SELECT CASE WHEN count(*) = 0 THEN 'PASS removed-no-items' ELSE 'FAIL removed-no-items' END FROM public.items;
SELECT CASE WHEN public.read_item_photo(:'photo_item') IS NULL THEN 'PASS removed-no-photo' ELSE 'FAIL removed-no-photo' END;

-- 新受邀成员：旧码拒绝、新码可加入、可读家庭与照片
SELECT set_config('request.jwt.claims', json_build_object('sub', 'g01-member-c')::text, true) IS NOT NULL AS ok \gset
SELECT CASE WHEN public.join_household(:'old_code') = 'not_found' THEN 'PASS old-code-rejected' ELSE 'FAIL old-code-rejected' END;
SELECT CASE WHEN public.join_household(:'new_code') = 'ok' THEN 'PASS new-code-joined' ELSE 'FAIL new-code-joined' END;
SELECT CASE WHEN count(*) > 0 THEN 'PASS new-member-sees-household' ELSE 'FAIL new-member-sees-household' END FROM public.my_household_ids();
SELECT CASE WHEN public.read_item_photo(:'photo_item') IS NOT NULL THEN 'PASS new-member-reads-photo' ELSE 'FAIL new-member-reads-photo' END;

-- 主动退出语义：仍可退出、退出后失去访问、且不会再次轮换邀请码
SELECT CASE WHEN public.leave_household() = 'ok' THEN 'PASS leave-ok' ELSE 'FAIL leave-ok' END;
SELECT CASE WHEN count(*) = 0 THEN 'PASS left-no-household' ELSE 'FAIL left-no-household' END FROM public.my_household_ids();
SELECT CASE WHEN public.read_item_photo(:'photo_item') IS NULL THEN 'PASS left-no-photo' ELSE 'FAIL left-no-photo' END;
RESET ROLE;

SELECT CASE WHEN invite_code = :'new_code' THEN 'PASS leave-keeps-code' ELSE 'FAIL leave-keeps-code' END FROM public.households WHERE id = 1;

ROLLBACK;
