# Cloudflare 运维指南

Reader 使用同一个 Worker 提供静态页面和 API。配置位于仓库根目录的 [wrangler.jsonc](../../wrangler.jsonc)。维护现有站点时沿用该站点的 Worker、D1、R2 绑定和域名。创建测试或预览站时使用自己的资源和配置。

## 首次配置

1. 在目标 Cloudflare 账户创建一个 D1 数据库和一个私有 R2 桶。将数据库名称和 ID 填入 Wrangler 配置，使用 DB 绑定；将桶配置为 READER_FILES。保持该桶的公共访问关闭。
2. 将 APP_ORIGIN 设置为准确的 HTTPS 站点 Origin，省略尾斜杠。配置 Workers 自定义域或对应 workers.dev 地址。绑定或更换正式域名时同步核对 Origin。
3. 分别生成至少 32 个随机字符的 AUTH_SECRET 和一次性 ADMIN_BOOTSTRAP_SECRET。在目标 Worker 的 Secrets 中录入。已经运行的站点应沿用现有会话签名密钥。

    npx wrangler secret put AUTH_SECRET
    npx wrangler secret put ADMIN_BOOTSTRAP_SECRET

Git 自动部署使用仓库根目录和 Node.js 24。安装依赖后，构建命令是 npm run build:cloudflare，部署命令是 npm run deploy:cloudflare。发布使用对应 Worker 的分支及令牌权限。令牌需覆盖 Worker、D1 和 R2。

## 迁移与发布

    npm ci
    npm run build:cloudflare
    npm run deploy:cloudflare

部署脚本校验站点 Origin、资源配置、R2 桶和 AUTH_SECRET 的存在。先应用 cloudflare/migrations 目录中的待执行 D1 迁移，再发布 Worker。仓库中的当前迁移包括基础账号与账本、私人 EPUB、书库发布、RSS 管理、飞书、书目整理及 EPUB 简介。历史 PostgreSQL 迁移保存在 legacy/supabase，仅用于旧合约回归。

部署后访问 /api/healthz，应看到状态 ok。/api/readyz 校验当前的数据库与 Worker 依赖，应返回 status 为 ready，目前兼容版本字段为 6。实际浏览器验收包括登录、私人书架、书房、RSS 刷新，以及上传并打开 EPUB。每分钟和每十分钟的任务配置在 Wrangler triggers.crons。

若只验证打包及绑定而无需发布，可在本地构建后执行：

    npx wrangler deploy --dry-run --outdir artifacts/worker-dry-run

## 建立首个管理员

在终端将 APP_ORIGIN 指向刚部署的站点。初始化脚本从标准输入读取管理员邮箱、名字、密码和一次性 Secret。使用示例填写真实值，密码至少 12 位。

    {"secret":"一次性 Secret","email":"管理员邮箱","name":"用户名","password":"独立密码"}

PowerShell 调用方法：

    $env:APP_ORIGIN='https://你的目标站点'
    $readerAdminInput=Read-Host '输入管理员 JSON'
    $readerAdminInput | node scripts/cloudflare/bootstrap-admin.mjs
    $readerAdminInput=$null

初始化成功后，可以删除远端 ADMIN_BOOTSTRAP_SECRET。从账户菜单进入「管理用户账户」创建读者、停用账户或重置密码。读者用管理员提供的邮箱和密码登录。

## 可选集成

| 集成 | 配置 |
| --- | --- |
| 微信读书 | 设置 WEREAD_IMPORT_ENABLED。用户在导入和同步时提交个人 Key。 |
| ISBN 来源 | Open Library 按共享预算查询。配置 Worker Secret ISBN_JISU_APPCODE 后可使用极速数据补充。 |
| 邮件 | RESEND_API_KEY、EMAIL_FROM、MAIL_ENABLED。邮箱与发信域名配置见 [Resend 说明](resend.md)。现行后台建号流程无需邮件。 |
| 音乐 | MUSIC_ENABLED、NETEASE_API_BASE、MUSIC_CREDENTIAL_KEY。加密密钥需为随机 32 字节的 Base64。若音乐服务要求 Cloudflare Access，再设置对应访问凭据。 |
| Jev 和书目整理 | 站内分别配置。可选 JEV_CREDENTIAL_KEY 为随机 32 字节的 Base64。书目整理连接自定义 OpenAI 兼容服务需在 BOOK_ORGANIZER_HOSTS 配置允许的 HTTPS 主机。 |
| 私人专栏 | SERIES_OPENLIST_ORIGINS 允许 WebDAV 站点，SERIES_MEDIA_REDIRECT_ORIGINS 允许媒体跳转。详见 [私人专栏配置](../features/private-series.md)。 |
| 飞书 | 每个账户在订阅源管理配置 Webhook、签名密钥、时区和时间。发布后可运行站内测试推送。 |

## 备份与回滚

- npm run backup:cloudflare 导出 D1 至忽略的 backups 目录。导出含私人数据，请保存到仅维护者可访问的加密位置。
- EPUB 和封面对象保存在 R2，RSS 共享归档和协调状态保存在 Durable Objects。D1 SQL 导出只覆盖 D1。恢复完整服务需同时规划这些存储资源及会话签名密钥。
- 在新建的隔离数据库演练恢复，再决定如何切换。可按 [恢复用例](../../tests/browser/cloudflare/cloudflare-recovery.mjs)验证账户与记录行为。回退 Worker 前核对旧版代码能否读取已经迁移的数据。
- 压测只对独立测试 Worker 和数据库运行。将 LOAD_TEST_ISOLATED_PROJECT 设为 yes，BASE_URL 设为测试地址，LOAD_TEST_SECONDS 设为所需时长，再运行 npm run test:load。队列与数据库用量参考[验证记录](../verification/cloudflare-verification.md)中的测量条件。
