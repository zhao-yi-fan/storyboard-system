# Design

## Context

参见 [proposal.md](./proposal.md) 中的动机与范围。当前后端（`backend-node/`，Egg.js + MySQL）所有计费 AI 调用均已收敛在 `app/lib/ai_clients.ts`（Seedream、Wanx、Seedance、Qwen 语音）与 `app/lib/deepseek.ts`（4 处 LLM 调用），另有本地视频 Worker `app/service/local_video_job.ts`。

架构约束：

- 配置层遵循 `docs/architecture/ai-client-configuration-architecture.md`，不得在 `ai_clients.ts` 中硬编码单价或模型常量，且对外函数签名与返回结构保持向后兼容。
- 表结构唯一来源为 `app/lib/*_schema.ts`，启动时通过 `runSchemaSteps` 执行并登记 `schema_migrations`。
- 统一响应格式 `{ code: 200, data, message: "" }` / `{ code: 0, data: null, message }`。

## Goals / Non-Goals

**Goals:**

- 以最小侵入方式采集全部 11 处 AI 调用的用量并落库 `ai_usage_records`。
- 用配置层版本化价目表（账户覆盖价优先，其次官方公开价）计算估算费用并做快照。
- 保证超时续查不重复记账、记账异常不影响生成主流程、失败默认不计费。
- 提供项目/片段/模型三个统计接口、生成前预估字段，以及前端三处轻量展示。

**Non-Goals:**

- 不做历史 `scene_media_generations` 成本回填（留作后续独立变更）。
- 不把账户实付摊派到单个项目。
- 不做跨用户管理员视图。
- 不修改已冻结的 `backend/` Go 代码。

## Decisions

### 1. 用量采集方式：客户端可选 `onUsage` 回调 + `extractProviderUsage` 集中解析

- **方案**：在 `ai_clients.ts` 各生成/轮询函数的 `options` 和 `deepseek.ts` 的 `request` 中增加可选 `onUsage(usage)` 回调（与现有 `onTaskCreated` 风格一致），在 `ai_client_http.ts` 中集中实现 `extractProviderUsage(provider, body)`。
- **理由**：保持现有函数返回值结构不变（满足架构文档兼容性不变量），且各 Provider 的响应结构差异隔离在一处，便于写原始响应契约测试。
- **备选**：直接修改所有客户端返回类型为 `{ result, usage }` → 改动面大且破坏兼容性不变量，放弃。

### 2. 数据表设计：独立 `ai_usage_records` 表 + 唯一键去重

- **方案**：新建 `app/lib/ai_usage_schema.ts`，在 `app.ts` 的 `runSchemaSteps` 追加 `{ name: 'ai_usage_records', ensure: ensureAiUsageSchema }`。表内保存归属（`user_id`, `project_id`, `scene_id`, `generation_id`, `target_type`, `target_id`）、用途（`capability`, `purpose`）、调用（`provider`, `model`, `provider_task_id`, `status`）、用量（`usage_unit`, `quantity`, `input_tokens`, `output_tokens`, `cached_input_tokens`, `request_params_json`, `raw_usage_json`）与金额快照（`billable`, `unit_price`, `currency`, `estimated_cost DECIMAL(14,6)`, `price_version`, `cost_source`）。
- **去重机制**：建立 `UNIQUE KEY uk_ai_usage_provider_task (provider, provider_task_id)`；视频任务在 `onTaskCreated` 回填 `provider_task_id`，超时续查时按 `(provider, provider_task_id)` 或 `generation_id` 更新同一行。
- **理由**：不污染业务表 `scene_media_generations`，同时覆盖图片、语音、LLM 等没有 generation 表的调用。

### 3. 价目表位置与结构：`config/shared/pricing.ts`

- **方案**：在配置层新建冻结对象 `AI_PRICING`（含 `VERSION`、`CURRENCY: 'CNY'`、`MODELS` 映射，支持按 `video_token`、`video_second`（可按分辨率分档）、`image`、`voice_call`、`token`（含缓存命中输入价）计价及 `charge_on_failure`、`billable` 开关）。
- **理由**：符合 `ai-client-configuration-architecture.md` 的单一配置来源原则；两种来源均无单价使用 NULL，界面展示“单价待配置”；免费调用为 0。按供应商账户在 ACCOUNT_PRICES 配置每单位人民币价格，分辨率与 Token 分项独立覆盖。

### 4. 记账服务：`service/ai_usage.ts` 容错封装

- **方案**：提供 `start()`、`attachTaskId()`、`finish()`、`recordImmediate()`（供短耗时 LLM/图片/语音调用）、`estimateCost()`（供生成前预估）。所有数据库写入内部 `try/catch`，失败只打 `error` 日志。
- **理由**：确保成本统计是观测能力而非单点故障源。

### 5. 统计接口与权限

