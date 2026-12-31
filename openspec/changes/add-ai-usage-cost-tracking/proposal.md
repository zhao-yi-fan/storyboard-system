# Proposal

## Why

当前系统调用了 Seedance、Wanx、Seedream、Qwen 语音和 DeepSeek 等多类计费 AI 模型，但既没有持久化用量（视频时长/token、图片张数、LLM token），也没有价目表和费用统计，导致无法衡量每个项目、每个片段或每个模型的实际花费与“每采用片段成本”。在模型与提示词迭代阶段，需要一套轻量、可落地的用量记账与成本统计能力，帮助项目所有者控制抽卡成本并指导模型选型。

## What Changes

- 补齐 Seedream 4.5 价格，自动同步火山账单并按日期和模型核对理论成本、抵扣和实付。

- 新增 AI 用量与成本流水持久化表 `ai_usage_records`（通过 `app/lib/ai_usage_schema.ts` ensure 并登记 `schema_migrations`），记录每次计费调用的归属、用途、模型、原始用量、估算费用与价目版本。
- 新增配置层版本化价目表 `backend-node/config/shared/pricing.ts`（默认使用可核实的官方公开价，供应商账户自定义价优先，两者均缺失为 NULL，免费调用为 0），遵守 `docs/architecture/ai-client-configuration-architecture.md` 规范。
- 在 `backend-node/app/lib/ai_clients.ts`、`ai_client_http.ts` 与 `deepseek.ts` 中通过可选 `onUsage` 回调透传 Provider 原始用量，不改变现有函数签名和返回结构。
- 新增 `backend-node/app/service/ai_usage.ts` 记账服务，接入全部 11 处 AI 调用点；记账失败不阻断主生成流程，失败调用默认不计费但计入次数，视频超时续查通过唯一键去重不重复记账。
- 新增 3 个仅对项目所有者可见的成本统计 API（项目成本汇总、片段花费明细、按模型对比），并在现有视频/封面生成预览接口中补充 `estimated_cost` 生成前预估字段。
- 在前端新增生成前预估展示、工作台视频历史栏片段花费展示与项目成本统计面板。

### Out of Scope（本期不包含）

- 历史 `scene_media_generations` 数据的成本回填（`backfill_estimated`）。
- 其他供应商对账及按单次请求摊派账户费用。
- 管理员全局跨用户成本视图。
- 人工盲评平台接入与“评审合格”分母替换（本期以 `is_current = 1` 且成功近似合格）。

## Capabilities

### New Capabilities

- `generation-cost`: 负责 AI 调用用量采集、版本化价目表费用估算、流水持久化与超时续查去重、生成前预估、项目/片段/模型维度的成本统计 API 与前端成本展示。

### Modified Capabilities

<!-- 无既有能力规格需要修改；视频/封面预览接口的 estimated_cost 为向后兼容的新增字段，超时续查去重属于 generation-cost 自身记账契约。 -->

## Impact

- 后端配置与工具：`backend-node/config/shared/pricing.ts`、`backend-node/app/lib/ai_usage_schema.ts`、`backend-node/app/lib/ai_client_http.ts`、`backend-node/app/lib/ai_clients.ts`、`backend-node/app/lib/deepseek.ts`、`backend-node/app.ts`
- 后端服务与接口：`backend-node/app/service/ai_usage.ts`、`backend-node/app/controller/cost.ts`、`backend-node/app/router.ts`，以及 11 处 AI 调用所在 Service（`scene_video.ts`、`storyboard_video.ts`、`local_video_job.ts`、`scene_cover.ts`、`storyboard_cover.ts`、`character.ts`、`asset.ts`、`script_import.ts`、`scene.ts`、`shot_direction.ts`）
- 前端展示：`storyboard-app/src/app/api/`、工作台视频生成设置面板、工作台视频历史栏、项目列表页成本统计面板
- 实施阶段将在同目录补充 `impact.json` 精确关联本次 diff 修改的全部业务文件路径。
