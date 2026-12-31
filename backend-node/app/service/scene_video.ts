'use strict';
import { previewUsageCost, resolveUsageModel } from '../lib/ai_usage_cost';
import { trackUsage } from '../lib/ai_usage_tracking';

const Service = require('egg').Service;

const {
  sanitizeFileName,
  downloadAndStore,
  composeVideos,
  resolveMediaUrl,
} = require('../lib/media');
const {
  generateWanxVideo,
  generateSeedanceVideo,
  isVideoTimeoutError,
  pollSeedanceVideoTask,
  pollWanxVideoTask,
} = require('../lib/ai_clients');
const {
  assertCompositePromptLength,
  buildCompositeVideoPrompt,
} = require('../lib/composite_prompt');
const { parseMediaGenerationMeta } = require('../lib/media_generation_meta');
import type { AssetEntity, SceneVideoPreview } from '../lib/entity';
const { GENERATION_STATUS, MEDIA_TYPE, VIDEO_MODEL } = require('../lib/domain_constants');
const { DEFAULT_LOCAL_WORKER } = require('../../config/shared/constants');

class SceneVideoService extends Service {
  async previewVideoGeneration(
    id: number,
    selectedModel: string,
    duration: number | null,
    useFirstFrameRaw: boolean,
    resolutionRaw: string,
    aspectRatioRaw: string,
    generateAudioRaw: boolean,
  ) {
    const scene = await this.ctx.service.scene.findById(id);
    if (!scene) throw new Error('scene not found');
    const prompt = assertCompositePromptLength(scene.prompt || '');
    if (!prompt) throw new Error('片段 Prompt 不能为空');
    const helper = this.ctx.service.storyboardReference;
    const model = String(selectedModel || '').trim() || VIDEO_MODEL.SEEDANCE_2;
    if (!helper.supportedVideoModels().has(model)) throw new Error('unsupported video model');
    const selectedDuration = helper.normalizeVideoDuration(
      model,
      duration ?? (model === VIDEO_MODEL.MINIMAX_H3_LOCAL ? undefined : scene.generation_duration),
    );
    const useFirstFrame = helper.parseUseFirstFrame(useFirstFrameRaw);
    const aspectRatio = helper.normalizeVideoAspectRatio(model, aspectRatioRaw);
    const resolution = helper.normalizeVideoResolution(model, resolutionRaw);
    const audio = helper.parseGenerateAudio(generateAudioRaw);
    if (!helper.isSeedanceVideoModel(model) && !audio) {
      throw new Error('当前视频模型仅支持有声输出');
    }
    const sourceImageUrl =
      useFirstFrame && scene.cover_url ? resolveMediaUrl(this.app, scene.cover_url) : '';
    const { references: baseReferences, missing } = await helper.selectVideoReferenceImages(
      scene,
      scene,
    );
    const boundReferences = [
      ...baseReferences,
      ...this.ctx.service.sceneReference.buildVideoFrameReferences(
        scene.video_frame_references || [],
      ),
    ];
    const references = useFirstFrame ? [] : boundReferences;
    const omittedReferences = useFirstFrame ? boundReferences : [];
    const visualInputCount = useFirstFrame ? 1 : references.length;
    const audioSummary =
      (helper.isSeedanceVideoModel(model) || model === VIDEO_MODEL.MINIMAX_H3_LOCAL) &&
      audio &&
      !useFirstFrame
        ? await helper.selectVideoAudioReferences(
            scene,
            visualInputCount > 0,
            model === VIDEO_MODEL.MINIMAX_H3_LOCAL,
          )
        : { references: [], missing: [], totalDuration: 0, blockingReasons: [], limits: null };
    const blockingReasons = [...audioSummary.blockingReasons];
    if (model === VIDEO_MODEL.MINIMAX_H3_LOCAL) {
      if (
        (scene.assets || []).some(
          (asset: AssetEntity) =>
            /video|视频/i.test(asset.type || '') ||
            ['mp4', 'mov', 'webm', 'mkv'].includes(helper.getAssetFileExtension(asset)),
        )
      ) {
        blockingReasons.push('本地 H3 暂不支持原始视频参考，请先抽帧后绑定图片');
      }
      if (references.length > DEFAULT_LOCAL_WORKER.MAX_REFERENCE_IMAGES)
        blockingReasons.push(
          `本地 H3 最多支持 ${DEFAULT_LOCAL_WORKER.MAX_REFERENCE_IMAGES} 张参考图，当前为 ${references.length} 张`,
        );
      const cfg = this.app.config.storyboard;
      if (String(cfg.localWorkerKey || '').length < 32 || !cfg.localWorkerOwnerId)
        blockingReasons.push('本地生成服务尚未配置');
    }
    if (helper.isSeedanceVideoModel(model) && visualInputCount > 9) {
      blockingReasons.push(
        `Seedance 2.0 首帧与参考图合计最多支持 9 张，当前为 ${visualInputCount} 张`,
      );
    }
    let finalPrompt = buildCompositeVideoPrompt(prompt, { audio, useFirstFrame });
    if (model === VIDEO_MODEL.MINIMAX_H3_LOCAL && !useFirstFrame) {
      const labels = [
        ...references.map((item: any, index: number) => `<Picture ${index + 1}>: ${item.name}`),
        ...audioSummary.references.map(
          (item: any, index: number) => `<Audio ${index + 1}>: ${item.name} 的音色参考`,
        ),
      ];
      if (labels.length) finalPrompt += `\n参考素材对应关系：\n${labels.join('\n')}`;
    }
    return {
      ...previewUsageCost(
        resolveUsageModel(
          this.app.config.storyboard,
          model,
          this.ctx.service.storyboardReference.isSeedanceVideoModel(model) ? 'ark' : 'dashscope',
          useFirstFrame,
        ),
        selectedDuration,
        resolution,
      ),
      prompt_mode: 'composite',
      model,
      duration: selectedDuration,
      resolution,
      aspect_ratio: aspectRatio,
      audio,
      use_first_frame: useFirstFrame,
      media_input_mode: useFirstFrame
        ? 'first_frame'
        : references.length
          ? 'reference_media'
          : 'text',
      source_image_url: sourceImageUrl,
      source_image_status: !useFirstFrame
        ? 'not-required'
        : sourceImageUrl
          ? 'existing-cover'
          : 'will-generate-cover',
      will_generate_cover: useFirstFrame && !sourceImageUrl,
      reference_images: references,
      omitted_reference_images: omittedReferences,
      missing_references: missing,
      audio_reference_assets: audioSummary.references,
      missing_audio_references: audioSummary.missing,
      audio_reference_total_duration: audioSummary.totalDuration,
      audio_reference_limits: audioSummary.limits,
      blocking_reasons: blockingReasons,
      fields: {
        scene_title: scene.title,
        content: prompt,
        characters: scene.character_names || [],
      },
      video_fields: { duration: selectedDuration },
      template: 'composite-raw',
      prompt_blueprint: null,
      prompt_display_blocks: [],
      prompt_display_tokens: [{ type: 'text', text: finalPrompt }],
      final_prompt: finalPrompt,
    };
  }

