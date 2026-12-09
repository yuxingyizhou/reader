# 个人书架与微信读书导入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在纸间追加私人封面书架和一次性微信读书电子书导入，复用原阅读、琥珀和讨论。

**Architecture:** 个人书架独立于公共书目，通过本人权限 RPC 存取；导入文件及微信响应规范化为同一种预览和提交条目。Cloudflare Route Handler 验证本站账户后调用固定腾讯网关，仅在当前请求使用 Key；前端负责选择、确认和每批 50 条的提交。

**Tech Stack:** 保持当前锁定的 Next.js/React、Supabase、OpenNext/Workers、Vitest/PGlite、Playwright；CSV 使用 Papa Parse 5.7.0（安装前复核官方 release，精确锁版本及对应类型，禁止顺带升级框架）。

**Spec:** [已确认设计](../specs/2026-10-11-bookshelf-weread-design.md)。执行前同时阅读两份 research 文档。

**执行状态（2026-10-11）：** 用户已选择 Native；Tasks 1–7 的实现、部署准备、本地回归与一次独立审查完成，实际证据见 [verification](../../verification/verification.md)。下方保留原计划验收项以便追溯。生产迁移、真实个人 Key 联调及正式发布仍由项目管理员按 [操作指南](../../features/weread-import.md) 完成；仓库上传在最终收尾步骤验证。

## Global Constraints

- PC、约十人稳定使用；现有 Next.js / Cloudflare Workers / Supabase，无新增容器或收费产品功能。
- 书架每页 24 本、切页替换；历史记录和一句话每页最多五条。
- 文件最多 2 MB（本计划按 2,000,000 bytes 实施），单次提交最多 500 本，每批 50 条，禁止静默截断。
- 想读/在读/已读属于用户；五小时琥珀不等于读完整本书；私人一句话仍可空、上限 50 字、可删除。
- 微信 Key 不存数据库、环境变量、浏览器持久存储、URL、日志或缓存；不在聊天中索要 Key。
- 微信首版只导入电子书 books[]；albums/mp 检测结果单独告知；最多最近五本查进度，外部时长不计本站账本。
- 未经明确登记，私人导入不进入 public.books；保留旧书目 ID、匿名身份、账本、琥珀和三加一讨论规则。
- 不做语义搜索、公开书架分享、定时同步、划线导入或回写微信读书。
- 复用 D:/0000develop/htt/mekuru，保留上级 Nuxt 工作；无本地 Git 的现状先核对，不初始化/覆盖另一项目。执行期间如需隔离，按原生 worktree 可用性处理。
- 任务完成时记录验证和检查点；最终仓库上传使用原用户授权，先检查最新远端，再提交排除密钥/构建产物的完整源码；遇到并发远端修改先比较，禁止强推。

## Review Focus

1. 导入预览或写入期间换账号：清空 Key/私有预览，取消后续批次，迟到响应不得显示在新账户（Tasks 4/6）。
2. 第 2 批写入成功但响应丢失：重试仍只写一次，不覆盖之后手工修改的状态（Task 3）。
3. 相同书名不同作者/版本、或已有多候选：只提示匹配，不能猜测合并/移动旧阅读时间（Tasks 1/2/3）。
4. 大微信书架超过 500 本：完整预览后显式选择不超过 500 本，未选条目计数可见；不能取前 500 本后宣称全部（Tasks 4/6）。
5. 活跃会话、另一标签占用或私密书房：从书架进入阅读必须走已有结束/恢复/接管规则，不能丢会话、自动接管或改已有 book_id（Task 7）。

## 文件与职责

