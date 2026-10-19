# Cloudflare 重建部署

本分支为 `cloudflare-rebuild`，使用静态 Next.js 页面、原生 Worker、D1 和两个 SQLite Durable Objects。旧 Supabase 数据不迁移；旧 main、Supabase 项目和线上网站保留。先在新 Worker 验证，再决定切换正式域名。

## 1. 创建新的数据库

登录 [Cloudflare](https://dash.cloudflare.com/)，在 **存储与数据库 → D1 → 创建数据库** 创建 `reader-rebuild`。复制 Database ID。不要选择旧项目数据库。

在本分支 `wrangler.jsonc` 中填写 `d1_databases[0].database_id`；本地的全零 ID 只用于测试，部署脚本会拒绝它。预览 Worker 名称为 `reader-rebuild-preview`，不要填写旧 `reader` 名称。

可在本地用 Node.js 24 和 Wrangler：

```sh
npm ci
npx wrangler login
npx wrangler d1 migrations apply DB --remote
```

这会依次应用 `cloudflare/migrations/0001_auth.sql` 到 `0006_weread_progress.sql`，包括密码认证、账本、私人笔记、讨论和书架。不要执行 `supabase/migrations`：那些是旧 PostgreSQL 历史文件。

## 2. 配置网站地址和凭据

在 Cloudflare 账户中确认自己的 workers.dev 子域名，将配置里的 `APP_ORIGIN` 改成准确的网站 Origin，例如 `https://reader-rebuild-preview.你的子域.workers.dev`，不带结尾斜线。认证、Cookie 和跨站校验使用这个值，不能填写旧 Vercel 地址。域名由你后续自行绑定，换域名时也要更新此变量。

用密码管理器生成两份独立随机密钥，建议至少 32 个随机字符，分别设置为 Worker **Secret**，不要写入仓库或普通变量：

```sh
npx wrangler secret put AUTH_SECRET
npx wrangler secret put ADMIN_BOOTSTRAP_SECRET
```

`AUTH_SECRET` 用于会话签名，正式使用后不要随意替换。`ADMIN_BOOTSTRAP_SECRET` 仅用于第一次建立管理员。

初始配置保持 `MAIL_ENABLED=false`；重建分支的 `WEREAD_IMPORT_ENABLED=true` 已开启微信导入。若暂时不用，可改为 false。不需要 Supabase URL、Supabase Key、数据库密码、R2 或 OpenNext。

## 3. 构建并部署新预览站

```sh
npm run build:cloudflare
npm run deploy:cloudflare
```

构建输出到 `out`。部署脚本验证新 D1 ID、HTTPS Origin 和远端 `AUTH_SECRET` 名称，先自动应用尚未执行的 D1 迁移，再发布 Worker；它不要求将正式密钥下载到本地。部署命令返回真实的 workers.dev 网站地址。

Git 自动部署在 **Workers 和 Pages → 创建应用 → 导入仓库** 中选择 `yuxingyizhou/reader` 的 **cloudflare-rebuild** 分支，项目根目录 `/`，构建命令 `npm run build:cloudflare`，部署命令 `npm run deploy:cloudflare`，Node 24。先提交有效 D1 ID 和网站 Origin，并在对应新 Worker 设置 Secret。暂不自动部署 main。环境变量必须逐条填写名称和值，不能把整个 .env 粘到单个值里。

访问新站 `/api/healthz` 应返回 `ok`；`/api/readyz` 应返回 `{"status":"ready","version":6}`。后者失败时先检查绑定、密钥和迁移。静态首页能打开并不代表数据库已准备好。

## 4. 首次管理员和十个读者

建号脚本从标准输入读取 JSON，不把密码放到命令行或打印结果。设置 `APP_ORIGIN` 为新网站地址后，将以下内容中的示例替换为自己的信息，通过管道或交互终端标准输入交给 `node scripts/bootstrap-admin.mjs`：

```json
{"secret":"你的 ADMIN_BOOTSTRAP_SECRET","email":"管理员自己的邮箱","name":"管理员用户名","password":"至少12位的独立密码"}
```

在 PowerShell 可临时创建变量（不落盘）：

```powershell
$env:APP_ORIGIN='https://实际预览网站地址'
$taskAdminInput=Read-Host '输入管理员 JSON（输入含敏感信息，仅在自己的终端操作）'
$taskAdminInput | node scripts/bootstrap-admin.mjs
$taskAdminInput=$null
```

创建成功后数据库永久关闭 bootstrap，再移除远端一次性 Secret：`npx wrangler secret delete ADMIN_BOOTSTRAP_SECRET`。如果创建返回冲突，不要重复创建不同管理员，先检查已有账号。

在首页 **登录** 使用管理员邮箱密码登录，然后 **我的账户 → 管理用户账户**（`/admin/users`）。依次创建十个真实读者邮箱、用户名和至少 12 位初始密码，分别交给用户；不会发送邀请邮件。邮箱必须唯一。用户可修改资料中的用户名、修改自己的密码；管理员可以停用账号和重置密码，这两种操作都会使旧会话失效。普通读者不能访问管理列表。

公开注册、访客升级、邮件找回暂未开放。访客记录不自动合并到正式账号。结束阅读时「一句话」可以留空；个人笔记可删除，每页最多五条。真实书籍累计五小时生成琥珀。每本书独立随机匿名身份；同时发表最多三篇总结，另可追加一篇后续体会，撤下或删除会释放名额。

## 5. 微信和邮件预留配置

微信导入的 Worker 普通变量为 `WEREAD_IMPORT_ENABLED=true`，重建分支已配置，更新后需重新部署。登录正式账户后，打开 **书架 → 添加/导入 → 微信读书**，输入个人 API Key，预览并选择书籍与阅读状态后确认导入；Key 不持久化、不写日志。真实封面由微信书架返回，允许精确的 HTTPS 域名 `res.weread.qq.com`；缺封面或图片加载失败才显示文字封面。导入后可从书架「同步微信读书」更新状态、最近阅读时间和累计时长。琥珀取本站与微信读书时长的较大值，满五小时形成；微信累计时长不产生本站逐次记录或按日统计。详见 [再次同步操作](weread-sync.md)。接口限制每个正式账户每分钟三次、同时最多两个预览请求。本地使用生产预览代码的真实 Key 只读验收已通过；部署后仍需验证 Cloudflare 到腾讯的连通性。[腾讯官方 API 说明](https://github.com/Tencent/WeChatReading/blob/main/skills/SKILL.md)

邮件预留 `RESEND_API_KEY` Secret、`EMAIL_FROM` 普通变量和 `MAIL_ENABLED`。后续先在 [Resend](https://resend.com/domains) 验证发信域名，再配置真实 Key。仅设置这些值不会自动开启注册或找回；正式开启前还需接入并验收一次性令牌、保留身份与邮件送达。首版后台建号和邮箱密码登录不依赖发信。测试发信脚本仍保留，默认收件人为你指定的 Outlook 邮箱；本次没有发送邮件。

## 6. 免费预算及验证范围

按 [D1 价格](https://developers.cloudflare.com/d1/platform/pricing/)，免费日额度为读取五百万行、写入十万行，总存储 5 GB，单数据库免费上限 500 MB。SQLite Durable Objects 免费额度包含每日十万请求、13,000 GB-s 和总计 5 GB；普通免费 Worker 的 CPU 限制仍须按 [Workers 限额](https://developers.cloudflare.com/workers/platform/limits/) 与 [DO 价格](https://developers.cloudflare.com/durable-objects/platform/pricing/) 验证。

本地真实 D1 元数据八次 15 秒心跳写入 106 行（包括索引与事务保护），十人各读两小时的 4,800 次心跳部分投影为 **63,600 行**。部署后的建号、笔记、讨论、导入、翻页限流等也消耗写入；心跳低于 70,000 目标只代表预留余量，不能保证所有操作永远免费。大规模首次导入应分天进行。D1/DO 控制台需观察读写、存储、CPU、请求和 duration；WebSocket 使用平台休眠 API，避免空闲连接持续运行。

隔离短测：`LOAD_TEST_ISOLATED_PROJECT=yes BASE_URL=隔离站点 LOAD_TEST_SECONDS=120 node scripts/cloudflare-load-test.mjs`，长测改 7200。只能对独立测试 Worker/D1 运行，不能指向正式站。默认真实 15 秒间隔，不修改服务器时间。API 不向客户端暴露 D1 metadata，预算测试与远端 Dashboard 指标分别核对。未进行远端两小时负载、正式密码 KDF CPU、远端 DO 休眠、邮件送达或微信真实 Key 验收，不宣称长期稳定已经得到证明。

## 7. 备份、恢复与回滚

共享 EPUB 新增私有 R2 桶 `reader-epub-library`，绑定 `READER_FILES`，元数据迁移为 `0010_reader_uploads.sql`。部署前必须先创建桶并确认构建令牌的 R2 权限；详细步骤、删除边界及本地验收见 [房间 EPUB 阅读](room-epub-reader.md)。不要启用该桶的公共访问。

`npm run backup:cloudflare` 使用 Wrangler 导出完整 D1 到忽略的 `backups/`。包含密码哈希、会话和私人笔记，必须保存在仅管理员可访问的加密位置；不要提交 Git、分享或上传公共附件。Windows 请另外限制文件 ACL，POSIX 文件模式在 Windows 不保证访问控制。

恢复时先创建**新的隔离数据库**，用 `wrangler d1 execute 新库名称 --remote --file backups/备份.sql` 导入，在新隔离 Worker 验证认证、记录、收据、私人笔记和 schema v6 后再决定切换。不得清空或直接覆盖正式数据库。两个 DO 仅保存协调与限流信息，业务和账号真值都在 D1；备份恢复后会话签名仍需原 `AUTH_SECRET`。本地恢复演练脚本为 `node tests/cloudflare-recovery.mjs`。

回滚优先回到旧站点/旧域名路由，或者回退新 Worker 的版本。旧 Supabase 客户端不能绑定 D1，新客户端不能混用 Supabase。数据不会跨两套后端同步；切换后产生的新记录需要单独备份。
