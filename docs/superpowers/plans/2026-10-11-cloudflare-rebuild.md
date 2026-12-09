# Cloudflare 后端重建 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans for the preserved Native execution choice, or superpowers:subagent-driven-development if the user explicitly changes it. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在免费优先的 Cloudflare 环境重建纸间后端，移除 Supabase 运行依赖，保留十人 PC 阅读与书架 / 笔记 / 琥珀 / 匿名讨论。

**Architecture:** Next.js 静态导出由 Workers Assets 交付，同源原生 Worker 分派请求。AuthRuntime 承担 Better Auth 和密码运算，ReadingCoordinator 串行业务写入与 WebSocket；D1 是业务唯一权威库，原子 batch、版本守卫与收据保护状态。

**Tech Stack:** 现有 Node24、Next16.3.6、React19.3.0、Three / R3F、Vitest5、Playwright；新增精确 `better-auth@1.7.7`，开发 `auth@1.7.7`、`miniflare@5.20260926.0-alpha`、`@cloudflare/workers-types@5.20260926.1`，保留现有 wrangler4.143.0 / esbuild0.27.7。这些版本已只读核实存在；Miniflare 版本取当前 Wrangler 配套依赖，不升级框架。

**Spec:** [用户已确认设计](../specs/2026-10-11-cloudflare-rebuild-design.md)。执行前读 spec、当前 `.planning/cloudflare-rebuild` 和相关 Next 随包指南。

## Global Constraints

- 免费套餐优先，PC 约十人；无产品支付、不启用付费计划 / R2 / Queue / KV，不购买服务。
- 旧数据与旧账号不迁移，建立新数据库；不删除旧 Supabase、旧仓库或父 Nuxt 项目。
- Next 页面保留，`output:'export'`，动态 API 移至原生 Worker；不运行 Next SSR。API 与页面同源，未知 API 必须 JSON404。
- 一个 D1 `DB`；SQLite DO `AUTH_RUNTIME` / `AuthRuntime`、`READING_COORDINATOR` / `ReadingCoordinator`，固定对象名 `auth-v1` / `reading-v1`。D1 唯一权威账本，不双写时长。
- 密码使用 Better Auth 默认 scrypt，不降低安全参数；HttpOnly / Secure / SameSite cookie，Origin / CSRF，UUID 由服务器产生。访客登入已有账号不合并 / 删除旧业务。
- 首版管理员后台建约十个邮箱密码账户。公开注册与访客升级关闭，Resend 邮件保留配置接口；未配置时不能声称邮件已发送。
- 心跳15s、租约45s、单次最多确认20s；休息5min释放、2h无活动提示、15min无确认结束；上海跨日；同用户同书18000确认秒生成唯一琥珀。
- 一句话可空、50个Unicode字符、私有且可删除；历史 / 一句话5条分页。讨论正文6000、手写简介200、四行列表、每人每书当前三篇总结加一次感想，撤下 / 删除释放，随机身份隔书唯一。
- 封面书架24本；文件2,000,000bytes / 500本；单次最多选500，批次最多50但适应D1限制；Key仅请求内使用，微信正式账户每分钟3次。
- D1免费每调用50查询、每语句100参数 / SQL100KB、LIKE模式50bytes；不得把 batch 中的多个语句当作一次查询计数。索引与限流计入免费写入预算。
- 未获得平台资源时提供可执行操作，不虚构上线与真实用户验收。Native 方法已由会话选择保留；最终做一次独立全变更审查。
- 项目没有本地 .git，不初始化父项目。任务末记录文件 / 测试 / 检查点；执行前按 using-git-worktrees 核对隔离现状，沿用独立 mekuru 目录；完整源码可授权上传 reader 的重建分支，现有 main 不在新库准备前切换。

## Review Focus

1. DO 跨 await / 重启 / D1迟到提交：版本守卫使过期批次整体回滚，同 ID重试只计一次；Task1、3。
2. 默认匿名插件删除 / 自动关联、登录时另一标签仍在读：身份不合并且账号切换有服务端读书检查；Task2、8。
3. D1长中文LIKE、100参数和50查询预算：搜索可用、导入缩批仍原子、失ACK重试不重新分配批次；Task5、6。
4. 休眠连接保存旧会话 / 旧邀请权限：广播前重新授权，撤销即时关闭，不暴露旧私人快照；Task4。
5. 新源码推main自动部署，但新DB/管理员尚未创建：隔离重建分支与新预览Worker，readyz明确缺配置，正式切换有检查点；Task9、10。