| 新增/修改 | 职责 |
|---|---|
| legacy/supabase/migrations/202610110008_personal_bookshelf.sql | 本人书架、旧书回填、公开登记与状态/隐藏 |
| legacy/supabase/migrations/202610110009_bookshelf_import.sql | 来源匹配、批量原子写入、重试收据 |
| legacy/supabase/migrations/202610110010_weread_preview_guard.sql | 正式账户检查、预览频率限制 |
| src/lib/bookshelf/types.ts, api.ts | 新域类型与本人 RPC 封装；保留旧 books.ts/types.ts 契约 |
| src/lib/bookshelf/normalize.ts, files.ts, urls.ts | 字段/身份规范化、CSV/JSON、链接验证 |
| src/lib/weread/client.ts, preview-handler.ts | 固定官方网关与可注入依赖的预览处理 |
| src/app/api/bookshelf/weread/preview/route.ts, src/app/api/bookshelf/config/route.ts | 真实 Supabase 身份验证、服务端开关与 HTTP 入口 |
| src/app/bookshelf/page.tsx, bookshelf.css | 独立页面入口与 PC 布局 |
| src/components/bookshelf/BookshelfApp.tsx, BookCard.tsx, BookDetail.tsx | 私人列表、封面与详情 |
| src/components/bookshelf/ImportDialog.tsx, ImportPreview.tsx | 导入三种来源、预览确认、结果/重试 |
| src/lib/use-reading.ts, components/ReadingApp.tsx, DiscussionApp.tsx, JournalPanel.tsx | 导航、详情入口、活跃会话、按书历史 |
| tests/integration/legacy/bookshelf-db.test.ts, bookshelf-import.test.ts, weread.test.ts, bookshelf-browser.mjs | SQL、解析/重试、接口边界与浏览器验收 |
| tests/integration/legacy/books.test.ts, books-browser.mjs, account-browser.mjs | 更新迁移 fixture 与导航定位，保留原回归 |
| src/app/api/readyz/route.ts, .env.example, .dev.vars.example, README.md, legacy/supabase/README.md, docs/archive/cloudflare.md, docs/verification/verification.md | readiness、开关、迁移、真实账号联调和部署 |

## 共享接口

在 Task 1 的 types.ts 定义，后续任务使用同名属性：

```ts
type ShelfStatus = 'want' | 'reading' | 'read';
type ShelfSource = 'manual' | 'file' | 'goodreads' | 'weread' | 'site';
type ShelfMetadata = {title:string; author:string; isbn:string|null;
 coverUrl:string|null; intro:string|null; sourceUrl:string|null};
type ShelfItem = ShelfMetadata & {id:string; bookId:string|null;
 status:ShelfStatus; addedAt:string; lastReadAt:string|null;
 seconds:number; amberCreatedAt:string|null; source:ShelfSource};
type ShelfQuery = {query:string; status:ShelfStatus|'all';
 sort:'added'|'readAt'|'title'|'author'; page:number};
type ShelfPage = {items:ShelfItem[]; total:number; page:number; pages:number;
 pageSize:24; counts:{all:number;want:number;reading:number;read:number}};
type ImportCandidate = ShelfMetadata & {rowId:string; provider:ShelfSource;
 externalId:string; status:ShelfStatus|null; externalReadAt:string|null;
 externalProgress:number|null; sourcePrivate:boolean; issues:string[]};
type ImportChoice = {rowId:string; action:'new'|'skip'|'update'|'link';
 status:ShelfStatus; targetId:string|null};
type ImportBatchRow = {candidate:ImportCandidate; choice:ImportChoice};
type ImportBatchResult = {requestId:string; added:number;updated:number;
 skipped:number;items:ShelfItem[]};
type ImportMatch = {rowId:string; duplicateId:string|null; candidates:ShelfItem[]};
type ImportPreviewData = {items:ImportCandidate[]; total:number;
 invalid:number; detected:{ebooks:number;albums:number;articleCollection:boolean};
 warnings:string[]};
```

`rowId` 仅匹配预览选择，不作为持久身份。来源标识由 provider/externalId 稳定组合；文件无 ID 时由规范化书名/作者/ISBN 生成稳定标识。客户端字段仍须在 SQL 重验；`issues` 不写库。字段上限：title 120、author 100、intro 4000 Unicode 字符，source ID 200，链接 2048；ISBN 去掉空格/连字符后验证 10/13 位校验码。缺失可选字段为 null，必填无效行不允许提交。

### Task 1：私人书架存储与旧记录兼容

**Files:** Create migration 008、src/lib/bookshelf/types.ts、api.ts、tests/integration/legacy/bookshelf-db.test.ts；复用 tests/integration/legacy/db-harness.ts。

**Interfaces:** RPC `my_personal_shelf(p_query text='',p_status text='all',p_sort text='added',p_page integer=1) -> ShelfPage`；`add_shelf_entry(p_metadata jsonb,p_status text='want') -> ShelfItem`；`update_shelf_entry(p_entry_id uuid,p_metadata jsonb,p_status text) -> ShelfItem`；`hide_shelf_entry(p_entry_id uuid) -> void`；`restore_shelf_entry(p_entry_id uuid) -> ShelfItem`；`register_shelf_book(p_entry_id uuid) -> Book`（沿用旧 Book）；`shelf_reading_context() -> {roomId:string;bookId:string|null}|null`；`bookshelf_service_ready() -> boolean`。

