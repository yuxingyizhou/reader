# Cloudflare 重建设计

日期：2026-10-11。状态：用户已确认并实施，150 项测试与独立审查修复通过；线上资源尚未创建，部署验收见 docs/operations/cloudflare-rebuild.md。

## 目标与已确认范围

用户要求：从 Supabase 迁到 Cloudflare；旧数据很少，可以不迁移；免费套餐优先并明确额度与限制；PC 约十人稳定使用。重建账号、数据库、业务接口和实时连接，保留现有页面及既定业务规则。旧 Supabase 项目不删除，切换后不再依赖它；新账号、阅读记录、书架和讨论从空库开始。

延续现有决定：首版管理员创建约十个邮箱密码账号，普通读者只使用网站登录；访客仍能独立阅读。公开注册、访客升级和找回密码保留配置入口，邮件未配置时关闭。无产品付费机制，不加入手机 / 平板设计或额外主题。

## 方案比较与选择

1. 保留 OpenNext 服务端渲染，增加 D1 / Durable Objects：前端结构改动较少，但免费普通 Worker 10ms CPU 对运行 Next 服务端和密码运算不友好，必须测量后才能判断可用。
2. **选择：保留 Next.js / React / Three.js 页面，以 Next 静态导出发布；原生 Worker 接口 + D1 + SQLite Durable Objects。** 三个业务页面均为客户端应用，不依赖用户个性化 SSR，适合把页面作为静态资源交付；认证与业务耗时处理交给 Durable Objects。数据库和实时协调全部在 Cloudflare。这里的 Worker、D1 和对象绑定是托管资源，不是三个容器。
3. 全部业务放进一个 Durable Object 的 SQLite：事务直观，但数据查询、管理员检查及备份操作集中到对象私有存储，偏离用户使用 Cloudflare 数据库的期望；首版不选。

本次取消 Supabase SDK 与 OpenNext 运行依赖；继续使用 Next 构建静态页面。现有 CSV 规范化、导入 runner、Markdown、声音、场景和阅读控制器尽量复用，业务错误提示改成 Cloudflare 说明。

## 部署与资源

一个公开 Worker 托管静态导出的 `out` 资源并分派同源接口。绑定一个 D1 数据库 `DB` 和两个 SQLite Durable Object 类：`AuthRuntime`（标准认证服务及密码运算）与 `ReadingCoordinator`（业务顺序、房间订阅）。首版每个类使用一个固定对象，适合约十人，不提前拆分房间导致跨房原子操作困难。对象重启 / 休眠不丢业务状态。

认证使用 Better Auth 的 D1 支持、匿名和管理员能力；安装前核对稳定发布版本并精确锁定。标准密码 KDF 保持库安全参数，不为了免费 CPU 降低强度。认证 handler 在 AuthRuntime 内执行，普通 Worker 只分派请求；如果依赖在真实 workerd 不兼容，暂停这一实现选择并报告实际证据，不自行退回普通快速密码哈希。

静态页面通过 Workers Assets 直接交付。动态接口不进入 Next 服务端渲染；HTML、脚本和资源均保留现有安全响应头。Worker 拒绝把未知 `/api` 路径当成页面，接口统一 no-store。正式地址仍采用控制台实际显示的 workers.dev 或用户域名，不猜账户子域。

## 数据模型与事务边界

D1 是业务唯一权威数据库，创建独立 SQLite 迁移目录，不执行旧 PostgreSQL 001–010。身份表由认证库定义；业务表包括 profiles、rooms、room_permissions、reading_visits、reading_segments、reading_command_receipts、daily_totals、book_totals、ambers、reading_notes、books、anonymous_identities、discussion_posts、discussion_receipts、shelf_entries、shelf_sources、shelf_import_receipts、rate_limits 和 schema_version。

私人表所有访问必须由服务端已验证的 actor 约束。浏览器不能直连数据库，没有公开 D1 SQL 执行接口，API 不接受调用者提供的 userId 作为身份。公共目录只保留明确登记的书名 / 作者；书架来源、ISBN、状态、私密标记和笔记不公开。

ReadingCoordinator 用显式有界队列串行业务写操作，跨 await 也保持顺序；不能把 Durable Object 的事件机制误认为自动锁住整个异步请求。每次操作读取并校验 D1 状态，单次 `DB.batch()` 原子提交变更、确认账本和收据。唯一索引保护一个人只有一个未结束访问、同房同席只有一人；D1 版本校验触发器在 batch 内拒绝过期提交，不能只靠内存队列。冲突重新读取后有界重试，同一请求必须保持原参数与 requestId / epoch / seq。

