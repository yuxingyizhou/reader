# 纸间：全托管部署操作

本项目在 `D:\0000develop\htt\mekuru`。使用 Next.js + Supabase + Resend，面向 PC 十人共读，没有产品支付机制。自有服务器无需部署容器。以下平台项目由你创建和管理；目前源码已完成本地验证，尚未发布公网网站。

## 1. 需要访问的网站

| 网站 | 地址 | 用途 |
| --- | --- | --- |
| Supabase | [项目控制台](https://supabase.com/dashboard) | 登录、数据库、房间事务、实时连接 |
| Resend | [域名管理](https://resend.com/domains)、[API Keys](https://resend.com/api-keys) | 注册与验证邮件 |
| Vercel | [新建网站项目](https://vercel.com/new) | 托管 Next.js 网站、HTTPS |
| GitHub | [创建仓库](https://github.com/new) | 保存源码，并供 Vercel 导入 |

你最终的访问地址由 Vercel 部署成功后生成，一般为 `https://你的项目名.vercel.app`。之后可自行绑定域名。

## 2. 建立 Supabase 项目

1. 登录 Supabase，创建 organization 和 project，设置数据库密码，选一个适合实际使用网络的地区。保存密码到自己的密码管理器。
2. 等待项目准备完成，在左侧 **SQL Editor → New query** 打开查询。
3. 将 `supabase/migrations/202609290001_reading.sql` 的完整内容粘贴进去，点击 Run。这是生产业务迁移；不要粘贴 `tests/db-harness.ts` 中的测试基础设施。
4. 用下面的查询检查迁移已安装：

```sql
select public.service_ready();
select to_regprocedure('public.list_my_rooms()');
select name, capacity, visibility
from public.rooms
where id = '00000000-0000-4000-8000-000000000001';
```

应分别得到 `true`、已存在的函数，以及一间 10 席公共房。迁移不会删除现有业务数据，可重复运行；发布后的新修改应使用新迁移文件。

5. 在 **Authentication → Sign In / Providers**（名称可能随控制台版本变化）启用 **Anonymous Sign-Ins**；启用 Email，保持 **Confirm Email**，允许 **Manual Linking**。邮箱升级依次验证邮箱、设置密码，保留同一用户 ID。[官方身份升级说明](https://supabase.com/docs/guides/auth/auth-anonymous)
6. 将密码最小长度设为 10，保留认证限流。当前客户端没有 CAPTCHA 表单；若启用平台 CAPTCHA，需同步接入验证码组件与 token 后再上线，不能直接打开后认为匿名登录仍可用。
7. 在 Realtime 设置关闭 **Allow public access**。应用使用 `private:true` 的 `room:<uuid>` 频道。SQL 已安装私有频道权限，无需公开业务表的所有更新。
8. Data API 保持 `public` 为业务暴露 schema，**不要暴露 reading_private、auth、realtime**。业务写入由 RPC 完成，不给浏览器服务端管理权限。
9. 从项目 **Settings / Connect / API Keys** 获取 Project URL 和 **publishable key**。不同控制台版本入口不同。这两项用于网页。

先把这两个值保存在本机 `.env.local`，或下一步直接填入 Vercel。不要将数据库密码、Supabase secret/service_role、Resend API Key 填入 `NEXT_PUBLIC_*`。

## 3. 配置 Resend 邮件

1. 登录 [Resend Domains](https://resend.com/domains)，添加你拥有的发信域名或子域名，如 `auth.example.com`。
2. 按 Resend 页面给出的值，在域名 DNS 管理中添加记录，等待状态为 Verified。具体 DNS 值以你的控制台为准。
3. 在 [Resend API Keys](https://resend.com/api-keys) 创建用于发信的 API Key，保存到自己的密码管理器。
4. 返回 Supabase，进入 **Authentication → Notifications → Email → SMTP Settings**，启用 Custom SMTP，填写：

| 字段 | 值 |
| --- | --- |
| Sender email | 已验证域名下的邮箱，如 `noreply@auth.example.com` |
| Sender name | 纸间 |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | 你的 Resend API Key |

以上参数来自 [Resend 的 Supabase SMTP 官方说明](https://resend.com/docs/send-with-supabase-smtp)。保存后检查 Supabase 认证邮件限流，确保能覆盖十位读者的注册节奏。默认邮件服务限制收件地址，不适合作为真实读者的生产注册邮件服务。[Supabase SMTP 说明](https://supabase.com/docs/guides/auth/auth-smtp)

## 4. 准备源码仓库

推荐把 `mekuru` 文件夹的**内容**作为一个独立私有 GitHub 仓库，不上传工作区中的原有 Nuxt 项目。

你可以从 `artifacts/mekuru-source.zip` 解压得到可上传源码。该包不包含 node_modules、.next、真实环境变量、截图和备份。GitHub 创建仓库后通过 Add file → Upload files 上传解压后的文件，注意包含 `.env.example` 和 `.gitignore`。

如果使用本机 Git，也可以在 `mekuru` 目录创建仓库并推送到自己的 GitHub 仓库。依赖通过 `package-lock.json` 在平台安装，无需上传 node_modules。

## 5. 部署 Vercel

1. 打开 [Vercel New Project](https://vercel.com/new)，登录并连接 GitHub，Import 刚创建的源码仓库。
2. Framework 选 **Next.js**；Node.js 选 **24.x**，代码也在 package.json 指定了此版本。[官方 Node.js 24 支持说明](https://vercel.com/changelog/node-js-24-lts-is-now-generally-available-for-builds-and-functions)
3. Root Directory 根据仓库内容选择：

| 仓库结构 | Root Directory |
| --- | --- |
| 仓库根目录直接包含本项目的 package.json、src、supabase | `./` |
| 整个工作区已入仓库，项目位于 mekuru 子目录 | `mekuru` |

4. Build Command 为 `npm run build`，Install Command 为 `npm ci`，Output Directory 保持 Next.js 默认。
5. 添加环境变量：

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://你的项目.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=你的publishable_key
NEXT_PUBLIC_EMAIL_AUTH_ENABLED=false
```

先以 `false` 部署并验收访客流程。邮件配置完成后改为 `true`，重新部署并验收邮箱流程。Production 和 Preview 分别配置；预览测试尽量使用独立 Supabase 测试项目。

6. 点击 Deploy，等待构建完成，记录生成的网站地址。修改 `NEXT_PUBLIC_*` 后必须重新部署，变量会写入构建产物。
7. 返回 Supabase **Authentication → URL Configuration**：Site URL 填网站根地址，Redirect URLs 添加精确的 `https://你的网站/auth/callback`。本地测试可另外添加 `http://localhost:3100/auth/callback`。
8. 若邮件模板做过修改，验证按钮须使用 Supabase 提供的确认链接或正确的 TokenHash 流程；不要直接跳过 Supabase 验证跳到网站首页。保持默认模板先测试。
9. 邮箱验证应在发起验证的同一个浏览器中打开，PKCE 需要该浏览器的验证凭证。成功返回后页面打开设置密码步骤，失败会显示原因。

[Vercel 的 Next.js 部署说明](https://vercel.com/docs/frameworks/full-stack/nextjs)与[根目录/构建设置](https://vercel.com/docs/builds/configure-a-build)可用于核对控制台入口。

## 6. 绑定域名

在 Vercel 项目 Settings → Domains 添加你的域名，按 Vercel 给出的 DNS 值完成解析。网站可先使用 vercel.app 地址验收。绑定成功后，更新 Supabase Site URL 和新的 `/auth/callback` Redirect URL。旧验证邮件可能仍指向旧地址，需检查过渡期间的回调配置。

## 7. 上线验收操作

按顺序测试，确保实际使用的 PC 和网络可访问 Supabase HTTPS 与 WSS：

1. `/api/healthz` 返回 200；`/api/readyz` 返回 200。readyz 为 503 时检查公开变量、迁移以及 Supabase 项目状态。
2. 两台 PC 分别作为访客进入公共书房，显示两个不同座位；休息、换座、退出后统计更新。
3. 创建邀请房，复制链接让朋友进入；房主退出后能在“我的共读房”重新进入。撤销邀请后旧链接拒绝访问，旧参与者停止读取私人快照。
4. 相同身份刷新恢复当前访问；复制标签页需明确接管；接管后原标签停止写入。跨标签登录/退出时清掉旧身份的房间与记录视图。
5. 隐藏页面立即休息，持续失焦 15 秒休息；断网恢复不补记缺口。退出响应丢失后再次退出仍可确认保存。
6. 环境音、白噪音、翻页声、总静音和低功耗可用；WebGL 不可用时 2D 座位仍可操作。
7. 开启邮件 UI，访客先阅读并退出，再验证邮箱、设置密码、登录；确认阅读记录保留。登录另一个已有账户不会合并当前访客记录。
8. 在独立测试项目执行下面的负载脚本，先短测，再运行 2 小时。不要把未运行的长测记为通过。

```powershell
cd D:\0000develop\htt\mekuru
npm ci
$env:LOAD_TEST_SUPABASE_URL='独立测试项目URL'
$env:LOAD_TEST_SUPABASE_KEY='独立测试项目publishable key'
$env:LOAD_TEST_ISOLATED_PROJECT='yes'
$env:LOAD_TEST_SECONDS='120'
npm run test:load
# 短测通过后：
$env:LOAD_TEST_SECONDS='7200'
npm run test:load
```

脚本使用 11 个不同匿名身份，检查十人并发座位、第十一人房满、私有实时事件、15 秒心跳、重试幂等和账本，输出普通命令 P95、错误与时长；目标 P95 < 1000ms。脚本结束会离席和关闭连接，保留测试用户/房间供核对，因此使用独立项目。匿名限流导致建号失败时，按平台支持的测试方式处理，不取消生产限流。

9. 在独立项目演练备份恢复。`scripts/backup.mjs` 导出 public 和 reading_private 业务 schema；数据库外 Auth 身份、SMTP 和浏览器会话需另外按 Supabase 支持的流程处理。详见 `supabase/README.md`。

## 8. 费用与稳定运行

产品没有支付/订阅功能。平台套餐按你的运行要求自行选择：Vercel Hobby 限个人非商业用途；Supabase Free 低活动七天可能暂停，免费额度不等于持续可用保证。建议先用测试项目验证，再按实际使用、备份与连续可用要求决定生产套餐。

来源：[Vercel Hobby 条件](https://vercel.com/docs/plans/hobby)、[Supabase 项目暂停规则](https://supabase.com/docs/guides/platform/free-project-pausing)、[备份说明](https://supabase.com/docs/guides/platform/backups)。本次未创建付费项目或代购套餐。

## 9. 常见问题

| 表现 | 操作 |
| --- | --- |
| “阅读服务尚未连接” | 检查两个 Supabase 公开变量，重新构建/部署 |
| 匿名登录失败 | 检查 Anonymous Sign-Ins、认证限流、CAPTCHA 设置与网络 |
| 找不到 RPC | 确认运行完整迁移且选对项目，检查 SQL Editor 报错 |
| Realtime 连接失败 | 检查 WSS 网络、private 频道设置、迁移策略与用户 JWT |
| 验证邮件发不出 | 查 Supabase Auth 日志和 Resend Logs，核对域名验证、SMTP key 与发信限流 |
| 验证返回失败 | 检查精确回调 URL，在原浏览器重新申请邮件，避免复用过期链接 |
| 免费项目暂停 | 控制台恢复项目，并按连续运行要求评估套餐 |

不需要在聊天中发送任何密码或管理密钥。
