import { AiError, createAiService } from './ai-core.mjs';
import { modelRequestTimeout } from './ai-limits.mjs';
import { DIRECT_DEEPSEEK_ID } from '../shared/ai-providers.mjs';

const directModel = { id: 'deepseek-flash', family: 'DeepSeek', vendor: 'DeepSeek 官方', supportsImages: true };
const directOption = { ...directModel, id: DIRECT_DEEPSEEK_ID, displayName: 'deepseek-flash（直连）', label: 'DeepSeek 直连', connection: 'direct' };

export function createDesignerAiService(environment, dependencies) {
  const common = { ...dependencies, timeout: modelRequestTimeout(environment) };
  const gateway = createAiService({ ...common,
    baseUrl: environment.DESIGNER_LLM_BASE_URL || 'https://sandbox.meos.center/bill-token-server/v1',
    apiKey: environment.DESIGNER_LLM_API_KEY || '',
    preferredModel: environment.DESIGNER_LLM_DEFAULT_MODEL || 'gemini-3.8-flash',
  });
  const direct = environment.DESIGNER_LLM_DEEPSEEK_API_KEY ? createAiService({ ...common,
    baseUrl: 'https://api.deepseek.com', apiKey: environment.DESIGNER_LLM_DEEPSEEK_API_KEY,
    preferredModel: directModel.id, modelList: [directModel],
  }) : null;
  return {
    async models(refresh = false, signal) {
      try {
        const result = await gateway.models(refresh, signal);
        return { ...result, models: [...result.models, ...(direct ? [directOption] : [])] };
      } catch (error) {
        if (!direct || signal?.aborted) throw error;
        return { models: [directOption], defaultModel: DIRECT_DEEPSEEK_ID,
          warnings: [`中转模型列表加载失败，已使用 DeepSeek 直连。${error instanceof AiError ? error.message : ''}`] };
      }
    },
    async generate(request, signal) {
      if (request?.model !== DIRECT_DEEPSEEK_ID) return gateway.generate(request, signal);
      if (!direct) throw new AiError('DeepSeek 直连尚未配置，请联系管理员。', 503, false);
      // Never send the public route alias or the gateway key to the provider.
      const result = await direct.generate({ ...request, model: directModel.id }, signal);
      for (const page of [result, ...(result.artboards || [])]) if (page.report?.generation) {
        page.report.generation.requestedModel = DIRECT_DEEPSEEK_ID;
        page.report.generation.connection = 'direct';
      }
      return result;
    },
  };
}
