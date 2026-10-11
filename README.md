# 纸间 · PC 共读书房

Next.js / React + Three.js / React Three Fiber + Supabase Auth、PostgreSQL RPC 和私有 Realtime。面向约十人的 PC 阅读；应用迁移至 Cloudflare Workers，数据与身份继续使用 Supabase。无产品支付机制，手机和平板暂缓。

已加入真实书名/作者、可选的 50 字私人「一句话」、单书累计五小时的可见琥珀、自定义用户名、每本书独立的唯一随机匿名身份，以及博客式讨论（手写简介与 Markdown 全文，每人每书三篇总结加一次后续感想）。注册邮件与恢复密码保留配置开关；后台创建的账户可密码登录。

## 部署入口

- [私人书架与微信读书导入](docs/weread-import.md)：在已应用 001–007 的项目依次追加 **008 → 009 → 010**；新项目依次执行 **001–010**。个人微信 Key 只在网站临时输入，不保存。

- [Cloudflare 步骤](docs/cloudflare.md)：连接本 reader 仓库，根目录 ./，构建 npm run build:cloudflare，部署 npm run deploy:cloudflare。
- 数据库已安装 002 的项目，依次追加 [003：笔记可选](supabase/migrations/202609290003_optional_reading_notes.sql)、[004：唯一匿名身份](supabase/migrations/202609290004_unique_anonymous_identities.sql)、[005：一句话与阅读简介](supabase/migrations/202609290005_one_lines_and_discussion_excerpts.sql)。已应用的更新可跳过；已有 005 的项目再追加 [006：撤下/删除释放名额](supabase/migrations/202609290006_reusable_discussion_quota.sql)、[007：五条记录分页](supabase/migrations/202609290007_five_record_pages.sql)。新项目按 001 至 010 顺序执行，书架迁移见上面的导入指南。
- [Resend 与 SMTP](docs/resend.md)：测试邮件 SDK 和真正账户验证的 SMTP 配置。
- [验收记录及未验证事项](docs/verification.md)。

## 本地运行

Node.js 24.x。在仓库根目录执行：

~~~powershell
npm ci
Copy-Item .env.example .env.local
# 填写自己的 Supabase URL、publishable key
npm run dev
~~~

打开 http://localhost:3100。未配置服务时明确提示未连接。NEXT_PUBLIC 变量在构建时写入浏览器；变更后重新构建。邮件开关默认 false，登录/注册入口仍可见，邮件操作会说明待配置条件。

## 阅读与隐私规则

- 心跳 15 秒、租约 45 秒、单次最多确认 20 秒；断网不补记未确认间隔，重试不重复记账。
- 隐藏页面立即休息、失焦 15 秒休息、休息五分钟释放座位；两小时无输入暂停确认，十五分钟未确认结束。
- 同一身份一次有效阅读；刷新恢复、另一设备明确接管，旧 epoch 失效。跨房接管产生的旧记录可在书架补写。
- UTC 账本按 Asia/Shanghai 日界拆分。只有本人同一本书达到 18000 个服务端确认秒数时，生成该书的一枚琥珀并关联私人笔记。旧未关联书籍记录保留，不猜测归属。
- 结束阅读无需写字，阅读记录和确认时长仍会保存。可选「一句话」最多 50 个 Unicode 字符，只有本人可见，在个人资料汇总，可补写、编辑和删除。删除仅移除文字，不删除时长、会话或琥珀。旧长笔记保留，不截断。阅读记录和一句话分别每页最多 5 条，以前后页切换；按书查看记录使用同样规则。
- 公开阅读总结正文最多 6000 字，单独填写简介（最多 200 字）；列表最多显示四行简介，点击阅读全文，在独立可滚动窗口查看 Markdown 排版。支持编辑预览，未发表草稿按账户、书籍隔离。编辑已有帖子会保留另一份未发表草稿。
- 用户名在「个人资料」自定义。每个用户在每本书分配一个固定的随机匿名 ID 和名称，换书后使用不同身份。数据库保证 ID 与名称唯一；讨论不显示邮箱、登录账号 UUID 或自定义用户名。新名字为「匿名读者 + 随机词语/动物 + 随机后缀」，已有不冲突的名称保留。
- 每人每本书三篇阅读总结，之后一次追加感想。名额按当前发表的内容计算，撤下或删除会释放对应名额；网络重试保留请求 ID，防止占用两个名额。讨论只展示该书的随机匿名名称和匿名 ID。撤下内容仅本人可见，可继续编辑或删除；编辑撤下稿不会自动重新发表。删除从列表移除并清除文字，旧请求重试不会恢复。
- 邮箱验证后升级访客保留同一身份记录；登录另一个已有账户不合并当前匿名身份。

