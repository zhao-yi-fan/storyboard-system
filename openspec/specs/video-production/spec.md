# video-production

## Purpose

视频版本与超时恢复。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 视频版本与超时恢复

系统 SHALL 保留视频版本、封面及抽帧归属；云端等待超时通过持久化任务 ID 续查。

#### Scenario: 视频版本与超时恢复的边界行为

- **WHEN** 已有云端任务超时后用户继续等待
- **THEN** 复用原任务查询结果，不重新提交计费生成请求。

### Requirement: 视频海报独立于首帧

系统 SHALL 为成功视频保存轻量海报，海报不得作为生成首帧或参考输入。

#### Scenario: 视频海报独立于首帧行为

- **WHEN** 切换当前视频版本
- **THEN** 同步对应海报；海报失败时保留视频成功状态并回退封面。

### Requirement: 用户确认后保存抽帧

系统 SHALL 仅上传用户确认帧，临时缩略图仅存在浏览器内存。

#### Scenario: 用户确认后保存抽帧行为

- **WHEN** 用户关闭抽帧弹窗而未保存
- **THEN** 释放 Blob URL，不写入抽帧对象。

### Requirement: 视频裁剪版本

系统 SHALL 校验裁剪区间在源视频内且不少于 4 秒，成功结果保存为非当前历史版本。

#### Scenario: 视频裁剪版本行为

- **WHEN** 用户提交短于 4 秒的区间
- **THEN** 拒绝裁剪且不替换当前视频。

### Requirement: 续查凭证缺失

系统 SHALL 明确区分超时与云端失败，续查必须有持久化 provider_task_id。

#### Scenario: 续查凭证缺失行为

- **WHEN** 旧任务没有云端任务 ID
- **THEN** 给出无法续查的错误，不假装继续查询或隐式创建新任务。

## Implementation evidence

- `backend-node/app/service/scene_video_frame.ts`
- `backend-node/app/service/scene_video_clip.ts`
- `backend-node/app/service/scene_video_poster.ts`
- `backend-node/app/service/scene_video.ts`

## 迁移核对

`scene_video_clip.ts` 已实现 clips 接口及最短 4 秒校验。旧文档 Scope 同时包含和排除视频截取的矛盾已按实现纠正，保留视频截取为现有能力。`scene_video.ts` 已持久化 provider_task_id 并实现 resumeVideoGeneration，路由已提供 resume-video。

## 迁移详情

<a id="project-dashboard-video-poster"></a>

### project-dashboard-video-poster

#### Project Dashboard Video Poster

##### Summary

Use the first decodable frame of the current successful composed project video as the project
thumbnail on the project dashboard.

##### User Goal

Creators should be able to recognize a project from its finished video instead of relying only on
an abstract color gradient.

##### Workflow

1. Project video composition succeeds.
2. The backend extracts the first decodable frame as a lightweight WebP poster.
3. The project stores the poster URL together with the current composed video.
4. The project dashboard loads the poster as a lazy image and center-crops it to the card frame.
5. Projects without a poster, or whose poster fails to load, keep the existing gradient placeholder.
6. Opening the project dashboard schedules missing posters for existing successful project videos
   in the background, with at most two extraction tasks running at once. The list response never
   waits for video download or ffmpeg.

##### Data Shape and API

- `projects.video_poster_url`: poster for the current composed project video.
- Existing project list and detail responses add `video_poster_url`; no new route is introduced.

##### Failure and Retry

- Poster extraction is best-effort and never changes a successful video into a failed video.
- Starting a new composition clears the previous poster so it cannot represent the wrong video.
- An idempotent backfill processes only successful project videos without an existing poster.
- The project list automatically runs the same idempotent backfill for legacy projects.
- Concurrent list requests share an in-flight extraction, and failed projects wait ten minutes
  before another automatic retry.
- OSS videos are read directly by ffmpeg through a signed URL instead of being downloaded in full.
- Environments without a WebP encoder fall back to a JPEG poster.