## 文件职责与合同

服务端集中 `src/server/cloudflare`，浏览器 `src/lib/api.ts` / `auth-client.ts` / `realtime.ts`。保持现有 `src/lib/types.ts` 和 `bookshelf/types.ts` 的 camelCase业务返回，不能伪装 Supabase SDK 来继续调用 `.from()`。

新迁移 `cloudflare/migrations/0001_auth.sql`（认证库生成）、`0002_core.sql`（profile/房间/账本/guard/限流）、`0003_books.sql`（目录/笔记/匿名/讨论）、`0004_shelf.sql`（私人条目/来源/收据）。迁移跟踪schema版本4；旧supabase目录保留历史，不用于新DB。具体Auth列名取1.7.7生成器结果，不复制旧版本 account/provider 字段。

Task1在 `protocol.ts` 定义：

```ts
type Actor = {userId:string;sessionId:string;isAnonymous:boolean;role:'user'|'admin'};
type ApiRequest = {method:RpcName;args:Record<string,unknown>;requestId?:string};
type ApiResult<T> = {data:T}|{error:{code:string;message:string;retryable:boolean}};
type Statement = {sql:string;params:unknown[]};
type Mutation<T> = {scope:string;version:number;statements:Statement[];result:T;events:RoomEvent[]};
type RoomEvent = {roomId:string;event:'snapshot_changed'|'page_turn';serverNow:string};
type SessionView = {user:{id:string;email:string|null;emailVerified:boolean;isAnonymous:boolean;role:'user'|'admin'};expiresAt:string}|null;
```

Actor只由AuthRuntime验证cookie生成，内部DO RPC不会暴露HTTP路由；外部 `X-User-Id`、role等头忽略。协议dispatcher固定白名单：保留当前readingApi / booksApi / shelfApi所用的RPC名称和p_*参数，业务定义在 `rpc-contracts.ts`，按类型映射返回。新增 `get_book(p_book_id)` 替代Discussion直接表查询。请求大小默认65536bytes，导入批次上限500000bytes，微信请求4096bytes；不使用客户端传入的时间或累计值。

公开同源入口：`/api/auth/*`、`POST /api/rpc`、`GET /api/session`、`GET /api/ws/rooms/:roomId`、`GET /api/healthz`、`GET /api/readyz`、`GET /api/bookshelf/config`、`POST /api/bookshelf/weread/preview`、受限 `POST /api/admin/bootstrap`。管理员专用 `GET /api/admin/users?page=1`（20条稳定分页）、`POST /api/admin/users`（email/name/password）、`POST /api/admin/users/:id/status`（disabled:boolean）、`POST /api/admin/users/:id/password`（password）；拒绝普通调用者自改role。系统readyz返回 `{status:'ready',version:4}`；缺D1/DO/secret/schema时报503与明确码，不输出内部凭证。

## Task 1：D1事务基础、协议与真实Worker测试架

**Files:** Create `src/server/cloudflare/{env,protocol,rpc-contracts,errors,db,queue,auth-options,coordinator}.ts`、`cloudflare/migrations/{0001_auth,0002_core}.sql`、`tests/integration/cloudflare/{harness,worker,db.test}.ts`、`scripts/{build-worker-tests,generate-auth-schema}.mjs`；Modify `package.json`、lock、tsconfig、vitest。

**Interfaces:** `read<T>(db:D1Database,statement:Statement):Promise<T[]>`；`commit<T>(db:D1Database,mutation:Mutation<T>):Promise<T>`；`enqueue<T>(work:()=>Promise<T>):Promise<T>`；Coordinator内部 `reserveAccountChange(request:Request):Promise<{userId:string;nonce:string;expiresAt:number}>` / `finishAccountChange(userId:string,nonce:string):Promise<void>` / `verifyAccountChange(userId:string,nonce:string):Promise<boolean>` 由Task2认证验证接入，Task3加入join检查。测试 `createHarness():Promise<{fetch:typeof fetch;db:D1Database;dispose:()=>Promise<void>}>`，只测试进程取得DB，生产无注入时间 / 执行SQL端点。

