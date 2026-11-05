# media-lifecycle

## Purpose

私有媒体访问与回收。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 私有媒体访问与回收

系统 SHALL 为私有 OSS 媒体提供短期签名访问，并按保留策略回收生成物而不暴露凭据。

#### Scenario: 私有媒体访问与回收的边界行为

- **WHEN** 浏览器访问私有媒体
- **THEN** 读取签名地址，签名可刷新，数据库不依赖短期凭证作为稳定身份。

### Requirement: OSS 签名与浏览器访问

浏览器 SHALL 直接读取公网 HTTPS OSS 签名媒体，Node 提供签名服务。

#### Scenario: OSS 签名与浏览器访问行为

- **WHEN** 签名接近失效或读取失败
- **THEN** 按现有策略刷新签名，正常播放不得无故替换 src。

### Requirement: 引用保护回收

磁盘回收 MUST 检查数据库引用，保护仍被引用的生成物。

#### Scenario: 引用保护回收行为

- **WHEN** 旧生成路径仍有有效引用
- **THEN** 跳过文件删除，保持可恢复的历史与当前媒体。

## Implementation evidence

- `backend-node/app/service/oss.ts`
- `backend-node/app/lib/media_reclamation.ts`

## 迁移详情

<a id="browser-private-oss-media"></a>

### browser-private-oss-media

#### 浏览器直连私有 OSS

##### 目标与数据流

生产入口为 `https://popreels.zhaoyifan.top`。已授权业务 API 将数据库的稳定
`/generated/**` 引用（包括旧 OSS 地址）转换成公网 HTTPS GET 签名。
浏览器直接访问私有 OSS；Node 仅签名，不传输媒体文件。不接入 CDN，不迁移数据库。

##### URL 与续期

- 浏览器签名按 20 分钟固定窗口，到期时间为窗口起点 + 60 分钟，剩余有效期 40–60 分钟；跨 worker / 进程重启结果一致，无共享状态。
- 浏览器 GET 签名统一覆盖 OSS 响应 `Cache-Control: private, max-age=300`，保留 OSS 校验头。SDK 签名到期时间必须等于目标，跨秒最多尝试三次，否则抛出不含 URL 的错误。
- 服务端下载和 AI 调用仍使用独立一小时签名，无浏览器缓存覆盖；上传签名不变。业务 API 鉴权及 no-store 不变。
- 不添加前端持久化缓存、Redis 或数据表；同窗口复用不承诺跨窗口不下载。新图片和预览生成使用新对象身份，历史对象不迁移。
- 浏览器可能在签名失效后继续展示已缓存内容，退出或撤权不等于清除本机缓存。

- 所有图片、视频、音频、海报、缩略图、媒体版本、工作台及 AI 引用预览均走统一解析。
- 上传响应的持久化路径保持不变；后端任务使用独立服务端签名/下载逻辑。
- 共享客户端记录签名与对应 GET 业务请求；已挂载媒体在前台每 30 秒检查一次，
  到期前五分钟刷新业务接口。同一接口并发刷新合并。后台暂停检查，恢复前台立即检查。
- 预览打开检查有效期。正常播放保持当前 src；加载失败只自动刷新一次，失败显示重试。
  恢复视频时保留时间点与播放状态。签名不得作为 React 元素的身份。
- 抽帧下载使用最新签名，403 刷新后最多重试一次；已有 Blob 无需续期，关闭后释放。
- 根鉴权路由提供 HydrateFallback，首屏懒加载时显示加载状态。

##### 配置与权限

生产 Nginx `/generated/` 和 `/_media/stream/` 显式 404，Node 删除流接口。
无 OSS 的本地开发继续使用 Node/Vite 静态目录。OSS CORS 允许生产域名及 localhost:5173
的 GET/HEAD 与 Range；暴露 Content-Length、Content-Range、Accept-Ranges、ETag。
更新规则保留其他来源规则。Bucket 仍为私有；签名为临时 bearer 授权，不写入日志。

##### 验收与发布

类型检查、lint、相关测试与前端构建通过；稳定键/旧签名得到新签名。
浏览器图片加载、视频播放/拖动、抽帧保存和下载无跨域错误；短签名测试续期与恢复。
有效数据库媒体均可访问，软删除记录排除；匿名 OSS 对象仍拒绝。
发布通过 main 的 GitHub Actions；配置 CORS 在安装关闭代理的 Nginx 模板前完成。
回滚通过上一版本模板和代码重新发布。验收报告列出提交与实际完成/未完成项目。

##### 固定窗口缓存本地验收（2026-10-20）