##### Acceptance Criteria

- A newly composed project video produces a poster and displays it on the project dashboard.
- Recomposition displays the new video's poster rather than a cached image from an older video.
- Missing, failed, or broken poster images fall back to the existing stable gradient.
- The dashboard does not load project videos to render its cards.
- The historical backfill can be run repeatedly without overwriting existing posters.

<a id="script-chunked-import-compose-passthrough"></a>

### script-chunked-import-compose-passthrough

#### 小说导入自动分段与合成跳过转码

##### Summary

超长小说自动按段落切分、逐段解析入库，不再要求用户手工切；合成视频时已是目标规格的输入跳过转码直接 concat。

##### User Goal

几万字小说一次粘贴就能导完；项目合成时不对自家生成的同规格文件做无用功。

##### Scope

本次包含：

- `splitScriptIntoChunks`：段落贪心打包，超长单段落硬切。
- `parseAndImport` 新增 `{ append }`：首段重建、后续段追加（`script_text` 拼接、角色按名复用）。
- `importScriptChunked`：分段循环、计数合计、角色跨段去重；controller 切到它。
- `matchesComposeTargetSpec`：ffprobe 预检（1280x720、24fps、h264+aac48k），命中跳过转码；探测失败/无音频流走原路径。

本次不包含：

- 断点续传 UI：中途失败已提交分段保留，重试即整篇重导（首段清空保证幂等）；要续传可对剩余分段调 `parseAndImport` 追加，需前端配合。
- 合成规格变更：目标规格仍是 1280x720/24fps。

##### Current Problem

- 超 12000 字直接报错，用户手工切。
- 合成时每个输入都 scale+fps+转码，自家文件也被重转。

##### Workflow

1. 导入：切分 → 首段重建 → 后续段追加 → 合计返回（含 `chunk_count`）。
2. 合成：物化输入 → 预检命中则直用，否则转码 → concat。

##### Resume

分段失败时错误 `data` 带 `{ completed_chunks, total_chunks, skipped_chunks, text_hash }`，
成功返回也带 `text_hash`（文本 sha256）。前端"继续导入剩余分段"按钮原样回传文本 +
`resume_from_chunk = skipped + completed` + `text_hash`：

- 后端重切（确定性切分）后跳过前 N 段，全程 append 不再清空。
- 文本 hash 不一致直接拒绝（切分会对不上），提示重新完整导入。
- 已提交分段不重复计费；重试整篇重导仍可用（首段清空保证幂等）。

##### Data Shape

无表结构变更。导入结果多 `chunk_count`；`parseAndImport` 结果多 `character_names`（供跨段去重）。

##### UI States

无前端改动（导入页忽略结果计数，类型已同步 `chunk_count`）。

##### API Changes

- `POST /projects/:id/import-script` 返回加 `chunk_count`；行为：超长自动分段。

##### Persistence / Async Tasks

- 每分段独立事务；失败回滚当段，已提交分段保留。
- 合成仍是同步长任务（见限流/幂等 spec）。

##### Failure and Retry

- 某段解析失败：整请求抛错，已提交分段保留；重试整篇重导（首段清空），会重复计费剩余分段——长篇失败重试成本见 spec 后续项。
- 预检/转码失败：回退原路径，不挡合成。

##### Acceptance

- [ ] 3 万字小说一次导入成功，章节数 ≈ 手工分段之和。
- [ ] 同规格输入合成跳过转码（看日志/耗时），异规格照常转码。
- [ ] 后端 `npm run typecheck && npm run lint && npm run test` 通过；前端 typecheck+lint 通过。

<a id="video-frame-extraction"></a>

### video-frame-extraction

#### 视频版本前端抽帧与跨片段参考

##### Summary

允许用户从任意生成成功的视频历史版本中截取图片或视频。确认图片保存为该视频版本的附属抽帧并绑定为片段视觉参考；截取视频保存为当前片段的一条新视频历史版本。

