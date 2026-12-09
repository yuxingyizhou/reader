# 阅读同步与私人标注 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 同一邮箱账户换设备后接着读 EPUB，并同步私人书签、下划线、高亮和原文笔记，选字与翻页互不干扰。

**Architecture:** IndexedDB 即时保存版本化阅读状态和待同步操作，Worker/D1 使用 revision 与操作回执合并状态。原文范围通过 EPUB CFI 定位，独立覆盖层绘制标注；统一交互仲裁器协调菜单、编辑、选区与卷页。现有阅读器只接入控制器和面板，不承担同步或锚点算法。

**Tech Stack:** 现有 Next 16.4 / React 19.3 / TypeScript、IndexedDB、epubjs 0.3.93、page-flip 2.0.7、Cloudflare Worker / D1 / Durable Object、Vitest / Playwright；不新增产品依赖。

**Spec:** [已确认设计](../specs/2026-10-19-reader-sync-annotations-design.md)

**Execution:** 沿用当前会话直接实施、完成后独立审查的既有方式；本计划须先经用户审阅。托管检出没有本地 `.git`，不初始化仓库、不创建工作树；每个任务完成后记录文件、验证命令和结果，最终通过既有上传脚本发布 `cloudflare-rebuild`，保留 `main`。

## Global Constraints

- 所有标注仅自己可见，同账户同步；身份由服务端会话推导，管理员没有读取他人标注的接口。
- 保留 PC 当前书页比例、工具栏布局和卷页效果，以及平板独立布局；APK 计划仍暂停。
- 网络请求不进入翻页关键路径。进度同步不代表计时，不修改后台暂停、十分钟记录门槛或五小时琥珀规则。
- 范围为 `(session.userId, bookId, epubSha256)`；同版本文件改名可恢复，不同版次不自动迁移。
- 首页不强制跳转、选书或开启计时；字号、单双页和页面尺寸按设备保存。
- 初次展开最多等待同步 800ms；正常阅读每 5 秒最多一次位置云写入；可见阅读界面每 30 秒检查更新，后台停止轮询。
- 退避为 2/5/15/30/60 秒，带随机抖动；pagehide 只保证本地检查点。
- 每批最多 20 项、请求体最多 128KiB；单条选文最多 4,000 字符，上下文各 120 字符，笔记最多 10,000 字符，CFI 最多 8,192 字符。
- 每用户每文件版本最多 1,000 条未删除标注、100 个书签；回执保留至少 30 天；删除标记保留在该范围内。
- 页边静止长按超过 350ms、位移不超过 8px 时让出选字；中间正文保留原生选字；触控目标至少 44px。
- 本地 EPUB 不自动上传；访客数据不合并到邮箱账户；身份变化立即撤销在途请求与私人显示。
- 测试样书留在本机。生产仅只读验收；凭证、完整正文、用户样书不进入仓库或日志。

## Review Focus

1. 同步请求返回前用户又翻了几页：旧确认不能清掉较新的待同步位置，也不能让页面倒退。任务 2/3 的序列测试固定该条件。
2. 只写笔记还没翻页：这本书不能凭空出现一个“已阅读 0%”的最近阅读记录；分页期间另一设备修改标注也不能漏项。任务 1 的状态版本与任务 3 的对账测试固定该条件。
3. 平板从页边长按开始选择，或拖页中右键/打开菜单：松手和随后合成 click 不能补翻一页。任务 5 的原生触摸和鼠标测试固定该条件。
4. 同段文字反复出现，或者章节范围覆盖多个隐藏 CSS 列：标注只能定位唯一原文并裁剪当前页，不能猜测或画到邻页。任务 4 的浏览器测试固定该条件。
5. 本地存储配额不足、账户切换或公共书目删除恰好发生在提交时：保留可恢复草稿、取消旧请求、拒绝复活已删除数据。任务 1/2/3/6/8 分别覆盖服务端、磁盘和界面边界。

---

## 文件边界与接口约定

下列为要新增的文件；现有文件只承担接线或必要迁移。

| 文件 | 责任 |
| --- | --- |
| `src/lib/reader/state-types.ts` | 客户端与 Worker 共用 DTO、字段上限与错误码，无浏览器依赖 |
| `src/server/cloudflare/reader/reader-state.ts` | 会话校验、查询参数、Origin、请求上限及路由分派 |
| `src/server/cloudflare/reader/reader-state-store.ts` | D1 查询、条件变更、回执、状态分页版本、删除 SQL |
| `src/lib/reader/state-store.ts` | 版本化本地状态、待同步队列、冲突候选与草稿；复用 local-store 的 DB 连接与账户串行化 |
| `src/lib/reader/sync-api.ts` | 类型化网络调用，无重试和 UI 状态 |
| `src/lib/reader/sync-controller.ts` | 去重、合并、轮询、退避、身份世代、冲突与恢复决策 |
| `src/lib/reader/annotation-anchor.ts` | 文本范围/CFI/摘录与唯一回退定位 |
| `src/lib/reader/annotation-layer.ts` | 可见页裁剪、几何覆盖层、命中查询和释放 |
| `src/lib/reader/interaction.ts` | 翻页与选字/菜单/编辑的共享仲裁 |
| `src/components/reader/useReaderState.ts` | React 生命周期接入，数据变化转成视图状态 |
| `src/components/reader/ReaderAnnotationMenu.tsx` | 选区工具菜单与已有标注菜单 |
| `src/components/reader/ReaderNotes.tsx` | 原文笔记列表、搜索、编辑与冲突草稿 |
| `src/components/reader/ReaderSyncStatus.tsx` | 同步状态、重试和位置冲突选择 |
| `src/components/reader/RecentReading.tsx` | 共享书库中的继续阅读入口 |
| `src/styles/reader-annotations.css` | 新菜单、面板、标注、同步提示；不重写书页尺寸与 PC 布局规则 |