- 使用真实 SDK 和假凭证离线测试同窗口签名一致性、跨 worker 配置实例、旧 OSS 引用、20 分钟边界、SDK 跨秒竞态及三次失败上限；没有调用生产 OSS。
- 前端测试覆盖相同签名无通知且图片 DOM/src 不变、续期合并、前后台恢复、失败一次恢复及播放中的视频不换源。
- 写入路径核查：原图生成入口按实体与时间戳创建新文件，上传使用时间戳和随机标识，抽帧包含视频版本与时间信息；固定名称的预览/海报重新生成存在覆盖风险，已在公共预览写入层追加 UUID，数据库继续使用函数返回的新路径，已有对象不迁移。
- 服务端下载与 AI 客户端仍走 resolveSignedUrl / OSS get；浏览器业务映射走 resolveUrl；GET 浏览器缓存参数不影响 PUT 上传。
- 当前数据库隧道不可达，数据库真实集成未验收；单元测试通过不代表真实数据库连接成功。
- 当前没有可用浏览器控制工具，首次加载/普通刷新/页面往返的真实缓存响应头和传输量、线上匿名对象拒绝访问及实际换图未验收。不得据此宣称实际缓存命中。
- 未提交、推送、部署；未新增前端持久化缓存、共享缓存服务、数据表或生产 Bucket 元数据修改。

<a id="local-production-media-preview"></a>

### local-production-media-preview

#### 本地预览生产媒体

> 生产访问链路以 `browser-private-oss-media.md` 为准：浏览器直连私有 OSS，
> 历史媒体跳转与流入口已关闭。下文旧跳转描述仅保留为历史记录，不应据此部署。

##### Summary

本地开发环境应能显示生产环境已存在的图片、音频和视频，同时继续支持无 OSS 配置时的本地 `storage/` 文件。

##### User Goal

开发者使用本地前端和 Node 后端调试生产数据时，媒体资源不能因为本地缺少 OSS 签名配置而显示为碎图或不可播放视频。

##### Workflow

1. 从 `backend-node/.env.example` 创建被 Git 忽略的本地 `backend-node/.env`。
2. 开发者通过团队认可的密码管理器或其他安全渠道配置本地 OSS、Seedream 等凭据；仓库不提供从生产服务器复制凭据的脚本。
3. 本地 `ALIYUN_OSS_ENDPOINT` 必须使用公网端点，不得使用仅 ECS 可达的 `*-internal.aliyuncs.com` 地址。
4. 重启 `backend-node`，API 将数据库中的 `/generated/**` 对象键转换成可访问的 OSS 签名 URL。
5. 生产 Nginx 将历史 `/generated/**` 请求代理到 Node 的媒体跳转入口；该入口校验对象键后跳转到新的 OSS 签名 URL，而不从 ECS 本地目录读取生产媒体。
6. 无 OSS 配置时，Node 直接从 `GENERATED_ASSET_DIR` 提供 `/generated/**`，Vite 将同路径代理到 Node。

##### API Changes

- 不新增业务 API；媒体跳转入口仅用于兼容静态媒体路径。
- 本地开发服务器新增 `/generated/**` 代理。
- 生产新增内部媒体跳转入口 `/_media/redirect/:objectKey`，用于兼容直接访问的稳定媒体路径。

##### Persistence / Async Tasks

- 不修改数据库中的媒体路径。
- OSS 与 Seedream 凭据只写入 git 忽略的本地 `.env` 或受控的本机密钥服务，不得提交到仓库或输出到终端。

##### Failure and Retry

- 本地缺少必需的 OSS/Seedream 配置时，生成接口返回明确错误，不尝试从生产服务器读取凭据。
- Seedream 基础地址、模型、超时和角色版式参考可使用代码默认值或本地配置。
- OSS 不可用时，本地生成文件仍可通过 `/generated/**` 读取。

##### Acceptance Criteria

- 生产可见的 `/generated/**` 图片和视频在本地 API 中返回有效签名 URL。
- 生产环境访问历史 `/generated/**` 图片和视频时，响应会跳转到有效的 OSS 签名 URL；对象不存在或路径非法时返回 404。
- 本地 `storage/` 文件可通过 Vite 的 `/generated/**` 地址读取。
- 本地生成文件可通过公网 OSS 端点上传；生产服务器仍可继续使用 OSS 内网端点。
- Git 状态和历史中不包含 OSS AccessKey、Secret、Seedream API Key、生产 IP、SSH 用户或生产环境文件路径。
- 本地安全配置并重启 Node 后，Seedream 再生成不再提示缺少 `SEEDREAM_IMAGE_API_KEY`。
- 图片、视频、音频现有数据库字段和生产部署行为不变。

