# 历史验收（Supabase 版私人书架与微信读书导入）

Cloudflare 重建的验证结果见 [新的验收记录](cloudflare-verification.md)。旧实测不代表新 D1 上线。

本次实现私人封面书架、三种状态、搜索与排序、24 本分页、详情与移除后恢复，手工 / CSV / JSON / 微信预览确认导入。个人 Key 仅在请求中使用；导入不创建公共书目，明确进入阅读或讨论时才确认登记。旧阅读、笔记、琥珀及匿名身份继续使用原书目 ID。

| 检查 | 最终结果 |
| --- | --- |
| `npm test` | 8 个文件、96 项通过；实际执行 001–010 生产 SQL 的本地 PGlite fixture |
| `npm run typecheck` | 通过 |
| 干净安装与 Cloudflare 构建 | 项目外独立临时目录 `npm ci`，497 包；最终 `npm run build:cloudflare` 通过，不借用上级 Nuxt 依赖 |
| Wrangler dry-run | exit 0，gzip 1211.27 KiB；没有发布生产 Worker |
| 最终真实 Worker 浏览器 | 3124 端口：书架 12 项、旧书籍流程 17 项、跨标签账号及迟到初始化检查均通过，无 pageerror |
| 运行时开关 | 实际 Worker `/api/bookshelf/config` 读取运行变量并返回 `wereadImportEnabled:true`；不在前端复制私人配置 |
| 视觉检查 | 1366×900 书架卡片、空状态、长详情与导入预览截图；长文字有界，封面失败显示文字封面 |

测试拦截 Supabase Auth/RPC，并在本地数据库运行 SQL，不触碰生产数据。覆盖本人所有权与私有表权限、原账本不变、24/5 分页、来源绑定、不同版本匹配、原子回滚、丢 ACK 同 ID 重试及冲突、长中文按字节缩小批次、未知状态确认、600 本完整预览后明确选择 500 本、输入 Key 清理及跨账户隔离。微信网关使用文档 fixture，验证固定 URL、版本、参数层级、超时与响应大小、升级提示、正式账户验证及限流。

一次独立全变更审查无 Critical 问题；已修复初始化期间切账户后旧响应覆盖、显式更新漏同步外部进度 / 日期、过长中文批次超限、刷新后无法恢复移除书目、100% 无完成时间误标已读、封面换 URL 未重置错误、待确认批次仍能改变选择，以及详情写入期间关闭造成列表过期。修复后完成上述最终测试与 Worker 重建。

**未执行：生产 008–010 迁移、Cloudflare 正式发布、真实个人微信 Key 联调、真实十人长测。** 用户按 [书架部署与导入指南](../features/weread-import.md) 完成这些平台操作。没有发送邮件或保存个人微信 Key。以下为既有功能的历史验收。

# 历史验收（2026-09-29）

最新需求已实现：阅读结束可留空；可选私人「一句话」上限 50 个 Unicode 字符，汇入个人资料，可编辑和删除；阅读记录、确认时长与琥珀保留。用户名可自定义，每用户每书独立分配唯一随机匿名 ID/名称。公开总结正文仍为 6000 字，简介另写最多 200 字；卡片最多四行简介，全文在独立滚动窗口以 Markdown 排版，支持预览和草稿恢复。最新纠正：撤下或删除释放相应名额；撤下本人可见，删除清除文字且延迟重试不能恢复。阅读历史和一句话每页最多五条，前后页替换，按书筛选相同，删除尾页后回退至有效页。

003 至 007 生产增量 SQL 已在 PGlite 中实际执行：权限、空结束、50 字与 emoji 边界、删除不影响账本/琥珀、旧收据重试不恢复已删除文字、旧长笔记及旧讨论的迁移保留、简介独立存储与重试一致性、匿名身份唯一/隔书稳定、三加一额度均通过。没有通过 publishable key 对生产数据库执行这些迁移。项目管理员应按顺序应用尚未执行的 003 至 007，再部署新页面。