- [ ] 写 `db.test.ts`：迁移重放不重复默认十席房；bind参数与SQL注入；同人同席唯一；batch第二语句失败全部回滚；两个同version并发仅一个成功、另一个零副作用；await悬挂时后续写不能插队，队列上限64返回BUSY。
- [ ] 跑 `npm test -- tests/integration/cloudflare/db.test.ts`，确认缺新模块 / migration 的RED；然后安装Tech Stack中所需精确依赖。提取auth-options（D1/匿名/admin/UUID配置）供固定auth1.7.7生成0001，Task2复用同份配置，不手工猜schema。
- [ ] 创建SQLite表：UTC毫秒INTEGER、秒计数允许毫秒精度、不以本地日期字符串作时钟。guard表 + BEFORE INSERT触发器 `RAISE(ABORT,'VERSION_CONFLICT')`，batch先guard后所有变更，末尾增加版本并移除guard；scope版本存D1，不是内存。绑定参数统一、SQL错误映射领域码，限制语句数和payload。
- [ ] 实现真实Miniflare harness：esbuild构建测试Worker，配套兼容日期2026-09-29及nodejs_compat，阶段一只绑定已有Coordinator、D1和临时测试secret，执行0001/0002。Task2加入AuthRuntime，后续迁移存在时再纳入。不得偷用父node_modules；await dispose清理owned进程，不导入生产env/Resend/微信Key。
- [ ] 同时跑db测试与typecheck，检查D1 meta能统计rows_read/rows_written；保存检查点及迁移结构，Task2只核对生成schema是否覆盖实际认证配置。

```ts
expect((await Promise.allSettled([commit(db,m1),commit(db,m2)]))
  .filter(x=>x.status==='fulfilled')).toHaveLength(1); // 同scope/version
expect(await countSegments(db)).toBe(1);
await expect(commit(db,invalidSecondStatement)).rejects.toThrow();
expect(await countSegments(db)).toBe(1); // 整批回滚
```

## Task 2：标准认证、管理员API与一次性建号

**Files:** Create `src/server/cloudflare/{auth,auth-runtime,auth-guard,auth-rate,admin,mail}.ts`、`scripts/cloudflare/bootstrap-admin.mjs`、`tests/integration/cloudflare/auth.test.ts`、`tests/unit/admin-bootstrap.test.ts`；Modify harness、auth-options、0001生成结果与Coordinator内部会话验证。

**Interfaces:** `createAuth(env:Env):ReturnType<typeof betterAuth>`；`AuthRuntime.fetch(request:Request):Promise<Response>`；内部 `resolveActor(request:Request):Promise<Actor|null>`、`session(request:Request):Promise<SessionView>`、`adminAction(request:Request):Promise<Response>`；`assertNoActiveVisit(db,actor):Promise<void>`；`sendAccountEmail(env,mail:{to:string;subject:string;html:string}):Promise<void>`。

- [ ] RED测试真实密码创建 / 登录 / 错密 / 改密 / 注销；访客登录正式账户前后ID不同，访客书架 / 记录不被删除或搬迁；伪造actor头无效；普通用户与访客admin403；已结束与活跃访问的账号切换；改密撤销其他会话、ban立即拒绝请求。
- [ ] 跑auth目标测试确认RED；复用Task1依赖与auth-options，按实际配置核对固定CLI/getMigrations生成0001无需额外列补丁。原生D1适配、匿名和admin插件、UUID生成器；`disableDeleteAnonymousUser:true`，不启用onLinkAccount搬迁。所有UserAccount生成 / 验证在AuthRuntime执行，不在普通Worker哈希。
- [ ] 配置baseURL固定APP_ORIGIN，trustedOrigins精确匹配、生产cookie Secure/HttpOnly/SameSite；本地仅localhost受限例外。默认session7天、撤销可即时发现，不用长期cookie缓存绕过停用。只开放网站实际使用的Auth路由，关闭注册、角色修改 / impersonation等未授权插件能力。
- [ ] 在认证方法前核验活跃visit；修改会话操作调用Task3内部 `reserveAccountChange(request:Request):Promise<{userId:string;nonce:string;expiresAt:number}>` / `finishAccountChange(userId:string,nonce:string):Promise<void>`。Coordinator验证原cookie、无活跃visit后在D1记录60s锁，join检查锁并拒绝AUTH_CHANGE_IN_PROGRESS。AuthRuntime在返回新cookie前复验nonce；锁过期/变更就撤销此次新会话并返回可重试错误，不让迟到login放行。finally条件释放自己的nonce，不能删除别人的新锁；测试延迟login同时join及DO重启遗留锁恢复。内部resolveActor不排在认证写队列后，避免AuthRuntime等待Coordinator又互相等待认证队列。ban先让会话无效并通知关闭连接，旧visit由服务端结束 / lease清理，不能继续累计。
- [ ] 分布式限流：DO SQLite计数，登录每IP30/10min + 每规范化邮箱10/10min，匿名每IP10/10min；IP来自Cloudflare可信request字段，忽略浏览器伪造转发头。错误不区分未知邮箱 / 错密，不输出私人异常。
- [ ] bootstrap脚本通过stdin输入密码、不在参数 / 日志输出；使用 `ADMIN_BOOTSTRAP_SECRET` 调受限入口，首管理员成功后D1引导状态永久关闭。验证缺secret / 重放 / 两个并发 / 失败半成品不能授予权限；管理员创建普通用户通过库API，只返回ID/邮箱，不回显密码，记录无敏感内容的审计。
- [ ] 在真实workerd测scrypt成功与CPU预算，未通过不能改成快速哈希。跑认证、bootstrap、typecheck；保存实际schema及检查点。邮件默认关闭、函数接口可用，后续Task8验证配置入口。

