import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { describe, it } from 'mocha';

// @ts-expect-error: tests execute as ESM while tsc assumes CJS
const cjsRequire = createRequire(import.meta.url);
const { extractProviderUsage, notifyProviderUsage } = cjsRequire('../app/lib/ai_client_http');

describe('provider usage parsing', () => {
  it('preserves raw cache accounting and missing quantities', () => {
    const usage = { prompt_tokens: 100, completion_tokens: 15, prompt_cache_hit_tokens: 30 };
    const result = extractProviderUsage('deepseek', { usage });
    assert.equal(result.input_tokens, 100);
    assert.equal(result.cached_input_tokens, 30);
    assert.equal(result.output_tokens, 15);
    assert.deepEqual(result.raw_usage, usage);
    assert.equal(extractProviderUsage('ark', {}).quantity, null);
  });
  it('reads provider video and image units without substituting requested duration', () => {
    assert.equal(
      extractProviderUsage('ark', { usage: { completion_tokens: 108900 } }).quantity,
      108900,
    );
    assert.equal(
      extractProviderUsage('ark', { usage: { generated_images: 1, completion_tokens: 123 } })
        .quantity,
      1,
    );
    assert.equal(
      extractProviderUsage('dashscope', { usage: { output_video_duration: 8 } }).quantity,
      8,
    );
    assert.equal(extractProviderUsage('dashscope', { usage: { duration: -1 } }).quantity, null);
  });
  it('isolates a throwing or rejected observer', async () => {
    await notifyProviderUsage('ark', {}, () => {
      throw new Error('observer');
    });
    await notifyProviderUsage('ark', {}, async () => {
      throw new Error('observer');
    });
  });
});

const { generateSeedreamImage } = cjsRequire('../app/lib/ai_clients');
const { requestDeepSeekText } = cjsRequire('../app/lib/deepseek');

describe('provider usage callbacks', () => {
  it('keeps existing image and text results while awaiting usage observers', async () => {
    const original = globalThis.fetch;
    const collected: unknown[] = [];
    try {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            data: [{ url: 'https://example.com/image.png' }],
            usage: { generated_images: 1, completion_tokens: 123 },
          }),
          { status: 200 },
        );
      const app = {
        config: {
          storyboard: {
            seedreamImageApiKey: 'test',
            seedreamImageBaseUrl: 'https://example.com',
            seedreamImageModel: 'test-model',
          },
        },
      };
      assert.equal(
        await generateSeedreamImage(app, 'prompt', [], {
          onUsage: async (usage: unknown) => {
            collected.push(usage);
          },
        }),
        'https://example.com/image.png',
      );
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'result' } }],
            usage: { prompt_tokens: 3, completion_tokens: 2, prompt_cache_hit_tokens: 1 },
          }),
          { status: 200 },
        );
      assert.equal(
        await requestDeepSeekText(
          { deepSeekApiKey: 'test', deepSeekBaseUrl: 'https://example.com', deepSeekModel: 'test' },
          { systemPrompt: '', userPrompt: '', onUsage: (usage: unknown) => collected.push(usage) },
        ),
        'result',
      );
      assert.equal(collected.length, 2);
    } finally {
      globalThis.fetch = original;
    }
  });
});
