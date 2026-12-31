import { Camera, Film, Loader2, Pin, PinOff, Play, Scissors, X } from "lucide-react";

import type { Storyboard, StoryboardMediaGeneration } from "../../api";
import { SceneCostLabel } from "../../components/cost/SceneCostLabel";
import { SignedImage, SignedVideo } from "../../components/media/SignedMedia";
import { GENERATION_STATUS, VIDEO_MODEL } from "../../constants/domain";
import {
  getGenerationPreviewSrc,
  getStoryboardPreviewSrc,
  getStoryboardVideoPreviewSrc,
  VIDEO_MODEL_OPTIONS,
} from "./Workspace.helpers";
import styles from "./Workspace.module.scss";

type WorkspacePreviewStageProps = {
  selectedShot: Storyboard | null;
  isEpisodeRailCollapsed: boolean;
  currentVideoGeneration: StoryboardMediaGeneration | null;
  timeoutVideoGeneration: StoryboardMediaGeneration | null;
  isResumingVideo: boolean;
  onResumeVideo: (generationId: number) => void;
  setFrameExtractionGeneration: (generation: StoryboardMediaGeneration | null) => void;
  videoGenerations: StoryboardMediaGeneration[];
  activeMediaActionKey: string | null;
  handleSetCurrentGeneration: (generation: StoryboardMediaGeneration) => void;
  handleTogglePinGeneration: (generation: StoryboardMediaGeneration) => void;
  handleRequestDeleteGeneration: (generation: StoryboardMediaGeneration) => void;
};

