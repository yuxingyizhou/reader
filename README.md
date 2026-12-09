# 朝生暮死 · Reader

个人书架、私人 EPUB 阅读、共读书房和可分享的公开书库。也可以订阅 RSS，在飞书接收每日简报。

## 使用与维护

- [使用说明](docs/usage.md)覆盖登录、导入、阅读、公开书库和 RSS。
- [开发指南](docs/development.md)包含项目目录、运行方式和验证命令。
- [Cloudflare 运维](docs/operations/cloudflare-rebuild.md)包含首次配置、数据库迁移、部署、备份与回滚。
- [文档索引](docs/README.md)包含各功能详解、验证记录和设计历史。

## 本地启动

使用 Node.js 24。从仓库根目录运行以下命令。启动前将 [.dev.vars.example](.dev.vars.example) 复制为 .dev.vars，填写本地测试用的随机密钥。

    npm ci
    npx wrangler d1 migrations apply DB --local
    npm run build:cloudflare
    npm run preview:cloudflare

浏览器打开 http://localhost:3121 。前端由 Next.js 静态导出，Cloudflare Worker 提供同源 API。D1 保存业务数据，SQLite Durable Objects 协调共读与 RSS 归档，私有 R2 保存 EPUB 和封面。完整功能使用 Worker 预览，单独运行 npm run dev 适合调试页面。