  async generateVideo(
    id: number,
    model: string,
    duration: number,
    useFirstFrame: boolean,
    resolution: string,
    aspectRatio: string,
    generateAudio: boolean,
  ) {
    const preview = await this.previewVideoGeneration(
      id,
      model,
      duration,
      useFirstFrame,
      resolution,
      aspectRatio,
      generateAudio,
    );
    if (preview.blocking_reasons.length) throw new Error(preview.blocking_reasons.join('；'));
    const current = await this.ctx.service.scene.findById(id);
    if (!current) throw new Error('scene not found');
    if (preview.model === VIDEO_MODEL.MINIMAX_H3_LOCAL) {
      return this.ctx.service.localVideoJob.create(id, preview);
    }
    // 原子抢占：并发双击只有一笔能把状态翻成 generating，
    // 输家直接返回现状（前端轮询继续等赢家的任务），不建新任务。
    const [claim] = await this.app.mysqlPool.execute(
      'UPDATE scenes SET generation_duration = ?, video_status = ?, video_error = ? WHERE id = ? AND deleted_at IS NULL AND video_status != ?',
      [preview.duration, GENERATION_STATUS.GENERATING, '', id, GENERATION_STATUS.GENERATING],
    );
    if (!claim.affectedRows) {
      const latest = await this.ctx.service.scene.findById(id);
      if (!latest) throw new Error('scene not found');
      return { scene_id: id, scene: latest };
    }
    let generation;
    try {
      generation = await this.ctx.service.sceneMediaGeneration.create({
        scene_id: id,
        media_type: MEDIA_TYPE.VIDEO,
        model: preview.model,
        status: GENERATION_STATUS.GENERATING,
        source_url: preview.use_first_frame ? current.cover_url || null : null,
        meta_json: JSON.stringify({
          prompt_mode: 'composite',
          aspect_ratio: preview.aspect_ratio,
          resolution: preview.resolution,
          duration: preview.duration,
          audio: preview.audio,
          use_first_frame: preview.use_first_frame,
          reference_image_count: preview.reference_images.length,
          audio_reference_count: preview.audio_reference_assets.length,
        }),
      });
    } catch (error) {
      // 建 generation 行失败：把抢占回滚成失败态，避免烂在 generating 无人认领。
      await this.app.mysqlPool.execute(
        'UPDATE scenes SET video_status = ?, video_error = ? WHERE id = ?',
        [GENERATION_STATUS.FAILED, (error as Error).message, id],
      );
      throw error;
    }
    void this.generateVideoAsync(id, preview, generation.id).catch((error: unknown) =>
      this.ctx.logger.error(error),
    );
    return { scene_id: id, scene: await this.ctx.service.scene.findById(id) };
  }

