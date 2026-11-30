import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { AiError } from './ai-core.mjs';

const require = createRequire(import.meta.url);
export const componentLibraryName = 'meri-mobile';

// Resolve the installed package, not a developer-specific checkout directory.
export function componentLibraryRoot() {
  return realpathSync(path.dirname(require.resolve(`${componentLibraryName}/package.json`)));
}

// Local AI and cloud packaging must read exactly the same Skill and component docs.
export function createAiDocumentation(catalog, libraryRoot = componentLibraryRoot()) {
  const skillRoot = path.join(libraryRoot, 'skills/use-meri-mobile');
  const files = [...new Set([...catalog.skill.sourceFiles, 'references/public-style-system.md', 'references/element-component-matching.md', 'references/business-component-catalog.md', 'references/component-catalog.md'])];
  async function required(filename) {
    try { return await fs.readFile(filename, 'utf8'); }
    catch (error) {
      if (['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) throw new AiError('组件库或 Skill 文档不可用，请检查 meri-mobile 安装并运行 pnpm generate:metadata。', 503);
      throw error;
    }
  }
  return {
    loadSkill: async () => (await Promise.all(files.map(async file => `FILE ${file}\n${await required(path.join(skillRoot, file))}`))).join('\n\n'),
    loadComponentDocs: async types => (await Promise.all(types.map(async type => {
      const component = catalog.components.find(item => item.type === type);
      if (!component) throw new AiError('组件目录已变更，请运行 pnpm generate:metadata 后重试。', 503);
      const folder = path.join(libraryRoot, 'src', component.docsPath);
      const readme = await required(path.join(folder, 'README.zh-CN.md'));
      const extra = await Promise.all(['demo/index.vue', 'types.ts', 'var.less'].map(async file => {
        try { return `FILE ${type}/${file}\n${await fs.readFile(path.join(folder, file), 'utf8')}`; }
        catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
      }));
      return `FILE ${type}/README.zh-CN.md\n${readme}\n${extra.join('\n')}`;
    }))).join('\n\n'),
  };
}