## Task 3：房间、确认计时、恢复与原子收据

**Files:** Create `src/server/cloudflare/{reading,rooms,clock,ledger,receipts,rate-limits}.ts`、`tests/integration/cloudflare/reading.test.ts`、`tests/integration/cloudflare/ledger.test.ts`；ModifyCoordinator、core迁移 / RpcContracts。

**Interfaces:** `ReadingCoordinator.execute(request:Request,input:ApiRequest):Promise<unknown>`；内部 `reserveAccountChange(request:Request):Promise<{userId:string;nonce:string;expiresAt:number}>` / `finishAccountChange(userId:string,nonce:string):Promise<void>` 供Task2，不能映射外部HTTP。`executeReading(db,actor,input,nowMs:number):Promise<Mutation<Snapshot>|Snapshot>`、`bootstrapProfile(db,actor,nowMs):Promise<Bootstrap>`、`splitShanghai(startMs:number,endMs:number):{day:string;seconds:number}[]`；now仅服务端内部Date.now，不来自HTTP。

- [ ] RED：10人入座第11人ROOM_FULL；同人跨房同时join只有一个active；换房无席保留旧访问；同标签恢复、另一标签无takeover拒绝；接管后旧epoch零计时；两次同seq原body相同返回原ACK，变body SEQ_CONFLICT，丢ACK再读收据总时长不增。
- [ ] RED ledger：20秒上限、45秒过期不补记、rest/resume/confirm/move/leave、休息5min释放、2h无活动提示/15min无确认结束、上海午夜拆片、失败batch不改变visit/segments/totals、DO重启之后原seq重试只读收据。
- [ ] 跑reading/ledger测试确认RED；复用旧001/002业务规则作为行为参考，逐个实现当前readingApi名称 / p_*参数，全部用户来源Actor。时长结算、日/书汇总、visit状态、lease、receipt同batch提交，最小够用索引，保留ACK后权限重验。
- [ ] Coordinator队列承接Task1，内部重新resolveActor，不相信跨DO调用时缓存的actor；账户切换锁由Task2/3同一协调入口管理。D1版本冲突最多3次内部重读，保持请求参数，不生成新requestId / seq。队列溢出 / D1额度返回retryable，不谎报成功。
- [ ] D1账本累计唯一解锁18000秒琥珀，只有publicbook已关联才归集；正常heartbeat不产生room event，状态变化仅提交后广播。默认公共房UUID与原页面兼容，单人房capacity1，邀请哈希只存服务端，rotate原token仅一次返回。
- [ ] 跑reading、ledger、原controller/client-boundaries纯测试与typecheck；记录D1每次心跳实际写行，而非表操作数量，保存检查点。

```ts
const ack=await command(original);
expect(await command(original)).toEqual(ack);
expect(await totalSeconds(actor)).toBe(before+20); // 间隔大于20s仍封顶
await expect(command({...original,body:'改了原内容'})).rejects.toThrow('SEQ_CONFLICT');
expect(await activeVisits(actor)).toHaveLength(1);
```