- **接口**：
  - `GET /api/projects/:id/cost-summary`
  - `GET /api/scenes/:id/cost`
  - `GET /api/cost/models?from=&to=`
  - 既有 `previewVideoGeneration` / `previewCoverGeneration` 响应新增 `estimated_cost`、`currency`、`price_version`。
- **权限**：复用现有登录态与 `projects.user_id = ctx.state.currentUser.id` 归属校验，仅项目所有者可见。

## Risks / Trade-offs

- **[Risk] Provider 响应中的 `usage` 字段名与预期不一致** → **Mitigation**：实现前对照各 Provider 官方文档核对字段名，同时把完整原始 `usage` 写入 `raw_usage_json`，并在 `ai_client_http.ts` 中写原始响应契约测试。
- 官方标价可能与实际扣款不同。仅使用对应渠道和模型的价格，调用开始时保存生效价格及来源，续查沿用快照。
- **[Risk] `provider_task_id` 为 `NULL` 时唯一索引行为** → **Mitigation**：MySQL 唯一索引允许多个 `NULL` 值，同步调用（图片/LLM/语音）不写 `provider_task_id` 不会冲突；异步视频任务拿到 `taskId` 后即受唯一键保护。

## Migration Plan

1. 代码合入并启动 `backend-node` 时，`runSchemaSteps` 自动执行 `ai_usage_records` 建表并登记 `schema_migrations`，对存量数据无破坏性影响。
2. 回滚时只需回退代码，新增表可保留不影响旧版本运行。

## Open Questions

- 6.2 真实环境验收待部署后进行，账户覆盖可选。

## 价格维护与边界

在后端配置层的 `ACCOUNT_PRICES` 中按供应商模型 ID 设置人民币单价，同时更新 `VERSION` 并重新启动服务。配置作用于共用该供应商账户的所有项目。公开价随版本维护，不在线抓取。负数和非有限值不覆盖公开价。模型尚未登记计价单位时仍按未知处理。

- [火山方舟](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh) 的 Seedance 2.0 当前仅有无视频输入链路，480p、720p 每百万 Token 46 元，1080p 51 元。若接入视频参考，需先增加独立档位。Seedream 4.5 文生图与图像编辑按账户账单 0.25 元/张。
- [百炼](https://help.aliyun.com/zh/model-studio/model-pricing) 国内万相 2.7 每秒 720p 0.6 元、1080p 1 元，当前客户端仅开放 720p。Qwen 创建音色每个 0.01 元，返回的试听不另计合成费。
- [DeepSeek Flash](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 每百万 Token 空闲时段缓存命中、未命中、输出依次为 0.02、1、4 元，高峰翻倍。北京时间周一至周五 9–12 点及 14–18 点按高峰估算，排除[2026](https://www.kashi.gov.cn/ksdqxzgs/c115966/202511/563700be05434fc6b7cc5e032476ffe9.shtml) 和 [2027](https://www.forestry.gov.cn/lyj/1/szxx/20261105/695102.html) 公布的放假区间。未维护日历年份的潜在高峰时段缺价时保留 NULL。

## 火山账单

后端以独立只读凭证分页查询 ListBillDetail。每小时由单 worker 在数据库互斥锁内刷新北京时间本月与上月，按月原子替换聚合快照。失败保留上次成功数据并记录状态。首次历史月份可用脚本同步。仅存支持模型的人民币用量、金额与日期，不存原始账户身份、签名或密钥。
按消费日期与模型汇总 Price × Count、Price × DeductionCount 和 PaidAmount，资源抵扣是按单价折算值。独立退款、优惠和未付差额不作为资源抵扣。与本站同日同模型成功流水估算比较，日期以数据库记录时间换算北京时间，跨日任务可能有差异。仅指定负责人在本人项目成本面板可看账户汇总。

### 启用及核验

每套数据库对应一个供应商账户。通过服务进程环境注入 VOLCENGINE_ACCESS_KEY_ID、VOLCENGINE_SECRET_ACCESS_KEY、VOLCENGINE_REGION，使用账单只读子用户。设置 VOLCENGINE_BILLING_ENABLED=true 后每小时第 15 分同步，VOLCENGINE_BILLING_OWNER_ID 为获授权的本站用户数字 ID，缺省无人可读。切换供应商账户需先隔离旧库快照。勿提交凭证或开启 SDK 请求调试日志。
负责人从本人项目成本统计面板按月查询 GET /api/cost/volc-bills?period=YYYY-MM。刷新按钮只重读数据库。对账数据仅含已识别的人民币消费项，账单可能滞后。

在 backend-node 构建后，可只读预览指定月份：

```sh
node --env-file="$HOME/.config/storyboard/volcengine.env" scripts/sync-volc-bills.mjs --preview 2026-07
```

去掉 --preview 会写入当前后端配置的数据库，需先启动应用完成表迁移。多个账期可用空格分隔。不传月份时处理本月和上月。
