# scene-generation

## Purpose

可预览的生成输入。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 可预览的生成输入

系统 SHALL 按片段和镜头职责构建生成输入，预览与提交复用实际参数及参考素材规则。

#### Scenario: 可预览的生成输入的边界行为

- **WHEN** 用户预览并确认生成
- **THEN** 实际请求遵守同一模型、提示词与参考输入限制，失败状态可查询。

### Requirement: 首帧与参考素材互斥

生成输入 SHALL 区分首帧模式与参考素材模式，并在预览中展示排除的输入。

#### Scenario: 首帧与参考素材互斥行为

- **WHEN** 选择指定首帧模式
- **THEN** 使用首帧，不静默混入参考图或角色语音。

### Requirement: 手动上传首帧

手动上传首帧 SHALL 复用封面版本与当前版本规则。

#### Scenario: 手动上传首帧行为

- **WHEN** 上传成功
- **THEN** 保存图片与缩略图并记录媒体版本；上传失败不得丢失旧封面。

### Requirement: 无声输出参数一致

Seedance 无声模式 SHALL 使用 generate_audio: false，提示词不得包含音频要求。

#### Scenario: 无声输出参数一致行为

- **WHEN** 用户确认无声视频生成
- **THEN** 实际提交与预览使用同一音频选项。

## Implementation evidence

- `backend-node/app/service/scene_video.ts`
- `backend-node/app/service/storyboard_cover.ts`
- `backend-node/app/service/character.ts`

## 迁移详情

<a id="character-design-sheet-seedream"></a>

### character-design-sheet-seedream

#### 角色主设定图改为 Seedream 图生图

##### 用户目标

为每个角色生成更稳定、更细节化的主设定图，减少纯文生图导致的人脸、发饰、首饰、服装细节漂移。

##### 工作流

1. 在角色资产里上传或填写一张 `角色参考图`。
2. 点击 `生成主设定图`。
3. 后端使用 `Seedream` 图生图：
   - 角色参考图作为人物参考输入。
   - 角色参考图是唯一图片输入。
   - 设定板布局由后端默认 Prompt 描述，不再上传或配置版式参考图；确认前允许编辑最终 Prompt。
4. 生成结果保存到 `design_sheet_url`。

##### 数据结构

角色图片字段只保留：

- `avatar_url`
  - 仅用于主设定图生成时的人物参考图
- `design_sheet_url`
  - 角色正式展示图和后续参考图

不再使用：

- `avatar_preview_url`
- `design_sheet_preview_url`

##### UI 规则

- 资产库角色详情分成两块：
  - `角色参考图`
  - `角色主设定图`
- `角色参考图` 只说明“用于生成主设定图”，不作为正式展示主图。
- `角色主设定图` 才是角色对外展示结果。
- 没有 `角色参考图` 时，`生成主设定图` 应阻断并提示。

##### Prompt 规则

主设定图 prompt 必须明确强调：

- 面部细节
- 发型与发饰
- 耳饰 / 项链 / 腰饰
- 服装结构与花纹
- 面料材质（仅呈现参考图中实际存在的特殊材质）
- 配色方案
- 正面 / 侧面 / 背面三视图
- 左侧头像和配色板；材质、配饰、武器或随身物品细节区仅在参考图中明确存在对应内容时展示
- 右侧人体比例辅助线、身高标尺和缩小全身比例图
- 横向白底专业设定板排版
- 不生成大段文字，避免乱码
- 不得从版式要求引入参考图中不存在的角色特征
- 简单角色或没有明显配饰时省略配饰信息区并重新平衡留白，不得为了填充版面虚构配饰、花纹、武器或道具

版式规则作为后端默认 Prompt 维护。预览接口必须显示默认版式，且参考图输入中只能出现当前角色参考图。预览弹窗允许创作者编辑最终 Prompt；确认生成时前端通过 `prompt_override` 提交，后端校验非空且不超过 10,000 字符后直接用于 Seedream，并将实际 Prompt 写入生成版本。旧客户端未传 `prompt_override` 时继续使用默认模板。