| 项目 | 结果与范围 |
| --- | --- |
| npm test | 5 个测试文件，79 / 79 通过 |
| npm run typecheck | 通过 |
| 干净依赖安装 | 项目外独立目录 npm ci --ignore-scripts，495 包；不借用上级项目依赖 |
| npm run build:cloudflare | Next.js 生产构建、类型检查、OpenNext Worker saved/build complete 均通过 |
| Wrangler dry-run | 通过；gzip 1244.86 KiB、26 个静态资源；未正式发布 |
| test:books-browser | 127.0.0.1:3122 真实 Worker 上 17 项通过；本地 SQL/Auth/Realtime fixture，不写生产 |
| test:account-browser | 两个标签页登录切换，前一账户的正文/简介草稿均不显示，无 pageerror |
| Markdown 和可访问性 | 长正文不在卡片显示；详情独立滚动；标题/粗体/代码排版；raw HTML 不执行、javascript 链接为空；Escape 关闭，焦点回到全文按钮 |
| 记录分页及讨论删除 | 本人记录每页 5 条、书籍筛选/稳定排序、前后页不追加；撤下/删除即时释放名额，旧撤下稿可删除，重试不复活 |
| 私人一句话 | 结束前 51 字禁止提交，空结束可补写，个人资料汇总可删除，访问数量与琥珀保留 |
| 自定义用户名与匿名 | 用户名保存；匿名 ID/名称每书稳定，换书不同；公开页面无用户名和 Auth ID |
| Resend | 保留脚本/config 接口；没有发送邮件 |

独立审查发现保存已有文章编辑会清除另一份未发表草稿，已修复为只在新文章发表成功时清理草稿；浏览器回归覆盖编辑成功后切书再返回，正文和简介仍完整保留。其余权限、迁移、幂等及 Markdown 安全检查未发现重要缺陷。

五小时琥珀截图由测试专用 SQL 注入 18000 秒，不是五小时实际阅读长测，生产没有注入时间接口。Auth/Realtime 在浏览器测试中由 fixture 替代，PGlite 是单进程；本地通过不能代替真实邮件、数据库多连接、Realtime 网络或十人远端长测。

报告：忽略的 artifacts/v2-browser-report.json、v2-account-report.json。截图 v2-amber-notes.png、v2-discussion.png、v2-post-reader.png 已人工查看。正式 Cloudflare 域名/新 SQL 远端应用仍以用户控制台为准；之前 readyz 的 migration_required 是历史检查，不能用来断言用户目前未应用 SQL2。平台操作见 [Cloudflare](../archive/cloudflare.md) 与 [Resend](../operations/resend.md)。

Cloudflare esbuild 排障历史：旧锁文件只有嵌套 esbuild，本地构建借用了父 Nuxt 项目依赖，干净安装复现 ERR_MODULE_NOT_FOUND；显式锁定 esbuild@0.27.7 后独立安装、转换及 OpenNext 构建通过。npm audit 当前提示这一版本在 Windows esbuild 开发服务器场景存在低严重度问题；此应用不启动 esbuild 开发服务器，Cloudflare 部署使用构建产物。没有执行会破坏锁定框架的 audit fix --force。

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
| `node tests/browser/rooms/scene-visual.mjs` | 十席场景、键盘选择、低功耗与 WebGL context loss 降级通过 |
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

目前可交付完整本地源码、迁移与部署材料，不能宣称已经公网部署或十人远端长测通过。部署地址和逐步操作见 [deployment.md](../archive/deployment.md)。

## 用户项目真实接入验证更新

用户创建Supabase项目并完成迁移、匿名认证/手动关联/邮箱确认、私有实时设置后，提供Project URL和publishable key。本地已写入被gitignore排除的.env.local，邮箱UI保持关闭；配置后的Next.js生产构建通过，接入预览为http://localhost:3110。

`HOSTED_SMOKE_CONFIRMED=yes` + `npm run test:hosted` 在真实Supabase和两个独立Chrome浏览器上下文中通过9项检查：健康/依赖就绪、匿名身份/资料、入座、不同身份/座位与加入同步、休息不计时及恢复、真实心跳及重复seq幂等、同标签刷新恢复、离开同步、退出保存与统计。浏览器pageerror和RPC错误均为0；本次A读者确认36.232秒。两个实际访客的短时测试记录保留，访问均已正常结束。

首次验收脚本将恢复阅读后的额外合法确认计时误认为休息计时；已改为在仍休息时比较累计，再验证恢复与后续心跳。最终真实测试通过，产品SQL未因此修改。

结果保存在artifacts/hosted-smoke-report.json和hosted-two-readers.png；没有记录或打包Auth会话凭证。此结果只证明基本双读者接入流程，不代表十人两小时长测、邮件认证、公网Vercel部署或备份恢复已完成。
