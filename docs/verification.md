# v2 最新验收（2026-09-29）

Cloudflare 部署错误追加验证：此前锁文件仅在 AWS/Wrangler 子目录安装 esbuild，OpenNext 的直接导入在独立部署环境失败，本机曾借用上级 Nuxt 项目的 esbuild 而掩盖问题。已在项目之外的独立临时目录按旧锁文件全新安装并复现相同 ERR_MODULE_NOT_FOUND。显式添加 esbuild@0.27.7 后再次 `npm ci --ignore-scripts`，验证 OpenNext 模块导入、项目内 esbuild 解析与原生二进制转换均通过；该独立目录的 60 项测试、Next/OpenNext 完整构建、Wrangler dry-run 全部通过（gzip 1115.44 KiB、26 个静态资源）。尚未确认 Cloudflare 正式部署成功。

| 项目 | 结果与范围 |
| --- | --- |
| npm test | 60 / 60，通过原有计时权限及新增书籍/笔记/琥珀/讨论 SQL 与控制器测试 |
| npm run typecheck | 通过 |
| npm run build:cloudflare | Next.js 生产构建和 OpenNext Worker 构建均通过 |
| Wrangler dry-run | 通过；Worker gzip 1115.35 KiB，26 个静态资源文件；未正式发布 |
| test:books-browser | 本地 Worker 上 9 项通过：真实选书、私人笔记、琥珀、3+1、网络 ACK 丢失重试、确定额度拒绝恢复、实际音频解码/播放、编辑和 PC 布局 |
| test:account-browser | 同一浏览器两个标签页模拟登录身份切换；新账户显示空草稿、fresh bootstrap 为新身份，无 pageerror |
| Worker 路由 | healthz 200、discussion 200、无参数 Auth 回调 307 到错误提示；readyz 503 / migration_required |
| Resend SDK | 脚本语法、缺失密钥拒绝及 dry-run 收件人 Outlook 检查通过；没有发信 |

browser 使用真实页面与实际 Worker 静态资源，Supabase Auth/Realtime 由本地 fixture 模拟；书籍 fixture 的业务数据使用生产 SQL 在 PGlite 执行。五小时截图由测试专用 SQL 注入 18000 秒，不是五小时实际阅读长测，生产没有注入时间接口。

独立代码审阅发现过期/换房访问丢失书籍、讨论缓存旧身份、明确拒绝后卡住待重试请求；已修复。额外回归验证了撤销邀请后的结束响应权限过滤及讨论请求去重。浏览器音频请求曾返回 204 空响应；文件直接解码有效，改为普通静态资源路径后实际 HTTP 解码/播放通过。Windows 预览进程占用 .open-next 导致一次 EPERM；停止预览后重新构建通过。

报告：artifacts/v2-browser-report.json、v2-account-report.json、v2-worker-report.json；截图 v2-amber-notes.png、v2-discussion.png 已人工查看。报告不包含真实会话或密钥。

尚未执行远端第二份迁移，readyz 已明确报告 migration_required。Cloudflare CLI whoami 显示未登录，尚无正式 Cloudflare URL。没有真实邮件投递/邮箱验证或恢复密码测试、十人远端长测、备份恢复验收。用户后续操作见 [Cloudflare](cloudflare.md) 与 [Resend](resend.md)。源码上传结果以 reader main 提交及被忽略的 reader-v2-upload-receipt.json 为准。

## 以下保留 v1 历史记录

历史双读者真实 Supabase 通过不代表 v2 已远端验收；历史 Vercel 部署说明由本次 Cloudflare 操作替代。

# 本地验证与上线边界

验证日期：2026-09-29；Windows、Node v24.15.0、Chrome。独立项目位于 mekuru，原工作区 Nuxt 应用未修改。没有创建、购买或发布远端平台项目。

## 本地验证结果

| 检查 | 结果 |
| --- | --- |
| `npm test` | 4 个测试文件，44 项通过 |
| `npm run typecheck` | 通过；最终生产构建也完成 TypeScript 检查 |
| `npm run build` | Next.js 16.3.6 生产构建通过 |
| `npm run start` + `npm run test:browser` | 生产服务 PC Chrome 验证通过 |
| `node tests/scene-visual.mjs` | 十席场景、键盘选择、低功耗与 WebGL context loss 降级通过 |
| `/api/healthz` | 200、status=ok |
| `/api/readyz` 无 Supabase 配置 | 503、status=unconfigured，符合预期 |
| 相机/麦克风权限 | 响应 Permissions-Policy 为 camera=(), microphone=() |
| 负载、备份脚本 | 语法检查通过；未连接远端执行 |

