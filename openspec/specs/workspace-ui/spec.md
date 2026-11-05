# workspace-ui

## Purpose

可恢复的工作区交互。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 可恢复的工作区交互

界面 SHALL 提供稳定的空状态、侧栏尺寸与可辨认的交互反馈。

#### Scenario: 可恢复的工作区交互的边界行为

- **WHEN** 用户打开空列表或拖动资产侧栏
- **THEN** 显示恢复入口并保持可用的工作区布局。

### Requirement: 空状态恢复入口

系统 SHALL 区分空数据与加载失败，提供适合上下文的操作入口。

#### Scenario: 空状态恢复入口行为

- **WHEN** 列表加载失败
- **THEN** 显示错误和重试入口，不伪装为正常空列表。

### Requirement: 媒体卡片与交互反馈

界面 SHALL 保留键盘焦点、禁用态及减少动态效果规则，媒体反馈不改变布局。

#### Scenario: 媒体卡片与交互反馈行为

- **WHEN** 用户聚焦卡片内部按钮
- **THEN** 保留按钮独立操作与焦点，不增加容器级重复点击行为。

## Implementation evidence

- `storyboard-app/src/app/pages/asset-library/useAssetLibrarySidebar.ts`
- `storyboard-app/src/app/components/shared/EmptyState.tsx`

## 迁移详情

<a id="asset-sidebar-resize"></a>

### asset-sidebar-resize

#### 资产侧栏分隔线

默认宽度 384px，范围 320–560px，仅页面会话保留。侧栏左边界显示中性 1px 线，hover/拖动原位变紫；12px 透明命中区居中，不占布局空间，无背景带、发光或双线。

Pointer Events 捕获指针，以起点宽度和位移计算并钳制。关闭、取消、丢失捕获、失焦及进入 <=800px 时停止并恢复原有 body 样式。窄屏隐藏拖动柄，桌面恢复会话宽度。

separator 提供宽度 aria 属性，左键扩大、右键缩小（16px），Home/End 调最小/最大；焦点独立可见。验证类型、lint、测试、构建及 1440/1024/768/390px。业务流程不变，本地修改不发布。

##### 验收记录（2026-10-19）

鼠标或指针按下引发程序聚焦时，不显示整个命中区的矩形外框；此状态持续到失焦或键盘输入。键盘聚焦保留独立焦点提示。鼠标拖动仅高亮中间细线。

- 自动测试覆盖起点不跳动、双向移动与钳制、键盘步长与端点、松开/取消/丢失捕获、窗口失焦、窄屏切换、关闭与卸载恢复样式。
- 当前会话无浏览器控制工具，四种宽度的视觉对齐、实际拖动截图及草稿业务的浏览器回归尚未完成，不计为验收通过。

<a id="empty-states"></a>

### empty-states

#### 空状态与恢复引导

页面和弹窗统一使用小型图标、标题、说明与可选操作，图形使用现有图标体系。紧凑状态用于需求和历史区域，不扩大图片/描述等局部占位。

加载、请求失败、真正为空和搜索无结果互斥；失败提供重试，不声称资源不存在。导入失败保留列表。分类切换或弹窗关闭后旧请求不得覆盖当前状态。

个人导入为空时按分类说明保存到个人空间的方法，提供“知道了”关闭。项目资产为空复用现有创建入口，搜索无结果提供清空搜索。个人空间保留保存引导；本集准备不引导无谓创建；视频历史不添加重复生成入口。

验收：前端类型检查、lint、测试、构建；验证状态互斥、重试、分类切换、关闭、新建和清空搜索；本地模拟数据，不触发付费生成。提交与发布另行授权。

##### 本地验收（2026-10-14）

- 导入空态桌面与 390px 浏览器检查：图形、文字和按钮完整可见；“知道了”关闭，无额外导航。
- 搜索无结果显示独立文案，清空搜索恢复原列表；未触发生产操作或付费生成。
- 自动测试覆盖共享组件、加载失败与空态互斥、加载重试、分类旧响应丢弃、导入失败保留列表。
- 截图 `/tmp/empty-import-after.jpg` 与 `/tmp/empty-import-mobile.jpg` 为本地临时验收文件。
- 真实上传、保存、草稿保护、视频生成及全部页面的空态未做完整端到端复验；本次复用现有操作回调，未改变业务流程。

