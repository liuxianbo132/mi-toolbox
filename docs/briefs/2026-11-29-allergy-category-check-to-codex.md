# 给 Codex：allergies.category 生产/测试双库只读核查结论（2026-11-29）

## 结论

**两套库都缺 `allergies.category` 列，且 `allergies` 表上没有任何 CHECK 约束。** 此前通过应用 API 得到的 `DATABASE_42703`，真因是**列不存在**，不是 PostgREST schema cache 未刷新。修复路径只有一条：执行 `sql/12-allergy-category.sql`；刷缓存无效。

## 核查方式

- 工具：`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`，`mode=read`，**本次可用，无报错**
- SQL：`docs/briefs/v3-rc-acceptance-2026-11-28.md` 第 19–32 行原样单条查询（只读 `current_database()` / `to_regclass` / `information_schema.columns` / `pg_constraint`）
- 边界：只读，未执行任何迁移，未返回任何业务记录，生产未被修改

## 实测结果

| 核查项 | 小咪测试库 `wbapp_aISKVHWdNbJs6OUmKDenQv` | 生产 `wbapp_r53cbHLLmYxU6r3LT4wbA6` |
| --- | --- | --- |
| `database_name` | `postgres-efpalp4y` | `postgres-ckx9wvt2` |
| `to_regclass('public.allergies')` | `allergies`（表存在） | `allergies`（表存在） |
| `category_column` | `null`（**不存在**） | `null`（**不存在**） |
| `check_constraints` | `null`（**零 CHECK 约束**） | `null`（**零 CHECK 约束**） |

## 四个可直接依赖的判断

1. **applicationId 路由正确**：两库 `database_name` 不同（`postgres-efpalp4y` vs `postgres-ckx9wvt2`），排除"代理忽略 applicationId 打错库"。
2. **`check_constraints: null` 的语义是"无约束"，不是"查询失败"**：`jsonb_agg` 无输入行时返回 `NULL`；`allergies` 表当前**一条 CHECK 都没有**（不只是缺 category 的枚举约束）。
3. **推翻验收报告里的缓存假设**：报告第 47 条曾设想"数据库已满足但 HTTP 报缺列 → 核对 PostgREST schema cache"。实测两库列都不存在，因此**当前刷缓存不会解决任何问题**。
4. **`ADD COLUMN IF NOT EXISTS` 跳过同名列的风险实测排除**：两库均无 `category` 同名列，SQL 12 会真实建列建约束，不会静默跳过。

## 建议行动（按顺序，均需授权）

| 顺序 | 动作 | 角色/模式 | 说明 |
| --- | --- | --- | --- |
| 1 | 测试库 `wbapp_aISKVHWdNbJs6OUmKDenQv` 执行 `sql/12-allergy-category.sql` | `mode=migrate` | 加可空 `text` 列 + `CHECK (category IN ('drug','food','other'))`；历史行保持 `NULL` |
| 2 | 测试库复验：分类写入、非法值拦截、历史 NULL 保持、用药禁用匹配 | 只读 + 合成数据写入 | 需注意 DDL 后 PostgREST 需感知新 schema（自动 reload 或显式 `NOTIFY pgrst, 'reload schema'`），这是**第二步**，与第 3 条判断不冲突 |
| 3 | 生产执行 SQL 12 | `mode=migrate`，**需单独授权** | 需备份/快照 + 低流量窗口 + `lock_timeout` / `statement_timeout` |

## DDL 后复验用同一 SQL

```sql
SELECT current_database() AS database_name,
       to_regclass('public.allergies') AS allergies_table,
       (SELECT to_jsonb(c)
        FROM (
          SELECT column_name, data_type, is_nullable
          FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'allergies'
            AND column_name = 'category'
        ) AS c) AS category_column,
       (SELECT jsonb_agg(jsonb_build_object(
          'name', conname, 'validated', convalidated, 'definition', pg_get_constraintdef(oid)
        ) ORDER BY conname)
        FROM pg_constraint
        WHERE conrelid = to_regclass('public.allergies') AND contype = 'c') AS check_constraints;
```

期望终态：`category_column` 为 `{"column_name":"category","data_type":"text","is_nullable":"YES"}`；`check_constraints` 含一条 `validated=true` 且 definition 为 `CHECK ((category = ANY (ARRAY['drug'::text, 'food'::text, 'other'::text])))`。

## 未做的事

- 未在任一库执行 SQL 12 或任何 DDL/DML
- 未读取或返回任何业务记录
- 未修改生产应用、生产库、cron 或配置
