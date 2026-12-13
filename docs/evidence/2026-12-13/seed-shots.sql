-- RC6 截图用隔离测试数据（仅用于本地模拟器取证，非生产）
-- 目标：mi-family-trial 隔离库 household 1（成员 mi-local-a）
-- 特性：全部为合成数据，可重复执行（存在即跳过），不删除任何既有记录。

begin;

-- 存放位置
insert into locations (household_id, name, kind)
select 1, x.name, x.kind
from (values ('冰箱', 'fridge'), ('厨房', 'cabinet'), ('药箱', 'cabinet')) as x(name, kind)
where not exists (select 1 from locations l where l.household_id = 1 and l.name = x.name);

-- 物品
insert into items (household_id, name, category, brand, spec, unit, low_stock_threshold, pao_days)
select 1, x.name, x.cat, x.brand, x.spec, x.unit, x.low, x.pao
from (values
  ('鲜牛奶', 'food', '牧场牌', '950 mL', '盒', 2, null),
  ('全麦面包', 'food', '麦香', '400 g', '袋', 1, null),
  ('儿童钙片', 'medicine', '小葵花', '60 片', '瓶', 1, 90),
  ('感冒灵颗粒', 'medicine', '999', '10 袋', '盒', 1, 30),
  ('苹果', 'food', null, '1 kg', '袋', 2, null),
  ('洗衣液', 'daily', '净白', '2 L', '瓶', 1, null),
  ('保鲜膜', 'daily', null, '30 m', '卷', 1, null),
  ('Gateway fixture 2357aa24-724f-4c90-8742-53c214378eb4 edited', 'food', null, null, '件', 0, null)
) as x(name, cat, brand, spec, unit, low, pao)
where not exists (select 1 from items i where i.household_id = 1 and i.name = x.name and not i.is_deleted);

-- 批次：覆盖过期 / 临期 / 安全 / 已开封 / 低库存
insert into batches (household_id, item_id, expiry_date, quantity, unit, location_id, status, owner_id, owner_name, opened_at)
select 1, i.id, (current_date + x.days)::date, x.qty, x.unit,
       (select id from locations where household_id = 1 and name = x.loc), 'active',
       'mi-local-a', '本地测试成员 A',
       case when x.opened then now() - interval '2 days' else null end
from (values
  ('鲜牛奶', 3, 2, '盒', '冰箱', false),
  ('鲜牛奶', 9, 1, '盒', '冰箱', true),
  ('全麦面包', -2, 1, '袋', '厨房', false),
  ('儿童钙片', 120, 1, '瓶', '药箱', true),
  ('感冒灵颗粒', 45, 3, '盒', '药箱', false),
  ('苹果', 1, 1, '袋', '冰箱', false),
  ('洗衣液', 300, 1, '瓶', '厨房', false),
  ('保鲜膜', 500, 1, '卷', '厨房', false),
  ('Gateway fixture 2357aa24-724f-4c90-8742-53c214378eb4 edited', 30, 1, '件', '厨房', false)
) as x(name, days, qty, unit, loc, opened)
join items i on i.household_id = 1 and i.name = x.name and not i.is_deleted
where not exists (
  select 1 from batches b
  where b.item_id = i.id and not b.is_deleted and b.expiry_date = (current_date + x.days)::date
);

-- 用药计划：儿童钙片，每天两次，近 6 天有记录
insert into medication_plans (household_id, item_id, member_id, times, freq, start_date, end_date, miss_threshold_minutes, status)
select 1, i.id, 1, '["08:00","20:00"]'::jsonb, 'daily', current_date - 6, null, 120, 'active'
from items i
where i.household_id = 1 and i.name = '儿童钙片' and not i.is_deleted
  and not exists (select 1 from medication_plans p where p.household_id = 1 and p.item_id = i.id);

-- 打卡记录：昨天 20:00 漏服，其余已确认，今天 08:00 已确认
insert into medication_doses (household_id, plan_id, scheduled_at, confirmed_at, status)
select 1, p.id, ts.at, case when x.confirmed then ts.at + interval '12 minutes' else null end,
       case when x.confirmed then 'confirmed' else 'missed' end
from medication_plans p
cross join (values
  (current_date - 6 + time '08:00', true), (current_date - 6 + time '20:00', true),
  (current_date - 5 + time '08:00', true), (current_date - 5 + time '20:00', false),
  (current_date - 4 + time '08:00', true), (current_date - 4 + time '20:00', true),
  (current_date - 3 + time '08:00', false), (current_date - 3 + time '20:00', true),
  (current_date - 2 + time '08:00', true), (current_date - 2 + time '20:00', true),
  (current_date - 1 + time '08:00', true), (current_date - 1 + time '20:00', false),
  (current_date + time '08:00', true)
) as x(at, confirmed)
cross join lateral (select x.at::timestamptz as at) ts
where p.household_id = 1 and p.item_id = (select id from items where household_id = 1 and name = '儿童钙片' limit 1)
  and not exists (select 1 from medication_doses d where d.plan_id = p.id and d.scheduled_at = ts.at);


-- 回收站非空态：先按活动物品插入批次，再一起软删除（批次完整性触发器要求物品在库）
insert into items (household_id, name, category, unit)
select 1, '临期饼干（已移入回收站）', 'food', '包'
where not exists (select 1 from items i where i.household_id = 1 and i.name = '临期饼干（已移入回收站）');

insert into batches (household_id, item_id, expiry_date, quantity, unit, location_id, status, owner_id, owner_name)
select 1, i.id, (current_date - 10)::date, 1, '包',
       (select id from locations where household_id = 1 and name = '冰箱'), 'active',
       'mi-local-a', '本地测试成员 A'
from items i
where i.household_id = 1 and i.name = '临期饼干（已移入回收站）' and not i.is_deleted
  and not exists (select 1 from batches b where b.item_id = i.id);

update batches b set is_deleted = true, deleted_at = now(), deleted_with_item = true
from items i
where b.item_id = i.id and i.household_id = 1 and i.name = '临期饼干（已移入回收站）'
  and not b.is_deleted and not i.is_deleted;

update items set is_deleted = true, deleted_at = now()
where household_id = 1 and name = '临期饼干（已移入回收站）' and not is_deleted;

commit;
select 'trash_items' as t, count(*) from items where household_id = 1 and is_deleted;

select 'items' as t, count(*) from items where household_id = 1
union all select 'batches', count(*) from batches where household_id = 1 and not is_deleted
union all select 'plans', count(*) from medication_plans where household_id = 1
union all select 'doses', count(*) from medication_doses where household_id = 1;
