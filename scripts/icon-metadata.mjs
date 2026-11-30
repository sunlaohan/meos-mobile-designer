// The documentation classifies the original glyphs. These additions belong to
// the library's newer iconfont export and have been checked against its glyphs.
const additionalFilled = new Set([
  'app-close', 'app-more', 'left', 'mic', 'minus-fill',
  'nav-app', 'nav-massage', 'nav-me', 'nav-todo', 'radio',
  'trangle-down', 'trangle-right', 'warn', 'word-edit',
]);

export function classifyIconStyles(names, config, gifs) {
  const filled = new Set([...config.filled, ...additionalFilled]);
  return Object.fromEntries([...names].sort().map(name => [
    name,
    Object.hasOwn(gifs, name) ? 'animated' : filled.has(name) ? 'filled' : 'outline',
  ]));
}
