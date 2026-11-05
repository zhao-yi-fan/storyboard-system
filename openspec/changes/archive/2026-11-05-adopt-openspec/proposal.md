## Why

原检查允许任意规格改动覆盖业务变更，存量文档混合现状、架构约束与历史验收资料。需要统一规格、独立变更与验证归档，确保新的开发聊天能够恢复上下文并追踪每次行为变化。

## What Changes

- 接入固定版本工具与 Codex 集成，迁移所有旧文档，增加关联检查和 CI。
- 不改变产品行为、业务接口或数据库，不修改 Go 后端。

## Capabilities

### New Capabilities

- `specification-workflow`: 规格、变更关联及归档规则。

### Modified Capabilities

无。

## Impact

根目录工具、文档、Codex skills 与 CI。业务代码不变。