## Task 4：Hibernation实时订阅与撤销权限

**Files:** Create `src/server/cloudflare/{room-sockets,room-permissions}.ts`、`src/lib/realtime.ts`、`tests/integration/cloudflare/realtime.test.ts`；ModifyCoordinator/AuthRuntime内部通知。

**Interfaces:** `acceptRoomSocket(request:Request,roomId:string):Promise<Response>`；`emitAuthorized(events:RoomEvent[]):Promise<void>`；`closeSessions(sessionIds:string[]):Promise<void>`；客户端 `roomChannel(roomId,onChange,onPageTurn,onStatus):{close:()=>void}` 保留hook需要的状态名SUBSCRIBED/CHANNEL_ERROR/CLOSED。

- [ ] RED：socket连接不等于席位；无cookie、跨Origin、无邀请权限拒绝；私密房主可回去；休眠重启后attachments不能直接授权；邀请撤销 / 账号ban / 注销后不再收到变化提示；客户端伪造snapshot/page_turn不广播也不计时。
- [ ] 用实际Miniflare WebSocket端点跑RED；实现acceptWebSocket/serializeAttachment，附件仅roomId/sessionId和权限版本、不存密码 / Key / 完整私有快照。连接 / 消息 / 广播前通过Task2验证session与Task3房间权限，撤销时关闭相应socket。
- [ ] page_turn走受限业务调用，原10秒限流，验证visit/epoch/actor后才最小广播。每次重连取snapshot，前端退避1/2/4/8秒、最大30秒，close终止重连，不用Presence授席。
- [ ] commit成功广播失败不撤销账本；测试重连恢复与客户端heartbeat resync，不重复确认时间。无setInterval保活，无房间使用时可休眠。
- [ ] 跑实时、阅读、认证回归和typecheck；记录本地真实DO重启测试边界，平台实际Hibernate验证留Task10清单，不把模拟重启当作远端验收。

## Task 5：公共书籍、私人一句话与匿名讨论

**Files:** Create `cloudflare/migrations/0003_books.sql`、`src/server/cloudflare/{books,journal,discussion}.ts`、`tests/integration/cloudflare/books.test.ts`、`tests/integration/cloudflare/discussion.test.ts`；Modifyledger/协议。

**Interfaces:** `executeBooks(db,actor,input,nowMs):Promise<unknown|Mutation<unknown>>` 对应当前booksApi名称；`get_book({p_book_id:string}):Promise<Book|null>`；`finish_book_session` 返回Snapshot并可附50字body，调用Task3同一事务；分页返回现有JournalPage / Discussion。

- [ ] RED：空结束保存访问与秒数；50Unicode含emoji边界，51拒绝且可留空再结束；补写/删除不变账本或琥珀；删除后旧finish receipt不复活文字；记录5条替换且删除尾页回退；另一Actor不可见。
- [ ] RED：同用户同书固定匿名ID/随机名称、换书不同且全局唯一；200简介/6000正文、三总结 + 一后续顺序、撤下删除释放对应名额、并发两次占最后位只一个成功、旧request复放不复活；公开响应不含账户ID/email/nickname；拒绝隐式用户和任意SQL。
- [ ] 运行两文件RED；实现当前booksApi行为，Markdown只存文字；匿名映射独立私表、唯一索引冲突有界生成重试；quota和receipt同D1 batch。撤下本人可见，删除清文字保留最小墓碑；读收据时重新过滤最新权限和删除状态。
- [ ] catalog搜索使用受限Unicode输入与`instr`或等价参数查询，测试长中文50bytes以上与SQL注入文字，不落D1 LIKE限制。首次明确登记title/author才公共目录，保留同书去重边界，书籍不是网站正文供应。
- [ ] 跑books/discussion/ledger与typecheck；旧声音、Amber/PostReader/Markdown组件不改行为；保存检查点。

## Task 6：私人书架、来源匹配与D1导入批次

**Files:** Create `cloudflare/migrations/0004_shelf.sql`、`src/server/cloudflare/{shelf,shelf-import,import-limits}.ts`、`tests/integration/cloudflare/shelf.test.ts`；Modify `src/lib/bookshelf/{import-runner,types}.ts`、原import测试。

