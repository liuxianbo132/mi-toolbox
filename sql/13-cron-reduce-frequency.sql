-- 13-cron-reduce-frequency.sql · 漏服翻转 cron 降频（5 分钟 → 15 分钟）
-- 应用: wbapp_r53cbHLLmYxU6r3LT4wbA6 (小咪工具箱, production)
-- 日期: 2026-11-28 · 总控窗口
-- ⚠️ 状态: 历史应急预案，当前不建议执行（2026-11-28 15:28 归因翻正后）。
--   最初假设「cron 执行成本是 8228 点元凶」已被生产库只读实查推翻：
--   cron 2224 次运行平均仅 8.4ms / 总计 18.7 秒，全库仅 12MB，
--   一小时双读数未见整数级增长（小时增量 <1 点，<24 点/天，远低于 100 点/天线）。
--   资源点更可能来自历史开发期消耗——此为合理解释，非平台账单级证实。
--   当前决策: 不改 cron、不升级、不删应用；剩余约 1772 点足够撑到月度刷新。
--   本脚本仅作未来若用量重新高烧时的备用扳机；不要复制执行，除非用户重新授权。
-- 依据: docs/briefs/2026-11-28-cloud-resourcepoint-diagnosis.md §9（权威）
--       docs/briefs/2026-11-28-resourcepoint-final-to-codex.md
-- 前置: pg_cron 扩展已装（sql/00-extensions.sql）；cron 任务名 mi-toolbox-miss-dose-flip
--
-- 执行门槛（重新授权后）:
--   1. 重测确认小时增量 > 4.17 点（≡ >100 点/天），连续 2-3 小时
--   2. 用户明确授权（改生产 cron 属红线）
--   3. 走受信任工具直连，applicationId=wbapp_r53cbHLLmYxU6r3LT4wbA6
--   4. 执行后 DB 终态实查 cron.job.schedule，写 docs/evidence/
--
-- 改动: 仅 schedule 参数 '*/5 * * * *' → '*/15 * * * *'，任务体（UPDATE 语义）不变。
-- 幂等机制: cron.schedule(job_name, ...) 对同名任务是 upsert 语义，重复执行返回
--   同一 jobid、不产生重复任务（sql/04-cron-jobs.sql 2026-11-20 已实测）。
--   ⚠️ 勿用 cron.unschedule 预清理：对不存在的任务名会抛 DATABASE_XX000。
-- 验证: 执行后 DB 终态实查 cron.job 的 schedule 字段，确认 '*/15 * * * *'。
-- 回滚: 把下方 schedule 改回 '*/5 * * * *' 重跑本文件即可（upsert 覆盖）。
-- 注意: 本文件是新留档，不要修改 sql/04-cron-jobs.sql（它是历史留档，保持原样）。
--       SQL 12 之前的历史脚本均不改动。

SELECT cron.schedule(
  'mi-toolbox-miss-dose-flip',
  '*/15 * * * *',
  $task$UPDATE public.medication_doses d
   SET status = 'missed'
   FROM public.medication_plans p
   WHERE d.plan_id = p.id
     AND d.status = 'pending'
     AND d.scheduled_at + (p.miss_threshold_minutes * interval '1 minute') < now()$task$
);