- [ ] 写 RED：SQL fixture 顺序执行 001–007；新增本人/非本人隔离、隐藏/恢复、回填保留 ID、未来旧客户端 join 回填、排序稳定、25 本产生 24+1、分页越界夹到末页、旧时间/琥珀不改变、同名异作者不合并、未登记不出现在公共 books/catalog。

```ts
expect(await countPublicBooks()).toBe(beforePublic);
expect(page1.items).toHaveLength(24);
expect(page2.items).toHaveLength(1);
expect(await readOtherUserShelf()).not.toContainEqual(expect.objectContaining({id:mine.id}));
expect(await readExistingLedger()).toEqual(beforeLedger);
```

- [ ] 运行 `npm test -- tests/integration/legacy/bookshelf-db.test.ts`，确认缺少 RPC 的预期失败。
- [ ] 实现 reading_private.shelf_entries（含 user_id、可空 book_id、元数据、状态、hidden、日期）和 shelf_sources（user_id/provider/external_id 唯一，关联必须同一 user_id）。表不对客户端授予直接访问；security-definer RPC 的 search_path 为空、显式 auth.uid()、profile 行锁、本人校验、输入校验与有上限查询。状态/隐藏/来源不会被公共 RPC 输出。
- [ ] 迁移时按本人旧 visit 的 book_id 去重回填；新增私有触发器响应后续 visit 的 book_id，幂等添加缺失条目，不覆盖状态或解除隐藏。登记动作才调用现有 add_book 并保存 book_id；确切书名/作者一致的旧 ID 复用，禁止迁移账本。多版本个人条目允许共用本站按书名/作者定义的 book ID，来源条目仍独立，不能静默把它们删除合并。
- [ ] 实现 api.ts 对应方法 `list(query)`、`add(metadata,status)`、`update(id,metadata,status)`、`hide(id)`、`restore(id)`、`registerBook(id)`、`readingContext()`；SQL list 计算本人过滤后的 total 和未按搜索过滤的各状态 counts，始终稳定次序附 id，合并本站 seconds/amber，外部日期只影响显示。
- [ ] 运行该 SQL 测试和 `npm run typecheck`，复放迁移验证不重复回填；记录通过后保存任务检查点。

### Task 2：文件和来源数据规范化

**Files:** Create normalize.ts、files.ts、urls.ts、tests/unit/bookshelf-import.test.ts；Modify package.json/lock；新建 public/templates/bookshelf.csv。

**Interfaces:** `normalizeCandidate(raw:unknown,source:ShelfSource,index:number):ImportCandidate`；`parseShelfFile(text:string,format:'csv'|'json'):ImportPreviewData`；`safeCoverUrl(value:unknown):string|null`；`safeSourceUrl(value:unknown):string|null`；`exportShelfCsv(items:ShelfItem[]):string`。

- [ ] 写 RED：UTF-8/BOM、中文、多行/带逗号/双引号 CSV、Goodreads 的 Title/Author/ISBN13/Exclusive Shelf/Book Id 列、2,000,001 bytes 拒绝、501 行拒绝不截断；JSON 要求数组或 `{items:[]}`，拒绝畸形/未知字段。保留外部 ID 字符串前导零；无 ID 的同书重复稳定；同名异作者/不同 ISBN 各自保留；无作者、非法 ISBN 标为无效，未知状态为待确认。公式输出转义。

```ts
expect(() => parseShelfFile(overByteLimit, 'csv')).toThrow('FILE_TOO_LARGE');
expect(() => parseShelfFile(csvWith501Rows, 'csv')).toThrow('TOO_MANY_ITEMS');
expect(parseShelfFile(multilineCsv, 'csv').items[0].title).toBe('带,逗号的书');
expect(exportShelfCsv([formulaTitleBook])).toContain("'=1+1");
expect(safeSourceUrl('javascript:alert(1)')).toBeNull();
```