### 跨任务类型（在任务 1 定义）

- `ReaderScope = {bookId:string;hash:string}`；本地 `ReaderAccountScope = ReaderScope & {userId:string}`。
- `ReaderPoint = {cfi:string;sectionHref:string;sectionLabel:string;progress:number}`，`progress` 为 0–1。
- `ReaderAnchor = {cfi:string;sectionHref:string;sectionIndex:number;quote:string;prefix:string;suffix:string}`；此处 CFI 为范围。
- `AnnotationValue = ReaderAnchor & {mark:'underline'|'highlight';color:'yellow'|'green'|'rose';note:string}`。写笔记默认创建浅黄高亮，删除笔记文字保留 mark。
- `BookmarkValue = {cfi:string;sectionHref:string;sectionLabel:string;excerpt:string}`。
- `ReaderRecord<T> = {id:string;value:T|null;revision:number;createdAt:number;updatedAt:number;deleted:boolean}`；删除记录不返回原文/笔记 value。
- `ReaderProgressRecord = {value:ReaderPoint|null;revision:number;updatedAt:number;deviceId:string|null}`。
- `ReaderOperation = {opId:string;deviceId:string;baseRevision:number} & ({kind:'progress';value:ReaderPoint}|{kind:'annotation';id:string;value:AnnotationValue|null}|{kind:'bookmark';id:string;value:BookmarkValue|null})`。`value:null` 表示删除；progress 每范围单条。
- `ReaderOperationResult = {opId:string} & ({status:'applied';record:ReaderProgressRecord|ReaderRecord<AnnotationValue>|ReaderRecord<BookmarkValue>}|{status:'conflict';current:ReaderProgressRecord|ReaderRecord<AnnotationValue>|ReaderRecord<BookmarkValue>|null}|{status:'rejected';code:string})`。
- `ReaderStatePage = {scope:ReaderScope;stateVersion:number;progress:ReaderProgressRecord;annotations:ReaderRecord<AnnotationValue>[];bookmarks:ReaderRecord<BookmarkValue>[];nextCursor:string|null}`。
- `ReaderSyncStatus = 'local'|'saved'|'pending'|'offline'|'error'|'conflict'`。
- 时间均为服务端 epoch 毫秒；客户端时间仅本地恢复使用，不决定云端胜负。UUID 用 `crypto.randomUUID()`，hash 为 64 位小写十六进制。

GET `/api/reader/state?bookId=...&hash=...&cursor=...`：首批取得版本和位置，标注/书签各最多 100 条。游标包含范围、分页键与首批 `stateVersion`；后续页范围不匹配报 400，状态已变化报 409 `READER_STATE_CHANGED`，客户端丢弃未完成快照并重拉，不发布半个快照。

POST `/api/reader/sync`：`{scope,operations:ReaderOperation[]}`，返回 `{results:ReaderOperationResult[];stateVersion:number}`。先校验整批形状，再在协调器内顺序执行，每项独立事务与回执；部分成功通过 results 明确报告，重试不重复应用成功项。网络错误不能推测整批没执行。

GET `/api/reader/recent?cursor=...`：固定每页 12 条，按进度成功更新时间降序、bookId/hash 稳定排序，返回 `{items:ReaderRecentItem[];nextCursor:string|null}`；`ReaderRecentItem={scope:ReaderScope;title:string;author:string;position:ReaderPoint;updatedAt:number;uploadId:string|null}`，uploadId 仅指向同书目、同 hash、ready 状态的共享文件。

### Task 1: 服务端状态、权限与条件写入

**Files:**
- Create: `cloudflare/migrations/0011_reader_state.sql`
- Create: 上述 `state-types.ts`、服务端 `reader-state.ts`、`reader-state-store.ts`
- Modify: `src/server/cloudflare/{router,coordinator,auth,admin-delete,errors}.ts`
- Test: `tests/integration/cloudflare/reader-state.test.ts`、`tests/integration/cloudflare/admin-catalog.test.ts`

**Interfaces:**
- Consumes: 现有 `registered(actor)`、`authRuntime(env).resolveActor(request)`、协调器 `queue`、`write(db, statements, businessVersion)`。
- Produces: `routeReaderState(request:Request,env:Env):Promise<Response>`；`ReadingCoordinator.readerStateAction(request:Request,scope:ReaderScope,operations:ReaderOperation[]):Promise<{results:ReaderOperationResult[];stateVersion:number}>`。
- Produces: `readReaderState(db:D1Database,userId:string,scope:ReaderScope,cursor:string|null):Promise<ReaderStatePage>`；`readRecentReaderState(db:D1Database,userId:string,cursor:string|null):Promise<{items:ReaderRecentItem[];nextCursor:string|null}>`；`mutateReaderState(db:D1Database,actor:Actor,scope:ReaderScope,operations:ReaderOperation[],now:number):Promise<{results:ReaderOperationResult[];stateVersion:number}>`；`readerStateCleanupStatements(kind:'user'|'book',id:string):Statement[]`。

