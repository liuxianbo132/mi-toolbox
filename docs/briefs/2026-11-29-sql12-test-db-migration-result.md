# 给 Codex：测试库 SQL 12 迁移与复验结果（2026-11-29）

## 结论

**「小咪测试库」`wbapp_aISKVHWdNbJs6OUmKDenQv` 已执行 `sql/12-allergy-category.sql`，列与 CHECK 约束符合预期，历史行全部保持 NULL，无非法值。生产侧本轮零操作。**

## 执行记录（按指令三步走）

### 步骤 1：只读确认目标库

```sql
SELECT current_database() AS database_name, to_regclass('public.allergies') AS allergies_table, ...
```

返回：

```json
[{"allergies_table":"allergies","category_column":null,"check_constraints":null,"database_name":"postgres-efpalp4y"}]
```

- `database_name = postgres-efpalp4y` ✅ 与指定目标一致，继续
- 迁移前 `category_column = null`、`check_constraints = null`，与双库核查结论一致

### 步骤 2：执行迁移（`mode=migrate`）

```sql
ALTER TABLE public.allergies
  ADD COLUMN IF NOT EXISTS category text
  CHECK (category IN ('drug', 'food', 'other'));
```

返回：`[]`（DDL 无返回行，正常）

### 步骤 3：复跑同一条只读查询

返回：

```json
[{
  "allergies_table": "allergies",
  "category_column": {"column_name":"category","data_type":"text","is_nullable":"YES"},
  "check_constraints": [{
    "definition": "CHECK ((category = ANY (ARRAY['drug'::text, 'food'::text, 'other'::text])))",
    "name": "allergies_category_check",
    "validated": true
  }],
  "database_name": "postgres-efpalp4y"
}]
```

## 终态核对

| 检查项 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- |
| 数据库名 | `postgres-efpalp4y` | `postgres-efpalp4y` | ✅ |
| `category` 类型 | 可空 text | `text` / `is_nullable: YES` | ✅ |
| CHECK 约束 | 已验证，仅 `drug`/`food`/`other` | `allergies_category_check`，`validated: true`，definition 精确匹配 | ✅ |
| 历史行 | 保持未分类 | `classified_rows = 0`，`invalid_rows = 0` | ✅ |

聚合校验（只读，未返回任何行内容）：

```json
[{"classified_rows":0,"invalid_rows":0,"total_rows":3}]
```

> 注：`total_rows = 3` 是 `mode=read` 角色在 RLS 下可见的行数，实际总行数可能更多。`invalid_rows = 0` 与「CHECK 已生效」互证。

## 下一步提醒（给接口复验）

1. **PostgREST 需感知新 schema**：DDL 提交后，若 SDK 仍报 `DATABASE_42703`，属 schema cache 未刷新，而非迁移失败。触发方式：`NOTIFY pgrst, 'reload schema'`，或等待自动 reload 后再验。这与迁移前的判断不矛盾——此前是列真的不存在，现在是列存在但服务需重载。
2. **服务端 RLS 保持原样**：本次只加列与 CHECK，未改 RLS、未改 GRANT、未改任何函数或权限。
3. **生产待授权**：生产 `wbapp_r53cbHLLmYxU6r3LT4wbA6` 仍未执行 SQL 12，`category_column` 仍为 `null`，本轮未做任何写操作。

## 未做的事

- 未对生产库执行任何 DDL/DML
- 未返回任何业务记录内容（仅聚合计数）
- 未修改应用代码、配置、cron 或 RLS