##### 失败与重试

- 无 `avatar_url`：直接失败，提示先上传角色参考图。
- Seedream 未配置：直接失败，提示缺少 `SEEDREAM_IMAGE_API_KEY`。
- OSS 下载或保存失败：保留错误信息，不吞掉异常。

##### 验收标准

1. 角色无参考图时，无法生成主设定图。
2. 角色有参考图时，主设定图生成固定走 `Seedream` 图生图。
3. 前后端不再依赖任何 `*_preview_url` 角色图片字段。
4. `avatar_url` 不再参与角色正式展示图逻辑。
5. `design_sheet_url` 继续作为角色正式展示图和后续参考图。
6. 生成请求只传入 `avatar_url`，不读取或传入版式参考图。
7. 最终 Prompt 包含固定的横向角色设定板布局和角色一致性约束。
8. 最终 Prompt 可在确认弹窗中编辑，实际生成请求和版本记录使用修改后的文本。
9. 配饰信息区为可选区域，无明确配饰时不会强制生成或虚构内容。

<a id="scene-owned-generation"></a>

### scene-owned-generation

#### 片段级生成与镜号 Prompt

##### Summary

片段（数据库 `Scene`）是一次封面和视频生成的唯一业务实体。镜号只存在于片段 Prompt 中，不再作为可独立生成的 Storyboard 层级展示或写入。

##### User Goal

创作者选择一个片段后，直接编辑包含多个镜号的 Prompt、绑定参考资产并生成一个片段视频，避免“分镜生成视频、视频 Prompt 内又有多个镜头”的重复层级。

##### Scope

本次包含：

- 片段级 Prompt、角色引用、资产引用、封面、视频和媒体历史。
- 每个可见的历史 Storyboard 幂等提升为一个独立片段，并携带自己的 Prompt、引用和媒体历史。
- 剧本解析直接生成片段和片段内镜号 Prompt。
- Workspace 隐藏并停止创建 Storyboard。

本次不包含：

- 立即物理删除历史 Storyboard 表和旧兼容接口。
- 将 Prompt 内镜号恢复为可独立生成的视频实体。

##### Workflow

1. 用户选择集和片段。
2. 在片段 Prompt 中编写或调整多个 `镜号：N`。
3. 使用 `@` 为片段绑定角色、场景或道具参考。
4. 参考区展示后端本次真实会传入模型的完整图片集合；每张图可预览并标明名称、类型和来源。
5. 保存片段 Prompt，设置时长、分辨率和音频。
6. 点击“生成首帧”或“重新生成首帧”，确认 Prompt、参考图映射和模型后开始生成。
7. 预览并生成一次片段封面或片段视频。
8. 在片段级历史中切换或删除版本。

##### Data Shape

- `scenes.prompt`: 完整片段 Prompt，最多 10,000 字符。
- `scenes.generation_duration`: 当前片段生成时长。
- `scene_characters`: 片段角色引用。
- `scene_asset_usages`: 片段资产引用。
- `scene_media_generations`: 片段封面和视频历史。
- `storyboards`: 迁移后只作为 legacy 审计数据，不承接新写入。

##### UI States

- 默认态：片段列表、当前片段视频、参考区和 Prompt 编辑器。
- 空态：当前集没有片段，提供新建片段入口。
- 加载态：片段详情或历史加载中。
- 生成态：当前片段持续显示生成状态。
- 失败态：片段保存或生成失败时显示持久错误。
- 历史态：片段封面和视频历史可切换当前版本。
- 参考态：当前首帧作为生成结果单独展示；真实生成参考显示完整数量、名称、类型、来源及缺失项。
- 错误态：参考加载、生成预览和正式生成失败时，在当前片段内保留错误信息，可重试或关闭。

##### API Changes

