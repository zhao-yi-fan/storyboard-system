# prompt-authoring

## Purpose

用户控制的提示词编辑。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 用户控制的提示词编辑

系统 SHALL 保留完整多镜号提示词与资产引用；AI 优化候选只有用户确认后才替换草稿。

#### Scenario: 用户控制的提示词编辑的边界行为

- **WHEN** 用户取消 AI 优化候选
- **THEN** 原编辑草稿与数据库内容保持不变。

### Requirement: 完整多镜号草稿

系统 SHALL 优先使用用户编辑的完整多镜号提示词，首帧提示词只使用首个镜号。

#### Scenario: 完整多镜号草稿行为

- **WHEN** 生成首帧与片段视频
- **THEN** 首帧不包含后续镜号，视频保留完整片段内容。

### Requirement: 资产引用保持

提示词优化 SHALL 保留角色、场景、台词、时间段及已知事实，不自动新增资产绑定。

#### Scenario: 资产引用保持行为

- **WHEN** 优化返回候选稿
- **THEN** 展示原文与候选对照，只有确认才替换当前草稿。

## Implementation evidence

- `backend-node/app/lib/composite_prompt.ts`
- `backend-node/app/lib/prompt_optimizer.ts`
- `backend-node/app/lib/prompt_library.ts`

## 迁移详情

<a id="ai-prompt-optimization"></a>

### ai-prompt-optimization

#### AI Prompt 优化

##### Summary

在 Workspace 的片段 Prompt 编辑器中增加 AI 优化能力，使用现有 DeepSeek 模型把自由文本整理为更规范、可生成的多镜号 Prompt。AI 结果只作为候选稿，用户明确确认后才替换编辑器内容。

##### User Goal

创作者可以保留原始剧情意图和资产引用，同时让 AI 补齐镜号结构、镜头语言和生成约束，且不会因误触直接覆盖现有 Prompt。

##### Scope

本次包含：

- 当前片段 Prompt 的 DeepSeek 优化。
- 原文与候选稿对照、失败重试、取消和确认替换。
- 保留 `@角色`、`@场景`、台词、时间段和已有镜号事实。

本次不包含：

- 自动保存或自动生成视频。
- 新增模型配置、数据库字段或 Prompt 版本表。
- AI 自动新增资产绑定。

##### Workflow

1. 用户在片段 Prompt 编辑器点击“AI 优化”。
2. 前端把当前未保存草稿提交给片段优化接口。
3. DeepSeek 返回规范化候选稿，原 Prompt 和数据库内容均保持不变。
4. 弹窗并排展示原文与候选稿。
5. 用户取消时不产生任何修改；点击“确认替换”时才把候选稿写入当前编辑器草稿。
6. 替换后的草稿继续通过现有保存或生成前自动保存流程持久化。

##### Data Shape

- Request:
  - `prompt`: 当前片段 Prompt，1-10,000 字符。
- Response:
  - `original_prompt`
  - `optimized_prompt`
  - `model`
- 不新增数据库字段。

##### UI States

- 默认态：编辑器标题旁展示“AI 优化”按钮。
- 加载态：打开确认弹窗并显示 DeepSeek 正在整理。
- 成功态：展示原文与候选稿，可确认替换。
- 失败态：弹窗内持久显示错误和重试按钮。
- 确认态：仅替换编辑器草稿，不自动保存或生成。

##### API Changes

- `POST /api/scenes/:id/optimize-prompt`

##### Persistence / Async Tasks

- 优化接口不写数据库，不创建媒体任务。
- 用户确认后仅更新前端草稿，持久化仍由现有片段保存流程负责。

##### Failure and Retry

- 空 Prompt 或超过 10,000 字符时前后端均阻止请求。
- DeepSeek 未配置、超时或返回空内容时保留原文并允许重试。
- DeepSeek 返回超过 10,000 字符时拒绝候选稿，避免生成无法保存的内容。

##### Acceptance Criteria