不使用 D1 和对象 SQLite 双写阅读账本，不采用异步复制后才能看见的时长。DO 的 SQLite 仅存少量必要的持久协调 / 限流状态，WebSocket 附件用于恢复连接信息；读书时长、配额和业务收据均在 D1。任何写入失败不提前返回成功，不增加时间、不生成琥珀。提交成功但响应丢失时读取原收据，不能再写一次。

SQL 必须参数化；对正文 / JSON / 元数据复用现有长度及 URL 规则。D1 单语句参数、单次调用查询上限会影响导入，每批从既有最多 50 条进一步按 SQL 参数、查询数和字节预算缩小；客户端仍一次最多选 500 本，保留部分确认进度和同 ID 重试，不把一个 batch 自动拆成若干非原子子批。

## 登录、管理员与会话

正式用户继续邮箱密码登录、自定义用户名、修改密码和退出。管理员可以创建、停用账号及重置密码，不能通过界面读取密码。首个管理员通过管理电脑运行一次性受限引导命令创建：服务端秘密不进浏览器或仓库；初始化后关闭引导入口。正式管理员登录后才能访问 `/admin/users`，角色来自服务端存储而不是邮箱匹配或浏览器开关；普通账号 / 访客无权限调用同一接口。

首版关闭公开注册，先手动建十个正式账号；邮件配置后可开启验证注册 / 恢复。邮件使用现有 Resend 配置接口，取消 Supabase SMTP 指令；密钥由用户在 Cloudflare Secrets 配置。注册配置关闭时按钮显示原因，不承诺发送邮件。若开放访客升级，保持原业务身份是独立验收项；登录另一个已有账号始终不合并访客记录。

会话使用 HttpOnly、Secure、SameSite cookie，浏览器不保存访问令牌；写入验证 Origin 与库的 CSRF / 会话规则。新身份由服务器分配随机 ID。跨标签使用 BroadcastChannel 通知重新获取真实会话，所有私人页面已有 epoch 防迟到响应机制继续保留；退出、停用和改密后撤销会话并清理连接，不能只清本地 UI。活跃阅读时账号操作的服务端检查也必须生效，不能只禁用按钮。

访问登录入口时不能透露某邮箱是否存在；分布式限流涵盖 IP 与账户，匿名创建另有限制，避免无限生成空账户。匿名账号退出不能恢复数据的现有边界需在界面说明。管理员修改其他读者账号有审计记录，但日志不输出邮箱密码、cookie、私人笔记或微信 Key。

## 阅读与实时共读

保留单人 / 公共 / 邀请房、约十席、恢复与显式接管、页声和席位显示。统一服务端计时：心跳 15 秒、租约 45 秒、单次确认最多 20 秒；休息及失焦不计时、断线不补记。上海日界拆分账本；同人同书累计 18000 服务端确认秒才生成一枚琥珀，外部进度 / 日期 / 已读状态不计入。

命令和确认由现有 ReadingController 管理，服务端以本人 visit、epoch、严格 seq 和原参数收据校验。抢位失败不结束原阅读；另一标签或设备需明确接管，旧 epoch 不能计时。邀请旋转 / 撤销不暴露旧私人快照，房主离开不关闭他人的阅读。

实时订阅使用 Hibernation WebSocket。连接鉴权验证 cookie、房间可见性、邀请版本与会话；服务器发送最小变化提示，客户端重取授权快照。客户端不能自行广播房间快照或增加时长，WebSocket 在线不代表占座。事件发送前再次校验会话 / 邀请权限；撤销时主动关闭失权连接，休眠唤醒也重新校验附件，不能相信旧附件的授权。

正常心跳不广播全房，重连立即重取快照；并发恢复、权限失效和断线时仍以 D1 状态为准。广播失败不撤销已提交账本，客户端下一次心跳 / 重连可恢复。无房间使用时不设常驻 interval，按请求惰性清理过期访问，不为了保持活跃产生后台流量。

## 已确定的文字、书架与微信功能

- 阅读结束可以留空；可选私人「一句话」最多 50 个 Unicode 字符，汇入个人资料，可补写、编辑、删除；删除不影响时长或琥珀。历史与一句话每页最多五条。
- 每用户每书独立的固定随机匿名 ID / 名称，数据库唯一约束，不暴露账号 ID、邮箱或用户名。阅读总结正文 6000 字、手写简介 200 字，列表最多四行、全文独立滚动 Markdown。当前发表最多三篇总结和一次后续感想，撤下 / 删除释放名额，删除后旧重试不复活。
- 私人封面书架：想读 / 在读 / 已读、筛选排序、24 本分页、详情与恢复移除书籍。手工 / CSV / JSON / 微信导入先预览再确认，保持来源去重、手动选择版本、资料更新不覆盖本人状态、后台原子收据。
- 微信官方网关的规范化和固定版本调用继续复用，个人 Key 请求结束清空，不存环境、数据库、日志、URL 或持久浏览器存储。正式账号验证改为新 cookie 会话；仍每账户每分钟三次预览，关闭开关 / 限流 / 超时信息使用固定中文错误。第三方接口结构和实际账号联调以执行时官方文档为准。