- [ ] **Step 1: 写服务端失败用例。** 断言：alice 的进度 bob/admin 均读不到；传 userId/ownerId 被拒；未登录 401、访客 403、错误 Origin 403；没配 R2 仍可同步；旧 baseRevision 不覆盖；相同 opId 相同负载只递增一次，不同负载返回 `READER_OP_REUSED`；较小百分比可覆盖较大百分比。按精确上限验证 20/21 项、128KiB、字符长度、1,000/1,001 标注、100/101 书签，删除不占未删除配额。

  核心断言（`sameOperation` 使用测试内同一已确认操作，`staleResult` 使用其旧 revision）：
  ```ts
  expect(sameOperation.results[0]).toEqual(firstResult.results[0]);
  expect(staleResult.results[0].status).toBe('conflict');
  expect(bobState.progress.value).toBeNull();
  ```
- [ ] **Step 2: 执行红测。** `npm test -- tests/integration/cloudflare/reader-state.test.ts`，期望因新路由/表未实现而 FAIL，记录具体断言。
- [ ] **Step 3: 实现迁移与服务端接口。** 四张表按设计建索引和外键；`reader_progress` 同时作为范围状态头：位置可空、位置 revision 初始 0，另存 `state_version`，任何标注/书签变更递增 state_version，但不改变位置时间/revision。最近阅读只选非空位置。回执按用户/范围/opId 唯一，保存规范化负载摘要与结果；每项事务同时写记录、state_version 和回执，现有业务版本冲突最多重试三次，不能将 record 冲突当作可覆盖的业务重试。分页读取前后检查同一范围的 state_version，行读取跨变更时返回 `READER_STATE_CHANGED`；不能只在发出首批游标时检查。校验书目和会话仍存在，范围查询必须包含会话 userId；路由在 uploads 路由前分派，响应 `private, no-store`。过期回执清理按当前范围在写入事务内执行，删除 tombstone 永不因回执过期而消失。
- [ ] **Step 4: 运行绿测及删除回归。** 同任务测试增加：只有标注的范围不出现在 recent；分页中间变更返回 `READER_STATE_CHANGED`；批次第 2 项冲突不回滚第 1 项，重试不重复；删书/删账户清空四表及回执，在途写入不能复活；删除共享文件保留私人数据。所有 D1 批次含版本保护不得超过现有 50 条上限。`npm test -- tests/integration/cloudflare/reader-state.test.ts tests/integration/cloudflare/admin-catalog.test.ts tests/integration/cloudflare/reader-files.test.ts` 全 PASS。
- [ ] **Step 5: 记录可审查交付。** 在 `.planning/reader-sync/progress.md` 登记迁移、DTO、接口、失败到通过证据；此阶段不发布迁移。

### Task 2: 本地版本化状态、迁移与持久待同步队列

**Files:**
- Create: `src/lib/reader/state-store.ts`
- Modify: `src/lib/reader/local-store.ts`、`src/lib/reader/types.ts`
- Test: `tests/browser/reader/state-store-browser.mjs`、`tests/browser/reader/store-browser.mjs`、`tests/browser/reader/bookmarks-browser.mjs`

**Interfaces:**
- Consumes: 任务 1 DTO；现有账户串行队列、checkpoint 与 ReaderFile。
- Produces: `readerStateStore.read(scope:ReaderAccountScope):Promise<LocalReaderState>`；`stage(scope,operation:ReaderOperation):Promise<number>` 返回本地单调序号；`ack(scope,seq:number,result:ReaderOperationResult):Promise<void>`；`applyRemote(scope,page:CompleteReaderState):Promise<void>`；`saveDraft(scope,id:string,text:string):Promise<void>`；`exportPending(scope):Promise<Blob>`；`clearAccount(userId:string):Promise<void>`。
- Produces: `LocalReaderState={progress:ReaderProgressRecord;annotations:ReaderRecord<AnnotationValue>[];bookmarks:ReaderRecord<BookmarkValue>[];pending:{seq:number;operation:ReaderOperation}[];drafts:Record<string,string>;conflicts:ReaderOperationResult[];stateVersion:number}`；`CompleteReaderState` 为完成分页并校验同一版本后的 `ReaderStatePage` 去掉 nextCursor。

- [ ] **Step 1: 写 IDB 迁移与队列失败测试。** 用真实 v2 数据库种入文件、位置、设置、书签、localStorage checkpoint 后升级：文件内容/设置不变，原位置/书签落到对应 hash；换版本再换回能恢复旧标注；同文件改名保持数据；访客与不同用户不能读取。位置操作 seq=1 在途，stage seq=2，再 ack seq=1 后断言 seq=2 仍 pending、显示仍是新位置。

  浏览器内断言核心：
  ```js
  assert.equal(afterAck.pending.at(-1).seq, 2);
  assert.equal(afterAck.progress.value.cfi, secondPosition.cfi);
  assert.deepEqual(restoredVersion.annotations, originalVersion.annotations);
  ```
