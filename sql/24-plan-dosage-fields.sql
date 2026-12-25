-- 草案（可空列、向后兼容）：为用药计划补充规格、单次剂量与单位字段。
-- 历史记录保持 NULL，前端显示「剂量未登记，请核对原计划」，禁止自动推断剂量。

ALTER TABLE public.medication_plans
  ADD COLUMN IF NOT EXISTS spec text,
  ADD COLUMN IF NOT EXISTS dose_amount text,
  ADD COLUMN IF NOT EXISTS dose_unit text;