- `GET /api/scenes/:id/media-generations`
- `POST /api/scenes/:id/media-generations/:generationId/set-current`
- `DELETE /api/scenes/:id/media-generations/:generationId`
- `GET /api/scenes/:id/video-generation-preview`
- `GET /api/scenes/:id/generation-references`
- `POST /api/scenes/:id/generate-video`
- `POST /api/scenes/:id/upload-cover`
- `POST/DELETE /api/scenes/:id/characters`
- `POST/DELETE /api/scenes/:id/assets`

##### Persistence / Async Tasks

- 启动迁移只拆分和提升数据，不删除 Storyboard。
- 已删除片段下遗留的孤儿 Storyboard 不恢复为可见片段。
- 原场景下有多个 Storyboard 时，第一个复用原 Scene，其余每个 Storyboard 新建一个 Scene。
- 新片段顺序按原场景顺序、原 Storyboard 顺序展开。
- 每个新片段只获得对应 Storyboard 的 Prompt、角色、资产、封面、视频和媒体历史。
- 原场景级 ffmpeg 合成视频不作为任何拆分片段的历史版本。
- 新生成任务和结果只写入片段字段及片段媒体历史。

##### Failure and Retry

- Prompt 超过 10,000 字符时拒绝保存和生成。
- 片段缺少 Prompt 时拒绝生成。
- Prompt 中有 `@名称` 但未绑定、或已绑定图片未在 Prompt 中引用时，预览返回明确映射状态。
- 生成参考区、确认弹窗和正式模型请求必须使用同一组图片 URL 与顺序。
- 首帧预览或生成失败时不得只写浏览器控制台，必须在当前片段保留可见错误。
- 旧 Storyboard 没有成功视频时，对应片段保持无视频或失败状态，可单独重新生成。
- 旧数据迁移使用时间戳和唯一 legacy generation id 保证幂等。

##### Acceptance Criteria

- Workspace 不展示分镜层级和分镜数量。
- 新建片段后不新增 Storyboard 记录。
- 每个片段只产生一个当前视频，镜号仅存在于 Prompt。
- 每个旧 Storyboard 都对应一个独立片段，已有 Prompt、引用、封面和媒体历史不会与其他 Storyboard 混合。
- 项目总片继续按片段顺序合成。
- “生成首帧”只生成当前片段的一张视频首帧；已有首帧时按钮显示“重新生成首帧”。
- 当前首帧不冒充本次首帧生成的参考图；如果视频生成使用当前首帧，应在视频设置区单独说明。
- 参考图缩略图与后端实际请求字段一致：角色使用主设定图，资产使用封面或原图。
- 所有真实参考图均可点击查看原图，超过可见卡片数量时显示剩余数量并可展开。
- Prompt 编辑区能看到已绑定参考及其是否被 `@名称` 引用；最终 Prompt 预览包含按传入顺序生成的参考图语义映射。
- 只有一个可用画面模型时显示静态模型信息，不展示无效下拉选择器。

##### Validation

- Repo: `npm run check:spec:working`
- Backend: `cd backend-node && npm run build && npm run test`
- Frontend: `cd storyboard-app && npm run build`

<a id="seedance-video-character-references"></a>

### seedance-video-character-references

#### Seedance 2.0 角色参考图与主语音参考

##### User goal

生成镜头视频前，用户需要确认当前镜头的角色、背景参考图，以及每个角色的主语音参考。Seedance 2.0 生成时必须传入当前镜头所有角色的主语音参考，保证同一角色跨镜头音色一致。

##### Scope

- `backend-node` 视频 preview 和生成请求。
- `storyboard-app` 视频确认弹窗展示角色/背景参考图、角色主语音和阻断原因。
- `storyboard-app` 提供分辨率、时长和有声开关，并把预览参数原样用于真实生成。
- 资产库角色详情支持生成或上传/替换角色主语音参考。
- 不修改冻结的 Go `backend/`。

