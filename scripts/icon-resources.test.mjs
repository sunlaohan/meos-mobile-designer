import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

test('本地组件样式中的图标字体均能通过真实开发服务读取，不能被 SPA HTML 兜底掩盖', { timeout: 30000 }, async () => {
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'compose-icon-resources-'));
  const libraryRoot = await realpath('node_modules/meri-mobile');
  const server = await createServer({ cacheDir, logLevel: 'silent', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [process.cwd(), libraryRoot, cacheDir] } } });
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    const stylesheetUrl = `${origin}/@fs${libraryRoot}/lib/index.css?direct`;
    const response = await fetch(stylesheetUrl);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/css/);
    const css = await response.text();
    assert.match(css, /@font-face/);
    for (const icon of ['arrow', 'arrow-left', 'location-o']) assert.match(css, new RegExp(`\\.van-icon-${icon}:`));
    const urls = [...new Set([...css.matchAll(/url\(([^)]+)\)/g)].map(match => match[1].trim().replace(/^['"]|['"]$/g, '')).filter(url => /\.(woff2?|ttf)(?:\?|$)/.test(url)))];
    assert.ok(urls.length >= 3, '必须检查组件实际使用的 WOFF2、WOFF 和 TTF 资源');
    await Promise.all(urls.map(async url => {
      const fontUrl = new URL(url, stylesheetUrl);
      assert.equal(fontUrl.origin, origin, '图标字体应由本地服务提供');
      const font = await fetch(fontUrl);
      assert.equal(font.status, 200, fontUrl.pathname);
      const bytes = Buffer.from(await font.arrayBuffer());
      const signature = bytes.subarray(0, 4).toString('latin1');
      assert.ok(['wOF2', 'wOFF', '\x00\x01\x00\x00', 'OTTO'].includes(signature), `${fontUrl.pathname} 应返回字体二进制，而不是错误页或 HTML`);
      assert.ok(bytes.length > 1024, '字体资源不能是空文件');
    }));
  } finally {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