##### Validation

- Root: `npm run check:spec:working`
- Frontend: `cd storyboard-app && npm run build`
- Backend: `cd backend-node && npm run build && npm run test`
- Manual: 通过安全渠道配置本地环境，并探测一张授权图片和一段授权视频返回 `2xx`。

<a id="media-disk-reclamation"></a>

### media-disk-reclamation

#### 生成物磁盘回收

##### Summary

用户删除历史版本时同步删除不再被引用的文件；置顶新版本时同 owner 同类型只保留最近 N 条历史（默认 5），超量旧版本软删除并回收文件；每日凌晨巡检本地盘，删除超过保留期且无任何数据行引用的孤儿文件。

##### User Goal

生成物只增不减会撑爆 ECS 磁盘。用户明确丢弃的版本应立即释放空间；崩溃残留（先落盘、没写库）应被巡检捡走；还能回放的历史版本一个不动。

##### Scope

本次包含：

- `reclaimGeneratedPaths`：删前做全表引用检查（两 generation 表 + scenes/storyboards/characters/assets），只认未软删除的行；逐个 best-effort，失败只记日志。
- 用户删 history（scene `remove`、storyboard `deleteMediaGeneration`）末尾接回收。
- 历史保留：`markCurrent` 落点后裁剪（`pruneOldGenerations`），保留当前采用行 + 最新 keep-1 条非进行中、未钉住记录（`RECLAIM_HISTORY_KEEP`，默认 10），进行中任务与钉住版本永远不动；超量行软删除并走同一回收路径。
- `app/schedule/reclaim_media.ts`：每天 03:00 单 worker 扫本地盘，默认保留 24 小时、单次上限 500 个。

本次不包含：

- OSS 模式巡检（bucket 可能混有非本应用对象，不敢按前缀全扫；用户删除链路的 OSS 单文件删除正常工作）。
- 已软删除整行（scene/角色/资产）的级联清盘（引用检查认有效行，被删实体的文件由巡检按孤儿处理）。

##### Current Problem

- 删除 history 只做 softDelete，文件永久残留。
- `deleteGeneratedAsset` 只被帧截取临时文件使用。
- store 落盘与 DB 更新之间崩溃会留下无主文件。

##### Workflow

1. 用户删 history：softDelete → 回退/清空实体引用 → `reclaimGeneratedPaths`（有别的有效行引用则跳过）。
2. 置顶新版本：`markCurrent` 提交后裁剪同 owner 同类型历史，留 N 条，其余软删除并回收文件（best-effort，失败不影响主流程）。
3. 每日巡检：递归本地生成物根目录 → mtime 超保留期 → 无引用 → 删除（dryRun 模式只列不清）。

##### Data Shape

无表结构变更。引用检查覆盖的列见 `URL_COLUMNS`（`media_reclamation.ts`）。

##### UI States

无前端改动。用户删 history 后对应文件即释放；历史回放不受影响。

##### API Changes

无。

##### Persistence / Async Tasks

- 回收失败不抛错，不影响删除接口主流程返回。
- 巡检异常只记日志；单次上限防止失控。

##### Failure and Retry

- 误删防护三层：生成物路径校验（含 `..` 拦截，复用 `generatedObjectKey`）、有效行引用检查、24 小时保留期（进行中的上传/生成远短于此）。
- `is_pinned` 钉住标记（两 generation 表，独立 `generation_pin` migration 步骤）：历史列表图钉按钮切换，tooltip 写明保留条数；钉住行不计数、不裁剪，取消钉住后立刻重新参与计数。
- 清回收粒度：`RECLAIM_SWEEP_GRACE_HOURS`、`RECLAIM_SWEEP_MAX_FILES`、`RECLAIM_HISTORY_KEEP`（默认 10，最小 1）。

##### Acceptance

- [ ] 用户删 history 后，无别的引用的文件从磁盘消失；仍被实体引用的保留。
- [ ] 同一镜头/场景反复生成 12 次后，历史剩 10 条，多余文件被回收；当前采用版本、进行中任务与钉住版本不受影响。
- [ ] 钉住/取消钉住后刷新列表状态一致；取消钉住的超量旧版在下次置顶时被裁剪。
- [ ] 巡检 dry-run 列出的都是无主旧文件；新文件（保留期内）不动。
- [ ] 后端 `npm run typecheck && npm run lint && npm run test` 通过。