**Interfaces:** `executeShelf(db,actor,input,nowMs):Promise<unknown|Mutation<unknown>>` 对应现有shelfApi；`planImportBatch(rows:ImportBatchRow[]):{count:number;queryCount:number;maxBindings:number;bytes:number}`；runner沿用PendingImport但按新预算预先决定rows/id，`getLimits()->{maxRows:50,maxBytes:500000,maxStatements:35,maxBindings:100}`。

- [ ] RED：24+1、长中文搜索、私人条目所有权、隐藏/刷新恢复、旧book ID与账本关联；相同source重导默认skip不unhide，显式update保留status刷新进度，多个ISBN/版本不自动合并。
- [ ] RED：50长中文行缩批、每语句<=100绑定及调用<=50查询；101条第二批失ACK同ID重试、计数正确；非法第N条整批回滚、foreign target拒绝、同ID变payload冲突，收据重试不覆盖后来手动状态。
- [ ] 跑RED；复用normalize/files/urls，D1服务端再次校验。使用参数绑定的JSON+json_each集合语句降低SQL数，不把动态内容拼SQL；plan包含状态读取和guard/收据开销，保守最多35写语句留前后查询余量，超预算拒绝整批让客户端缩小。
- [ ] runner在发送前按确定性planner缩批并固定requestId，不能为了重试改变原rows；关闭/换账户abort后续批次。服务端batch事务保存所有私人来源、条目和receipt，公开books只register_shelf_book显式创建。
- [ ] 跑shelf、原import/normalize和books测试、typecheck；确认API响应与现有ShelfItem/ShelfPage一致，保存检查点。

## Task 7：微信一次性预览适配新会话

**Files:** Create `src/server/cloudflare/catalog/weread.ts`、`tests/integration/cloudflare/weread.test.ts`；Modify `src/lib/weread/{preview-handler,config}.ts` 和原weread测试；保留client官方网关算法。

**Interfaces:** `handleWereadPreview(request,deps:{enabled:boolean;resolveActor:(request)=>Promise<Actor|null>;allowPreview:(actor)=>Promise<void>;load:typeof loadWereadPreview}):Promise<Response>`；auth来自cookie，取消Bearer识别，Origin守卫由同源dispatcher调用；GETconfig仍公开bool。

- [ ] RED：没有会话401、访客403、伪Bearer不认证、伪userId不授权、跨Origin403；正式用户第三次可用第四次429，所有错误/成功no-store，Key不进入RPC/数据库/log/error/URL，关闭503。
- [ ] 跑RED；Task2真实会话 + Task3D1限流替代Supabase getUser和claim RPC。微信HTTP请求只4096bytes，Key前缀/1024字符上限、清空生命周期不改；在Coordinator内执行预览或受限专用方法，普通Worker不解析8MB上游以避CPU。
- [ ] 复核官方skill_version与网关flat参数，变化按官方更新测试；保留600全预览/最多选500、近期5本并发2、1%不是完成、100无完成时间待确认、有声/文章提示、升级提示停止、超时/8MB保护。不调用真实个人Key。
- [ ] 跑新/旧weread与auth测试、typecheck；记录配置WEREAD_IMPORT_ENABLED服务端默认false，客户端获取bool，保存检查点。

## Task 8：前端同源接口、账号界面与十账号管理

**Files:** Create `src/lib/{api,auth-client}.ts`、`src/components/admin/AdminUsers.tsx`、`src/app/admin/users/page.tsx`、`src/app/auth/callback/page.tsx`、`tests/unit/cloudflare-client.test.ts`、`tests/browser/cloudflare/cloudflare-account-browser.mjs`；Modify `books.ts`、`bookshelf/api.ts`、`use-reading.ts`、ReadingApp/AccountDialog/DiscussionApp/BookshelfApp/ImportDialog、原browser脚本；Remove旧 `src/lib/supabase.ts`。

**Interfaces:** `rpc<T>(method:RpcName,args?:Record<string,unknown>):Promise<T>`；`initialize():Promise<Bootstrap>`；`getSession():Promise<SessionView>`、`signIn(email,password):Promise<void>`、`signOut():Promise<void>`、`changePassword(old,new):Promise<void>`、`subscribeIdentity(listener:(session)=>void):()=>void`、`resetIdentity():void`；configured改为服务端health/config状态，不依赖NEXT_PUBLIC_SUPABASE。

