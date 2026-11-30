import { DIRECT_DEEPSEEK_ID } from '../../shared/ai-providers.mjs';
import type { AiModel, GeneratedPage, PageBuildRequest } from '../types';

export class GenerationFailure extends Error {
  constructor(message: string, public fallbackAllowed = false) { super(message); }
}
export interface GenerationFallback { sourceModel: string; targetModel: string; reason: string }

export async function generateWithFallback(request: PageBuildRequest, signal: AbortSignal, options: {
  models: readonly AiModel[];
  attempt: (request: PageBuildRequest, signal: AbortSignal) => Promise<GeneratedPage>;
  onFallback?: (event: GenerationFallback) => void;
}): Promise<GeneratedPage> {
  const snapshot = structuredClone(request);
  signal.throwIfAborted();
  try { return await options.attempt(snapshot, signal); }
  catch (error) {
    signal.throwIfAborted();
    const direct = options.models.find(model => model.id === DIRECT_DEEPSEEK_ID);
    if (!(error instanceof GenerationFailure) || !error.fallbackAllowed || !direct || snapshot.model === DIRECT_DEEPSEEK_ID
      || (snapshot.attachments?.some(item => item.kind === 'image') && !direct.supportsImages)) throw error;
    const fallback = { sourceModel: snapshot.model || '默认模型', targetModel: DIRECT_DEEPSEEK_ID, reason: error.message };
    options.onFallback?.(fallback);
    signal.throwIfAborted();
    // A single full attempt with identical inputs; never combine partial pages.
    try {
      const result = await options.attempt({ ...snapshot, model: DIRECT_DEEPSEEK_ID }, signal);
      signal.throwIfAborted();
      for (const page of [result, ...(result.artboards || [])]) if (page.report) {
        if (page.report.generation) page.report.generation.fallback = fallback;
        page.report.warnings.push(`原模型 ${fallback.sourceModel} 生成失败，已自动切换至 DeepSeek 直连完成生成。原因：${fallback.reason}`);
      }
      return result;
    } catch (retryError) {
      signal.throwIfAborted();
      throw new GenerationFailure(`原模型生成失败后已自动切换至 DeepSeek 直连，但直连重试也失败。原错误：${fallback.reason}；直连错误：${retryError instanceof Error ? retryError.message : '生成失败'}`);
    }
  }
}