  async generateVideoAsync(id: number, preview: SceneVideoPreview, generationId: number) {
    let scene = await this.ctx.service.scene.findById(id);
    if (!scene) throw new Error('scene not found');
    try {
      if (preview.use_first_frame && !scene.cover_url) {
        await this.ctx.service.sceneCover.generateCover(id, '', false);
        scene = await this.ctx.service.scene.findById(id);
        if (!scene) throw new Error('scene not found');
      }
      const imageInput = preview.use_first_frame ? resolveMediaUrl(this.app, scene.cover_url) : '';
      if (preview.use_first_frame && !imageInput) {
        throw new Error('片段首帧不可用，无法生成视频');
      }
      const result = this.ctx.service.storyboardReference.isSeedanceVideoModel(preview.model)
        ? await trackUsage(
            this.ctx,
            {
              target_type: 'scene',
              target_id: id,
              capability: 'video',
              purpose: 'scene_video',
              provider: 'ark',
              model: preview.model,
              generation_id: generationId,
              request_params: {
                duration: preview.duration,
                resolution: preview.resolution,
                use_first_frame: preview.use_first_frame,
              },
            },
            async (hooks) =>
              generateSeedanceVideo(
                this.app,
                preview.final_prompt,
                imageInput,
                preview.duration,
                preview.use_first_frame,
                preview.reference_images.map((item) => item.url),
                preview.audio_reference_assets.map((item) => item.url),
                preview.resolution,
                preview.aspect_ratio,
                preview.audio,
                {
                  ...hooks,
                  onTaskCreated: async (taskId: string) => {
                    await hooks.onTaskCreated?.(taskId);
                    const currentGeneration =
                      await this.ctx.service.sceneMediaGeneration.findById(generationId);
                    await this.ctx.service.sceneMediaGeneration.update(generationId, {
                      meta_json: {
                        ...parseMediaGenerationMeta(currentGeneration?.meta_json),
                        provider_task_id: taskId,
                      },
                    });
                  },
                },
              ),
          )
        : await trackUsage(
            this.ctx,
            {
              target_type: 'scene',
              target_id: id,
              capability: 'video',
              purpose: 'scene_video',
              provider: 'dashscope',
              model: preview.model,
              generation_id: generationId,
              request_params: {
                duration: preview.duration,
                resolution: preview.resolution,
                use_first_frame: preview.use_first_frame,
              },
            },
            async (hooks) =>
              generateWanxVideo(
                this.app,
                preview.final_prompt,
                imageInput,
                preview.model,
                preview.duration,
                preview.use_first_frame,
                {
                  ...hooks,
                  onTaskCreated: async (taskId: string) => {
                    await hooks.onTaskCreated?.(taskId);
                    const currentGeneration =
                      await this.ctx.service.sceneMediaGeneration.findById(generationId);
                    await this.ctx.service.sceneMediaGeneration.update(generationId, {
                      meta_json: {
                        ...parseMediaGenerationMeta(currentGeneration?.meta_json),
                        provider_task_id: taskId,
                      },
                    });
                  },
                },
              ),
          );
      await this.applySucceededVideoGeneration(
        id,
        generationId,
        scene,
        preview.use_first_frame ? scene.cover_url : '',
        result,
      );
    } catch (error) {
      if (isVideoTimeoutError(error)) {
        // 超时不等于失败：云端任务可能仍在执行并最终成功。
        // 落 timeout 态保留续查通道，不清空已有可播放地址。
        await this.ctx.service.scene.update(id, {
          video_status: GENERATION_STATUS.TIMEOUT,
          video_error: (error as Error).message,
        });
        await this.ctx.service.sceneMediaGeneration.update(generationId, {
          status: GENERATION_STATUS.TIMEOUT,
          error_message: (error as Error).message,
        });
        return;
      }
      await this.ctx.service.scene.update(id, {
        video_url: '',
        video_preview_url: '',
        video_poster_url: '',
        video_status: GENERATION_STATUS.FAILED,
        video_error: (error as Error).message,
      });
      await this.ctx.service.sceneMediaGeneration.update(generationId, {
        status: GENERATION_STATUS.FAILED,
        error_message: (error as Error).message,
      });
      throw error;
    }
  }