<a id="figma-make-v49-ui-refresh"></a>

### figma-make-v49-ui-refresh

#### Figma Make Version 49 UI Refresh

##### Summary

Align the authenticated project dashboard and storyboard workspace with Figma Make Version 49 while preserving the current API contracts, persistence model, generation states, and recovery flows.

##### User Goal

The creator should move from project selection into a focused production workspace with less visual noise, a clearer left-to-right hierarchy, and a larger prompt editing surface without losing existing production capabilities.

##### Scope

Included:

- A global left navigation and project-card dashboard.
- A full-bleed workspace canvas with floating navigation and generation cards around the video stage.
- A plain-text-backed rich prompt editor with atomic `@` mentions for project characters and scene assets.
- A fullscreen prompt editor synchronized with the inline editor.
- Existing cover, video, composition, asset, version, save, delete, and retry operations remain available.
- Placeholder controls without a working data flow are removed instead of being presented as available features.

Not included:

- Database fields, authentication, or changes to the frozen Go backend.
- Models or generation parameters unsupported by the active Node backend.
- Persisting editor HTML or a separate mention schema.

##### Current Problem

The project dashboard uses a top navigation and a dense generic card grid. The workspace mixes chapter navigation, shot cards, editing forms, media history, and production actions in a single oversized component. Prompt editing is a plain textarea and cannot represent asset references as atomic visual units.

##### Workflow

1. The user signs in and lands on `/projects`.
2. The user searches, creates, renames, pins, deletes, or opens a project from the dashboard. The project-level asset library remains available here.
3. Opening a project loads `/workspace?project=<id>`.
4. The user chooses a chapter, scene, and shot from the left production navigation; only the episode rail uses a glass card, while scene and shot content sits directly on the canvas.
5. The user can click the plus button on a divider above, between, or below scenes to open the existing scene creation dialog and insert at that position.
6. The center stage shows the current video and its persisted generation history.
7. The floating right inspector manages references, prompt text, shot parameters, cover generation, video generation, and secondary actions without navigating away to the asset library.
8. Typing `@` opens project characters and scene assets. Selecting an item inserts an atomic chip and binds the existing reference when needed.
9. Saving persists readable plain text such as `@李明` through the existing storyboard update API.
10. Script import accepts pasted text only until a real file parsing flow exists; import options shown in the UI must be sent to and honored by the backend.
11. A generated scene cover is shown as the corresponding segment thumbnail in the workspace navigator.

##### Data Shape

No new persisted shape is introduced.

- `Storyboard.content` remains plain text.
- `Storyboard.characters` remains the source of truth for character image references.
- `Storyboard.assets` remains the source of truth for scene/background image references.
- Mention DOM nodes carry transient `data-mention-kind`, `data-mention-id`, and `data-mention-name` attributes only while editing.

##### UI States

- Dashboard: loading, populated card grid, search empty state, initial empty state, delete pending, pin pending, and rename pending.
- Workspace navigation: loading, no project, no scene, no shot, selected shot.
- Video stage: no video, generating, failed with persistent error, succeeded, and historical/current version states.
- Inspector: no shot, reference loading, prompt editing, fullscreen editing, saving, cover generation, and video generation.
- Narrow desktop: chapter rail remains visible; navigator and inspector can collapse or use constrained widths without making actions unreachable.

##### Visual Theme

- Workspace uses a coordinated graphite blue-gray canvas instead of a white background against pure black cards.
- Navigation and generation panels use translucent glass surfaces, low-contrast edges, inner highlights, and one shared shadow system.
- The center stage uses a subtle teal-gray ambient glow; media keeps a dark matte only where needed for image and video contrast.
- Teal is the primary workspace identity color. Warm gold is limited to ambient background light, avoiding competing saturated accents.

##### API Changes

- Video preview and generation accept optional `resolution` and `generate_audio` parameters.
- Scene creation accepts an optional `sort_order`; later scenes shift down when inserting between existing scenes.
- Mention selection reuses `POST /storyboards/:id/characters` or `POST /storyboards/:id/assets`.
- Save continues to use `PUT /storyboards/:id`.
- Mention deletion does not call reference removal APIs.

##### Persistence / Async Tasks