- 未点击“确认替换”时，编辑器和数据库 Prompt 均不变化。
- 优化结果保留已有 `@名称` 引用，不擅自添加不存在的角色、场景、剧情或台词。
- 有多个镜号时按原顺序整理；没有镜号时可以根据原文合理拆分镜号。
- 确认替换后 Rich Prompt 编辑器能继续恢复已有资产 mention 芯片。
- 优化失败时原文不丢失，并可在弹窗内重试。

##### Validation

- Repo: `npm run check:spec:working`
- Backend: `cd backend-node && npm run build && npm run test`
- Frontend: `cd storyboard-app && npm run build`

##### New Scene Description Optimization

The new/insert scene dialog has a separate DeepSeek action for `Scene.description`. It produces a
concise candidate organized as `镜号1：...`, adding further shot numbers only for natural story
transitions. This draft endpoint does not require a scene id, does not read or write `Scene.prompt`,
and replaces the description only after explicit confirmation.

<a id="composite-storyboard-prompt"></a>

### composite-storyboard-prompt

#### 完整多镜号 Prompt

##### Summary

> 本文为历史兼容说明。新的业务模型以 `scene-owned-generation.md` 为准：片段代表一次 4-15 秒视频生成，镜号只存在于 `Scene.prompt`。

历史 Storyboard 代表一次 4-15 秒视频生成，但 Prompt 内可以描述多个镜号和镜头切换。迁移后 `Scene.prompt` 是完整 Prompt 的唯一创意内容来源。

##### User Goal

创作者可以在一个编辑器内直接控制环境、人物站位、景别、机位、运镜、情绪和台词，并通过独立滑杆明确控制生成时长。

##### Workflow

1. 打开历史普通镜头时，前端用已有结构化字段组装完整 Prompt 草稿，但不立即保存。
2. 用户在富文本编辑器内修改 Prompt，并用 `@` 绑定角色或场景资产。
3. 保存或生成前将完整文本写入 `Storyboard.content`。
4. 用户在生成规格中拖动时长滑杆；Prompt 内的时间段只描述镜头节奏，不控制生成参数。
5. 视频预览和正式生成使用同一份最终 Prompt 和滑杆参数。
6. 首帧生成只使用公共描述、第一个镜号和画面约束。

##### Data Shape

- `Storyboard.content`: 最多 10,000 字符的完整 Prompt。
- `@` 资产引用行为以 `openspec/specs/prompt-authoring/spec.md#rich-prompt-asset-mentions` 为准。
- `prompt_mode`: 预览返回 `composite` 或 `legacy`。
- `duration`: 前端滑杆显式提交、后端校验后的真实视频时长。
- 原有镜头结构化字段继续保留，用于历史数据和旧客户端兼容，但完整 Prompt 模式不再用它们扩写生成内容。

##### UI States

- 普通历史内容：展示自动组装、尚未持久化的完整草稿。
- 编辑态：显示字数计数和 `@` mention 芯片。
- 参数态：Seedance 提供 4-15 秒整数步进滑杆；Wan 固定 5 秒。
- 失败态：超过 10,000 字符或提交模型不支持的时长时，阻止保存或生成并显示原因。
- 预览态：展示 Prompt 模式、用户选择的时长、素材和最终提交原文。

##### API Changes

- 视频预览响应增加 `prompt_mode`，并返回校验后的 `duration`。
- 完整 Prompt 模式和 legacy 模式都使用请求中的 `duration`，不解析 Prompt 时间段。
- 现有请求参数和结构化字段不删除。

##### Persistence / Async Tasks

- 不新增数据库字段或迁移。
- 媒体生成记录 `meta_json` 保存 `prompt_mode` 和实际生成规格。
- 异步任务直接使用预览阶段冻结的 `final_prompt`，避免任务启动后内容漂移。

##### Failure and Retry

- Seedance 时长必须是滑杆提交的 4-15 整数秒。
- Wan 仅允许 5 秒。
- 调整滑杆或模型后重新获取预览即可重试。

##### Acceptance Criteria