- [ ] 运行 `npm test -- tests/unit/bookshelf-import.test.ts` 确认 RED；核对官方 release 后仅添加精确锁定 Papa Parse 及所需类型。
- [ ] 使用 Papa Parse `header:true,dynamicTyping:false,skipEmptyLines:'greedy'`，明确 CSV 列数/引号错误，不用 split(',')；文件 bytes 先检查，UTF-8 解码错误给出提示。规范化去重/日期/长度/ISBN，与 SQL 的决定保持一致。
- [ ] 链接只允许 HTTPS、无用户名密码、无控制字符；来源跳转允许 weread.qq.com、goodreads.com、openlibrary.org；封面允许 covers.openlibrary.org、微信接口实际使用的可信 qpic.cn 图片子域或已核验 weread.qq.com 图片域。禁止任意服务端图片代理；不识别的封面提示缺失，提供文字封面，不拼微信跳转地址。模板只包含已支持字段，CSV 导出用 `escapeFormulae:true`；导出只本人书目、不含 Key、账本/笔记。
- [ ] 运行解析测试和 typecheck，检查浏览器 bundle 不引入 Node-only API；记录检查点。

### Task 3：匹配、分批事务与安全重试

**Files:** Create migration 009、src/lib/bookshelf/import-runner.ts；Modify api.ts、tests/integration/legacy/bookshelf-db.test.ts、bookshelf-import.test.ts。

**Interfaces:** RPC `preview_shelf_import(p_rows jsonb) -> ImportMatch[]`（最多 500）；`import_shelf_batch(p_request_id uuid,p_rows jsonb) -> ImportBatchResult`（最多 50）；API `match(rows)`、`importBatch(id,rows)`；`runShelfImport(rows:ImportBatchRow[],pending:PendingImport|null,send:(id:string,rows:ImportBatchRow[])=>Promise<ImportBatchResult>,signal:AbortSignal,onProgress:(result:ImportProgress)=>void):Promise<ImportProgress>`。`PendingImport={requestId:string,rows:ImportBatchRow[],offset:number}`；`ImportProgress={added:number,updated:number,skipped:number,completed:number,total:number,pending:PendingImport|null}`。

- [ ] 写 RED：第二批 ACK 丢失精确重试后只写一次；复用 request ID 换 payload 报 SEQ_CONFLICT；旧收据重试不恢复隐藏/覆盖后来状态；一行无效整批回滚；一批 51 行拒绝；非本人 targetId 拒绝；来源已绑定时默认跳过；选择 update 不自动覆盖用户状态；多候选只返回候选、由用户 link。统计 Added/Updated/Skipped 与实际结果相符。

```ts
expect((await retrySameBatch()).items.map(x=>x.id)).toEqual(firstAck.items.map(x=>x.id));
expect(await countOwnShelf()).toBe(countAfterCommit);
expect((await ownItem()).status).toBe('read'); // 旧 ACK 重试前用户已改为已读
await expect(reuseIdWithDifferentRows()).rejects.toThrow('SEQ_CONFLICT');
expect(await countPublicBooks()).toBe(beforePublic);
```

- [ ] 运行两个测试文件，确认新的 RPC/runner 缺失导致 RED。
- [ ] 在 profile 行锁下比较 reading_private.shelf_import_receipts 的 user_id/request_id、规范化 payload 与保存 response，匹配返回原响应、不同拒绝；receipt 永不包含 Key。来源唯一冲突复用本人绑定，显式 targetId 仅本人，任何无效行回滚整批。元数据 update 保留本人 status，预览这一操作的状态锁定为现状，状态修改走单独 update_shelf_entry；新条目使用用户已确认 status，关联已存在条目同样保留其本人状态。
- [ ] runner 串行 50 条、总量最多 500；请求 ID 在发出前生成，丢 ACK 保留相同 PendingImport 供当前页面重试，未确认这一批之前不提交下一批。关闭/换账号 abort；不在持久存储保留私人导入预览。重开页面重新导入时，来源绑定/默认 skip 避免重复。
- [ ] 返回大小限制每批 payload 512 KiB，来源/文本仍重验；run targeted tests、typecheck、全部原业务测试后保存检查点。

### Task 4：微信官方一次性预览服务

**Files:** Create client.ts、preview-handler.ts、src/app/api/bookshelf/weread/preview/route.ts、src/app/api/bookshelf/config/route.ts、migration 010、tests/unit/weread.test.ts；Modify .env.example、.dev.vars.example。

