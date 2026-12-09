# 历史：Supabase + OpenNext 部署

本文件仅供旧 main 参考。重建分支请使用 [Cloudflare 重建部署](../operations/cloudflare-rebuild.md)，不要照此配置旧 Supabase / OpenNext。

应用部署到 Cloudflare Workers，数据库、身份与实时连接继续使用现有 Supabase。保留 Next.js 16，通过 OpenNext 适配；不需要自有服务器、Docker、D1 或 R2。[Cloudflare 官方 OpenNext 说明](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)

## 先更新数据库

打开 [现有项目 SQL Editor](https://supabase.com/dashboard/project/jciumvnpumifyxqqyddg/sql/new)。已安装 [002](../../legacy/supabase/migrations/202609290002_books_notes.sql) 的项目，按顺序执行尚未应用的 [003：笔记可选](../../legacy/supabase/migrations/202609290003_optional_reading_notes.sql)、[004：匿名身份](../../legacy/supabase/migrations/202609290004_unique_anonymous_identities.sql)、[005：一句话与阅读简介](../../legacy/supabase/migrations/202609290005_one_lines_and_discussion_excerpts.sql)。逐个打开文件，复制完整 SQL 到新查询并 Run，再执行下一份。已安装 005 的项目再依次追加 [006：撤下/删除释放名额](../../legacy/supabase/migrations/202609290006_reusable_discussion_quota.sql)、[007：每页五条记录](../../legacy/supabase/migrations/202609290007_five_record_pages.sql)。已有 007 的项目再追加 [008、009、010 书架迁移](../features/weread-import.md)。全新项目按 001 至 010 顺序执行。迁移保留旧阅读记录，不把历史时间猜测归入某本书。

检查：

```sql
select public.service_ready(), public.books_service_ready(), public.bookshelf_service_ready();
select to_regprocedure('public.finish_book_session(uuid,uuid,integer,text,boolean)');
select to_regprocedure('public.my_reading_one_lines(integer)'),
       to_regprocedure('public.delete_reading_note(uuid)'),
       to_regprocedure('public.publish_summary(uuid,text,text,uuid,text)');
select to_regprocedure('public.delete_summary(uuid)'),
       to_regprocedure('public.my_reading_history_page(uuid,integer)'),
       to_regprocedure('public.my_reading_one_lines_page(integer)');
```

结果为三个 true 和存在的函数。仅 service_ready/books_service_ready 为 true 不代表最新迁移已应用；005、006、007 的新接口也必须存在，否则新增的一句话和简介不能保存。浏览器 publishable key 无权执行迁移，因此这一步由项目管理员完成。

## 在 Cloudflare 连接 GitHub

1. 打开 [Cloudflare 控制台](https://dash.cloudflare.com/)，选择账户 → Workers & Pages → Create application → Import a repository / 连接 GitHub。选择 **Worker** 应用。
2. 连接 [yuxingyizhou/reader](https://github.com/yuxingyizhou/reader)，分支 `main`，应用名 `reader`（和 wrangler.jsonc 一致），根目录 `./`。
3. 构建设置填写：

| 项目 | 值 |
| --- | --- |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npm run deploy:cloudflare` |
| Root directory | `./` |
| Node version（构建变量 NODE_VERSION） | `24` |

平台按 package-lock.json 安装依赖。如果有安装命令选项，填写 `npm ci`。构建命令已经调用 Next 构建。不要填写静态网页的输出目录。仓库中 Worker 入口是 `.open-next/worker.js`，资源目录是 `.open-next/assets`。

项目已显式锁定 `esbuild@0.27.7`，供 OpenNext 打包使用。如果旧构建报 `Cannot find package 'esbuild'`，请部署包含此依赖修复的最新 `main` 提交，而不是重试旧提交。此前本地构建借用了上级项目的依赖；修复已在独立临时目录通过全新 `npm ci`、OpenNext 构建与 Wrangler dry-run 验证。

4. 在 **Build variables and secrets** 填写：

```dotenv
NODE_VERSION=24
NEXT_PUBLIC_SUPABASE_URL=https://jciumvnpumifyxqqyddg.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=填写你已有的publishable_key
NEXT_PUBLIC_EMAIL_AUTH_ENABLED=false
```

`NEXT_PUBLIC_*` 会在构建时写入浏览器。更改后必须重新构建。邮件尚未配置时保持 false；登录已有账户和访客阅读仍可使用。

5. 在 Worker **Settings → Variables and Secrets** 也填写以上三个 `NEXT_PUBLIC_*` 变量。`NEXTJS_ENV=production` 已由 wrangler.jsonc 提供。**构建变量与运行变量属于两个设置入口**，运行变量不会自动提供给构建。[官方构建配置说明](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)
6. 点击部署。首次得到 `https://reader.<你的账户子域>.workers.dev`；以控制台实际显示的 Visit 地址为准，不提前猜测你的子域。自定义域名在 Settings → Domains & Routes 绑定。

## 配置登录地址

在 [Supabase URL Configuration](https://supabase.com/dashboard/project/jciumvnpumifyxqqyddg/auth/url-configuration) 设置：

- Site URL：Cloudflare 实际网站地址，例如 `https://reader.<你的账户子域>.workers.dev`。
- Redirect URLs：该地址后加 `/auth/callback`，使用完整 HTTPS 地址；以后加自定义域名时同步添加对应回调。

暂不配置邮件时，可到 Authentication → Users → Add user → Create new user，填写读者邮箱及初始密码（至少 10 位），选择已确认邮箱的后台建号选项，然后读者在网站“登录 / 注册”入口使用密码登录。后台建号不等于网页访客身份升级，不会自动合并之前的匿名记录。只由项目拥有者访问 Supabase 后台。

开放注册与恢复密码的配置另见 [Resend 操作](../operations/resend.md)。配置并实测验证邮件、密码登录、恢复密码后，把构建与运行变量中的邮件开关改为 true，再重新部署。

## 本地 Worker 验收或命令行部署

```powershell
npm ci
Copy-Item .env.example .env.local
# 填好 Supabase 公开配置；不要直接保留示例项目值。
Copy-Item .dev.vars.example .dev.vars
# .dev.vars 填相同 Supabase 配置，供本地 Worker 运行。
npm run build:cloudflare
npm run preview:cloudflare
# 打开 http://localhost:3121
```

若通过本机部署，先执行 `npx wrangler login`，确认登录你自己的账户，然后执行 `npm run deploy:cloudflare`。构建变量来自 .env.local，正式运行变量在 Cloudflare 控制台设置；.dev.vars 只用于本地，不能作为正式平台配置。

Windows 本地重新构建前，先停止正在运行的 preview；workerd 占用旧产物时可能导致 EPERM。正式 Cloudflare 构建使用独立构建进程，不受本机文件占用影响。

## 上线核对

访问首页、`/discussion`、`/api/healthz`、`/api/readyz`。healthz 应为 200；readyz 应为 200 且 version 为 3。`migration_required` 表示所需迁移缺失或接口权限不完整；`unavailable` 表示连接失败。

两个独立 PC 浏览器进入同一房间，分别选择真实书籍；一位暂停、恢复、留空结束，另一位应看到席位变化。再检查可选的 50 字一句话在个人资料汇总、可修改删除，其他账户不可见，删除不影响时长或琥珀。修改用户名后，讨论仍显示这本书独立的随机匿名名和 ID；列表只展示手写简介，点阅读全文查看可滚动的 Markdown 正文。三篇总结后允许一次后续感想；撤下和删除会释放相应的当前发表名额，旧已撤下内容也能删除。阅读记录及一句话每页最多五条，前后页切换替换列表，按书筛选同样分页。五小时解锁以服务端确认时间为准。

本地 SQL 与 Worker 验收不能代替你实际网络下的十人长测。上线后的稳定性还需要真实十人测试、数据库备份和平台额度监测；现有隔离项目负载脚本及备份方法保留在 README 中。回滚 Worker 不会回滚数据库。
# 新增私人书架部署

本次书架更新还需执行 Supabase **008 → 009 → 010**。在 Worker 运行时添加 `WEREAD_IMPORT_ENABLED=true` 后才开启在线微信预览；个人 Key 只由用户在网站一次性填写，不设置为构建或运行变量。完整 [书架部署 / 操作步骤](../features/weread-import.md) 包含迁移与就绪检查。其余 Cloudflare 构建 / 部署命令沿用上文。

