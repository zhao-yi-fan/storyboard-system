# Tasks

## 1. 数据表与版本化价目表（P1）

- [x] 1.1 新增 `backend-node/app/lib/ai_usage_schema.ts` 定义 `ai_usage_records` 表及索引（含 `UNIQUE(provider, provider_task_id)`），并在 `backend-node/app.ts` 的 `runSchemaSteps` 中注册 `ai_usage_records` 步骤；通过 schema 单元测试验证建表 SQL 与幂等执行。
- [x] 1.2 新增 `backend-node/config/shared/pricing.ts` 冻结价目表 `AI_PRICING`（含版本号、币种、各模型计价单位、账户覆盖价优先，其次官方公开价与 `charge_on_failure` 规则），并补充配置契约与折算单元测试（覆盖已知模型、未知模型降级 `NULL`、失败不计费、缓存命中 token）。

## 2. AI 客户端用量采集（P1）

- [x] 2.1 在 `backend-node/app/lib/ai_client_http.ts` 实现 `extractProviderUsage(provider, body)`，核对 Ark / DashScope / DeepSeek 原始响应 `usage` 字段并补充原始响应解析单元测试。
- [x] 2.2 在 `backend-node/app/lib/ai_clients.ts` 与 `backend-node/app/lib/deepseek.ts` 为所有生成/轮询/文本请求增加可选 `onUsage` 回调（保持原签名与返回结构兼容），并通过现有客户端测试与新增 `onUsage` 回调单元测试验证。

## 3. 记账服务与 11 处调用点接入（P1）

- [x] 3.1 新增 `backend-node/app/service/ai_usage.ts`（`start` / `attachTaskId` / `finish` / `recordImmediate` / `estimateCost`），确保所有数据库写入异常被捕获仅打日志不阻断生成；通过单元测试验证失败隔离与超时续查更新同一行不重复记账。
- [x] 3.2 接入视频生成链路（`scene_video.ts` 初次生成与超时续查、`storyboard_video.ts`、`local_video_job.ts` 记 0 元次数），通过集成测试验证单次生成记 1 条视频流水、自动补首帧单独记 1 条封面流水、超时续查不重复记账。
- [x] 3.3 接入图片、语音与 LLM 调用点（`scene_cover.ts`、`storyboard_cover.ts`、`character.ts` 设定图与语音、`asset.ts`、`script_import.ts`、`scene.ts` 描述与提示词优化、`shot_direction.ts`），通过单元测试验证每处调用均正确写入 `capability`、`purpose` 与归属 ID。

## 4. 成本统计 API 与生成前预估（P2）

- [x] 4.1 在 `previewVideoGeneration` 与 `previewCoverGeneration` 响应中补充 `estimated_cost`、`currency`、`price_version`，并通过服务单元测试验证切换模型/分辨率/时长时预估金额随配置变化。
- [x] 4.2 新增 `backend-node/app/controller/cost.ts` 与路由（`GET /api/projects/:id/cost-summary`、`GET /api/scenes/:id/cost`、`GET /api/cost/models`），严格校验项目所有者权限，通过接口测试验证统计口径（含每采用片段成本）与越权拒绝。

## 5. 前端成本展示（P2）

- [x] 5.1 在 `storyboard-app/src/app/api/` 封装成本统计 API 类型与请求方法，更新视频/封面预览返回类型，通过 `npm run typecheck` 验证。
- [x] 5.2 在工作台视频生成设置面板接入生成前“预计 ¥x.xx”展示，并在工作台视频历史栏标题旁展示当前片段累计生成次数与花费，通过 `npm run typecheck && npm run lint && npm run build` 验证。
- [x] 5.3 在项目列表页项目卡片菜单新增“成本统计”面板，展示项目总额、按能力拆分、模型对比表与高花费片段 Top 10，通过 `npm run typecheck && npm run lint && npm run build` 验证。

- [x] 5.4 实施官方价、账户分项覆盖、缺价降级、分时与快照，补充回归测试并验证。

## 6. 联调与验收

- [x] 6.1 在变更目录补充 `impact.json` 精确列出本次全部改动文件，运行 `backend-node`（`npm run typecheck && npm run lint && npm run test`）、`storyboard-app`（`npm run typecheck && npm run lint && npm run build`）与 `npm run check:spec:working` 全部通过。
- [ ] 6.2 【真实环境验收】部署后，在真实环境触发 1 次视频生成与 1 次 LLM 优化，核对 `ai_usage_records` 流水数量、估算金额与前端三处展示一致，并将结果记录到 `validation.md`。

## 7. 火山账单对账

- [x] 7.1 补齐图片价格，接入账单分页、定时同步、幂等快照与失败恢复。
- [x] 7.2 实现负责人可见的按日按模型对账展示，完成真实账单只读核验与回归检查。

## Workflow follow-up

- 所有任务完成且 `validation.md` 补齐后，执行 `npx openspec archive add-ai-usage-cost-tracking --yes` 同步规格并归档。