- [ ] RED浏览器：真实新登录cookie、访客初始化、账号切换清草稿/书架/Key/原socket，延迟A初始化不能覆盖B；选书URL仍再次验证所有权，Discussion get_book替代.from。活跃阅读时导航结束确认、空结束成功才跳转；复制标签区分clientId、跨设备显式接管。
- [ ] RED管理员界面：普通用户拒绝，管理员可创建十个账号/停用/重置；提交密码不回显、每次清空，缺邮件配置仍能登录后台账号，未配置注册/找回清楚提示；查看资料用户名编辑和旧匿名隔离不变。
- [ ] 跑目标RED；fetch统一credentials:same-origin、Origin/CSRF、超时和结构化错误。Better Auth client不存token；BroadcastChannel只通知invalidate，重新GETsession取得真实身份。保留每页epoch/ticket控制，不建立伪Supabase客户端兼容层。
- [ ] 新Admin页面只有客户端shell，数据来自角色验证API；改密要求当前密码，管理员重置使用admin方法。auth callback为静态确认页面，使用库一次性验证令牌，清URL敏感参数；MAIL_ENABLED=false时隐藏邮件承诺。Config返回registrationEnabled/mailEnabled/wereadImportEnabled，不返回secret。
- [ ] 邮件接口配置APP_ORIGIN / RESEND_API_KEY / EMAIL_FROM，受限sendAccountEmail处理超时与失败。首版公开注册/访客升级仍关闭；配置文档说明以后开启前要验证同identity保留、已存在邮箱不合并，本次不发送真实邮件。
- [ ] 将旧books/account/bookshelf浏览器fixture迁移新协议，保留原断言，增加真实cookie/D1集成而非只mock成功。运行目标浏览器、client-boundaries/controller、typecheck；截图Admin/Account/书架PC，保存检查点。

## Task 9：静态导出、Worker入口与切换配置

**Files:** Create `src/server/cloudflare/{worker,router,security,health}.ts`、`public/_headers`、`scripts/{verify-cloudflare-config,build-cloudflare}.mjs`、`tests/integration/cloudflare/router.test.ts`、`docs/operations/cloudflare-rebuild.md`；Modify next.config/package/.env.example/.dev.vars.example/.gitignore/wrangler/README/docs；Remove `open-next.config.ts`、旧src/app/api四个RouteHandler和auth/callback/route.ts；取消Supabase/OpenNext依赖。

**Interfaces:** Worker `fetch(request,env,ctx):Promise<Response>` +导出两个DO类；配置绑定DB/AUTH_RUNTIME/READING_COORDINATOR；`verifyConfig(config,{remote:boolean}):void` 在remote拒绝空ID或local占位、错误dbname/APP_ORIGIN。平台AUTH_SECRET不写wrangler文件，remote通过secret list核对名称、上线readyz核对有效配置；无法读secret时提示管理员步骤，不能要求把正式secret复制到本地才允许部署。

- [ ] RED：HTML/JS/CSS/rain资源直接静态可用；未知api JSON404、非允许method405、body过大413、跨Origin写403；healthz200，未配置/缺迁移readyz503、配置完整readyz200/version4，不消费预览额度。
- [ ] 先读node_modules/next/dist/docs/01-app/02-guides/static-exports.md及use-client；执行RED后设output:export，保留页面文件和客户端组件。Nextheaders迁至_headers，禁用不支持的RouteHandlers，动态路径移Worker，auth callback是静态page。
- [ ] assets目录out、html_handling支持现有无尾斜线路径、not_found_handling:404-page、run_worker_first只/api及必要callback，不对全部静态请求执行Worker。路由按白名单分派DO，忽略外部身份头；API JSON大小/Origin/no-store，WebSocket升级正确透传。D1/DO migrations配置只new_sqlite_classes。
- [ ] `build:cloudflare`执行静态next build +原生Worker配置核验，`preview:cloudflare`用wrangler dev，`deploy:cloudflare`用配置验证+wrangler deploy；不再OpenNext。移除Vercel当前指引或明确历史；NEXT_PUBLIC_SUPABASE不在新代码/构建中，NODE_VERSION24保留。
- [ ] 文档精确步骤：创建新的D1、取得实际ID填写binding、依次应用0001–0004、设置AUTH_SECRET/APP_ORIGIN、初建管理员、后台十账号、邮件/微信开关；首次部署新预览Worker，旧main/旧Supabase保留，正式域名以后切换。新id可本地占位但remote命令必须拒绝。
- [ ] 跑router/auth/API tests、typecheck、干净npm ci/静态导出及`wrangler deploy --dry-run`；确认没有读取上级Nuxt及没有Supabase网络访问，保存检查点。