##### Design

###### 1. 参考图来源与展示

- 背景资产图：当前镜头已绑定背景资产，来源 `asset.cover_url || asset.file_url`。
- 角色图：当前镜头绑定角色的 `character.design_sheet_url`，沿用当前最多前 2 个角色的展示逻辑。
- Seedance 视觉输入分为互斥的两种模式：
  - 首帧模式只发送 `first_frame`，不发送角色、场景或音频参考素材。
  - 参考素材模式不发送 `first_frame`，发送当前片段绑定的角色、场景和音频参考素材。
- 视频预览只把本次实际发送的素材放入 `reference_images` 和 `audio_reference_assets`。
- 首帧模式下被排除的绑定图片放入 `omitted_reference_images`，用于向用户解释未发送原因。

###### 2. 角色主语音参考

视频 preview 返回：

- `audio_reference_assets`：当前镜头所有绑定角色的 `voice_reference_url`。
- `missing_audio_references`：缺少主语音参考的角色名。
- `audio_reference_total_duration`：参考音频总时长。
- `audio_reference_limits`：Seedance 2.0 限制。
- `blocking_reasons`：缺主语音、超过上限或总时长超限等阻断原因。

Seedance 2.0 音频限制：

- 格式：`wav`、`mp3`。
- 单段时长：`[2, 15]` 秒。
- 最多 3 段参考音频。
- 所有参考音频总时长不超过 15 秒。
- 不能单独只传音频，必须至少包含参考图片；本项目在参考素材模式下执行该校验。

###### 3. Seedance generation behavior

当模型为 `seedance-2.0` 时：

- 实际方舟模型 ID：`doubao-seedance-2-0-260128`。
- 请求 `content` 始终包含文本，并根据模式二选一：首帧，或角色/场景/音频参考素材。
- 首帧与 `reference_image`、`reference_audio` 不得混用；请求构造器必须在发送前拒绝非法组合。
- 分辨率支持 `480p`、`720p`、`1080p`，时长支持 4-15 秒。
- 默认规格为 `720p / 5秒 / 有声`；旧调用省略分辨率时仍按 `480p` 处理。
- 参考素材模式最多支持 9 张参考图，超过上限时阻止生成，不静默丢弃。
- 每段音频按以下结构传入：

```json
{
  "type": "audio_url",
  "audio_url": { "url": "<角色主语音URL>" },
  "role": "reference_audio"
}
```

有声开启时，如果当前镜头任一角色缺少主语音，或音频数量/时长超过 Seedance 2.0 限制，后端阻止生成，不自动截断、不丢弃第 4 个角色音频。无声模式不收集参考音频，也不执行主语音阻断。

###### 4. 异步任务追踪

- 创建 Seedance 任务后，立即把返回的任务 ID 写入媒体生成记录 `meta_json.provider_task_id`。
- 不设置任务级总轮询时限；只要方舟状态仍为 `queued` 或 `running`，本地记录就保持 `generating`。
- 每次创建和查询请求仍保留独立网络超时，避免单个失联连接永久占用 worker。
- 查询发生网络超时或服务端 `5xx` 时继续轮询；明确的鉴权或参数类 `4xx` 仍作为失败处理。
- 只有方舟明确返回 `succeeded`、`failed` 或 `cancelled` 时，才把本地生成记录更新为对应终态。
- 已获得 `provider_task_id` 的记录可以通过方舟查询接口继续核对和恢复，不应因本地等待时间较长而创建重复任务。

##### Acceptance criteria

