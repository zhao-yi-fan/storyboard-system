## ADDED Requirements

### Requirement: 可追溯的规格变更

项目 MUST 使用 OpenSpec 当前能力规格与独立变更记录。高影响代码变更 MUST 由同次 diff 中 impact.json 精确关联能力增量，或提供有分类、原因和精确文件清单的豁免。

#### Scenario: 修改无关规格

- **WHEN** 业务文件变更只有无关规格更新
- **THEN** 检查失败并列出未关联文件

#### Scenario: 完成并归档变更

- **WHEN** 任务全部完成并记录验证后执行归档
- **THEN** 当前规格同步更新且归档保留提案、设计、任务、增量和验证证据
