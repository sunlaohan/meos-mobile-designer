import fs from 'node:fs/promises';
import path from 'node:path';
import { AiError } from './ai-core.mjs';
import { createDesignerAiService } from './ai-providers.mjs';

export function deployedAiService(env) {
  let service;
  return async () => {
    if (service) return service;
    const pack = JSON.parse(await fs.readFile(path.join(process.cwd(), 'server/deploy-assets.json'), 'utf8'));
    service = createDesignerAiService(env, {
      catalog: pack.catalog,
      loadSkill: async () => pack.skill,
      loadComponentDocs: async types => types.map(type => {
        if (!Object.hasOwn(pack.components, type)) throw new AiError('生成所需的组件文档不存在。');
        return pack.components[type];
      }).join('\n\n'),
    });
    return service;
  };
}