  /**
   * 落库一次成功的场景视频（含下载、海报、置顶），供初次生成与超时续查共用。
   * @param {number} id 场景 id，例如 `21`。
   * @param {number} generationId 场景视频生成记录 id。
   * @param {object} scene 场景对象。
   * @param {string} sourceUrl 首帧来源地址，文生视频时传空串。
   * @param {{ videoUrl: string; duration: number; taskId?: string }} result 云端终态结果。
   * @returns {Promise<void>} 无返回。
   */
  async applySucceededVideoGeneration(
    id: number,
    generationId: number,
    scene: { cover_url?: string },
    sourceUrl: string,
    result: { videoUrl: string; duration: number; taskId?: string },
  ) {
    const filename = `${sanitizeFileName(`scene-${id}`)}-${Date.now()}.mp4`;
    const stored = await downloadAndStore(
      this.app,
      result.videoUrl,
      'scene-videos',
      filename,
      'video/mp4',
    );
    await this.ctx.service.scene.update(id, {
      video_url: stored.publicPath,
      video_preview_url: stored.publicPath,
      video_status: GENERATION_STATUS.SUCCEEDED,
      video_error: '',
      video_duration: result.duration,
      generation_duration: result.duration,
    });
    await this.ctx.service.sceneMediaGeneration.update(generationId, {
      status: GENERATION_STATUS.SUCCEEDED,
      result_url: stored.publicPath,
      preview_url: stored.publicPath,
      source_url: sourceUrl,
      error_message: null,
      meta_json: {
        ...parseMediaGenerationMeta(
          (await this.ctx.service.sceneMediaGeneration.findById(generationId))?.meta_json,
        ),
        provider_task_id: result.taskId || undefined,
      },
    });
    const completedGeneration = await this.ctx.service.sceneMediaGeneration.findById(generationId);
    const posterUrl = await this.ctx.service.sceneVideoPoster.ensureBestEffort(
      completedGeneration,
      stored.localPath,
    );
    await this.ctx.service.scene.update(id, { video_poster_url: posterUrl });
    await this.ctx.service.sceneMediaGeneration.markCurrent(id, MEDIA_TYPE.VIDEO, generationId);
  }

