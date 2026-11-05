# asset-management

## Purpose

项目资产与个人素材。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 项目资产与个人素材

系统 SHALL 在项目资产视图中复用详情编辑、上传、版本和草稿保护，个人素材应用不得覆盖资产业务身份。

#### Scenario: 项目资产与个人素材的边界行为

- **WHEN** 用户应用个人素材或切换资产
- **THEN** 保留项目身份和历史版本，未保存草稿必须允许取消离开。

### Requirement: 项目资产统一入口

系统 SHALL 使用项目级资产实体和集级需求引用；准备与全部资产视图复用详情、上传、版本与引用保护。

#### Scenario: 项目资产统一入口行为

- **WHEN** 用户在准备视图批量补图
- **THEN** 按共享实体去重，跳过已有图片、生成中和缺少条件的对象。

### Requirement: 个人素材应用与身份隔离

个人素材应用 SHALL 作为项目快照或图片版本处理，不建立持续同步。

#### Scenario: 个人素材应用与身份隔离行为

- **WHEN** 用户为已有项目资产选择个人图片
- **THEN** 保留目标名称、业务字段和引用身份，图片变为可追踪的版本。

### Requirement: 草稿保护与持久错误

界面 SHALL 在切换资产前保护未保存草稿，生成失败保留旧媒体及错误。

#### Scenario: 草稿保护与持久错误行为

- **WHEN** 保存草稿失败
- **THEN** 保持当前编辑上下文，允许重试，不自动离开。

## Implementation evidence

- `backend-node/app/service/asset_workspace.ts`
- `backend-node/app/service/personal_asset_import.ts`
- `storyboard-app/src/app/pages/asset-library/useAssetPreparation.ts`

## 迁移详情

<a id="asset-confirmation-and-personal-space"></a>

### asset-confirmation-and-personal-space

#### 剧内资产确认与个人空间