数据库 25 项测试在 PGlite 中执行生产 SQL，模拟平台 Auth/Realtime 基础设施，覆盖十席与第十一人、唯一约束、个人/公共/邀请房授权、房主退出后发现邀请房、接管与 epoch、seq 幂等/参数冲突、计时缺口、租约、休息、挂机提示、上海跨日、私有记录 RLS、邀请撤销、旧确认隐私、翻页与频道发送权限、重复迁移。

控制器 12 项覆盖串行命令、网络不确定重试、退出 ACK 丢失后的重试、有界队列、心跳合并、占座拒绝后的继续操作、旧快照、接管、权限失效和销毁后迟到 ACK。浏览器边界 4 项覆盖真实 HTTP 悬挂超时、存储复制后的同时存活标签区分/刷新恢复、同时创建标签隔离、使用服务器时间与本地经过时间过滤租约。场景 SSR 3 项检查安全呈现和功能降级。

生产浏览器检查 1366×768、1920×1080，确认入口、未配置服务提示、音频切换、页面无横向溢出、无 pageerror，以及初始 WebGL 不可用时 2D 座位仍可点击；认证回调缺少配置会显示明确消息并清理 URL 标记。没有用虚构读者/统计作为生产数据。

十席视觉测试使用明确标识的本地测试 fixture，不是实际多人网络验收。动画采样 1050ms 共 31 帧；低功耗时持续动画停止。框架内部有 Three.Clock 废弃警告，没有浏览器 pageerror。

## 审查修复

独立审查指出的重要问题已修复：复制标签页区分文档实例、跨标签身份变化清理业务状态、邀请房房主重新进入入口、退出不确定重试、撤销权限退出频道、请求超时/队列上限/心跳合并、按租约过滤席位。另修正最近七天的选择、验证返回的设置密码入口、认证失败消息、未配置邮件时隐藏邮箱承诺，补全白噪音与总静音。

身份清理、邮件升级与真实频道行为仍需要完整托管环境集成验证；本地单元测试不是这些远端场景的替代品。

## 尚需在你的项目验证

- 邮箱升级、密码设置、跨设备登录、跨标签身份广播和邮件送达。
- 十人跨连接并发争抢与 Realtime 授权撤销/缓存、JWT 更新、断线恢复。
- 十人真实网络短测和两小时长测，包括指令 P95 < 1 秒、错误、账本核对与同房稳定性。
- Vercel 预览/生产发布、配置变量、实际网络 HTTPS/WSS 和域名回调。
- 业务备份恢复、Auth 身份恢复、应用回滚和平台连续可用条件。

目前可交付完整本地源码、迁移与部署材料，不能宣称已经公网部署或十人远端长测通过。部署地址和逐步操作见 [deployment.md](deployment.md)。

## 用户项目真实接入验证更新

用户创建Supabase项目并完成迁移、匿名认证/手动关联/邮箱确认、私有实时设置后，提供Project URL和publishable key。本地已写入被gitignore排除的.env.local，邮箱UI保持关闭；配置后的Next.js生产构建通过，接入预览为http://localhost:3110。

`HOSTED_SMOKE_CONFIRMED=yes` + `npm run test:hosted` 在真实Supabase和两个独立Chrome浏览器上下文中通过9项检查：健康/依赖就绪、匿名身份/资料、入座、不同身份/座位与加入同步、休息不计时及恢复、真实心跳及重复seq幂等、同标签刷新恢复、离开同步、退出保存与统计。浏览器pageerror和RPC错误均为0；本次A读者确认36.232秒。两个实际访客的短时测试记录保留，访问均已正常结束。

首次验收脚本将恢复阅读后的额外合法确认计时误认为休息计时；已改为在仍休息时比较累计，再验证恢复与后续心跳。最终真实测试通过，产品SQL未因此修改。

结果保存在artifacts/hosted-smoke-report.json和hosted-two-readers.png；没有记录或打包Auth会话凭证。此结果只证明基本双读者接入流程，不代表十人两小时长测、邮件认证、公网Vercel部署或备份恢复已完成。