## 免费额度与可验证预算

截至设计调查：普通 Worker 免费 100000 请求/日、每请求 10ms CPU；D1 免费 500 万读取行/日、10 万写入行/日、总 5GB、单库 500MB，7 天 Time Travel。SQLite DO 免费 100000 请求/日、13000 GB-s/日、总 5GB、单对象 1GB；各服务额度独立，索引和限流写入也计量。DO 默认每次 CPU 上限 30s，不意味着免费时长无限。

预算场景：10 人各读 2 小时，15 秒一次心跳，共约 4800 个心跳；它是测试负载假设，不是日使用上限或既有事实。以实际 D1 meta 统计每次心跳的表与索引写入，优化目标为该场景全部业务写入不超过免费日额度 70%，给登录、书架导入和讨论留余量；更多阅读时间按测得单位成本重新评估。避免每次心跳反复写历史收据大 JSON / 多个无用索引；仍需保留足够幂等凭证，不能为了省行数破坏 seq 重试。

所有费用依赖按需使用，不启用付费套餐 / 付费存储 / Queue / R2；不设防暂停保活任务。配额用尽时明确暂停对应写入，不用客户端秒数补账；读者保留未提交文字可重试。只有真实 Worker 指标和多人短测完成后才能判断免费方案达到目标，不能用本地通过保证永久免费或十人长期稳定。

## 重建过程、验收与交付

先完成独立新后端和本地 Wrangler D1 / DO 测试，替换前端接口后删除 Supabase 运行引用；历史迁移和验收文件保留为历史参考，不参与新建库命令。首个发布使用新 D1 绑定，先在新预览 Worker 验收，用户确认实际可用后再切换正式域名；不自动清空旧项目或购买服务。

必须覆盖：真实 SQLite 迁移、D1 batch 回滚 / 版本冲突、DO 重启 / Hibernation、同用户跨房并发、第十一人抢位、旧 epoch、丢 ACK、跨午夜、私密房权限、账号与 cookie / CSRF / 跨标签切换、管理员越权、笔记删除、三加一额度与匿名唯一、书架批次参数上限和故障恢复。保留所有旧行为的浏览器验收，后端 fixture 改为新协议；不能把只跑旧 PGlite 或模拟接口当作新 D1 / DO 验证。

实际命令验证包括单元、类型、静态导出、干净安装 / Wrangler dry-run、本地真实 Worker 三类浏览器、认证密码运算测量及十个独立上下文共读。远端需用实际免费项目确认 CPU / 读写 / 连接和恢复，再安排两小时测试；没有平台权限时提供明确手动命令并记录未执行。

交付新的 D1 SQLite 迁移、绑定配置、管理员引导脚本与十账号操作、部署 / 邮件 / 备份 / 回滚指南、验收结果和 reader 仓库已授权快进更新。回滚前端不回滚或删除新 D1。最终不提供虚构域名，不在聊天中索取管理员密码或 API Key。

## 主要官方依据

- [D1 概述](https://developers.cloudflare.com/d1/)、[原子 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/)、[额度](https://developers.cloudflare.com/d1/platform/limits/)、[用量](https://developers.cloudflare.com/d1/platform/pricing/)
- [Worker 免费 CPU / 请求限制](https://developers.cloudflare.com/workers/platform/limits/)、[静态资源](https://developers.cloudflare.com/workers/static-assets/)
- [Durable Objects 限制](https://developers.cloudflare.com/durable-objects/platform/limits/)、[价格](https://developers.cloudflare.com/durable-objects/platform/pricing/)、[WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Better Auth D1 支持](https://better-auth.com/docs/adapters/other-relational-databases)、[匿名身份](https://better-auth.com/docs/plugins/anonymous)、[管理员](https://better-auth.com/docs/plugins/admin)、[密码](https://better-auth.com/docs/authentication/email-password)

自检：费用和旧数据策略来自用户；保留密码登录且不弱化 KDF；明确 D1 为唯一账本、防跨 await 并发和 batch 版本守卫；管理员角色和引导不暴露；静态资源 / 同源认证 / 新数据库权限均有边界；没有未决产品范围或占位符。具体表字段、接口参数和依赖版本在本文确认后的实施计划落实。
