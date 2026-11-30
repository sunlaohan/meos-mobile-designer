import fs from 'node:fs/promises';
import { createAiDocumentation } from '../server/component-library.mjs';

// Snapshot only the component docs needed by the AI. Runtime never follows the local symlink.
const catalog = JSON.parse(await fs.readFile('server/component-catalog.json', 'utf8'));
const documentation = createAiDocumentation(catalog);
const skill = await documentation.loadSkill();
const components = Object.fromEntries(await Promise.all(catalog.components.map(async item => {
  return [item.type, await documentation.loadComponentDocs([item.type])];
})));
await fs.writeFile('server/deploy-assets.json', JSON.stringify({ catalog, skill, components }));
console.log(`Prepared Netlify AI documentation for ${catalog.components.length} components.`);
