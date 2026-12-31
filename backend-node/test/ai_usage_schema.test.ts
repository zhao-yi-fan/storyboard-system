import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { describe, it } from 'mocha';

// @ts-expect-error: tests execute as ESM while tsc assumes CJS
const cjsRequire = createRequire(import.meta.url);
const { ensureAiUsageSchema } = cjsRequire('../app/lib/ai_usage_schema');
const { runSchemaSteps } = cjsRequire('../app/lib/schema_migrations');

describe('AI usage schema', () => {
  it('creates nullable pricing and task uniqueness and registers an idempotent step', async () => {
    const statements: string[] = [];
    let applied = false;
    const pool = {
      async query(sql: string) {
        statements.push(sql);
        return [
          sql.includes('FROM schema_migrations') && applied ? [{ status: 'applied' }] : [],
          null,
        ];
      },
      async execute(sql: string) {
        if (sql.includes("'applied'")) applied = true;
        return [{ affectedRows: 1 }, null];
      },
    };
    const steps = [{ name: 'ai_usage_records', ensure: ensureAiUsageSchema }];
    await runSchemaSteps(pool, steps);
    await runSchemaSteps(pool, steps);
    const creates = statements.filter((sql) => sql.includes('CREATE TABLE'));
    assert.equal(creates.length, 1);
    assert.match(creates[0], /UNIQUE KEY uk_ai_usage_provider_task \(provider, provider_task_id\)/);
    assert.match(creates[0], /estimated_cost DECIMAL\(14,6\) NULL/);
    assert.match(creates[0], /provider_task_id VARCHAR\(191\) NULL/);
  });
});