  /**
   * 凭已持久化的云端任务 ID 续查超时任务到终态（超时恢复通道）。
   * 只接受 timeout 态的记录；generating 表示后台仍在等待，直接返回现状。
   * @param {number} id 场景 id，例如 `21`。
   * @param {number} [generationId] 生成记录 id，不传则取最近一条视频记录。
   * @returns {Promise<object>} 更新后的场景对象。
   * @example
   * POST /api/scenes/21/resume-video { "generation_id": 88 }
   * // => { id: 21, video_status: "succeeded", ... }
   */
  async resumeVideoGeneration(id: number, generationId?: number) {
    const scene = await this.ctx.service.scene.findById(id);
    if (!scene) throw new Error('scene not found');
    const generation = generationId
      ? await this.ctx.service.sceneMediaGeneration.findById(generationId)
      : (await this.ctx.service.sceneMediaGeneration.listBySceneId(id)).find(
          (item: { media_type?: string }) => item.media_type === MEDIA_TYPE.VIDEO,
        );
    if (!generation || generation.media_type !== MEDIA_TYPE.VIDEO) {
      throw new Error('没有可继续等待的视频任务');
    }
    if (generation.status === GENERATION_STATUS.GENERATING) {
      return { scene: await this.ctx.service.scene.findById(id), resumed: false };
    }
    if (generation.status !== GENERATION_STATUS.TIMEOUT) {
      throw new Error('该任务不在可继续等待状态');
    }
    const meta = parseMediaGenerationMeta(generation.meta_json);
    const taskId = typeof meta.provider_task_id === 'string' ? meta.provider_task_id : '';
    if (!taskId) {
      throw new Error('该任务缺少云端任务 ID，无法继续等待，请重新生成');
    }
    await this.ctx.service.scene.update(id, {
      video_status: GENERATION_STATUS.GENERATING,
      video_error: '',
    });
    await this.ctx.service.sceneMediaGeneration.update(generation.id, {
      status: GENERATION_STATUS.GENERATING,
      error_message: null,
    });
    try {
      const result = this.ctx.service.storyboardReference.isSeedanceVideoModel(generation.model)
        ? await trackUsage(
            this.ctx,
            {
              target_type: 'scene',
              target_id: id,
              capability: 'video',
              purpose: 'scene_video',
              provider: 'ark',
              model: generation.model,
              generation_id: generation.id,
              request_params: meta,
            },
            async (hooks) => pollSeedanceVideoTask(this.app, taskId, hooks),
            taskId,
          )
        : await trackUsage(
            this.ctx,
            {
              target_type: 'scene',
              target_id: id,
              capability: 'video',
              purpose: 'scene_video',
              provider: 'dashscope',
              model: generation.model,
              generation_id: generation.id,
              request_params: meta,
            },
            async (hooks) => pollWanxVideoTask(this.app, taskId, hooks),
            taskId,
          );
      await this.applySucceededVideoGeneration(
        id,
        generation.id,
        scene,
        generation.source_url || '',
        result,
      );
    } catch (error) {
      if (isVideoTimeoutError(error)) {
        await this.ctx.service.scene.update(id, {
          video_status: GENERATION_STATUS.TIMEOUT,
          video_error: (error as Error).message,
        });
        await this.ctx.service.sceneMediaGeneration.update(generation.id, {
          status: GENERATION_STATUS.TIMEOUT,
          error_message: (error as Error).message,
        });
        return { scene: await this.ctx.service.scene.findById(id), resumed: false };
      }
      await this.ctx.service.scene.update(id, {
        video_url: '',
        video_preview_url: '',
        video_poster_url: '',
        video_status: GENERATION_STATUS.FAILED,
        video_error: (error as Error).message,
      });
      await this.ctx.service.sceneMediaGeneration.update(generation.id, {
        status: GENERATION_STATUS.FAILED,
        error_message: (error as Error).message,
      });
      throw error;
    }
    return { scene: await this.ctx.service.scene.findById(id), resumed: true };
  }