- Workspace 不再显示景别、机位、运镜、情绪、台词、风格和备注的独立镜头控件。
- Seedance 时长滑杆拖到几秒，预览和正式请求就使用几秒；Prompt 时间段不会覆盖该值。
- 多镜号完整原文不会被 Prompt Library 重复扩写，也不会追加“不要切镜”。
- 首帧 Prompt 不包含第二个及后续镜号。
- 保存后刷新保持用户原文，不再次覆盖。
- 普通旧内容仍可通过旧生成逻辑兼容处理。

##### Validation

- Frontend: `cd storyboard-app && npm run build`
- Backend: `cd backend-node && npm run build && npm run test`
- Repo: `npm run check:spec:working`

<a id="prompt-library-system"></a>

### prompt-library-system

#### Prompt Library System

> 完整多镜号 Prompt 以 `openspec/specs/prompt-authoring/spec.md#composite-storyboard-prompt` 为准。Prompt Library 的结构化字段扩写只用于尚未转换的 legacy 内容。

##### User goal

让分镜封面、分镜视频、场景封面、角色封面、角色设定图、场景资产封面的提示词不再是平铺直叙的字段拼接，而是生成具备导演语言、镜头节奏和视觉层次的高质量提示词。

##### Current problem

- 现有提示词基本是字段直接串接。
- `机位 / 运镜 / 风格 / 情绪 / 特效 / 输出要求` 没有拆层。
- 同样的 `低机位`、`环绕`、`史诗感` 无法扩写成更完整的画面语言。
- 抖音类爆款提示词的价值无法沉淀成系统能力，只能靠手工复制粘贴。

##### Scope

本阶段只做后端提示词系统重构，不新增前端编辑器。

接入范围：

- 分镜封面 prompt
- 分镜视频 prompt
- 场景封面 prompt
- 角色封面 prompt
- 角色设定图 prompt
- 场景资产封面 prompt
- 角色主语音 prompt

##### Design

###### 1. Prompt blueprint

后端使用统一的 prompt blueprint 结构组织提示词要素：

- `subject`
- `action`
- `camera`
- `style`
- `effects`
- `quality`
- `consistency`
- `audio`
- `output`
- `negative`
- `timeline`

###### 2. Prompt templates

系统提供一组可复用模板，根据分镜内容、风格预设、风格补充、情绪、动作描述自动选一个最接近的模板：

- `cinematic-default`
- `dramatic-dialogue`
- `mythic-awakening`
- `suspense-pressure`
- `transformation-spectacle`

模板负责补充高阶导演语言，例如：

- 画面气质
- 运镜节奏
- 灯光层次
- 特效密度
- 常见负向约束

###### 3. Camera expansion

`camera_direction / camera_motion / shot_type` 不再只原样输出，而要扩写成更完整的中文镜头描述，例如：

- `低机位` -> `低机位仰拍，强化主体压迫感和力量感`
- `环绕` -> `镜头围绕主体平滑环绕，优先展示人物轮廓、服装与空间层次`
- `特写` -> `镜头压到特写，锁定眼神、手部或关键表情细节`

###### 4. Video beat expansion

视频 prompt 额外生成 3 段节奏描述：

- 开场
- 中段
- 高潮 / 收束

不是严格时间轴编辑器，而是给模型一个更像短视频导演提示词的节奏结构。

##### API behavior

现有 preview 接口继续返回 `final_prompt`，并额外允许返回：

- `template`
- `prompt_blueprint`

旧前端不依赖这些字段也能工作。

##### Failure / retry

- 如果没有匹配到特殊模板，回退到 `cinematic-default`
- 如果字段缺失，渲染器跳过对应段落，不报错
- 不改变现有生成任务状态流转

##### Acceptance criteria

- 同一条分镜，`previewCoverGeneration` 和 `previewVideoGeneration` 的 `final_prompt` 明显比原先更长、更结构化
- `camera_direction / camera_motion / shot_type` 被扩写，不再只是原词回显
- 风格、情绪、动作、光线、负向约束能自动补足
- 现有生成接口和前端调用无需改动即可继续工作

<a id="rich-prompt-asset-mentions"></a>