**Interfaces:** `loadWereadPreview(apiKey:string,options:{fetcher:typeof fetch;signal:AbortSignal}):Promise<ImportPreviewData>`；`handleWereadPreview(request:Request,deps:{enabled:boolean;validateUser:(token:string)=>Promise<{id:string;isAnonymous:boolean}|null>;allowPreview:(token:string)=>Promise<void>;load:typeof loadWereadPreview}):Promise<Response>`。HTTP `POST /api/bookshelf/weread/preview`，header `Authorization: Bearer <本站访问令牌>`，JSON `{apiKey:string}`；成功 `{preview:ImportPreviewData}`，失败 `{error:{code:string,message:string}}`。`GET /api/bookshelf/config -> {wereadImportEnabled:boolean}` 仅返回可公开的布尔开关、no-store，不输出环境配置；server-only 开关 `WEREAD_IMPORT_ENABLED`，示例 false。

- [ ] 写 RED：缺/伪造/过期本站 token、anonymous 用户拒绝；仅传 userId 不认可；关闭返回 503；无效 Key、错误 JSON、>4096 bytes 请求、限流、errcode、upgrade_info、超时、非 JSON、过大 upstream、不允许重定向；所有响应 no-store，错误不回显 Key/raw body/header。Key 不传 RPC 或任意地址。

```ts
expect((await handler(forgedTokenRequest)).status).toBe(401);
expect((await handler(anonymousRequest)).status).toBe(403);
expect(response.headers.get('cache-control')).toBe('no-store');
expect(await response.text()).not.toContain(secret);
expect(recordedFetch.url).toBe('https://i.weread.qq.com/api/agent/gateway');
expect(recordedFetch.body).toEqual({api_name:'/shelf/sync',skill_version:'1.0.5'});
```

- [ ] 运行 `npm test -- tests/unit/weread.test.ts` 确认 RED；用 rg 找当前 node_modules/next/dist/docs 的 Route Handler 指南并阅读，不重复旧 route.mdx 路径。
- [ ] Route 实际依赖用 Supabase public publishable key 和客户端 token 调 `auth.getUser(token)`，用户身份来自验证结果；不启用服务端 session 持久化。migration 010 的 `claim_weread_preview() -> void` 对 auth.users 的 is_anonymous 检查后用 profile 行锁与现有 rate_guard，最多 3 次/分钟/本站账户；不能用进程内 Map 代替分布式限流，不能传用户 API Key 到该 RPC。同份迁移更新 bookshelf_service_ready 为只读 SQL，检查 008–010 的关键函数/表及 authenticated 执行权限，仅返回 boolean 并允许 anon/authenticated 调用；readiness 不实际调用 claim_weread_preview。
- [ ] 网关用固定 URL、POST、redirect:error、缓存关闭、超时每请求 10 秒、整次预览总超时 20 秒，流式读 body 上限 8,000,000 bytes 后解析。只发文档参数平铺层；版本执行前复核主 SKILL，当前 1.0.5；upgrade_info 出现就停止、不自动忽略升级。
- [ ] 从 books[] 规范化；对近期最多 5 本未完成电子书查询 getprogress，并发最多 2；0/1/99/100 与完成时间按设计映射，单本失败只给状态待确认的 warning，版本提示仍使整体停止。上游超过 500 本时允许完整预览（最多 10,000 个电子书条目/8 MB），显示实际 total，提交阶段最多选择 500；超过预览安全上限明确失败，禁止静默截断。检测 albums/mp 只报数，保留 secret 标记，不回传私人笔记。
- [ ] 检查解析响应必须依据最新官方结构/fixture，不猜业务参数的 params 包装；新增 fixture 用静态文档样本，不装 Agent Skill、不调用真实 Key。502/504/413/429/401/403/503 对应中文固定提示，无 console 输出私人异常。运行接口/SQL tests、typecheck，记录检查点。

### Task 5：个人书架页面、卡片与详情

**Files:** Create page.tsx、bookshelf.css、BookshelfApp.tsx、BookCard.tsx、BookDetail.tsx、tests/browser/legacy/bookshelf-browser.mjs；Modify JournalPanel.tsx。

**Interfaces:** `BookCard({item,onOpen})`；`BookDetail({item,userId,onClose,onChanged,onStart,onDiscuss})`；`JournalPanel({userId,initialBook?:Book,bookOnly?:boolean})` 默认保持旧行为，bookOnly 只加载/显示该书五条分页历史及私人笔记，不展开整个书架。`BookshelfApp` 消费 Tasks 1–3 API，登记尚未进行阅读的条目后才出现对应 Book。

