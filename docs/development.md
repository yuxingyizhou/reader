# Reader 开发指南

## 环境与本地运行

安装 Node.js 24 和 npm。所有命令从仓库根目录运行。需要执行浏览器测试时，使用 Chromium。通过 npm ci 安装锁定版本的依赖。

将根目录的 .dev.vars.example 复制为 .dev.vars，生成独立的 AUTH_SECRET 与 ADMIN_BOOTSTRAP_SECRET。APP_ORIGIN 应与实际浏览器地址一致，本地默认是 http://localhost:3121。邮件、微信读书、音乐可以按需打开。

    npm ci
    npx wrangler d1 migrations apply DB --local
    npm run build:cloudflare
    npm run preview:cloudflare

npm run dev 启动 3100 端口的 Next.js 页面开发服务。登录、书架、RSS、上传和共读需要 3121 端口的 Worker API。为本地数据库创建首个管理员时，可按[运维指南](operations/cloudflare-rebuild.md)用标准输入交给初始化脚本。

## 工程目录

| 目录 | 职责 |
| --- | --- |
| src/app | Next.js 页面路由、根布局及页面专用样式。公开 URL 在这一层定义。 |
| src/components | React 界面按功能分组，包含书架、书库、阅读器、书房、音乐、账户和管理后台。通用弹窗及菜单归入 shared。 |
| src/styles | 跨页面的样式和语义令牌。根布局维护全局样式导入顺序，功能独有的 CSS Modules 与组件相邻。 |
| src/lib | 客户端 API、共享类型、阅读器及书目规范化等逻辑。需要多端复用的确定性逻辑可放在这里。 |
| src/server/cloudflare | Worker 入口和 API 路由。认证、书架、书目、阅读、书房及管理功能按数据职责分目录。library 下再按 RSS、资料整理和 Jev 分组。 |
| cloudflare/migrations | 当前 D1 增量迁移，Wrangler 按文件名管理应用状态。 |
| public | 静态资源，包括书房预览图、头像素材和阅读场景资产。 |
| tests/unit | 独立逻辑、配置检查和快速回归。 |
| tests/integration | 本地 Worker、D1、R2 和 Durable Objects 集成测试。legacy 内是旧 SQL 合约回归。 |
| tests/browser | 按功能分组的 Chromium 流程、布局和触摸测试。通用夹具和隔离 Worker 启动器在 tests/helpers。 |
| scripts | cloudflare 为发布与运维，maintenance 为数据和集成工具，assets 为资源生成，testing 为验证工具，legacy 为历史脚本。 |
| legacy/supabase | 供旧合约回归使用的 PostgreSQL 迁移。 |
| docs | 开发和使用指南，以及功能、运维、验证和历史文档。 |

## 运行边界

- [根布局](../src/app/layout.tsx)加载全局样式和音乐上下文。书架和阅读器等页面通过 src/lib 向同源 API 请求数据。新客户端功能沿用已有认证、错误和取消请求机制。
- [Worker 入口](../src/server/cloudflare/worker.ts)导出两个 Durable Object 类，并处理定时任务。[路由](../src/server/cloudflare/router.ts)分发 API，其余路径交给静态资源。D1 事务包括数据版本校验和业务写入，读取失败或并发重试需维持已有的幂等条件。
- AuthRuntime 负责会话和认证请求预算。ReadingCoordinator 串行化写入、处理共读 WebSocket，并按订阅源协调 RSS 更新。阅读时长由服务器确认的账本生成。
- D1 管理文件所有权、书目信息、同步记录和公开快照。私有 R2 对象通过鉴权 API 访问。公开书库按授权字段生成快照，发布接口和旧快照读取都需执行同样的隐私约束。
- RSS 的 Durable Object 保存订阅抓取结果，显示天数只影响文章查询。飞书按账户和时区调度每日简报。十分钟任务处理封面、书目补全和 EPUB 清理。
- 新增 D1 字段时追加迁移文件。先应用迁移，再部署依赖新字段的代码。新配置在 .dev.vars.example 写示例，在 Env 中给出类型，真实密钥用 Worker Secrets 保存。公开或私有契约变化应同步更新[接口说明](contracts.md)。

## 验证

| 命令 | 覆盖范围 |
| --- | --- |
| npm run typecheck | 应用、Worker、TypeScript 测试与共享类型 |
| npm test | Vitest 单测、隔离 D1/Worker 集成及旧 PostgreSQL 合约 |
| npm run test:node | Node 原生测试，覆盖资料整理、RSS 删除、OPML 和飞书调度组合 |
| python tests/unit/rss-delete-migration.test.py | 用内存 SQLite 验证 RSS 删除迁移与数据约束 |
| python scripts/testing/verify-library-migration.py | 用合成数据验证 0015 书库迁移保留既有行及表结构 |
| npm run build:cloudflare | 生成 Next.js 静态产物 out 并验证部署配置 |
| npx wrangler deploy --dry-run --outdir artifacts/worker-dry-run | 核对 Worker bundle、静态资源和绑定配置 |
| npm run test:cloudflare-browser | 实际 Worker 的主流程浏览器测试 |
| npm run test:cloudflare-account / npm run test:cloudflare-identity | 登录、账户权限与会话切换 |
| node tests/browser/bookshelf/shared-library-browser.mjs | 在隔离 Worker 验证 EPUB 上传、书架封面和访问权限 |

本地 Worker 浏览器脚本需要先生成 out。脚本各自启动隔离 Worker，对应的浏览器用例顺序执行，避免争用 3121 端口。部分独立组件用例走 Vite 夹具，部署无关测试路径及入口可在 [tests/browser](../tests/browser) 下查看。若测试入口使用 Playwright 默认浏览器，可运行 npx playwright install chromium。使用 fixture 的 Windows 脚本通常从已安装的 Chrome 启动。

npm run test:load 需要提供独立测试项目。负载测试及发布步骤见[运维指南](operations/cloudflare-rebuild.md)。