### rich-prompt-asset-mentions

#### 富文本资产引用

##### Summary

Prompt 编辑器输入 `@` 后展示项目资产选择器，支持人物、场景、图片、音频和其他资产。选择结果既保存为可读的 `@名称` 文本，也绑定到当前 Storyboard，供生成任务收集真实图片和音频参数。

##### User Goal

用户不离开 Prompt 编辑器即可搜索并引用项目资产，通过键盘完成选择，并能确认哪些引用会作为图片或音频传给模型。

##### Workflow

1. 用户在空白、标点或段落边界后输入 `@` 和可选关键词。
2. 下拉框按人物、场景、图片资产、音频资产、其他资产分组，并搜索名称、类型和说明。
3. `ArrowUp`、`ArrowDown` 移动高亮项，`Enter` 选择，`Escape` 关闭；高亮项自动滚动到可见区域。
4. 选择人物时绑定 `storyboard_characters`；选择其他资产时绑定 `storyboard_asset_usages`。
5. mention 以不可拆分芯片显示，但 `Storyboard.content` 只保存 `@名称` 纯文本。
6. 视频预览按媒体能力把绑定项分别放入 `reference_images` 和 `audio_reference_assets`。
7. 删除某资产的最后一个 mention 芯片时，同步解除当前 Storyboard 的人物或资产绑定；仍有同资产 mention 时保持绑定。

##### Data Shape

- Mention category: `character | scene | image | audio | other`。
- Mention media capability: `image`、`audio` 或空数组。
- 新资产绑定使用 `usage_type=reference_asset`。
- 读取时兼容历史 `scene_background` 绑定。
- 音频预览项包含稳定的 `reference_id`，以及可选的 `character_id` 或 `asset_id`。

##### UI States

- 默认态：显示分组、缩略图或媒体图标、资产类型、图片/音频能力和已引用状态。
- 搜索态：名称、类型和说明均参与过滤。
- 键盘态：当前项高亮且保持在可视区域。
- 空态：明确提示没有匹配的人物、场景或其他资产。
- 已引用态：显示勾选，重复选择不重复写入绑定。

##### API Changes

- 现有添加/移除 Storyboard 资产接口保持不变，但允许所有项目资产类型。
- 视频预览的 `audio_reference_assets` 支持通用音频资产，返回 `reference_id` 和可选 `asset_id`。
- 不新增数据库字段。

##### Persistence / Async Tasks

- 通用资产绑定写入 `storyboard_asset_usages`。
- 音频时长优先读取资产 `meta` 中的 `duration` 或 `duration_seconds`，缺失时使用 ffprobe 探测。
- Seedance 仍执行最多 9 个视觉输入、最多 3 段音频及音频时长限制。

##### Failure and Retry

- 不可访问或无法识别时长的音频进入明确的阻断原因，不静默丢弃。
- 图片与音频按类型分流，音频文件不得误传为参考图。
- 绑定失败时保留编辑内容并显示错误，用户可再次选择。
- 删除 mention 后解绑失败时保留参考绑定，并明确提示未移除的资产名称。

##### Acceptance Criteria

- Workspace 的 `@` 选择器可看到全部项目资产，而不只是场景背景。
- 鼠标和上下键加 Enter 均可完成选择。
- 选择 mention 后编辑器草稿不会被绑定接口返回值覆盖。
- 已有 mention 芯片后可直接继续输入 `@` 并打开选择器，无需手动补空格。
- 删除芯片后的普通 `@` 不会把前一个 mention 芯片误判为搜索词并重新打开选择器。
- 人物设计图、通用图片资产、人物主语音和通用音频资产均进入对应模型参数。
- 删除某资产的最后一个 mention 芯片后自动解除对应参考绑定；删除重复 mention 中的一个不会误解绑。
- 放大编辑弹窗占据主要视口并使用模糊遮罩，右上角只保留缩小按钮。

##### Validation

- Frontend: `cd storyboard-app && npm run build`
- Backend: `cd backend-node && npm run build && npm run test`
- Repo: `npm run check:spec:working`