##### User Goal

用户希望复用上一段视频中的人物状态、构图和环境，维持相邻片段的视觉连续性，同时避免为时间轴缩略图和未确认画面产生 OSS 存储。

##### Scope

本次包含：

- 浏览器内视频拖动、播放、缩略图采样和 Canvas 抽帧。
- 仅上传用户确认的一张高清帧。
- 将抽帧绑定到本片段或同集下一片段。
- 抽帧进入 Seedream 首帧参考和 Seedance 参考素材模式。
- 选择至少 4 秒的视频区间，并将服务端裁剪结果保存到视频版本列表。

本次不包含：

- 批量上传缩略图。
- 自动将抽帧设为片段首帧。
- 跨章节绑定或修改用户 Prompt。

##### Workflow

1. 用户从当前视频或任意成功历史版本打开“抽帧”。
2. 浏览器加载视频 Blob，用户播放或拖动到 0.1 秒精度的时间点。
3. 浏览器使用 Canvas 生成临时 WebP 预览；关闭弹窗时释放全部 Blob URL。
4. 用户选择“插入本片段”或“插入下一片段”。
5. 前端仅上传当前确认帧，后端保存来源版本和目标片段绑定。
6. 目标片段后续生成时将该帧作为 `video_frame` 视觉参考。
7. 用户切换到“截取视频”，通过双滑块选择开始和结束时间。
8. 后端校验区间并使用 ffmpeg 裁剪，成功后新增一条非当前视频历史版本。

##### Data Shape

- `scene_video_frames`
  - `project_id`
  - `source_scene_id`
  - `source_generation_id`
  - `timestamp_ms`
  - `file_url`
  - `preview_url`
- `scene_video_frame_usages`
  - `frame_id`
  - `target_scene_id`
  - `usage_type`

##### UI States

- 视频加载中、缩略图采样中、可播放/拖动状态。
- 跨域或 Canvas 不可用的持久错误。
- 上传保存中、保存成功和保存失败。
- 无下一片段时禁用“插入下一片段”并说明原因。
- 视频模式显示开始、结束和区间时长，不足 4 秒时阻止保存。

##### API Changes

- `GET /api/scenes/:sceneId/media-generations/:generationId/frames`
- `POST /api/scenes/:sceneId/media-generations/:generationId/frames`
- `DELETE /api/scenes/:sceneId/media-generations/:generationId/frames/:frameId`
- `POST /api/scenes/:sceneId/media-generations/:generationId/clips`

##### Persistence / Async Tasks

- `(source_generation_id, timestamp_ms)` 唯一，同一 100ms 时间点复用已有记录。
- 只有确认帧上传 OSS；预览和缩略图只存在浏览器内存。
- 数据库写入失败时删除本次已上传对象。
- 删除时解除目标绑定并软删除抽帧；已启动生成任务不受影响。
- 截取视频复用 `scene_media_generations`，记录来源版本、起止时间和真实时长。

##### Failure and Retry

- 来源视频必须为成功状态且存在结果 URL。
- 图片仅允许 WebP、JPEG、PNG，最大 10MB。
- 来源和目标片段必须属于同一项目，下一片段必须属于同一章节。
- 时间点必须处于视频有效时长内。
- 视频截取区间必须位于来源视频内且不少于 4 秒。
- 浏览器无法读取视频或 Canvas 被跨域污染时不上传、不写库，可重新打开重试。

##### Acceptance Criteria

- 15 秒视频最多产生 30 张临时缩略图，关闭弹窗后释放 Blob URL。
- 任意成功历史版本均可抽帧，不要求先设为当前。
- 保存后来源版本显示抽帧数量，目标片段的真实参考图展示抽帧来源和时间点。
- 抽帧计入 Seedance 9 张限制；指定首帧模式下进入已排除参考列表。
- 最后一个片段不能绑定到下一片段。
- 截取视频成功后出现在视频历史列表，但不自动切换为当前版本。

