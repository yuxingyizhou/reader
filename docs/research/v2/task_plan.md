# 真实书籍、笔记、琥珀、匿名讨论与 Cloudflare

日期：2026-09-29。工作目录：D:/0000develop/htt/mekuru。沿用 PC、约十人、无产品付费、全托管要求。

## 最新需求

- 改善目前刺耳的程序噪声，支持自然环境录音、音量与平滑切换。
- 可见的邮箱注册、密码登录、账户退出与恢复密码；同时允许项目拥有者在 Supabase 后台创建账户。
- 选择实际阅读的纸质书/电子书：填写真实书名、作者，不提供书籍正文。
- 每次结束阅读产生独立私人记录，由用户写笔记。
- 琥珀采用最后一次纠正：同一用户对同一本书累计服务端确认阅读达到五小时后生成可见纪念物，关联该书笔记；不是每次结束都生成。
- 单独匿名讨论页，同一用户同一本书三篇总结，之后另有一次追加感想机会。私人笔记没有此名额限制。
- 应用迁移至 Cloudflare，保留 Supabase 数据和身份。

## 阶段

| 阶段 | 状态 |
| --- | --- |
| 核对现有代码、官方文档、澄清业务含义 | complete |
| 整理具体设计并自查 | complete |
| 用户审阅具体设计 | complete |
| 编写详细实施计划 | complete |
| 迁移、业务接口、权限与边界测试 | complete (local; remote SQL2 pending) |
| 书籍、登录、笔记、琥珀与讨论页面 | complete (review findings fixed and locally verified) |
| 声音试听与浏览器交互验收 | complete (local fixture; user listening pending) |
| Cloudflare 构建与 Worker 运行验证 | complete (local Worker; 9 checks + auth isolation) |
| 更新授权的 reader 仓库与部署操作文档 | complete; 73 source hashes verified, remote files preserved |
| 用户平台配置、正式部署、公网验收 | pending |

## 已知外部条件

- 只有 Supabase publishable key，不能代替项目管理员执行 SQL 或 SMTP 配置；提供可直接执行的增量迁移与平台操作。
- 尚无 Cloudflare 登录授权/账户信息；先完成可构建的项目，发布需要可用平台连接或用户在控制台导入仓库。
- 原 Vercel 构建成功，但用户提供的生成部署地址受 Vercel 认证保护；这不证明公网共读验收通过。
- 现有双读者真实 Supabase 验收通过，不代表十人长测；新的功能需要重新验收。

## 探索中错误

- 首次读取 src/hooks/useReading.ts 路径不存在，实际 hook 是 src/lib/use-reading.ts；已找到并读取。
- 两个推测的 Cloudflare 子路径打不开；已找到官方 OpenNext 页面 /workers/framework-guides/web-apps/opennext/。
- 原 Vercel 直接 Node fetch 连接超时；真实 Chrome 证实跳转至 Vercel 登录页，已保存独立部署验证报告。
