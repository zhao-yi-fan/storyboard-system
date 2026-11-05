# local-generation

## Purpose

持久化的本地生成任务。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 持久化的本地生成任务

系统 SHALL 持久化本地任务快照，通过独立认证 worker 原子领取，并拒绝过期任务回调。

#### Scenario: 持久化的本地生成任务的边界行为

- **WHEN** 任务重试后旧 worker 报告完成
- **THEN** 旧结果不能覆盖新任务，上传恢复不能重复提交模型任务。

### Requirement: worker 认证与租约

本地任务 MUST 使用独立 worker 认证、owner 绑定和领取 token。

#### Scenario: worker 认证与租约行为

- **WHEN** 租约到期或旧 token 回调
- **THEN** 显示断连或拒绝过期回调，不自动把已领取任务转交新 worker。

### Requirement: 本地参考限制

Ref2VA SHALL 限制最多 9 张图片、3 段音频，单音频 2–15 秒且合计不超过 15 秒。

#### Scenario: 本地参考限制行为

- **WHEN** 参考输入超过限制或包含原始视频
- **THEN** 预览阻止提交并说明原因，不静默丢弃素材。

### Requirement: 上传恢复不重复生成

worker SHALL 持久化提交标识，上传失败只能恢复上传。

#### Scenario: 上传恢复不重复生成行为

- **WHEN** 模型已完成但 OSS 上传失败
- **THEN** 重试上传，不重新发起 ComfyUI 生成。

## Implementation evidence

- `backend-node/app/service/local_video_job.ts`
- `backend-node/app/lib/local_worker_schema.ts`

## 迁移详情

<a id="local-comfyui-generation"></a>

### local-comfyui-generation

#### Local ComfyUI generation

The existing scene video workflow offers `minimax-h3-local` alongside cloud models. It supports text or one first frame, 4–15 seconds, portrait video, native audio, and preview/480p/768p sizes. Default: preview, 8-step Turbo for FL2VA. Reference images and voice references use Ref2VA with 4-step Turbo; see `local-ref2va-generation.md`. Unsupported reference inputs block preview rather than silently disappearing.

The server persists the input snapshot and generation association in MySQL. A dedicated authenticated worker polls every 5 seconds, claims one job atomically, reports heartbeats every 15 seconds, submits a fixed ComfyUI graph, polls history every 3 seconds, uploads MP4 directly to a task-specific OSS object and completes the job. ComfyUI remains on loopback.

States: queued, generating, uploading, succeeded, failed, superseded. A 120-second lease expiry displays disconnected but never reassigns a claimed job. Resume uses the same token. Manual retry supersedes the old job and rejects stale callbacks. Completion is idempotent and transactionally updates scene and generation; old results cannot replace newer results. Requested duration is retained separately from the probed duration.

Generation confirmation always displays blocking reasons, including missing local worker configuration, independently of cloud audio reference controls. Model descriptions distinguish first-frame and reference-media modes.

The worker writes active task/prompt IDs atomically before advancing. It recovers via a persisted submission ID in ComfyUI extra_data if submission response is lost; uncertain submissions are never blindly duplicated. Upload errors retry upload only. Model errors report failure. Completed files remain locally. A single-instance lock prevents two local workers.

Worker authentication is separate from session authentication. Configuration requires a long random worker key and a project owner ID; workers can only claim that owner's jobs. First-frame URLs are signed from server-owned generated media. No arbitrary workflow, download URL or output path is accepted from a remote user. Secrets and local state are ignored by Git.

Acceptance: text 4s, first frame 5s, text 15s; output contains video/audio and appears on its scene. Tests cover concurrent claims, auth, offline queue, interrupted submissions/uploads, duplicate completion, stale retry, references and frontend settings. Deploy only after validation; pushing main deploys automatically.

<a id="local-ref2va-generation"></a>

### local-ref2va-generation

#### 本地 Ref2VA 短剧参考素材接入

本地模型保留文字/首帧 FL2VA；参考素材模式改用已在 RTX 5070 实测的 Ref2VA INT8 和 4 步 Turbo。平台发送片段提示词、4–15 秒、竖屏、画质，以及有序参考图和音色参考。首帧模式仍与参考素材模式互斥，语音不会偷偷混入首帧模式。

选择本地模型时默认 15 秒，用户仍可手动调整为 4–15 秒。后端未收到时长时使用同一默认值；已有片段的旧时长不会覆盖本地默认值，显式传入的时长保持有效。

参考素材支持最多 9 张图片、3 段音频，每段音频 2–15 秒，音频合计不超过 15 秒；语音非必填，缺少角色语音只提示。原始视频参考暂不接入，已有抽帧按图片处理。使用 <Picture N> 和 <Audio N> 为每个参考标记名称；音频引导音色，不保证逐字台词或精确口型。未指定参考时保留原有文字流程。

任务输入保存 workflow、reference_images、reference_audios 的不可变快照。受领取 token 保护的素材接口只能返回该任务快照内的已保存媒体，不能请求任意 URL。worker 下载素材到本地，再交给固定 ComfyUI 工作流；平台不能指定节点或模型文件。音频下载大小上限 20MB，图片同样 20MB。任务恢复、OSS 上传、失败及手动重试沿用现有机制。

界面预览展示实际发送的参考、音频、限制和错误。默认预览画质，高分辨率资源要求更高。验证包括参数限制、素材访问拒绝、参考索引、音频上传/加载、重启恢复，以及真实双图加音频生成；线上验收须先配置专用密钥与用户绑定，再验证网站任务返回对应片段。