##### Validation

- Frontend: `cd storyboard-app && npm run build`
- Backend: `cd backend-node && npm run build && npm run test`
- Repo: `npm run check:spec:working`

<a id="video-generation-timeout-resume"></a>

### video-generation-timeout-resume

#### 视频生成超时与续查

##### Summary

视频云端任务的等待窗口耗尽不再记为失败，而是落可续查的 `timeout` 态；前端提供“继续等待任务结果”入口，凭已持久化的云端任务 ID 续查到终态，避免把实际成功的任务误判掉。

##### User Goal

用户发起一次视频生成后，如果后端等待窗口先耗尽，任务在云端可能仍在执行并最终成功。之前这种 Case 会被记为失败，用户只能重新提交（重复扣费），而云端成功的结果被丢弃。

##### Scope

本次包含：

- `GENERATION_STATUS.TIMEOUT = 'timeout'`（前后端常量）。
- `VideoTimeoutError`：携带云端 `taskId` 的超时错误；Wanx 等待窗口耗尽抛它而非普通 Error；Seedance 无限轮询改为同窗口有界等待，耗尽抛它。
- 万相提交任务后持久化 `provider_task_id`（此前只有 Seedance 持久化）。
- `sceneVideo.resumeVideoGeneration` / `storyboardVideo.resumeVideoGeneration`：凭 `provider_task_id` 续查到终态，成功走与初次生成同一落库路径。
- `POST /api/scenes/:id/resume-video`；前端超时态展示 + “继续等待任务结果”按钮。

本次不包含：

- storyboard 侧 controller/路由（其 `generateVideo` 本来就没有路由，resume 只做到 service 层）。
- 封面图等其他生成通道的超时语义（仍按原逻辑）。

##### Current Problem

- Wanx：`deadline` 一到抛“视频生成任务超时”，catch 直接写 `FAILED`；云端任务可能几分钟后成功，结果丢失。
- Seedance：`while (true)` 永不超时，卡住即 promise 永久挂起，服务重启则丢失，DB 里 forever `GENERATING`。
- Wanx 的 `task_id` 只活在日志里，无法续查；前端只有“重新生成”（建新任务），没有“继续等之前那个”。

##### Workflow

1. 生成提交后持久化 `provider_task_id` 到 generation `meta_json`。
2. 等待窗口耗尽 → 抛 `VideoTimeoutError` → service 落 `timeout` 态（不清空已有可播放地址，不记失败）。
3. 用户在超时提示上点“继续等待任务结果” → `POST /scenes/:id/resume-video`。
4. 后端按 `model` 选择对应 provider 轮询器续查：
   - 成功 → 同一 `applySucceededVideoGeneration` 落库 → `succeeded`。
   - 再次超时 → 回到 `timeout`，可重复续查。
   - 云端明确失败 → `failed`。
5. `generating` 态的记录拒绝续查（后台仍在等待，直接返回现状）。

##### Data Shape

涉及实体、字段、状态：

- Scene / Storyboard: `video_status` 新增 `'timeout'`（VARCHAR 长度足够），`video_error` 存超时文案。
- SceneMediaGeneration / StoryboardMediaGeneration: `status` 新增 `'timeout'`；`meta_json.provider_task_id` 为续查凭证（Wanx 新增）。
- Entity:
  - `GENERATION_STATUS.TIMEOUT`

##### UI States

- 默认态：无变化。
- 超时态：预览区红色提示盒，标题“视频生成超时，任务可能仍在云端执行” + 错误文案 + “继续等待任务结果”按钮。
- 续查中：按钮置灰“正在继续等待…”，走已有 5s 轮询自动刷新。
- 成功态：续查成功后与正常生成一致（视频可播、海报、置顶）。
- 失败态：云端明确失败才显示原失败盒。

##### API Changes

