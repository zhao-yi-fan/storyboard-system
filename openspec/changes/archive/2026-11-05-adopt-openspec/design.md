## Context

存量文档按能力归组，架构与历史验收移入 docs，原文细节保留。旧系统概览不作为现状。

## Decisions

使用官方 spec-driven schema 和固定 CLI 1.16.0；impact.json 精确关联同次 diff 文件与能力增量。豁免要求分类与原因。归档要求 tasks 完成并提供 validation.md。

## Risks / Trade-offs

静态关联与 CLI 格式校验不能证明业务正确性，仍需场景审查与相关测试。旧文档待验收和已发现矛盾在 pending-spec-review 中追踪。

## Migration Plan

初始化、分类迁移、修复引用、接入检查与 CI、验证并归档。恢复时只撤回本次工具及文档修改。
