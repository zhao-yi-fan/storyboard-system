# 验证记录

- `npm run test:spec`：9 项通过，覆盖无关规格、active/archived 关联、未完成归档、豁免、暂存/未暂存/未跟踪、删除与重命名、损坏 JSON、能力增量缺失、首次 CI 空树基准，以及真实 CLI 失败/成功退出码。
- `npm run lint:root`、`git diff --check`：通过。
- `npm run check:spec:working`、`npm run check:spec:all`：通过；归档后再次校验。
- 对照 Git HEAD 清点：45 份已跟踪旧文档全部登记去向；所有基线 implementation evidence 路径存在。
- 检查迁移后的 Markdown 文档相对链接：通过。原正文细节与历史验证限制保留。
- 静态证据：Node 认证及 auth_schema；资产快照事务和 missingOnly；片段生成的参考模式与 provider_task_id；视频 frames/clips/resume 路由、最短 4 秒裁剪；rate_limit 的滑动窗口；AI 配置和公共客户端模块。
- 明确修正：旧系统概览仍含 Go 栈，降为历史文档；视频截取 Scope 排除项与已实现接口矛盾，按实现修正。
- 业务代码与 schema 未改动，未运行无关前后端构建或业务集成测试；无部署、提交或付费调用。CI 工作流配置已更新，远程运行需推送后发生。
- 真实浏览器、生产媒体与旧记录待补验均未冒充通过，见 pending-spec-review active change；历史未来建议不作为现状基线。
- 新聊天入口验证：AGENTS → workflow → 当前能力/active change → tasks；CLI list/status 可读取进度。

归档演练实际完成：官方 archive 创建 specification-workflow 当前规格并移动变更到 archive。CLI 对新规格自动生成 Purpose 占位，已按官方提示补充实际用途并重新严格校验。