- 视频确认弹窗可看到当前镜头的角色参考图、背景资产图和所有角色主语音。
- 开启首帧时，确认弹窗明确提示绑定的参考素材不会发送；关闭首帧时才发送这些素材。
- 缺少任一角色主语音时，Seedance 2.0 视频生成按钮不可用，后端也会阻止生成。
- 参考音频超过 3 段或总时长超过 15 秒时阻止生成。
- Seedance 2.0 请求体正确包含 `reference_audio` 音频项。
- Seedance 2.0 请求体正确包含预览中展示的 `reference_image` 图像项。
- Seedance 2.0 请求体不会同时包含 `first_frame` 和任何 `reference_*` 媒体项。
- 无声模式请求使用 `generate_audio: false`，且生成 prompt 不包含音频要求。
- Seedance 任务超过 5 分钟仍处于排队或生成状态时，本地继续轮询，不标记为超时失败。
- 媒体生成记录在远端任务创建后包含 `provider_task_id`。

<a id="storyboard-manual-first-frame-upload"></a>

### storyboard-manual-first-frame-upload

#### 镜头手动上传首帧

##### User goal

用户在生成视频前，可以直接为当前镜头上传一张首帧图，而不是必须先调用图像模型生成首帧。

上传后的首帧需要立即参与：

- 右侧镜头详情预览
- 首帧历史
- 视频生成时的 `first_frame` 输入

##### Workflow

1. 用户在工作台右侧 `镜头详情 -> 首帧图` 区块点击 `上传首帧`
2. 前端通过现有 `/api/oss/upload` 上传图片到 OSS
3. 前端调用新的镜头接口，把上传后的 OSS 路径设为当前首帧
4. 后端：
   - 更新当前镜头的 `thumbnail_url / thumbnail_preview_url`
   - 新建一条 `storyboard_media_generations` 记录，类型为 `cover`
   - 将该记录设为当前首帧版本
5. 前端刷新当前镜头和首帧历史，用户可以直接继续生成视频

##### API

新增：

- `POST /api/storyboards/:id/upload-cover`

请求体：

```json
{
  "thumbnail_url": "/generated/uploads/xxx.png"
}
```

响应体沿用媒体变更结构：

```json
{
  "storyboard": {},
  "media_generations": []
}
```

##### UI

工作台右侧 `首帧图` 区块新增：

- `上传首帧`
- 隐藏文件选择器，仅接受 `image/*`

第一版不新增：

- 首帧裁剪
- 拖拽排序
- 从本地视频抽帧

##### Notes

- 手动上传首帧不经过大模型，不消耗图像模型额度
- 第一版直接复用原图作为 `thumbnail_preview_url`
- 如果后续需要更小的缩略图，可再补专门的预览图生成

##### Acceptance criteria

- 用户可为任意镜头上传首帧图
- 上传后无需刷新页面，当前镜头首帧立即可见
- 上传后会出现在首帧历史里，并成为当前版本
- 生成视频时，若开启 `使用当前首帧`，会使用这张手动上传的图片

<a id="storyboard-scene-asset-references"></a>

### storyboard-scene-asset-references

#### 镜头背景资产引用

##### User goal

在工作台的镜头详情中，用户可以为当前镜头手动添加或删除场景背景资产，并让这些背景资产在视频生成时作为真实参考图传给模型。

##### Workflow

1. 用户在镜头详情里查看当前已关联的背景资产。
2. 用户点击 `管理背景资产`。
3. 在弹窗里从当前项目的场景/背景资产库中选择加入，或移除已绑定资产。
4. 视频生成预览弹窗展示本次会实际传入的：
   - 首帧图
   - 背景资产参考图
   - 角色参考图
5. Seedance 视频生成时，把背景资产图和角色图一起作为 `reference_image` 传入。

##### Data shape

- `storyboard_asset_usages`
  - `storyboard_id`
  - `asset_id`
  - `usage_type = scene_background`

- `Storyboard`
  - `assets?: Asset[]`
  - `asset_names?: string[]`

##### UI states

- 详情抽屉：
  - 显示已绑定背景资产 badge
  - 支持直接删除
  - 支持打开管理弹窗

- 管理弹窗：
  - 显示当前镜头已绑定资产
  - 显示当前项目可用背景资产
  - 支持加入镜头和移除

