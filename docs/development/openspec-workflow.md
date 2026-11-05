# OpenSpec 开发流程

工具固定为根目录开发依赖 OpenSpec 1.16.0，Node >=22.12.0 且 <23；使用 `npm ci` 安装，使用 `npx openspec`，不依赖全局版本。默认 schema 为官方 spec-driven，Codex 集成位于 `.agents/skills/`。

## 一次开发

1. 查 `openspec/specs/` 的当前能力和 `openspec/changes/` 的进行中变更；参考文档在 `docs/`。旧 `specs/` 不再接受新规格。
2. `npx openspec new change <name>`，或在 Codex 选择 openspec-propose。写 proposal、能力增量 specs、design、tasks。`npx openspec instructions <artifact> --change <name>` 获取官方模板要求。
3. 同目录增加 `impact.json`，填写 `{"files":["backend-node/app/service/scene.ts"],"capabilities":["video-production"],"reason":"说明本次行为变化"}`。files 必须列出本次 diff 实际改动的精确路径，包括删除/重命名前后的路径，禁止通配符。每项 capability 必须有同目录增量规格。仅更新无关规格不能通过。
4. 按 tasks 实现，及时记录 UI、API、持久化、异步状态、错误及恢复；运行最小相关检查。前端：typecheck、lint、build；Node 后端：typecheck、lint、test。
5. `npm run check:spec:working` 检查全部工作区；`npm run check:spec` 检查暂存区；`node scripts/check-spec-guard.mjs --base <base-revision>` 检查完整提交范围。所有入口先执行官方严格校验。
6. 完成后勾选 tasks，在 `validation.md` 记录命令、结果、手工验证及限制。`npx openspec archive <name> --yes` 同步当前规格并归档，再次运行检查。不要使用 skip-specs 或 no-validate 绕过业务规格同步。

## 关联与豁免

检查涵盖前端 src 和 Node app/config 的全部业务文件，测试文件自动排除。纯样式、文案、补测试或无行为变化重构，可在 `openspec/exemptions/<name>.json` 填写 `{"category":"refactor","reason":"解释为什么行为不变及验证方法","files":["实际改动路径"]}`。category 仅允许 style/copy/tests/refactor。豁免必须包含在同次 diff，审查者核实原因；不再支持 --allow-no-spec。

归档记录也能关联同次代码变更，但必须包含完整任务、验证记录与同步后的当前规格。JSON 关联不能证明代码语义正确，审查仍需确认 capability、场景与实际变更对应。每个 PR 更新关联文件，不能复用未修改的历史声明。

## 维护与恢复

`npm run check:spec:all` 全量格式校验；`npm run test:spec` 验证检查逻辑。CI 对整个 PR 及 main push 范围执行同样检查。升级 OpenSpec 必须单独变更，更新锁文件及生成的 Codex skills 后验证。

迁移映射见 openspec-migration-inventory.md。旧设计里的历史测试数量和手工验收是历史证据；待验收内容继续保留，不能自动视为通过。实现差异见 pending-spec-review 变更。尚未实现的历史建议保存在该变更中，不进入当前能力要求。