- [ ] **Step 2: 执行红测。** `node tests/browser/reader/state-store-browser.mjs`，期望因新存储接口缺失 FAIL。
- [ ] **Step 3: 实现 IDB v3。** 原有四 store 保留，新增 `readerStates`、`readerOutbox`、`readerDrafts`；键为 JSON `[userId,bookId,hash]`。抽取共用连接与账户串行化供 local-store/state-store 使用；upgradeneeded 事务内迁移旧位置/书签，checkpoint 在首次读时补入。stage 事务写本地状态与队列，位置合并仅合并未发送项，在途负载不可变；ack 按 seq/opId 精确处理。共享旧 API 由兼容包装读写新位置/书签，不能维护两份互相覆盖的数据；每个旧本地记录只登记一次导入候选。
- [ ] **Step 4: 执行恢复与空间失败验证。** 测试事务失败时不得报告“已保存”，队列不得只有半次写入；保留内存草稿并允许导出，移除文件前处理未同步内容；clearAccount 覆盖所有新 store，不能被在途旧写入重建。`node tests/browser/reader/state-store-browser.mjs`、`node tests/browser/reader/store-browser.mjs`、`node tests/browser/reader/bookmarks-browser.mjs` 逐一 PASS。
- [ ] **Step 5: 记录迁移交付。** 写入兼容范围、数据库升级和旧 checkpoint 恢复证据，不删除现有 v2 测试覆盖。

### Task 3: 可离线运行的同步控制器与冲突恢复

**Files:**
- Create: `src/lib/reader/sync-api.ts`、`src/lib/reader/sync-controller.ts`
- Test: `tests/unit/reader/sync-controller.test.ts`

**Interfaces:**
- Consumes: 任务 1 DTO/API，任务 2 readerStateStore，现有 `apiFetch`、`identityVersion`、`subscribeIdentityInvalidation`。
- Produces: `readerSyncApi.state(scope,cursor,signal):Promise<ReaderStatePage>`、`sync(scope,operations,signal):Promise<{results:ReaderOperationResult[];stateVersion:number}>`、`recent(cursor,signal):Promise<{items:ReaderRecentItem[];nextCursor:string|null}>`。
- Produces: `createReaderSyncController({scope:ReaderAccountScope,registered:boolean,store,api,clock,identity,onChange}):ReaderSyncController`；`store` 为 `typeof readerStateStore`，`api` 为 `typeof readerSyncApi`，`clock` 为 `{now:()=>number;timer:(callback:()=>void,ms:number)=>unknown;clear:(handle:unknown)=>void;random:()=>number}`，`identity` 为 `{currentEpoch:()=>number;subscribe:(callback:()=>void)=>()=>void}`，`onChange` 为 `(snapshot:ReaderSyncSnapshot)=>void`；便于精确模拟时间与账户变化。
- `ReaderSyncController`：`open():Promise<{local:LocalReaderState;initial:ReaderPoint|null}>`；`recordPosition(point:ReaderPoint,cause:'user'|'restore'|'reflow'):Promise<void>`；`putAnnotation(id:string,value:AnnotationValue|null):Promise<void>`；`putBookmark(id:string,value:BookmarkValue|null):Promise<void>`；`resolve(opId:string,choice:'local'|'remote'):Promise<void>`；`setVisible(visible:boolean):void`；`retry():Promise<void>`；`flush():Promise<void>`；`dispose():void`。
- `ReaderSyncSnapshot={state:LocalReaderState;status:ReaderSyncStatus;resume:ReaderPoint|null}`；不在控制器里直接调用 engine.go。每个设备随机 UUID 持久化于本地，不用 UA/硬件指纹。

- [ ] **Step 1: 写 fake clock + 可乱序响应的控制器失败测试。** 固定800ms首屏上限、5秒位置写入间隔、30秒可见检查、后台零轮询及带抖动退避的五档期限。断言恢复/重排不创建操作，回读保留较小进度，页已操作时晚到远端只产生候选。断言两设备离线修改同一 UUID 不自动覆盖、删除 tombstone 不被旧 put 复活。

  精确计时断言核心：
  ```ts
  expect(openElapsed).toBeLessThanOrEqual(800);
  expect(positionWriteTimes.slice(1).every((t, i) => t - positionWriteTimes[i] >= 5000)).toBe(true);
  expect(restoreOnlyOperations).toHaveLength(0);
  ```
- [ ] **Step 2: 执行红测。** `npm test -- tests/unit/reader/sync-controller.test.ts` 因控制器缺失 FAIL。
- [ ] **Step 3: 实现控制器与网络适配。** open 并发读取本地/远端，超时不取消后续对账，但以阅读操作世代禁止晚到跳页；分页完整且 stateVersion 一致后才 applyRemote，变化则重新拉取。位置、标注、书签按 UUID/revision 合并，冲突保留双方；用户选择后创建新 opId 与新 baseRevision，旧 opId 负载不可变。首次旧记录导入在云端空且范围一致时执行；否则作为冲突候选。每请求 AbortController 绑定身份世代，dispose 后无定时器。网络异常不删除已提交但未确认的操作。
- [ ] **Step 4: 执行并补齐竞争绿测。** 测试旧 ack 不清新位置、服务端收到后响应丢失重试、冲突解决时第三台设备再写入、分页中远端新增/删除、同账号两标签写入、会话过期后重新登录、账户切换后旧响应。401/403暂停同步、404目标删除终止该范围重试，草稿可导出；不对明确权限错误无限重试。所有该文件测试 PASS。
- [ ] **Step 5: 记录协议交付。** 明确“本地已保存”与“云端已同步”的区分、冲突返回值、请求频率与跨标签协调。相同账户多标签使用 Web Locks（可用时）协调本地队列，正确性仍依赖 IDB 事务和服务端 revision，不依赖锁必然存在。