## Task 10：真实集成、免费预算、独立审查与仓库交付

**Files:** Create `tests/browser/cloudflare/cloudflare-live-browser.mjs`、`scripts/testing/cloudflare-load-test.mjs`、`scripts/cloudflare/cloudflare-backup.mjs`、`scripts/legacy/upload-reader.mjs`；Modify docs/verification、cloudflare-rebuild、README、planning；旧测试/负载/备份脚本标注Supabase历史。

**Interfaces:** 负载脚本参数BASE_URL、LOAD_TEST_ISOLATED_PROJECT=yes、LOAD_TEST_SECONDS默认120/长测7200，只隔离环境；backup默认D1导出到ignored backups，记录schema/时间不含secret。上传脚本显式branch/expectedHead允许新branch，tree校验含cloudflare目录与已授权删除的旧运行文件。

- [ ] 真实本地Wrangler：不用生产Supabase，十个独立Chrome上下文 / cookie会话入同房、第11拒绝；暂停恢复、空结束、跨设备接管、邀请撤销、服务重启、private50字/删除、5分页、18000琥珀、6000/200正文简介、匿名三加一释放、24本书架/导入失ACK全通过。加管理员批量逐个建十账户，无虚构生产用户名。
- [ ] 负载短测统计响应P95、重复段/收据/唯一约束、连接错误及D1meta rows读写；用真实确认间隔，不通过生产调时接口模拟7200秒。两小时预算场景4800heartbeat，目标D1写入<=70000/日；逐项计入索引与rate writes，读/DO duration也核算。未跑满两小时则明确报告投影与实际短测范围，不写长期稳定已保证。
- [ ] 备份：wrangler D1 export、本地恢复演练到新的隔离DB，检查认证/账本/私人表/收据；包括Auth数据须限制保存权限，不把业务-only备份说成能恢复账号。回滚文档旧与新后端不可混绑，恢复操作不清空生产。
- [ ] 最终npm test/typecheck/build:cloudflare/dry-run和真实Worker三类browser；纯SQL旧PGlite测试保留历史但不能替代新D1；明确远端CPU/DO休眠/免费额度/邮件送达/微信个人Key尚未执行的项目。
- [ ] Native结束时一次独立全变更审查，重点五项Review Focus；修正重要问题后只重跑受影响验证。审查不跑生产写入或真实邮箱/微信Key。
- [ ] 上传前读取reader最新main及新分支；允许分支名cloudflare-rebuild，沿当前main保留LICENSE/extras，核对与6e13b3e变化；排除.env.local/.dev.vars/.wrangler/out/node_modules/artifacts/backups/实际账户密码。已删除OpenNext文件显式列删除，不保留可执行旧入口；其他远端文件不删。
- [ ] 校验所有源码blob哈希、分支提交head、完整receipt；交付重建分支链接、D1/Secrets/初管理员/后台账号/部署指南。现有main自动部署不在资源未准备时触发；预览验收后再处理正式合并/域名切换，不宣称已发布。

## 自检与执行交接

- [x] Spec范围均有任务：静态与部署9；Auth/Admin2/8；D1与事务1/3；Realtime4；笔记/匿名5；书架6；微信7；预算/备份/审查/交付10。
- [x] 五类Review Focus都有实际RED / 回归；协议名称和Actor只由服务端产生，SessionView未把token交给客户端。
- [x] 认证表来自1.7.7生成 schema；anonymous插件防删除、已有账号不合并；改密/ban/活跃阅读服务器约束明确。
- [x] 分开免费50查询与每语句100参数，LIKE50bytes采用instr；导入缩批仍保留原receipt，首版不实现跨DO双账本。
- [x] 既有Native方法保留，不再次询问执行方式；当前无本地git，ledger检查点替代无法执行的git commit。新增分支保护旧自动部署，授权快进上传不等于立即切正式环境。
- [ ] 用户审核本文后，按已选择Native执行；实施前不写产品代码、安装依赖或创建外部资源。

本次仅完成计划和版本调查，没有安装依赖、创建D1/DO、建账号、发送邮件、执行新迁移或改变正在运行的网站。