- No database changes.
- Existing media generation records remain authoritative for loading, failed, succeeded, retry, current version, and history states.
- Editor HTML is never persisted.
- Cover and video generation save a dirty shot draft before requesting the generation preview.

##### Failure and Retry

- A failed mention binding leaves the inserted prompt text visible and reports a persistent toast; the reference panel remains authoritative.
- Existing media failures remain visible in the stage/inspector and continue using current retry and history behavior.
- Ambiguous duplicate names are rendered as plain text unless an existing bound reference uniquely identifies the mention.

##### Acceptance Criteria

- `/projects` matches the Version 49 left-navigation and card hierarchy while retaining all current project operations.
- `/workspace` uses a full-bleed stage with a detached episode rail, background-free scene/shot navigation, and a floating right generation card while retaining every existing production operation.
- The workspace uses a deep graphite blue-gray canvas; the episode navigator and right generation panel share translucent glass styling.
- The workspace header uses the same translucent material family as the panels; primary text and icons use soft white tones with restrained teal accents.
- Scene dividers expose a plus button above, between, and below scenes; clicking it opens the scene dialog and preserves the selected insertion position.
- The workspace header has no account menu; logout remains available from the outer project dashboard.
- The dashboard has one fixed card-grid presentation and no derived status filter.
- The dashboard does not show a fabricated completion percentage.
- The dashboard account menu opens inward from the sidebar and remains inside the viewport.
- The account menu only exposes working actions.
- Script import does not show file upload, parsing controls, or simulated progress/statistics unless they are backed by a real API contract.
- Asset library actions never claim to bind an asset unless a storyboard binding request succeeds.
- Scene cover generation remains available and its result is visible in the segment navigator.
- Character and reference management has one inspector entry point in addition to direct `@` mention selection.
- Only backend-supported model and parameter values are shown.
- Seedance 2.0 supports `480p`, `720p`, `1080p`, durations from 4 through 15 seconds, and an audio toggle; the default is `720p / 5 seconds / audio`.
- Workspace reference remediation opens the existing character or scene-asset manager instead of navigating to `/assets`.
- `@` opens grouped character/scene choices with thumbnails and bound state.
- Mention chips are atomic for cursor movement and deletion, and save as plain text.
- Inline and fullscreen prompt editors stay synchronized.
- Removing the final mention chip for a bound character or asset also removes that reference binding; duplicate mentions keep the binding until the last chip is removed.
- No files under the frozen `backend/` are changed.

##### Validation

- Spec guard: `npm run check:spec:working`
- Frontend: `cd storyboard-app && npm run build`
- Manual:
  - Verify dashboard search, create, open, pin, rename, delete, and sidebar account-menu placement.
  - Verify chapter, scene, shot, generation, history, save, composition, and delete flows.
  - Verify mention insertion, duplicate prevention, atomic deletion, fullscreen synchronization, save, and reload.

<a id="ui-color-system"></a>

### ui-color-system

#### 紫色品牌与交互配色

保留深色工作台和现有布局。品牌操作统一紫色，成功绿色，警告黄色，失败及危险操作红色；状态必须同时显示文字或图标。

- 品牌主色 #9333EA，悬停 #7E22CE，白色按钮文字；明暗主题一致。
- 主要、次要、轻量、危险按钮共用公共组件；每个独立操作区域突出一个主要动作。
- 上传、导入、查看版本及列表编辑为次要操作；刷新、取消、返回为轻量操作。
- 导航、页签、表单焦点和选中态复用品牌变量；中性背景保持现状。
- 成功、素材可用保持绿色；媒体内容、业务分类和图表系列不机械替换。
- 主题颜色集中在 styles/theme.css；页面不新增重复的品牌颜色字面量。
- 不修改 API、数据库、任务及媒体链路；不新增主题切换。

##### 页签与点击反馈

- 公共页签提供 pill（默认）与 underline 变体；资产分类使用紫色文字和2px底线，不出现四边紫框。底线空间始终预留，焦点独立可见。
- 所有有效按钮、图标、菜单、分类切换及按钮式卡片有 hover/active/focus-visible 反馈；主要紫色、次要中性、危险红色、链接下划线。选中状态不能被 hover 覆盖。
- hover 仅 hover:hover 且 pointer:fine 启用；禁用/aria-disabled/data-disabled 不可激活且无可点击悬停反馈。触屏仍有 active，减少动态效果时无过渡。
- 过渡150ms，仅颜色/背景/边框/阴影，不使用位移或缩放；媒体预览只强调边缘，不染色图片视频。