- [ ] 浏览器 RED：新路由不存在；fixture 覆盖本人 25 本、另一人书单、无封面、长书名/简介、隐藏和原 ID 恢复、在读/已读计数/筛选、四种排序和 24+1 分页；一键返回上一页不追加。详情 Escape、独立滚动和焦点恢复；账本是 5 条，不误用封面分页。
- [ ] 在独立 Worker 预览地址运行 `node tests/browser/legacy/bookshelf-browser.mjs`，确认缺少页/组件的失败，不使用生产 Supabase 写操作。
- [ ] 页面使用当前账号的身份 epoch 和请求序列保护结果；切账户清空所有书架和选中详情，page/filter/sort 改变重新请求。列表控件忙时防重入，空/错误/迁移未安装有可重试提示。借用现有 AccountDialog 进行登录，访客可用自己书架/文件导入，在线微信导入限制正式账户。
- [ ] 实现 CSS 固定 2:3 封面、lazy 图片、书名/作者行数限制与文字封面退路，少量书脊做装饰，不引入 Three/WebGL 场景。深色等新主题不在范围；prefers-reduced-motion 禁透视过渡。详情 native dialog 关闭复位；从 API 读取元数据纯文本，不执行 HTML。
- [ ] 详情可手动修改状态/资料、隐藏条目、CSV 导出本人书目；长简介区域独立滚动。已有 bookId 才调用 JournalPanel/琥珀；未登记条目显示尚无本站记录。API/布局错误不自动创建公共书目。
- [ ] 运行列表/详情 browser fixture、typecheck，截图至少 1366×900 的空书架、24 张卡片和长详情进行人工检查；保存检查点。

### Task 6：预览确认、批次进度与 Key 生命周期

**Files:** Create ImportDialog.tsx、ImportPreview.tsx；Modify BookshelfApp.tsx、bookshelf-browser.mjs。

**Interfaces:** `ImportDialog({userId,onClose,onImported})` 仅内存维护 Key、preview、choices、PendingImport；`ImportPreview({preview,matches,choices,onChoicesChange,onCommit,busy,progress})`。先匹配后确认，Key 只用于 Task 4 HTTP；runShelfImport 不接收 Key。

- [ ] 浏览器 RED：手工/文件/微信预览不会提前写库；未完成状态需选择；多候选必须确认 link；新、skip、update、link 都显示人数/计数。源 600 本可全部预览，选择 501 本不能提交，显式选择本批 500 后说明剩余 100 本。上传文件 501 行明确拒绝，不静默丢行。
- [ ] 运行新浏览器检查确认 ImportDialog 缺失导致 RED。
- [ ] Key 用密码框，不设置 form action/GET、URL 或 autocomplete 存储；输入格式仅 trim、wrk- 前缀、最多 1024 字符，不猜固定长度。提交时捕获短暂局部变量，用本站 token 发请求；finally 清空输入，并在 close/unmount/账户切换时 abort 与清空；响应 token/epoch 不匹配丢弃，Key 和书单不写 session/localStorage。
- [ ] 文件读取先 File.size 校验，然后 Tasks 2/3；预览每页 50 行，支持全部/分组选择、批量状态确认、显式资料更新或已有条目关联；对已存在条目只更新资料并保留其状态。Key 请求成功不自动提交。保存后更新书架页/计数；网络错误显示实际已确认数量与“确认上一批结果/重试”，原 request ID 与 PendingImport 继续使用；关闭/换账户停止后续批次。
- [ ] 浏览器验证第二批失 ACK 不重写、关闭/换账户期间迟到响应不显示、不发余下批次、localStorage/sessionStorage/URL无 Key；所有往 Supabase 的请求不含 Key。显示“电子书导入”、专辑数/文章入口未导入提示；Key 失效或功能关闭仍能用文件/手工。
- [ ] 运行 browser fixture、解析/runner/接口测试和 typecheck；截图导入预览与部分失败结果，保存检查点。

### Task 7：读书/讨论导航、完整验收与发布准备

**Files:** Modify ReadingApp.tsx、use-reading.ts、DiscussionApp.tsx、JournalPanel.tsx、src/app/api/readyz/route.ts、books-browser.mjs、account-browser.mjs、books.test.ts、README/SQL README/Cloudflare/verification；Create docs/features/weread-import.md；更新此次 .planning 记录。