### Task 4: 原文锚点、标注覆盖层与引擎文档生命周期

**Files:**
- Create: `src/lib/reader/annotation-anchor.ts`、`src/lib/reader/annotation-layer.ts`
- Modify: `src/lib/reader/epub-engine.ts`、`src/lib/reader/navigation-text.ts`、`src/lib/reader/types.ts`
- Test: `tests/browser/reader/reader-annotations-browser.mjs`、`tests/helpers/reader-fixtures.mjs`

**Interfaces:**
- Produces: `ReaderDocumentContext={doc:Document;frame:HTMLIFrameElement;pageElement:HTMLElement;sectionHref:string;sectionIndex:number;sectionLabel:string;cfiBase:string;pageIndex:number;pageWidth:number;pageHeight:number}`。
- 引擎保留原有 `onDocument(doc)` 兼容性，扩展为 `onDocument(doc:Document,context?:ReaderDocumentContext):()=>void`；只给显示帧提供 context，不向测量/搜索文档注册 UI。
- Produces: `captureReaderSelection(context):{anchor:ReaderAnchor;rects:DOMRectReadOnly[]}|null`；`resolveReaderAnchor(context,anchor:ReaderAnchor):Range|null`。
- Produces: `createAnnotationLayer(context):{update(items:ReaderRecord<AnnotationValue>[]):void;hitTest(x:number,y:number):string|null;dispose():void}`，命中坐标为 iframe client 坐标。
- 引擎 `onPosition` 扩展可选第二参数 `ReaderPositionMeta={cause:'initial'|'restore'|'reflow'|'navigate'|'turn'}`；`go` options 增加可选 `cause:'restore'|'navigate'`，原调用默认 navigate，初始 CFI 恢复由 PaperBook 明确用 restore。

- [ ] **Step 1: 写浏览器失败用例。** 样本包含重复句、跨多列长段、嵌套 inline 节点、标点/emoji、图片及脚注。选择真实 Range 后断言 CFI 往返文本一致、重复句唯一上下文定位、无法唯一定位返回 null。记录标注前后 DOM 文本/搜索 CFI 不变；范围覆盖隐藏列时覆盖层每矩形均在本页边界内。

  断言核心：
  ```js
  assert.equal(resolvedQuote, selectedQuote);
  assert.equal(ambiguousMatch, null);
  assert.deepEqual(textAndCfisAfter, textAndCfisBefore);
  assert.ok(rects.every(r => r.x >= 0 && r.right <= pageWidth && r.y >= 0 && r.bottom <= pageHeight));
  ```
- [ ] **Step 2: 执行红测。** `node tests/browser/reader/reader-annotations-browser.mjs`，缺失范围桥接/覆盖层导致 FAIL。
- [ ] **Step 3: 实现锚点与绘制。** 先尝试范围 CFI，并验证摘录；失败只在同章匹配 quote+prefix+suffix，零或多个匹配均返回 null。覆盖层放在对应 pageElement 内、iframe 外，不改原文节点；根据静止帧内 Range rects 转换到页坐标并裁剪，pointer-events none。只缓存当前保留章节的文本索引，重排/字体就绪后重算，卷页期间不逐帧读布局。初始/恢复/重排事件输出正确 cause。
- [ ] **Step 4: 运行绿测及引擎回归。** 验证夜读/三色/下划线、同页重叠标注确定性命中（最短包含范围优先，再按 id）、字号重排、单双页、旋转、来回翻页和重复显示帧。10次创建销毁后无遗留层/监听/RAF，已有帧缓存上限不增长。运行 `node tests/browser/reader/reader-annotations-browser.mjs`、`node tests/browser/reader/reader-turn-reuse-browser.mjs`、`node tests/browser/reader/reader-navigation-browser.mjs`，均 PASS。
- [ ] **Step 5: 记录引擎接口交付。** 特别记录矩形坐标、仅显示帧注册、跨独立 iframe 不能一次选区的首版边界；不向UI暴露 epubjs Section 实例。

### Task 5: 选字、菜单与卷页的统一交互仲裁

**Files:**
- Create: `src/lib/reader/interaction.ts`
- Modify: `src/lib/reader/page-turner.ts`、`src/lib/reader/epub-engine.ts`
- Test: `tests/unit/reader/interaction.test.ts`、`tests/browser/reader/reader-annotation-input-browser.mjs`、`tests/browser/reader/reader-touch-gestures-browser.mjs`