export function WorkspacePreviewStage({
  selectedShot,
  isEpisodeRailCollapsed,
  currentVideoGeneration,
  timeoutVideoGeneration,
  isResumingVideo,
  onResumeVideo,
  setFrameExtractionGeneration,
  videoGenerations,
  activeMediaActionKey,
  handleSetCurrentGeneration,
  handleTogglePinGeneration,
  handleRequestDeleteGeneration,
}: WorkspacePreviewStageProps) {
  const failure =
    selectedShot?.video_status === GENERATION_STATUS.FAILED ? selectedShot.video_error : undefined;
  const lastAttempt = videoGenerations.reduce<StoryboardMediaGeneration | undefined>(
    (latest, item) => (!latest || item.id > latest.id ? item : latest),
    undefined,
  );
  const failedModel =
    failure &&
    lastAttempt?.status === GENERATION_STATUS.FAILED &&
    lastAttempt.error_message === failure
      ? lastAttempt.model
      : undefined;
  const modelName =
    failedModel === VIDEO_MODEL.WAN_2_7_I2V
      ? "万相 2.7"
      : (VIDEO_MODEL_OPTIONS.find((item) => item.value === failedModel)?.label ?? failedModel);
  return (
    <main
      className={
        isEpisodeRailCollapsed
          ? `storyboard-center-stage ${styles.centerStageCollapsed}`
          : `storyboard-center-stage ${styles.centerStage}`
      }
    >
      <div className={styles.previewStage}>
        {selectedShot ? (
          <div className={styles.previewContainer}>
            {selectedShot.video_status === GENERATION_STATUS.GENERATING ? (
              <div className={`storyboard-media-frame ${styles.generatingPreview}`}>
                <Loader2 className={styles.previewLoadingIcon} />
                <span className={styles.generatingText}>
                  {selectedShot.local_video_job?.disconnected
                    ? "本地电脑连接中断，等待恢复"
                    : selectedShot.local_video_job?.status === "queued"
                      ? "等待本地电脑领取任务"
                      : selectedShot.local_video_job?.status === "uploading"
                        ? "视频上传中"
                        : "视频生成中，状态会自动刷新"}
                </span>
              </div>
            ) : getStoryboardVideoPreviewSrc(selectedShot) ? (
              <div className={`storyboard-media-frame ${styles.videoPreview}`}>
                <SignedVideo
                  key={getStoryboardVideoPreviewSrc(selectedShot)}
                  src={getStoryboardVideoPreviewSrc(selectedShot)}
                  controls
                  playsInline
                  className={styles.video}
                />
                {currentVideoGeneration ? (
                  <button
                    type="button"
                    className={styles.extractButton}
                    onClick={() => setFrameExtractionGeneration(currentVideoGeneration)}
                  >
                    <Scissors className={styles.actionIcon} /> 截取
                  </button>
                ) : null}
              </div>
            ) : (
              <div className={`storyboard-media-frame ${styles.emptyVideoPreview}`}>
                {getStoryboardPreviewSrc(selectedShot) ? (
                  <SignedImage
                    src={getStoryboardPreviewSrc(selectedShot)}
                    alt=""
                    className={styles.coverBackdrop}
                  />
                ) : null}
                <div className={styles.playPlaceholder}>
                  <Play className={styles.playPlaceholderIcon} />
                </div>
                <span className={styles.emptyVideoText}>点击右侧“生视频”开始生成</span>
              </div>
            )}

            {selectedShot.local_video_job &&
            (selectedShot.local_video_job.disconnected ||
              selectedShot.video_status === GENERATION_STATUS.FAILED) ? (
              <button
                type="button"
                className={styles.videoTimeoutAction}
                onClick={() => onResumeVideo(0)}
                title="重新提交将作废旧任务"
              >
                重新提交本地任务
              </button>
            ) : null}
            {failure ? (
              <div className={styles.videoError}>
                <div className={styles.videoErrorTitle}>
                  上次视频生成失败{modelName && ` · ${modelName}`}
                </div>
                <div className={styles.videoErrorMessage}>
                  {/free quota exhausted/i.test(failure)
                    ? "该模型免费额度已用完，请等待额度恢复或选择有免费额度的模型。"
                    : failure}
                </div>
              </div>
            ) : null}

            {selectedShot.video_status === GENERATION_STATUS.TIMEOUT ? (
              <div className={styles.videoError}>
                <div className={styles.videoErrorTitle}>视频生成超时，任务可能仍在云端执行</div>
                {selectedShot.video_error ? (
                  <div className={styles.videoErrorMessage}>{selectedShot.video_error}</div>
                ) : null}
                {timeoutVideoGeneration ? (
                  <button
                    type="button"
                    className={styles.videoTimeoutAction}
                    disabled={isResumingVideo}
                    onClick={() => onResumeVideo(timeoutVideoGeneration.id)}
                  >
                    {isResumingVideo ? "正在继续等待…" : "继续等待任务结果"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className={styles.emptySelection}>
            <Camera className={styles.emptySelectionIcon} />
            <p className={styles.emptySelectionText}>从左侧选择一个片段</p>
          </div>
        )}
      </div>

      <div className={styles.history}>
        <div className={styles.historyTitle}>
          History{" "}
          {selectedShot && (
            <SceneCostLabel
              sceneId={selectedShot.scene_id}
              revision={videoGenerations.map((item) => `${item.id}:${item.status}`).join(",")}
            />
          )}
        </div>
        <div className={styles.historyList}>
          {videoGenerations.map((generation, index) => (
            <div
              key={generation.id}
              className={generation.is_current ? styles.historyItemCurrent : styles.historyItem}
            >
              {getGenerationPreviewSrc(generation) ? (
                <SignedVideo
                  src={getGenerationPreviewSrc(generation)}
                  muted
                  className={styles.historyVideo}
                />
              ) : (
                <div className={styles.historyStatus}>{generation.status}</div>
              )}
              <button
                type="button"
                className={styles.historyVersionButton}
                onClick={() => void handleSetCurrentGeneration(generation)}
                disabled={
                  generation.is_current ||
                  generation.status !== GENERATION_STATUS.SUCCEEDED ||
                  !generation.result_url ||
                  activeMediaActionKey === "set-current:" + generation.id
                }
                title={
                  generation.status !== GENERATION_STATUS.SUCCEEDED || !generation.result_url
                    ? "该版本未生成成功，不能切换"
                    : generation.is_current
                      ? "当前版本"
                      : "设为当前版本"
                }
              >
                {generation.status === GENERATION_STATUS.SUCCEEDED
                  ? `v${videoGenerations.length - index}`
                  : generation.status === GENERATION_STATUS.FAILED
                    ? "失败"
                    : "生成中"}
              </button>
              {generation.status === GENERATION_STATUS.SUCCEEDED && generation.result_url ? (
                <button
                  type="button"
                  className={styles.historyExtractButton}
                  onClick={() => setFrameExtractionGeneration(generation)}
                  aria-label="从该视频版本截取图片或视频"
                  title="截取图片或视频"
                >
                  <Scissors className={styles.historyIcon} />
                </button>
              ) : null}
              {generation.extracted_frames?.length ? (
                <span className={styles.extractedFrameCount}>
                  {generation.extracted_frames.length} 帧
                </span>
              ) : null}
              <button
                type="button"
                className={
                  generation.is_pinned ? styles.historyPinButtonPinned : styles.historyPinButton
                }
                onClick={() => void handleTogglePinGeneration(generation)}
                disabled={activeMediaActionKey === "pin:" + generation.id}
                aria-label={generation.is_pinned ? "取消钉住历史版本" : "钉住历史版本"}
                title={
                  generation.is_pinned
                    ? "已钉住，不会被自动清理，点击取消钉住"
                    : "钉住此版本：历史最多保留 10 条，钉住后超出也不清理"
                }
              >
                {generation.is_pinned ? (
                  <PinOff className={styles.historyIcon} />
                ) : (
                  <Pin className={styles.historyIcon} />
                )}
              </button>
              <button
                type="button"
                className={styles.historyDeleteButton}
                onClick={() => handleRequestDeleteGeneration(generation)}
                aria-label="删除历史版本"
              >
                <X className={styles.historyIcon} />
              </button>
            </div>
          ))}
          {!videoGenerations.length ? (
            <div className={styles.historyEmpty}>
              <div className={styles.historyEmptyIcon} aria-hidden="true">
                <Film />
              </div>
              <div className={styles.historyEmptyCopy}>
                <p className={styles.historyEmptyTitle}>还没有视频历史版本</p>
                <p className={styles.historyEmptyDescription}>生成视频后，历史版本会显示在这里。</p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </main>
  );
}