##### 文本输入焦点

- Input、Textarea 共同管理焦点：保持 1px 边框，聚焦使用品牌色边框和 2px、25% 透明度、无偏移光圈，不叠加 outline；鼠标和键盘一致，不改变尺寸。
- 全局 outline 仅为未封装的原生输入控件兜底，按钮等其他控件规则不变。页面负责布局和背景，不另加焦点光圈。
- aria-invalid 优先使用危险色边框及光圈；禁用或 aria-disabled 无聚焦光圈，减少动态效果时关闭过渡。

本地验收（2026-10-22）：前端类型检查、lint、122 项测试及构建通过。使用真实 Input/Textarea 和资产详情局部样式的隔离样例，浏览器验证鼠标聚焦为 1px 品牌边框、2px/25% 单层光圈、无 outline；失焦光圈消失且 500×100 尺寸不变。Tab 聚焦错误框使用危险色，跳过禁用框；原生输入保留 2px outline/3px offset。未连接业务后端，角色/场景/道具完整页面、弹窗、保存及草稿保护未做手工回归；原有自动测试通过。修复后样例截图保存在 /tmp/storyboard-text-field-focus-after.jpg；未采集修复前截图，未提交或部署。

验收：类型检查、lint、测试、构建通过；检查主要页面、弹窗、加载和禁用状态；按钮文字对比度至少 4.5:1，键盘焦点可见，操作不回归。发布另行授权。

##### 本地验收记录（2026-10-13）

- 前端 typecheck、lint、88 项测试、生产构建通过；包含按钮变体、禁用行为、资产卡片操作层级及品牌/状态文字对比度测试。
- 本地示例检查项目列表、资产准备、全部资产、编辑侧栏、个人素材筛选、导入禁用按钮、工作台空态及登录按钮/开关。
- 主按钮实际计算颜色为 #9333EA / #FFFFFF；草稿弹窗在 Portal 中正确继承深色主题。保存并继续、页签切换通过；登录主按钮键盘焦点可见。
- 工作台使用空片段示例，未触发真实 AI、上传或历史版本替换；这些业务逻辑未改变，已有自动测试保持通过。本次未提交、推送或发布。

#### 媒体卡片描边层

媒体 hover / active 描边使用位于子图片上方的 1px 独立伪元素层，禁止仅使用父元素内侧阴影。描边继承卡片圆角，不占布局空间、不拦截点击；键盘焦点外圈独立保留 2px。

版本卡片由最外层绘制描边，覆盖图片与底部版本标签；详情和全部版本弹窗复用 VersionImageCard。悬停/按下仅由预览按钮触发，不把切换按钮的禁用状态当成整个卡片禁用。预览键盘焦点以外层 2px 内描边显示，避免被卡片 overflow 裁切；当前版本选中外圈独立保留。

Tooltip 箭头使用组件原生三角与定位，不额外旋转或平移。自定义背景通过 `--tooltip-background` 同步箭头填色，默认与触发按钮间隔 6px；侧栏能力说明采用深灰背景，不出现独立紫色菱形。

AI 制剧项目列表仅由外层项目卡片提供 1px 品牌色 hover 边框，封面不重复绘制媒体描边；封面保留手形光标和 2px 内侧键盘焦点提示，按下通过整卡边框变色反馈。封面、标题和菜单的点击行为不变，新建项目仍保留原有独立反馈。

侧栏账号入口使用头像在上、名称在下的紧凑布局，宽度受侧栏底部容器约束并保留左右 12px 留白；长名称单行省略，title 与可访问名称保留完整名称。hover/open 轮廓不得超出侧栏；不裁切整个侧栏，账号弹层仍向右展开。顶部账号入口保留原横向布局。

本集准备与全部资产统一使用整卡 hover 描边，包含图片、名称、描述及操作区。准备卡片使用现有 1px 外边框变色，不在图片内部再绘制第二圈，不改变布局；内部按钮仍独立操作，容器不新增点击事件或指针光标。键盘聚焦内部按钮时强调整卡边框，同时保留按钮焦点；精细指针设备启用 hover，减少动态效果时取消过渡。