**Interfaces:**
- Produces: `createReaderInteraction():ReaderInteraction`；`ReaderInteraction` 提供 `setSelection(active:boolean):void`、`setMenu(active:boolean):void`、`setEditor(active:boolean):void`、`setSelectionMode(active:boolean):void`、`canTurn(source:'gesture'|'wheel'|'keyboard'|'button'|'commit'):boolean`、`consumeDismissPointer(event:PointerEvent):boolean`、`subscribe(listener:()=>void):()=>void`、`reset():void`。
- page-turner options 增加可选 `interaction:ReaderInteraction`；EpubEngine 创建参数同名传入。未提供时保持旧行为，全部 native commit 仍做最后防线校验。
- 已有 page-turner `cancel()` 负责撤回拖动；菜单关闭前须等已取消的手势完成，不允许已过时 commit 重新生效。

- [ ] **Step 1: 写优先级失败测试。** 菜单/editor 打开，任何 source 均 false；已有选区阻止 gesture/wheel/keyboard；selectionMode 无选区时允许明确 button 翻页、禁止正文 gesture。关闭菜单那次 pointerdown/up/click 全消费，下一次新指针序列恢复。右键不得触发 page turn。

  单测与浏览器断言核心：
  ```ts
  gate.setMenu(true);
  expect(['gesture','wheel','keyboard','button','commit'].every(source => !gate.canTurn(source as never))).toBe(true);
  expect(positionAfterDismiss).toEqual(positionBeforeDismiss);
  expect(positionAfterLongPressRelease).toEqual(positionBeforeLongPress);
  ```
- [ ] **Step 2: 执行红测。** `npm test -- tests/unit/reader/interaction.test.ts` 和 `node tests/browser/reader/reader-annotation-input-browser.mjs` 均应在新仲裁断言 FAIL。
- [ ] **Step 3: 接入仲裁与原生长按。** PC 保留现有中间选字/页边翻页。coarse 页边 pointerdown 记录候选，暂不 preventDefault/捕获，移动达到翻页阈值才捕获并开始拖动；350ms内静止长按让出原生选字，清理候选并抑制合成 click。longpress、contextmenu、selectionchange 和菜单打开均能取消待拖动；pointercancel/dispose 释放 timer/capture。文档级 capture 阶段先处理关闭菜单的点击，后执行翻页监听。引擎键盘、wheel、外侧按钮与动画 commit 统一询问 gate，不能用 DOM aria-modal 作为唯一依据。
- [ ] **Step 4: 运行真实输入绿测。** PC 原生右键、拖页中右键、选区拖柄、Esc、菜单点外不穿透；CDP dispatchTouchEvent 覆盖中间/页边长按、快速拖、350ms边界、位移8px边界、旋转取消、不同pointer id、失焦/销毁；确认mouseup后无误翻。`npm test -- tests/unit/reader/interaction.test.ts`、`node tests/browser/reader/reader-annotation-input-browser.mjs`、`node tests/browser/reader/reader-input-browser.mjs`、`node tests/browser/reader/reader-touch-gestures-browser.mjs`、`node tests/browser/reader/reader-turn-recovery-browser.mjs` 逐一 PASS。合成 DOM selection 不能代替全部原生触摸验证，实际平板手柄保留人工验收项。
- [ ] **Step 5: 记录交互交付。** 记录 PC 原动画650ms、touch420ms及近60Hz绘制上限未改，更新手势表和实际触摸测试证据。

### Task 6: 右键菜单、私人笔记与全屏/平板布局

**Files:**
- Create: `src/components/reader/{ReaderAnnotationMenu,ReaderNotes}.tsx`、`src/styles/reader-annotations.css`
- Modify: `src/components/reader/RoomBookReader.tsx`、`src/components/reader/PaperBook.tsx`、`src/app/layout.tsx`
- Test: `tests/browser/reader/reader-annotation-ui-browser.mjs`

**Interfaces:**
- Consumes: 任务 3 controller.putAnnotation、任务 4 selection/layer，任务 5 ReaderInteraction。
- `ReaderAnnotationMenu` props：`{selection:{anchor:ReaderAnchor;rects:DOMRectReadOnly[]}|null;annotation:ReaderRecord<AnnotationValue>|null;point:{x:number;y:number};bounds:DOMRectReadOnly;onSave:(id:string,value:AnnotationValue)=>Promise<void>;onDelete:(id:string)=>Promise<void>;onNote:()=>void;onCopy:()=>Promise<void>;onClose:()=>void}`。point 与 bounds 均为全屏根节点坐标，不能直接拿 iframe clientX 当页面位置。
- `ReaderNotes` props：`{items:ReaderRecord<AnnotationValue>[];drafts:Record<string,string>;conflicts:ReaderOperationResult[];onGo:(anchor:ReaderAnchor)=>void;onSave:(id:string,value:AnnotationValue)=>Promise<void>;onDelete:(id:string)=>Promise<void>;onDraft:(id:string,text:string)=>Promise<void>;onResolve:(opId:string,choice:'local'|'remote')=>Promise<void>}`。

- [ ] **Step 1: 写完整标注流程失败测试。** 选字→真实右键→三色高亮/下划线/笔记→切页回来仍对齐→编辑→删除文字保留高亮→删整条；复制正确选文，不是全页；未选字不拦截原生菜单；笔记中的 HTML 字符按文本显示。验证列表章节排序、搜索、跳回原文与无法定位说明。

  断言核心：
  ```js
  assert.equal(copiedText, selectedText);
  assert.equal(afterRemovingNote.value.note, '');
  assert.equal(afterRemovingNote.value.mark, 'highlight');
  assert.equal(noteEditorExecutingScriptCount, 0);
  ```