- `POST /api/scenes/:id/resume-video`（body 可选 `generation_id`，不传取最近一条视频记录）
  - `=> { code: 200, data: { scene, resumed: boolean }, message: "" }`
  - `resumed: false` 表示任务仍在等待（generating）或再次超时；仍抛错表示记录不可续查。

##### Persistence / Async Tasks

说明：

- 无表结构变更；状态值新增 `'timeout'`，落在既有 VARCHAR 列。
- 长任务状态流转：`generating → timeout → generating → succeeded|timeout|failed`。
- 错误记录：超时文案写入 `video_error` / `error_message`，与失败区分。
- 重试方式：续查复用同一云端任务（不重复扣费）；重新生成仍走原入口（建新任务）。

##### Failure and Retry

- 续查窗口再次耗尽：回到 `timeout`，用户可再次点击继续等待。
- 续查时云端返回明确失败：落 `failed`，与普通失败一致展示。
- 续查记录缺少 `provider_task_id`（超时语义上线前遗留的老记录）：明确报错“无法继续等待，请重新生成”。

##### Acceptance

- [ ] Wanx 超时后 DB 为 `timeout` 而非 `failed`，且 `meta_json` 内有 `provider_task_id`。
- [ ] Seedance 长时间无终态会停轮询落 `timeout`，不再无限挂起。
- [ ] 超时后点“继续等待”，云端成功则视频落库可播；云端仍在跑则保持可续查。
- [ ] 后端 `npm run typecheck && npm run lint && npm run test` 通过；前端 `typecheck + lint + build` 通过。

<a id="workspace-video-poster"></a>

### workspace-video-poster

#### Workspace Video Poster

##### Summary

Use the first decodable frame of the current successful segment video as the segment thumbnail in the Workspace navigator.

##### User Goal

Creators should be able to identify a segment from its generated video even when they did not generate a separate segment cover.

##### Scope

Included:

- Persist one lightweight poster image for each successful segment video version.
- Cache the current video version poster on the segment.
- Prefer the current video poster in the Workspace segment navigator.
- Backfill posters for existing current video versions.

Not included:

- Using the poster as the Seedance first-frame input.
- Adding the poster to generation references or prompt text.
- Replacing or deleting an existing generated segment cover.

##### Workflow

1. A segment video generation, composition, or clip succeeds.
2. The backend extracts the first decodable frame as a WebP poster.
3. The media version stores its poster URL.
4. When that version is current, the segment stores the same URL as its current video poster.
5. The Workspace displays the video poster, then falls back to the segment cover, then to a fixed placeholder.
6. Switching or deleting the current video version updates the cached segment poster.

##### Data Shape

- `scenes.video_poster_url`: poster for the current video version.
- `scene_media_generations.poster_url`: poster belonging to one video version.

##### UI States

- Current video poster available.
- Segment cover fallback available.
- No media image available: stable placeholder remains visible.

##### API Changes

Existing scene and scene media generation responses add `video_poster_url` and `poster_url`. No new route is introduced.

##### Persistence / Async Tasks

- Posters are lightweight WebP objects stored with generated media.
- Poster extraction failure does not change a successful video into a failed video.
- An idempotent sequential backfill fills current historical video posters without overwriting existing values.

##### Failure and Retry

- New video poster extraction failures are logged and leave the segment cover fallback intact.
- A historical video without a poster is retried when it is set as current or when the backfill script runs.

##### Acceptance Criteria

- A segment with a current successful video displays its video poster in the left navigator.
- Video posters take precedence over generated segment covers without changing generation inputs.
- Switching and deleting current video versions keeps the displayed poster synchronized.
- Segments without a poster or cover display a fixed placeholder with stable dimensions.
- Historical current videos can be backfilled safely more than once.

##### Validation

- Spec guard: `npm run check:spec:working`
- Backend: `cd backend-node && npm run build && npm run test`
- Frontend: `cd storyboard-app && npm run build`