> 两页独立入口已由 [统一项目资产工作流](spec.md#unified-project-assets) 替代；按集需求、项目实体和个人空间快照的数据原则不变。

##### Summary

建立“项目归属 -> 剧内资产确认 -> 按集资产需求 -> 版本确认 -> 个人空间 -> 跨剧导入/保存”的资产工作流。图片生成统一使用 Seedream，不再向用户暴露或回退到其他图片模型。

##### User Goal

创作者导入剧本后，能按集确认角色、场景和道具需求，生成并选择可用版本，再进入分镜制作；可复用资产保存到个人空间，并以快照方式导入其他项目。

##### Workflow

1. 用户创建项目，项目归属于当前登录账号。
2. 导入剧本后生成按集的角色、场景和道具需求，并进入资产确认页。
3. 用户按集并按人物、场景、道具分类查看需求，使用 Seedream 批量补齐缺失图片或单项重新生成。
4. 每次生成形成新版本；当前版本即实际采用版本，不再增加无业务作用的逐项确认操作。
5. 用户可把已确认资产保存到个人空间。
6. 用户可从个人空间导入资产到当前项目；导入结果是项目快照，不与源资产联动。
7. 旧项目首次进入资产确认页时，按现有分镜角色关联和场景封面幂等回填需求，不重新生成或覆盖媒体。

##### Data Shape

- Project ownership: `projects.user_id`。
- Project name: 仅约束同一用户的有效项目名唯一；软删除项目和其他用户项目不占用名称。
- Asset requirement: `project_id`、`chapter_id`、`kind`、`name`、`description`、`status`、`linked_entity_type/id`。
- Asset version: `owner_user_id`、`scope_type`、`entity_type/id`、`file_url`、`model`、`prompt`、`status`、`is_current`。
- Personal asset: `user_id`、`kind`、`name`、`description`、媒体地址、来源项目和来源实体。

##### UI States

- 资产准备页：加载、分类空需求、待生成、生成中、生成失败、可用。
- 个人空间：加载、空状态、导入中、导入成功、导入失败。
- 非项目所有者访问项目资源时显示无权限错误，不泄露项目内容。

##### API Changes

- `GET /projects/:id/asset-requirements`
- `POST /projects/:id/asset-requirements/generate`
- `POST /asset-requirements/:id/confirm`
- `GET /personal-assets`
- `POST /personal-assets/:id/import-to-project`
- `POST /characters/:id/save-to-personal`
- `POST /assets/:id/save-to-personal`
- `GET /characters/:id/versions`、`GET /assets/:id/versions`
- `POST /characters/:id/versions/:versionId/set-current`、资产对应接口

##### Persistence / Async Tasks

- 图片生成结果写入 `asset_versions`，失败原因写入需求记录；已有媒体直接视为可用。
- 项目实体继续存储当前生效媒体地址，兼容 Workspace 和现有生成接口。
- 旧项目回填会把现有角色图和场景封面登记为 `legacy-import` 版本，原角色、场景和镜头记录保持不变。
- 个人空间与项目资产之间仅保存来源信息，不自动同步。

##### Failure and Retry

- 单项生成失败只标记该需求失败，可重新生成，不影响其他需求。
- 已有旧图片的单项再生成失败时保留旧图片预览，但需求状态和错误信息保持失败；前端直接显示接口返回的失败原因。
- 批量生成只处理待生成和失败项，不重复生成已有可用版本。
- 批量生成返回逐项结果，不因单项失败回滚已成功图片。
- 导入和保存校验当前用户所有权，失败不产生半成品记录。
- 剧本解析失败时软删除本次新建的项目壳，允许用户修正后用原名称重试。

##### Acceptance Criteria

- 项目列表和项目资源只对所有者可见。
- 导入剧本后可按集并分类查看人物、场景、道具需求。
- 图片生成只调用 Seedream，生成结果可切换并确认版本。
- 已确认资产可保存到个人空间，并可导入其他项目。
- 现有 Workspace、角色和资产接口保持兼容。
- 历史项目即使没有 `asset_requirements`，也能在确认页看到已有角色和场景媒体，并可进入原项目资产编辑页。

##### Validation

- Backend: `cd backend-node && npm run build && npm run test`
- Frontend: `cd storyboard-app && npm run build`
- Spec guard: `npm run check:spec:working`

<a id="asset-detail-media-actions"></a>

### asset-detail-media-actions

#### 资产详情素材操作区

场景、道具详情的原始素材和 AI 封面各自包含标题、图片及紧邻操作。无图不渲染图片占位框：原始素材显示上传；封面显示生成及个人空间选择。有图使用替换/重新生成文案，按钮距图片 8px。无图生成是主要操作，其余为次要操作。按侧栏实际可用宽度自适应为一列或两列。

继续复用现有上传、生成预览确认、草稿保护和个人选图流程，个人选图只改封面。生成时保留旧图并禁止重复生成；上传中禁止重复上传；错误在对应素材区持久显示。图片请求失败继续视为已有素材，复用签名续期和手动加载重试，不调用付费生成。无 API 或数据库变更。

验收覆盖无图、有图、加载失败、上传中、生成中及失败状态；确认回调归属、无重复入口、无窄屏溢出。前端类型、lint、测试、构建通过。本地示例验收不触发付费 AI；提交部署另行授权。

本地验证：前端类型检查、lint、129 项测试及构建通过，新增 5 项素材区测试。手工浏览器宽窄侧栏、真实上传和草稿保护尚未复验；未触发付费生成，未提交或部署。

<a id="asset-library-direct-upload"></a>

### asset-library-direct-upload

#### 资产库上传链路

##### User goal

在资产库中手动上传角色头像或场景资产图片时，上传流程应稳定工作，不依赖 OSS bucket 的浏览器跨域配置。

##### Current problem

- 浏览器直接 `PUT` OSS 时，会触发预检请求
- 如果 OSS bucket 未放开当前站点的 `PUT` 跨域，浏览器会报 `TypeError: Failed to fetch`
- 即使签名 URL 正常，只要 bucket CORS 没配好，公网环境仍然会失败

##### Design

- 前端改为以 `multipart/form-data` 调用 `/api/oss/upload`
- Node 后端接收文件流并上传到 OSS
- 上传成功后，后端返回 `public_url` 与 `object_key`
- 前端上传后必须检查响应状态和业务返回值

##### Acceptance criteria

- 新建角色资产上传头像可成功
- 新建场景资产上传图片可成功
- 浏览器不再依赖 OSS `PUT` 跨域配置

<a id="asset-library-production-workflow"></a>

### asset-library-production-workflow

#### Asset Library Production Workflow

> 页面入口、返回行为及版本采用交互以 [统一项目资产工作流](spec.md#unified-project-assets) 为准；本文其他资产维护及引用保护规则继续有效。

##### Summary

把项目资产库从“可编辑表单集合”收敛为可靠的项目级角色、场景和道具管理入口。所有可见操作必须有明确结果；生成任务、失败原因和资产版本可刷新恢复；删除、导入和个人空间复用不得破坏已有引用或制造重复数据。

##### User Goal

创作者可以在一个明确的项目上下文中维护角色、场景与道具资产，预览真实生成参数，安全生成或替换媒体，并知道资产是否已满足后续短剧生成要求。

##### Scope

本次包含：

- 角色参考图、主设定图、主语音和场景/道具资产编辑。
- 主设定图、主语音和资产封面的持久生成状态与错误。
- 主设定图每次成功生成都新增版本，不覆盖或删除旧图；历史图可恢复为当前版本。
- 图片版本切换、保存到个人空间、引用保护删除。
- 资产确认页的生成前置条件和批量生成过滤。
- 原始素材与 AI 封面的分开展示和替换。

本次不包含：

- 修改冻结的 Go 后端。
- 改造视频生成链路。
- 个人资产库的完整分类和分享系统。

##### Workflow

1. 从项目页携带 `project` 参数进入资产库；参数缺失时返回项目页。
2. 编辑资产后先保存，再请求 AI 预览，保证预览和真实生成使用同一份数据库数据。
3. 用户确认后启动生成；状态和错误写入数据库，刷新后仍可见并可重试。
4. 三点菜单提供版本、保存到个人空间和删除等真实动作。
5. 删除前检查镜头和片段引用；有引用时阻止删除并说明原因。
6. 资产确认页只生成满足前置条件的条目；角色缺少参考图时引导回资产库补充。

##### Data Shape

- Character:
  - `design_sheet_status`, `design_sheet_error`
  - `voice_reference_status`, `voice_reference_error`
- Asset:
  - `cover_status`, `cover_error`
- AssetRequirement API:
  - `can_generate`, `blocking_reason`

##### UI States

- 项目资产编辑固定展示角色资产、场景资产、道具资产三个 Tab，并分别显示数量。
- `prop` / `道具` 类型只进入道具 Tab；其他非角色历史资产保留在场景 Tab，避免旧数据不可达。
- 从任一 Tab 点击新建时默认选择对应资产类型，新建角色、场景、道具均有独立入口。
- 默认态、加载态、空态和项目参数缺失态。
- 草稿未保存、保存中、保存成功和保存失败。
- 生成中、生成成功、生成失败和重试态。
- 无版本、版本列表、当前版本和切换失败态。
- 被引用无法删除、缺参考图无法生成和不支持自动生成的资产类型。

##### API Changes

- 现有角色和资产接口响应增加生成状态与错误字段。
- 现有资产需求响应增加 `can_generate` 与 `blocking_reason`。
- 不新增破坏性 API；版本与保存到个人空间继续使用现有接口。

##### Persistence / Async Tasks

- 生成开始前持久化 `generating`，完成后持久化 `succeeded`，异常时持久化 `failed` 和错误文本。
- 图片版本的取消当前版本和插入/切换在事务中完成。
- 保存到个人空间按来源实体更新或插入，不重复创建同一快照。
- 列表 GET 不生成缩略图、不写数据库。

##### Failure and Retry

- 失败原因在详情面板和资产需求卡片持续展示，不只使用 Toast。
- 重试使用最新已保存字段重新生成。
- 批量生成跳过缺少角色参考图等不可生成条目，不把产品前置条件记成供应商失败。

##### Acceptance Criteria

- 项目资产页左上角只提供“返回工作台”，固定返回当前项目的 `/workspace?project=<id>`，正常项目上下文中不得提供直达项目列表的入口。
- 资产库可独立浏览角色、场景和道具资产，道具不再混入场景资产数量和列表。
- 新建道具后写入 `type: "prop"` 并自动进入道具 Tab；把资产类型改为道具或场景并保存后自动切换到对应 Tab。
- 道具详情、名称、描述和删除确认使用“道具”文案，不显示为场景。
- 角色详情直接展示主设定图版本历史；新生成版本立即成为当前版本，旧版本仍可预览并恢复。
- 历史角色已有主设定图时，初始化为 `legacy-import` 当前版本；新版本写入与角色当前图切换必须处于同一事务。
- 点击主设定图历史缩略图只打开预览，不得直接切换当前版本；非当前版本在鼠标移入或键盘聚焦时，仅在图片右上角显示小型“设为当前”按钮，不得用操作遮罩覆盖整张图片。
- 角色卡片只在名称区域展示一次主语音状态，不在图片角标重复展示。
- 角色、场景、道具和版本缩略图使用完整图展示；以低透明度模糊背景填充留白，前景使用 `object-fit: contain`，不得裁掉主体。
- 资产库不展示退出登录/账户模块，详情三点菜单无空按钮。
- 角色和资产删除不会使现有片段引用静默失效。
- AI 预览前自动保存当前草稿，刷新页面后仍能看到生成状态和失败原因。
- 原始素材与 AI 封面均可独立查看，资产类型只能选择受支持的标准值。
- 个人空间重复保存不会产生重复记录，重复导入同一需求不会产生孤立实体。
- 资产确认页不会尝试为缺少角色参考图的角色生成主设定图。

##### Validation

- Frontend: `cd storyboard-app && npm run build`
- Backend: `cd backend-node && npm run build && npm run test`
- Spec: `npm run check:spec:working`

<a id="asset-requirement-sync-and-workspace-theme"></a>

### asset-requirement-sync-and-workspace-theme

#### 资产需求同步与工作台主题统一

##### Summary

资产需求按集与项目级角色、场景、道具实体持续对账，并将 Workspace 统一到资产库的黑灰底、紫色强调视觉体系。

##### User Goal

用户按集查看资产需求时，看到的清单必须反映当前分镜和项目资产，不因历史回填、改名或删除产生漏项和悬空项；资产库与工作台应属于同一套产品视觉。

##### Scope

本次包含：

- 增加可重复执行的 `syncAssetRequirements(projectId, chapterId)`。
- 读取资产需求前增量同步角色、场景和道具需求。
- 修复缺失、重复、悬空绑定和媒体状态漂移。
- 统一 AssetLibrary 与 Workspace 的页面级颜色变量和 Workspace 关键区域配色。

本次不包含：

- 集级角色换装或场景版本覆盖。
- 修改现有项目资产、个人资产和版本 API 契约。
- 修改 Workspace 布局或生成业务。

##### Current Problem

历史回填只在项目完全没有需求时执行，部分漏记无法修复；项目资产改名或删除后需求可能继续显示旧快照或悬空。Workspace 使用亮灰蓝背景和青绿色强调，而资产库使用黑灰背景和紫色强调，视觉不统一。

##### Workflow

1. 用户进入资产确认页并选择某一集或全部资产。
2. 后端锁定项目并从当前分镜角色关联、片段场景和道具关联计算期望需求。
3. 后端更新已有需求、插入缺失需求、合并重复需求并软删除不再存在的角色/场景需求。
4. 前端展示同步后的按集清单；多集仍可共享同一个项目资产。
5. 用户进入 Workspace 时看到与资产库一致的黑灰底和紫色交互强调。

##### Data Shape

涉及实体、字段、状态：

- `asset_requirements`：`project_id`、`chapter_id`、`kind`、`name`、`description`、`linked_entity_type/id`、`source_count`、`status`。
- `characters` / `assets`：仍为项目级实体，可被多个按集需求引用。
- `asset_versions`：继续保存项目资产版本，不新增集级版本字段。

##### UI States

- Workspace 默认态、选中态、加载态、失败态和弹窗统一使用黑灰表面与紫色强调。
- 图片、视频和生成状态行为不变。

##### API Changes

- 无新增或修改 API。
- `GET /projects/:id/asset-requirements` 在返回前执行幂等同步。

##### Persistence / Async Tasks

- 同步以项目行锁串行执行，同一输入重复执行不会新增重复需求。
- 有媒体的需求状态为 `generated`，已经确认且媒体仍存在时保留 `confirmed`。
- 没有媒体时保留 `generating` / `failed`，其他状态回到 `pending`。
- 解析产生但尚未绑定到分镜的道具需求保留；已删除实体会按同名项目资产重绑或创建空项目资产。

##### Failure and Retry

- 同步过程使用事务，失败时回滚，不返回半同步结果。
- 资产生成失败状态和错误信息保留，用户可继续单项重试。
- 项目不存在或指定集不属于项目时返回明确错误。

##### Acceptance Criteria

- 部分已有需求的项目仍能补齐遗漏的角色和场景需求。
- 对同一项目和集连续同步两次，需求数量和绑定保持稳定。
- 已删除角色/场景不会留下可用状态的悬空需求。
- 多集可以分别显示需求，但共享同一个项目资产实体。
- Workspace 与 AssetLibrary 使用同一套页面颜色变量，主强调色一致。

##### Validation

- Frontend: `cd storyboard-app && npm run build`
- Backend: `cd backend-node && npm run build && npm run test`
- Spec guard: `npm run check:spec:working`
- Manual:
  - 打开已有部分需求的项目，确认缺失项自动补齐且刷新不重复。
  - 对比资产库与 Workspace 的背景、面板和主操作颜色。

<a id="personal-asset-image-application"></a>

### personal-asset-image-application

#### 个人资产新增与选图

顶部导入新增项目快照，不绑定集。详情“从个人空间选择图片”位于主设定图/封面区域，面向实体而非需求；选择后预览，确认才持久化。角色仅改主设定图，场景/道具仅改封面和缩略图；名称、描述、参考图、原文件及语音保持不变。

新增 POST /personal-assets/:id/apply-image，body 为 project_id/entity_type/entity_id；旧 import-to-project 的 requirement_id 转为安全选图兼容。所有写入同一事务；校验所有权、软删除、分类、图片地址，锁定实体，拒绝图片生成中更换。保存旧图版本、个人来源的新版本及实体/需求当前状态。重复采用当前图返回无变化。新版本来源 personal-import，不假标 AI。

asset_versions 增加可空 source_personal_asset_id，通过独立 ensure 步骤和 schema_migrations 管理。历史版本切换复用锁和实体/需求更新。新增快照与个人素材不持续同步、不复制删除 OSS 文件。

弹窗 create/apply-image 两种模式；先走草稿保护，失败不离开。提交成功刷新失败只允许重刷，不再次提交。忙时阻止重复提交、选择和关闭。保存到个人空间文案不使用“同步”。不扩展参考图能力；保持布局和生成配置。

验收覆盖权限、分类、事务回滚、生成中拒绝、版本补录/恢复、无变化、旧接口兼容及新增不绑定；前端覆盖预览确认/取消、请求失败/刷新失败、草稿保护。执行前后端类型/lint/测试与前端构建；真实数据库和浏览器验收单独记录。只做本地修改，不提交部署。

##### 本地验证（2026-10-22）

前端类型检查、lint、119 项测试及生产构建通过；后端类型检查、lint 和 207 项测试通过。事务与 schema 幂等使用模拟连接验证，不代表真实数据库迁移已经执行。MySQL 隧道 127.0.0.1:13306 未连接，真实数据库和桌面/窄屏浏览器验收未完成。未触发付费 AI、提交、推送或生产部署。

<a id="unified-project-assets"></a>

### unified-project-assets

#### 统一项目资产工作流

##### 用户目标

创作者在同一个项目资产页面按集补齐图片，或维护全部角色、场景、道具；点击资产在同一个右侧详情面板编辑，不离开当前制作上下文。

##### 页面与入口

- `/projects/<id>/assets?view=prepare&chapter=<id|all>&kind=<character|scene|prop>` 是准备视图；静态文件继续使用 `/assets/<file>`，两者不重名。
- `view=all` 是全部资产视图；无 view 的旧资产地址默认 all。
- `entity=character:<id>` / `entity=asset:<id>` 打开详情，旧 character 参数兼容。
- 旧 `/asset-confirmation` replace 重定向到准备视图；导入完成默认第一集。
- 旧 `/assets`、`/assets/` 由 Nginx 精确返回 SPA 入口，前端 replace 到新地址；保留 view/chapter/kind/entity/q，旧 character 转换为 entity。无效项目 ID 回项目列表；路径中的项目 ID 是新地址唯一来源。
- 本地旧资产位置读取时归一化为新地址，保持账号/项目隔离；工作台路由此次不迁移。
- 发布验收必须覆盖新旧入口直接打开及刷新、参数保留、JS/CSS 文件正常加载；不把 `/assets/` 前缀整体配置为 SPA。
- 工作台入口统一叫项目资产，并携带当前集。项目列表按账号和项目恢复上次已加载成功的位置；无记录进入工作台。
- 位置只在本浏览器保存，限制为 assets/workspace 的安全参数，不保存草稿、签名 URL；失效集/片段回退有效首项。

##### 编辑与状态

- 顶部固定两行：第一行返回工作台和截断项目标题；第二行左侧固定宽度视图页签、右侧独立操作。准备页批量补图入口只在顶部出现，全部资产显示导入/新建。
- 800px 及以下操作区统一独立占一行，两视图保持相同导航高度；切换、数量变化或打开侧栏不移动页签。下方分类、统计、刷新和编辑布局不变。
- 本地布局验收：1440/1024/768/390px 下两视图页签均为 x=16/128、y=69、宽104px；桌面导航高57px、窄屏97px，无页面横向溢出。长标题、侧栏打开、候选数量变化、批量确认及草稿取消/放弃通过；94项前端测试、typecheck、lint、build通过，未触发真实AI生成。

- 两种视图复用资产详情、参数预览、版本、上传、新建及引用保护删除能力。未保存草稿提供保存并继续、放弃、取消；保存失败不离开。
- 版本图片点击只预览；采用版本明确提示项目共享、仅影响后续生成，不替换已有输出。
- 准备页展示有图片、缺图片、生成中及失败计数，不声明制作全部完成。语音独立，不阻塞图片准备；可随时进入工作台。
- 批量补齐范围为选中集（或全部集）的所有分类，确认前显示分类数量和跳过原因。按实体去重，跳过已有图片、缺生成条件及正在生成的对象。
- 有旧图片的再生成失败保留旧媒体，错误持久展示。生成、导入、上传及版本切换后刷新两个视图，不覆盖编辑草稿。
- 生成中可见页每 3 秒对账，后台暂停、恢复立即刷新；轮询错误可重试，不能只展示 Toast。
- 新建项目资产不自动绑定当前集，仍由现有分镜引用与需求同步确定集级需求。

##### 接口和数据

- characters/assets 为项目级实体；asset_requirements 为集级引用；asset_versions 保留历史版本，无迁移。
- 需求响应补充 generation_status/generation_error，读取关联实体的图片任务状态，旧 status 保留兼容。
- 生成需求接口增加可选 missing_only 布尔值，新页面传 true；未传保留旧行为。单项重试仍可再生成已有图片。
- 图片生成成功后关联需求状态对账；共享实体批量只调用一次现有生成服务，不新增任务队列。

##### 验收

两种视图原地编辑、未保存保护、按集及全部集切换、批量去重及过滤、任务刷新恢复、版本预览不切换、项目/账号隔离的续作位置、旧深链接兼容、OSS 媒体及工作台引用不退化。前后端类型检查、lint、测试，前端构建通过。Go 后端不修改。

##### 个人素材交互补充

新增项目快照与替换现有资产图片是不同操作；入口、事务、版本恢复和错误重试约束见 [个人资产新增与选图](spec.md#personal-asset-image-application)。详情选图不覆盖业务身份，也不建立持续同步关系。