  /**
   * 合成场景视频。
   * @param {number} id 场景 id，例如 `21`。
   * @param {boolean} regenerate 已有视频时，是否强制重新合成。
   * @returns {Promise<object>} 更新后的场景对象。
   * @example
   * await service.composeVideo(21, true)
   * // => { id: 21, video_url: "/generated/scene-videos/scene-21-....mp4", video_status: "succeeded" }
   */
  async composeVideo(id: number, regenerate: boolean) {
    const scene = await this.ctx.service.scene.findById(id);
    if (!scene) {
      throw new Error('scene not found');
    }
    if (!regenerate && scene.video_url) {
      return scene;
    }
    const inputs = await this.ctx.service.storyboard.listSceneVideoInputs(id);
    if (!inputs.length) {
      throw new Error('当前场景没有可合成的视频镜头');
    }
    // 原子抢占：并发合成只有一笔能开工，输家直接返回进行中的现状。
    const [claim] = await this.app.mysqlPool.execute(
      'UPDATE scenes SET video_status = ?, video_error = ? WHERE id = ? AND deleted_at IS NULL AND video_status != ?',
      [GENERATION_STATUS.GENERATING, '', id, GENERATION_STATUS.GENERATING],
    );
    if (!claim.affectedRows) {
      const latest = await this.ctx.service.scene.findById(id);
      if (!latest) throw new Error('scene not found');
      return latest;
    }
    try {
      const filename = `${sanitizeFileName(`scene-${id}`)}-${Date.now()}.mp4`;
      const composed = await composeVideos(
        this.app,
        inputs.map((item: { source: string }) => item.source),
        'scene-videos',
        filename,
      );
      const nextScene = await this.ctx.service.scene.update(id, {
        video_url: composed.publicPath,
        video_preview_url: composed.previewPath,
        video_poster_url: '',
        video_status: GENERATION_STATUS.SUCCEEDED,
        video_error: '',
        video_duration: composed.duration,
      });
      const generation = await this.ctx.service.sceneMediaGeneration.create({
        scene_id: id,
        media_type: MEDIA_TYPE.VIDEO,
        model: 'legacy-ffmpeg-compose',
        status: GENERATION_STATUS.SUCCEEDED,
        result_url: composed.publicPath,
        preview_url: composed.previewPath,
        meta_json: JSON.stringify({
          source: 'legacy-storyboard-composition',
          input_count: inputs.length,
        }),
      });
      const posterUrl = await this.ctx.service.sceneVideoPoster.ensureBestEffort(generation);
      const sceneWithPoster = await this.ctx.service.scene.update(id, {
        video_poster_url: posterUrl,
      });
      await this.ctx.service.sceneMediaGeneration.markCurrent(id, MEDIA_TYPE.VIDEO, generation.id);
      return posterUrl ? sceneWithPoster : nextScene;
    } catch (error) {
      await this.ctx.service.scene.update(id, {
        video_status: GENERATION_STATUS.FAILED,
        video_error: (error as Error).message,
      });
      throw error;
    }
  }
}

module.exports = SceneVideoService;
