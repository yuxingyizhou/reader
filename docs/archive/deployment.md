# 纸间：全托管部署

当前采用 Cloudflare Workers + 现有 Supabase，Resend 邮件配置留待后续。自有服务器与 Docker 不参与此次部署。

| 网站 | 操作 |
| --- | --- |
| [Cloudflare 控制台](https://dash.cloudflare.com/) | Workers & Pages 导入 [reader 仓库](https://github.com/yuxingyizhou/reader)，按 [Cloudflare 操作](cloudflare.md) 构建和部署 |
| [Supabase SQL Editor](https://supabase.com/dashboard/project/jciumvnpumifyxqqyddg/sql/new) | 执行第二份迁移，保留现有数据；设置网站与回调地址 |
| [Resend API Keys](https://resend.com/api-keys) / [Domains](https://resend.com/domains) | 后续配置发信；[Resend 操作](../operations/resend.md) 包含 SDK 测试与 Supabase SMTP |

本地 Worker 构建/运行验证不等于正式发布。Cloudflare 正式站点地址由你账户发布后生成，以控制台 Visit 链接为准。旧 Vercel 仍可保留做过渡；此次未删除旧平台项目。
