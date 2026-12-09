# 历史邮件配置与测试入口

重建分支后台建号不需要 SMTP。Cloudflare 的邮件预留配置和未开放注册范围见 [重建部署说明](cloudflare-rebuild.md)。以下 Supabase 邮件设置仅供旧站参考。

已经安装 Resend SDK，并加入 `scripts/maintenance/send-test-email.mjs`。脚本从环境变量读取密钥，收件人默认为 **yuxingyizhou05@outlook.com**，主题及 HTML 保留你提供的 Hello World 示例。没有硬编码真实密钥，也没有自动发送邮件。[Resend Node.js 官方用法](https://resend.com/docs/send-with-nodejs)

## 发送你提供的测试邮件

在本机 `.env.local` 追加以下内容，**将 `re_xxxxxxxxx` 替换为你的真实 API Key**。密钥在 [Resend API Keys](https://resend.com/api-keys) 创建，不要发到聊天里或上传到仓库。

```dotenv
RESEND_API_KEY=re_xxxxxxxxx
RESEND_FROM_EMAIL=onboarding@resend.dev
RESEND_TEST_TO=yuxingyizhou05@outlook.com
```

先预览参数（不会发信），再按需发送：

```powershell
npm run email:test -- --dry-run
npm run email:test
```

`onboarding@resend.dev` 测试域名只允许发往你注册 Resend 账户的邮箱。如果 Outlook 地址不是该邮箱，需要先在 [Resend Domains](https://resend.com/domains) 验证自己的发信域名，并将 RESEND_FROM_EMAIL 改为该域名下的地址。[测试域名收件限制](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

## 网站注册验证与密码恢复

独立测试邮件不是账户验证邮件；网站的验证链接由 Supabase Auth 生成，再通过 Resend SMTP 投递。

1. 在 Resend Domains 添加自己的域名/子域名，按页面要求设置 DNS，等待 Verified。
2. 在 Supabase Authentication → Notifications → Email → SMTP Settings 启用 Custom SMTP，填写：

| 字段 | 值 |
| --- | --- |
| Sender email | 已验证域名下的地址，如 `noreply@auth.example.com` |
| Sender name | 纸间 |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | 真实 Resend API Key |

参数依据 [Resend 的 Supabase SMTP 官方说明](https://resend.com/docs/send-with-supabase-smtp)。密钥只填 Supabase 的 SMTP Password；当前网页不需要此密钥。

3. 保持 Supabase Email provider、Confirm Email、Manual Linking 与新用户注册开启，配置 Cloudflare 网站的精确 `/auth/callback` 回调地址。
4. 配置完后，将 Cloudflare 构建和运行变量 `NEXT_PUBLIC_EMAIL_AUTH_ENABLED` 都改为 `true` 并重新部署。完成访客绑定邮箱→收到验证→同一浏览器打开链接→设置密码→退出并登录→找回密码的完整测试。

目前邮件开关默认 false，后台建号后可直接密码登录；你之后完成发信配置即可启用开放注册。当前未执行真实邮件投递或邮件账户验收。