**Interfaces:** 路由 `/?shelf=<本人 entry UUID>` 是意图而非授权，入口再次校验本人；`/discussion?book=<本站 book UUID>` 只选已有公共书目，不泄漏 shelf entry ID 或微信状态。`BookshelfApp.onStart(item)`/`onDiscuss(item)` 先明确登记公共目录并调用 registerBook，再路由；没有 Key。

- [ ] 写 browser RED：主页“我的书架”到独立页、“个人资料”保留原 profile；从书架选同一本恢复/开始、选另一本需先结束；跨标签有活跃访问时不自动接管；私密房间仍校验原 invite/会话。主页导航离开活跃阅读走已有结束确认，可取消，成功后才跳转。
- [ ] 在 use-reading 的身份/恢复流程就绪后处理 shelf 意图；查询 shelf_reading_context，先恢复已有会话/展示显式接管，不覆盖其 book_id。无活跃会话时再使用用户选定书、原公共/自建房选择流程；不凭 querystring 自动改变状态或建阅读记录。成功完成意图后清理 URL 参数，账号切换清理待处理意图。
- [ ] DiscussionApp 通过已有 catalog/Book ID 确认 URL 选择，保留原账号 epoch、简介/全文/草稿和配额操作。更新回归浏览器定位，原资料内一句话/用户名和所有旧功能仍可操作，迁移 fixture 加 008–010。
- [ ] 更新 docs 与 /api/readyz：需已执行 001–007，再依次执行 008、009、010；探测 bookshelf_service_ready 和 claim_weread_preview 的存在/权限，缺失报 migration_required，readiness 检查不能实际消耗限流额度；Cloudflare build `npm run build:cloudflare` / deploy `npm run deploy:cloudflare`。构建变量不放个人 Key；服务端 WEREAD_IMPORT_ENABLED 开关默认 false，按 OpenNext 真实 Worker 验证绑定可读后开启，页面读取 Task 4 的 GET 配置结果，不用 NEXT_PUBLIC 复制开关。
- [ ] 按用户权限完成迁移操作说明和真实 Key 联调步骤；真实 Key 由用户在网站输入，不能请求在聊天发送。本人联调尚未完成时据实记录，第三方应用接入条款/配额未确认不写成保证。
- [ ] 完成最终命令：`npm test`、`npm run typecheck`；项目外干净安装后 `npm run build:cloudflare`、`npx wrangler deploy --dry-run`，启动真实 Worker，运行 bookshelf/books/account 三类 browser fixture。先停本任务预览再重建，使用独立端口和临时目录，不借用父 Nuxt 依赖。
- [ ] 验收截图和输出、独立全变更审查，修正重要问题并只重跑受影响检查。旧结束空白、50 字/删除、五条历史、18000 秒琥珀、匿名隔书唯一及三加一释放必须通过。
- [ ] 核对远端最新 main、计算源码文件列表/哈希；含新 SQL、依赖锁和文档，排除 `.env.local/.dev.vars/密钥/artifacts/build/node_modules`，保留远端 extras/LICENSE；按授权 fast-forward 上传并验证树和提交。不得把仅干跑写成生产部署。交付仓库链接、SQL 顺序、Cloudflare 操作及未完成真实验证。

## 自检与执行交接

- [x] 对照设计：个人页面、三种状态、24/5 分页、详情/旧资料、批量/重试、私密目录、Key 临时处理、5 本进度、外部时间隔离、迁移和部署都有所属任务。
- [x] Review Focus 五项分别落入 SQL/纯函数/浏览器测试；类型与任务接口保持一致。
- [x] 已区分上游完整书架预览与单次 500 本提交；未将 1 分钟 rate_guard 误写成按小时配额。
- [x] 未修改产品源代码、安装依赖或执行生产操作。CSV 导出仅落实设计已提及的安全导出，不扩展成私人笔记/统计导出。
- [ ] 用户审核计划并选择执行方式；之后按本计划开始任务。

推荐 **Native**：当前会话按依赖顺序实现，每任务有实际测试，最终独立全变更审查；本计划的 SQL、预览类型和页面接口高度相关，直接在同一上下文实施可减少交接成本。若用户选择 Subagent-driven，再按对应技能分任务实施并逐任务审查。
