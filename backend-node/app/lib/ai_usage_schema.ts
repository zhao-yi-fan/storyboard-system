'use strict';

type SchemaPool = { query(sql: string): Promise<unknown> };

export async function ensureAiUsageSchema(pool: SchemaPool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_usage_records (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      project_id BIGINT UNSIGNED NULL,
      scene_id BIGINT UNSIGNED NULL,
      generation_id BIGINT UNSIGNED NULL,
      target_type VARCHAR(64) NOT NULL,
      target_id BIGINT UNSIGNED NULL,
      capability VARCHAR(32) NOT NULL,
      purpose VARCHAR(64) NOT NULL,
      provider VARCHAR(64) NOT NULL,
      model VARCHAR(191) NOT NULL,
      provider_task_id VARCHAR(191) NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'generating',
      usage_unit VARCHAR(32) NULL,
      quantity DECIMAL(20,6) NULL,
      input_tokens BIGINT UNSIGNED NULL,
      output_tokens BIGINT UNSIGNED NULL,
      cached_input_tokens BIGINT UNSIGNED NULL,
      request_params_json JSON NULL,
      raw_usage_json JSON NULL,
      billable TINYINT(1) NOT NULL DEFAULT 1,
      unit_price JSON NULL,
      currency VARCHAR(8) NOT NULL DEFAULT 'CNY',
      estimated_cost DECIMAL(14,6) NULL,
      price_version VARCHAR(64) NOT NULL,
      cost_source VARCHAR(32) NOT NULL DEFAULT 'estimated',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_ai_usage_provider_task (provider, provider_task_id),
      KEY idx_ai_usage_user_created (user_id, created_at),
      KEY idx_ai_usage_project_created (project_id, created_at),
      KEY idx_ai_usage_scene (scene_id),
      KEY idx_ai_usage_generation (target_type, generation_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}
