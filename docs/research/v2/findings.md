# 核对结果

## 项目现状

- Next.js 16.3.6、React 19.3.0、Three.js/R3F、Supabase Auth/RPC/Realtime；入口 ReadingApp.tsx 较集中，应拆出书籍、账户、笔记与讨论组件。
- 现有雨声是四秒棕噪音循环，白噪音是直接随机噪声，翻页声也是噪声包络；没有自然录音、用户音量或循环接缝处理。
- 邮箱入口由 NEXT_PUBLIC_EMAIL_AUTH_ENABLED=false 隐藏；已有匿名身份升级、密码登录、设置密码与 /auth/callback，但需要补全可见账户体验、恢复密码和正常账户状态。
- reading_visits 与 reading_segments 已具备每次会话和服务端计时，但没有真实 book_id、用户笔记或总结。
- 当前琥珀只有全局累计五小时提示及书的颜色，未有可查看的纪念物；新标准是单用户单书五小时。
- 现有读者资料/计时只允许本人访问，房间广播只带最小变更提示。新公开讨论应通过独立接口返回匿名数据，不能直接暴露这些私人表。

## 官方资料（2026-09-29 查询）

- [Cloudflare OpenNext 指南](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)：现有 Next 应用可通过适配器运行于 Workers。
- [OpenNext 版本与运行时支持](https://opennext.js.org/cloudflare)：Next.js 16 minor/patch 支持；使用 Node runtime；Windows 完整支持不保证，构建阶段仍需实测。
- [Cloudflare Next.js 指南](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/)：现在默认推荐 vinext，但页面注明 beta。为了保留已验证的 Next.js 行为，采用 OpenNext 路径。
- [Supabase 匿名身份升级](https://supabase.com/docs/guides/auth/auth-anonymous)：manual linking 已启用；updateUser 绑定邮箱，验证后设置密码，保持同一用户 ID。
- [Supabase 自定义 SMTP](https://supabase.com/docs/guides/auth/auth-smtp)：默认邮件服务仅向项目团队授权地址发送，且有低速率限制；开放注册需要配置 SMTP。
- 音频采用本地托管且有明确再使用许可的自然录音；当前只找到候选来源，尚未下载、试听或选择最终素材，不宣称音质问题已经修复。

## 用户已确认

真实纸质/电子书信息管理；单书累计五小时生成琥珀（最新纠正覆盖先前每次生成选择）；每次阅读私人笔记；三篇公开匿名总结另加一篇后续感想；开放注册与后台建号同时支持。