- [ ] **Step 2: 执行红测。** `node tests/browser/reader/reader-annotation-ui-browser.mjs` 因笔记入口/菜单缺失 FAIL。
- [ ] **Step 3: 实现面板与选区桥接。** PC紧凑“笔记”入口、tablet More内入口；层/监听绑定显示帧生命周期，menu/editor gate在渲染前即生效。菜单使用与 reader 同一全屏根节点，边界钳制、键盘聚焦与Esc分层；Selection先快照再转移焦点，保存消费原选区。平板有效选区稳定150ms后显示工具条，调整手柄时重定位，不盖住选中文字；触控目标至少44px。选字模式置于阅读设置，设备本地保存。编辑器草稿持续本地保存，取消明确区分放弃/保留草稿，存储失败保留内存文本并提供导出，不展示虚假“已保存”。
- [ ] **Step 4: 执行布局与生命周期绿测。** 1440×1000、2550×1334 PC及1400×1000、1000×1400、1120×800 coarse；菜单边缘/全屏底部/夜读不溢出、触控尺寸满足、选字不导致工具栏自动淡出；原生Esc退出全屏不会丢失草稿。切换账户无旧笔记闪现，关闭阅读器无监听残留。`node tests/browser/reader/reader-annotation-ui-browser.mjs`、`node tests/browser/reader/reader-complete-browser.mjs` PASS；允许新增笔记入口的局部变化，书页与原控件位置不得被挤压。
- [ ] **Step 5: 记录界面交付。** 保存菜单、笔记面板、选区与夜读的截图和测试日志到 artifacts；不上传截图中的用户正文。

### Task 7: 同步状态、阅读记忆与现有书签接入

**Files:**
- Create: `src/components/reader/useReaderState.ts`、`src/components/reader/ReaderSyncStatus.tsx`、`src/components/reader/RecentReading.tsx`
- Modify: `src/components/reader/{RoomBookReader,PaperBook,SharedLibrary}.tsx`、`src/components/room/ReadingApp.tsx`（现有 URL library 参数接收与房间预选逻辑）
- Modify: `src/styles/reader-annotations.css`
- Test: `tests/browser/reader/reader-memory-browser.mjs`、`tests/browser/reader/reader-sync-browser.mjs`

**Interfaces:**
- `useReaderState({scope:ReaderAccountScope,registered:boolean,file:ReaderFile|null,interaction:ReaderInteraction})` 返回 `{ready:boolean;initialCfi?:string;state:LocalReaderState;status:ReaderSyncStatus;resume:ReaderPoint|null;controller:ReaderSyncController|null}`，生命周期变化销毁旧 controller。
- `ReaderSyncStatus` props：`{status:ReaderSyncStatus;resume:ReaderPoint|null;onRetry:()=>void;onChoose:(choice:'local'|'remote')=>void}`；“已同步/待同步/离线，已保存在此设备”由状态推导，不因 HTTP 成功直接清空所有 dirty。
- `RecentReading` props：`{userId:string;onContinue:(item:ReaderRecentItem)=>void}`，首屏12条、更多分页、身份失效立即隐藏。
- 最近阅读导航使用 `/?library=<bookId>&readerVersion=<hash>`，只预选书目和版本，不自动开始计时；房间内再显式点击“使用此版本/导入同一文件”。以同书目/同hash查询ready上传，不以最近上传冒充同版本。

- [ ] **Step 1: 写双浏览器失败测试。** Alice设备A读到某章，设备B同账户首次打开同hash恢复；A回读到较小进度B也能收到候选。用户已开始读时远端迟到不跳页。现有书签A新增/B跳转/B删除/A消失，刷新后不复活。不同版次/不同用户/访客看不到；本地文件不出现在共享上传列表。

  断言核心：
  ```js
  assert.equal(deviceBFirstPosition.cfi, deviceASavedPosition.cfi);
  assert.equal(positionAfterLateResponse.cfi, localPositionAfterUserTurn.cfi);
  assert.equal(otherAccountAnnotations.length, 0);
  assert.equal(sharedUploadCountAfterLocalOpen, sharedUploadCountBeforeLocalOpen);
  ```
