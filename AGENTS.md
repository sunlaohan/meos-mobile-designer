# AGENTS.md — Compose（meos-mobile-designer）

基于 Vue 3 + TypeScript + Vite 的 Web 可视化移动端页面设计平台，界面名 **Compose**。支持拖拽搭建、图层/属性编辑、AI 生成、真实组件交互预览，以及 Vue SFC、设计 JSON、Markdown 导出。

## 前置条件

- Node.js 20+（验证环境 20.20.0），pnpm 10.33.0（见 `packageManager`）。
- `meri-mobile` 组件库通过本地 `link:` 依赖接入：`/Users/sunlei/Project/meos-meri-mobile/packages/meri-mobile`。换机时修改 `package.json` 的 link 路径后执行 `pnpm install`。
- 元数据生成需要组件库完整工作区（`src/`、`vant.config.mjs`、`es/`、`lib/`、配套 Skill），仅装 npm 包无法独立运行。
- 本地配置：复制 `.env.example` 为 `.env.local`。模型与 Supabase 密钥只走服务端，**禁止使用 `VITE_` 前缀**。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 先生成组件元数据，再启动 Vite 开发服务器（默认 4173） |
| `pnpm generate:metadata` | 生成组件属性/分类/图标/设计变量/AI 组件目录 |
| `pnpm build` | 元数据生成 + `vue-tsc -b` + Vite 构建 |
| `pnpm typecheck` | TypeScript 类型检查 |
| `pnpm test` | Node 内置测试运行器（并发 1），测试位于 `scripts/*.test.mjs` |
| `pnpm service:start/restart/status/stop` | 本地开发服务管理（`scripts/dev-service.mjs`） |
| `pnpm admin:configure` | 设置管理员账号（scrypt 哈希，默认用户名 admin） |
| `pnpm build:netlify` | Netlify 构建（发布需明确授权，默认不执行） |

验证状态（2026-12-01）：`pnpm typecheck` 通过；`pnpm test` 353 项中 7 项失败，均为页面生成器读取本地 meri-mobile Skill 的用例，起因是组件库工作区中尚未提交的 Skill 文档改动与离线适配器不匹配，与本仓库提交内容无关。`build` 未执行。

## 目录结构

- `src/`：Vue 应用（`AccountApp.vue`、`App.vue`、`MarketingApp.vue`、`components/`、`locales/`、`data/` 等）
- `server/`：Vite 服务端插件、AI 网关与组件库读取逻辑
- `shared/`：前后端共享代码；`supabase/`：数据库迁移与 RLS
- `netlify/functions/`：部署函数；`scripts/`：元数据生成器、开发服务与测试

## 约定

- `dev`/`build` 前必须经过元数据生成，不要绕过 `generate:metadata`。
- 修改组件库路径或版本后：`pnpm install && pnpm generate:metadata && pnpm service:restart`，避免旧链接和缓存残留。
- 新增单元测试放 `scripts/*.test.mjs`；提交前至少跑 `pnpm test`，改动类型相关代码再跑 `pnpm typecheck`。
- UI 与交互验证使用内置浏览器，端口以终端输出为准。
- 未获明确授权不部署 Netlify、不做 pre/prod 发布；按全局发布规则执行。
- 不修改 `.env.local` 中的真实密钥，不回滚未提交的本地改动。