- 视频预览弹窗：
  - 在 `参考图输入` 区块展示背景资产和角色参考图
  - 若缺失背景资产或角色参考图，显示缺失提示

##### Acceptance criteria

- 镜头详情中可以手动添加和删除背景资产
- `GET /api/storyboards/:id` 和镜头列表返回里包含背景资产信息
- Seedance 视频 preview 会展示背景资产参考图
- Seedance 实际视频生成会把背景资产图一起传入

<a id="storyboard-shot-media-fields"></a>

### storyboard-shot-media-fields

#### Storyboard Shot Media Fields

> 本文保留旧版结构化字段兼容说明。新版 Workspace 的编辑与生成行为以 `openspec/specs/prompt-authoring/spec.md#composite-storyboard-prompt` 为准：景别、机位、运镜、情绪和台词统一写入完整 Prompt，不再显示独立镜头控件。

##### User goal

让镜头编辑和生成流程区分清楚：

- 哪些字段是镜头的共用叙事信息
- 哪些字段只影响视频生成
- 首帧图是否作为视频生成输入应由用户显式控制

避免把不适合首帧图的字段误塞进图像 prompt，导致首帧图质量下降或语义跑偏。

##### Current problem

- 当前“镜头详情”把首帧和视频相关字段混在一起展示。
- 生成首帧时仍会展示或暗示使用机位、镜头运动、时长等视频特有信息。
- 生成视频默认强依赖首帧图，没有显式开关。
- 生成弹窗没有根据任务类型区分字段，用户容易误解。

##### Field grouping

###### 共用字段

这些字段用于镜头的叙事描述，同时可被首帧和视频共同使用：

- 角色
- 背景场景
- 画面描述
- 台词
- 情绪
- 风格预设
- 风格补充
- 备注

###### 视频特有字段

这些字段主要影响视频生成，不应该默认参与首帧 prompt：

- 景别
- 机位
- 镜头运动
- 时长
- 是否使用当前首帧

##### Generation behavior

###### 生成首帧

- 使用共用字段构造 prompt
- 不将景别、机位、镜头运动、时长直接写入首帧 prompt
- 首帧本质上是“视频首帧图 / 关键帧图”，但它仍然是图片任务

###### 生成视频

- 使用共用字段 + 视频特有字段构造 prompt
- 新增 `use_first_frame` 开关
- `use_first_frame=true`
  - 如果当前有首帧图，则作为首帧输入
  - 如果当前没有首帧图，则后端先自动生成首帧，再继续视频任务
- `use_first_frame=false`
  - 直接走文生视频
  - 不依赖当前镜头首帧

##### UI changes

###### 镜头详情表单

分成两个区块：

- 共用信息
- 视频信息

###### 生成首帧弹窗

只显示与首帧相关的字段：

- 场景标题
- 地点
- 时间
- 背景场景
- 角色
- 画面描述
- 情绪
- 风格预设
- 风格补充
- 台词
- 备注

不显示：

- 景别
- 机位
- 镜头运动
- 时长

###### 生成视频弹窗

分成：

- 共用字段
- 视频字段
- 首帧输入状态

并显示 `use_first_frame` 当前状态。

##### API changes

###### 视频预览

`GET /api/storyboards/:id/video-generation-preview`

新增 query：

- `use_first_frame=true|false`

###### 视频生成

`POST /api/storyboards/:id/generate-video`

新增 body：

- `use_first_frame: boolean`

##### Acceptance criteria

- 生成首帧时不会再把视频特有字段作为主要输入展示给用户
- 生成视频时用户可以显式关闭“使用当前首帧”
- 关闭首帧后，后端不再强制依赖当前首帧图
- 首帧弹窗和视频弹窗展示字段分组清楚
- 视频历史版本的 `meta_json` 无论由 MySQL 返回为对象或 JSON 字符串，切换当前版本都不得解析报错