- [ ] **Step 2: 执行红测。** 先构建所需隔离站点后 `node tests/browser/reader/reader-sync-browser.mjs`，应因云同步接线缺失 FAIL。
- [ ] **Step 3: 接入阅读器与最近入口。** PaperBook等待hook确定初始位置但最多800ms；onPosition cause区分恢复与实际操作。移除旧重复位置保存路径，保留checkpoint即时恢复；书签 UI 转用 controller/store；同步状态在状态栏内占小块固定空间，不撑高书页。SharedLibrary显示最近阅读，ReadingApp读取并校验readerVersion后，与bookId一起保存在当前预选意图中、清理URL参数；将匹配hash传入RoomBookReader，不以最近文件代替。普通首页没有显式参数时维持原行为。切书/结束/后台触发 best-effort flush，pagehide保存checkpoint；身份失效取消请求/面板/草稿显示。移除本地文件新增范围说明及待同步导出路径。
- [ ] **Step 4: 运行绿测。** `node tests/browser/reader/reader-memory-browser.mjs`、`node tests/browser/reader/reader-sync-browser.mjs` 使用隔离Worker/D1、两个独立context和自制EPUB逐一 PASS；模拟断网创建标注→刷新→恢复网络同步、云端修改同条笔记→冲突草稿选择、收到确认前再翻页不倒退。覆盖共享版本被撤下、无同hash文件提示、云服务慢但本地可立即阅读；普通首页刷新仍不强制选书/进入阅读。
- [ ] **Step 5: 记录整合交付。** 更新用户帮助中的阅读记忆、私有范围、文件版本、离线状态与冲突说明，删掉“书签只有本机”的旧文案。

### Task 8: 完整回归、独立审查与既有分支发布

**Files:**
- Modify: `docs/features/room-epub-reader.md`、`docs/features/room-display.md`、`.planning/reader-sync/{task_plan,findings,progress}.md`
- Test: 新增全部测试与现有阅读器/共享库/管理回归；按需调整已有 fixture 选择器，不改变原断言语义。
- 发布复用：`scripts/cloudflare/build-cloudflare.mjs`、`scripts/cloudflare/deploy-cloudflare.mjs`、`scripts/legacy/upload-reader.mjs`，不新增第二套部署。

**Interfaces:** 消费任务1–7完整交付；输出可核实的测试日志、截图、独立审查结论、远端commit与Cloudflare构建状态。

- [ ] **Step 1: 自审设计覆盖。** 按设计验收1–7建立命令对照，检查所有新store清理、所有翻页入口、标注隐藏列裁剪、分页一致性、文件版本和不自动上传；确认无凭证/用户样书/生产写入测试。检查Next相关变更前阅读安装版本的 `node_modules/next/dist/docs/` 相应指南。
- [ ] **Step 2: 运行一次完整单测与构建。** PowerShell `$env:GOMAXPROCS='2'`，`npm test` 与 `npm run build:cloudflare` 均成功；构建日志包含TS检查成功。共享3121的本地Worker测试串行运行，随机Vite端口测试也避免与性能测试同时占CPU。
- [ ] **Step 3: 完成兼容与UI/性能验证。** 新浏览器脚本全部PASS，再串行运行 `tests/browser/reader/reader-complete-browser.mjs`、`tests/browser/reader/reader-input-browser.mjs`、`tests/browser/reader/reader-tablet-workspace-browser.mjs`、`tests/browser/rooms/room-desktop-tablet-browser.mjs`、`tests/browser/reader/reader-touch-gestures-browser.mjs`、`tests/browser/reader/reader-touch-performance-browser.mjs`、`tests/browser/bookshelf/shared-library-browser.mjs`、`tests/browser/admin/admin-catalog-browser.mjs`。TinyML兼容测试只用既有本地文件与 `READER_TEST_TOUCH=true`，不得写入发布目录。保留原PC截图基线，不重写成新版本掩盖差异：书页几何/原控件位置保持，截图比较仅给新增笔记入口/同步状态明确小区域排除，其余维持原阈值。新增300条当前章标注的场景，触摸翻页提交延迟中位数不超过同环境无标注110%、样式计算次数不超过120%，无永久RAF；不达标先优化可见范围索引/矩形缓存，不关卷页规避。
- [ ] **Step 4: 独立审查并修复。** 使用 requesting-code-review 技能审查相对发布基线的实际文件变更，覆盖私有权限、并发/删除、手势与PC保持；解决P1/P2并重跑受影响检查。无法在无头模拟的OPD2407长按手柄表现，明确列入真机验收限制，不冒称已测硬件。
- [ ] **Step 5: 发布并只读验收。** 先读GitHub确认private仓库、`cloudflare-rebuild`与main当前SHA；与既有基线不同时先检查远端变化，不能覆盖。通过上传脚本guarded non-force发布，CF部署脚本先加性迁移0011后发Worker。等待目标Workers Builds成功（自动重试尚未结束不报最终失败）；检查健康、受保护接口未登录拒绝和线上静态资源哈希。生产不创建账号/书/标注，不调用测试写入。最终报告交付范围、实际验证、commit、部署状态及真机限制。

## 当前计划自审

- 设计覆盖：云端状态/最近阅读/删除归任务1，本地版本保留归任务2，离线与冲突归任务3，锚点/覆盖层归任务4，手势归任务5，菜单/笔记UI归任务6，记忆和书签接入归任务7，PC/平板/性能与发布归任务8。
- 类型约定：客户端请求不含 userId；本地scope额外含userId；progress为空与0%明确区分；删除用null，冲突解决新opId；单条revision与范围stateVersion分开。
- 额外风险已落测试：旧ack、新位置、标注-only recent、分页中变更、长按后click、重复文本、隐藏列、存储失败、删书/切账号。
- 2026-10-20：任务1–7已实现；独立审查发现的6项P2均进入修复。完整单测304项、生产构建及PC基线已通过，完整浏览器回归和发布仍在进行。以 `.planning/reader-sync/ledger.md` 与最终交付记录中的实测为准。