## 验证命令

~~~powershell
npm test
npm run typecheck
npm run build:cloudflare
# 填写 .dev.vars 后启动 Worker；另开终端运行本地 fixture 验收
npm run preview:cloudflare
$env:BASE_URL='http://localhost:3121'
npm run test:books-browser
npm run test:account-browser
npm run test:bookshelf-browser
~~~

三个 browser fixture 拦截 Supabase 请求，不触碰生产数据；书籍测试实际运行生产 SQL。它们不能代替真实 Auth、Realtime、多连接并发或邮件投递验收。截图/报告在被忽略的 artifacts 中。浏览器默认本机 Chrome，其他环境设置 CHROME_PATH。

真实双读者验收会创建两个访客及短记录，需要先完成 001 至 010 迁移。仅在你准备验收的项目运行：设置 BASE_URL 为实际网站，HOSTED_SMOKE_CONFIRMED=yes 后 npm run test:hosted。无配置构建的降级检查保留 npm run test:browser。

隔离项目负载脚本：设置 LOAD_TEST_SUPABASE_URL、LOAD_TEST_SUPABASE_KEY、LOAD_TEST_ISOLATED_PROJECT=yes，然后 npm run test:load；默认 120 秒，可用 LOAD_TEST_SECONDS=7200 做两小时长测。它验证十席核心计时/Realtime，未覆盖全部 v2 笔记与邮件。当前尚未运行十人远端长测。

## Resend 示例

在被忽略的 .env.local 中填写 RESEND_API_KEY，将 re_xxxxxxxxx 替换为你的真实密钥。默认收件人 yuxingyizhou05@outlook.com。npm run email:test -- --dry-run 仅预览，npm run email:test 才发信。onboarding@resend.dev 只允许给 Resend 账户自己的邮箱测试，其他收件人需验证发信域名。账户验证仍通过 Supabase Custom SMTP；完整操作见 docs/resend.md。

## 备份和回滚

管理电脑准备 pg_dump，通过 PGHOST、PGPORT、PGUSER、PGDATABASE、PGPASSWORD 环境变量运行 node scripts/backup.mjs。备份 public 与 reading_private 业务 schema 到 backups，不包含完整 Supabase Auth 身份；跨项目恢复必须先恢复身份并保持 ID。只在隔离项目演练恢复，不清空生产。迁移先备份，Worker 应用回滚不回滚数据库。

音频授权见 docs/audio-sources.md；素材作为静态资源托管。十人稳定使用仍需真实网络长测、备份及平台额度监测，不以本地通过或免费额度作为长期可用保证。
# 私人书架（2026-10-11）

新增 `/bookshelf`：封面、想读 / 在读 / 已读、筛选排序、24 本分页、详情与原读书流程关联，支持手工、CSV/JSON 及微信读书个人 Key 一次性预览导入。部署前在已执行 001–007 的 Supabase 追加 **008、009、010**，按 [书架与微信导入说明](docs/weread-import.md) 配置。Cloudflare 构建仍用 `npm run build:cloudflare`，部署用 `npm run deploy:cloudflare`；服务端微信开关 `WEREAD_IMPORT_ENABLED` 默认关闭。

