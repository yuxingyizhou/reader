# Room EPUB Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在活动共读房间下方阅读当前所选书籍，提供纸书质感、可靠的 EPUB 阅读和仿真翻页，沿用现有计时。

**Architecture:** 本地文件存储、受控 EPUB 资源加载、阅读定位和纸页呈现各自独立。ReadingApp 仅接入当前身份、书籍和已有阅读操作；阅读器不创建新的服务端计时。先用真实中文 EPUB 验证 epub.js / StPageFlip 适配，验证不通过就报告，不能用普通翻页替代后宣称完成。

**Tech Stack:** 当前 Next.js 16.4 / React 19 / TypeScript / IndexedDB / Vitest / Playwright；拟固定 epubjs 0.3.93（BSD-2-Clause）、page-flip 2.0.7（MIT）、@zip.js/zip.js 2.24.0（BSD-3-Clause）、dompurify 3.4.17（MPL-2.0 OR Apache-2.0）、css-tree 3.2.1（MIT）。版本已通过 npm 元数据只读核对，尚未安装。执行时检查新增依赖的浏览器入口、类型和安全公告；不因此升级无关依赖。

**Spec:** [房间里的纸书阅读设计](../specs/2026-10-18-room-epub-reader-design.md)，用户于 2026-10-18 回复“做”确认书面设计。

## Global Constraints

2026-10-18 增补：用户已确认共享上传补充设计及新增任务7/8。下文“仅本地、不增加云端上传、无D1迁移”约束由已批准的任务7/8覆盖：采用私有R2与迁移0010，所有正式登录用户可读，上传者删本人版本、管理员删任意版本。其余阅读与计时要求不变。

- 桌面优先，本地 EPUB 文件保存在当前浏览器，不增加云端书籍上传。
- 先支持无 DRM 的流式 EPUB；不新增 PDF、漫画固定版式、通用划线笔记、跨设备文件同步或微信读书正文。
- 正文不烘焙成整本图片，不引入第二个 WebGL 阅读画布。
- 第一版文件上限 30 MiB，展开总量上限 150 MiB、条目上限 10,000；声明大小和实际解压都校验。
- 文件按 userId / bookId / SHA-256 隔离，CFI 是稳定定位依据；异步结果在身份或书籍切换后不得回填。
- 每 15 秒心跳；页面隐藏暂停；外部失焦超过 15 秒暂停；无实际活动 2 小时触发确认，15 分钟未回应结束；休息超过 5 分钟释放会话。
- 单次满 10 分钟才生成记录；五小时琥珀及微信读书取较大累计值规则不变。
- 页面滚轮上下移动；只有书角、前后页按钮和聚焦阅读区的左右键翻页。减少动画时立即翻页。
- 保留最小 iframe sandbox 与内容 CSP，不能启用 allowScriptedContent；不允许书内脚本、事件处理器、表单、活动嵌入和外部资源请求。
- 首版无 D1 schema 变更，不保存第三方密钥；服务端不接收或处理用户电子书正文。本地兼容验证只使用用户提供的文件，不将文件复制进仓库或上传网站。
- 当前工作区无本地 .git。先记录本地任务结果；完成验证和最终审查后，使用已有 SHA 校验上传脚本发布到 cloudflare-rebuild，main 不变。不得为“提交”而初始化新仓库或提前部署。

## Review Focus

1. 同一书籍换了 EPUB 版本或异步加载中切换账号：旧文件和旧位置不能出现在新身份/新文件中；Task 3 / 6。
2. 拖动一半取消、快速连翻、字号重排时翻页：不丢字、不重复页、不错误推进定位；Task 2。
3. 读书 iframe 保持聚焦后切换别的窗口：站内聚焦不能错误暂停，真正离开又必须暂停；Task 4。
4. EPUB 内 CSS、SVG、XML 声明、压缩元数据或相对路径攻击：不能产生脚本执行、远程请求或绕过解压限制；Task 1。
5. 音乐正在播放、计时出现确认弹窗、账号切换时仍有阅读器回调：音频不重建，弹窗不被翻页键穿透，旧回调不能恢复计时；Task 4 / 6 / 7。

## 文件结构与跨任务接口

- `src/lib/reader/types.ts`：共享 DTO、阅读设置、位置与错误类型。
- `src/lib/reader/archive.ts`：受限 ZIP 读取、路径与 OPF/目录校验，按需获取资源。
- `src/lib/reader/sanitize.ts`、`reader-css.ts`：HTML/SVG 与 CSS 清理、资源解析、内容 CSP。
- `src/lib/reader/epub-engine.ts`：唯一 EPUB 位置状态、章节/排版/CFI 生命周期。
- `src/lib/reader/page-turner.ts`：StPageFlip 单一适配器；只发出翻动提交，不自行改变 EPUB 位置。
- `src/lib/reader/local-store.ts`：IndexedDB 文件、位置、设置及容量失败反馈。
- `src/lib/reader/reader-activity.ts`：当前内容文档的输入/焦点注册和撤销。
- `src/components/reader/{RoomBookReader,PaperBook,ReaderToolbar,ReaderContents}.tsx`：文件/身份边界、纸书视图、工具栏和目录。
- `src/styles/reader.css`：阅读区样式；通过根 layout 导入，重型代码只在客户端按需加载。
- 修改 `ReadingApp.tsx`、`RoomScene.tsx`、`use-reading.ts` 以集成，不修改后台计时业务。
- `tests/fixtures/reader/`：自行编写的中文测试正文和图片源数据，由 `tests/helpers/reader-fixtures.mjs` 生成 EPUB，不使用用户文件或受版权保护的测试书。
- `docs/features/room-epub-reader.md`：使用、文件存储边界、测得开销、依赖协议与已知限制。

核心类型固定为：

```ts
type ReaderKey = { userId: string; bookId: string };
type ReaderSettings = { fontSize: number; lineHeight: number; theme: 'paper'|'night'; animation: boolean };
type ReaderLocation = { hash: string; cfi: string; sectionHref: string; updatedAt: number };
type ReaderFile = ReaderKey & { hash: string; name: string; size: number; blob: Blob; savedAt: number };
type ReaderTocItem = { id: string; label: string; href: string; children: ReaderTocItem[] };
type ReaderPosition = { cfi: string; sectionHref: string; sectionLabel: string; progress: number };
type ReaderErrorCode = 'TOO_LARGE'|'INVALID_EPUB'|'UNSUPPORTED_LAYOUT'|'DRM_UNSUPPORTED'|'UNSAFE_RESOURCE'|'STORAGE_UNAVAILABLE'|'STORAGE_FULL';
```

### Task 1：受限 EPUB 资源与内容隔离

**Files:** 新增 `src/lib/reader/{types,archive,sanitize,reader-css}.ts`、`tests/unit/reader/archive.test.ts`、`tests/unit/reader/reader-css.test.ts`、`tests/browser/reader/reader-content-browser.mjs`、`tests/helpers/reader-fixtures.mjs`、`tests/fixtures/reader/`；修改 `package.json` / `package-lock.json`。

**Interfaces:**
- `openReaderArchive(file:Blob,signal:AbortSignal):Promise<ReaderArchive>`；`ReaderArchive` 提供 `packagePath:string`、`read(path:string):Promise<Uint8Array>`、`dispose():void`。
- `resolveReaderPath(base:string,href:string):string|null` 只解析归档内部资源，拒绝逃逸；外链由单独 UI 点击路径处理。
- `sanitizeReaderHtml(source:string,base:string,resources:ReaderResources):Promise<string>`；`sanitizeReaderCss(source:string,base:string,resources:ReaderResources):Promise<string>`。
- `ReaderResources` 提供 `url(path:string):Promise<string>`，只允许经过校验的内部资源，持有 Blob URL 撤销列表，`dispose():void` 可重复调用。

- [ ] 编写失败测试：30 MiB 上限、10,000 条目、150 MiB 实际累计展开、伪报大小、损坏 ZIP、ZIP slip、双重编码路径、重复规范路径、DOCTYPE/外部实体、加密书籍和固定版式拒绝。构造脚本/事件属性/表单/foreignObject/SVG href、CSS @import/url/转义 URL、协议相对地址等样本，断言不可保留活动内容或未知网络地址。
- [ ] 运行 `npm test -- tests/unit/reader/archive.test.ts tests/unit/reader/reader-css.test.ts` 和 `node tests/browser/reader/reader-content-browser.mjs`，确认因待实现接口失败；HTML/SVG DOM 清理在真实浏览器验证，不在 Node 中假设存在 document。
- [ ] 固定上述依赖版本，实现有限解压读取和基于解析器的清理；不得先无上限展开再检查。规范化路径后再匹配 manifest；HTML、CSS、图片和 SVG 走同一内部资源规则。使用浏览器 DOMPurify 实例与 css-tree AST，XML 拒绝外部实体。
- [ ] 运行相同测试至通过；检查新增依赖审计结果和浏览器打包入口，记录版本/协议。尚未把引擎接到用户房间。
- [ ] 记录 Task 1 的文件、测试结果与依赖结论至 `.planning/room-reader/progress.md`，保留后续独立审查点。

### Task 2：真实中文阅读与仿真翻页兼容验收

**Files:** 新增 `src/lib/reader/{epub-engine,page-turner}.ts`、`src/components/reader/PaperBook.tsx`、`tests/reader/position.test.ts`、`tests/reader/turn-state.test.ts`、`tests/browser/reader/reader-compat-browser.mjs`、`scripts/reader-compat-fixture.mjs`；延伸 Task 1 自制测试书。

**Interfaces:**
- `createEpubEngine(options:{host:HTMLElement;archive:ReaderArchive;settings:ReaderSettings;signal:AbortSignal;onPosition:(position:ReaderPosition)=>void;onDocument:(doc:Document)=>()=>void}):Promise<EpubEngine>`。
- `EpubEngine` 提供 `toc:ReaderTocItem[]`、`go(target:string):Promise<void>`、`turn(direction:-1|1):Promise<void>`、`configure(settings:ReaderSettings):Promise<void>`、`position():ReaderPosition|null`、`dispose():void`。
- `createPageTurner(host:HTMLElement,options:{reducedMotion:boolean;onCommit:(direction:-1|1)=>Promise<void>}):PageTurner`；提供 `request(direction:-1|1):Promise<void>`、`cancel():void`、`dispose():void`。拖动取消不得触发 onCommit。

- [ ] 编写失败测试：翻动完成才更新权威定位、取消不更新、快速连翻顺序一致、改变尺寸/字体恢复原段落、首末页正确。浏览器 fixture 使用短章/长章/插图/中文标点测试书，逐页检查首尾文字覆盖、选字和 CFI 恢复；加入实际 iframe 的 CSP/网络拦截验证。
- [ ] 运行 `npm test -- tests/reader/position.test.ts tests/reader/turn-state.test.ts` 及 `node tests/browser/reader/reader-compat-browser.mjs`，记录失败断言。
- [ ] 实现唯一 epub.js 位置状态与 StPageFlip 适配器。引擎从 Task 1 受控资源读取；禁止另开原始 EPUB 的无校验 JSZip 入口。优先保持当前章节和有限邻页，不能复制整本 DOM。滚轮不翻页，书角拖动与正文选字分区；内部 iframe 禁脚本、内容 CSP 禁远程网络。
- [ ] 相同测试通过，补测改变字号、跨章往返、拖动撤回、连续十次翻页、正文选字复制和减少动画。保存实际纸书截图与 DOM/缓存数量，不以截图代替文本完整性断言。
- [ ] 使用用户随后提供的本地 TinyML EPUB 做额外兼容验证，以 `READER_SAMPLE_EPUB` 环境变量传入路径，路径只保存在排除上传的本地工作记录。读取核查为约 17.3 MiB、174 个 spine 节、234 个图片资源、流式默认排版，未见加密条目/manifest。重点验证大量小章节、技术插图和字号变化后的原段落恢复；样书不复制进测试目录或上传，不从“结构可读”推断“渲染兼容通过”。
- [ ] **技术关口：** 若不能同时实现稳定定位、文字选择与仿真翻页，停止后续 UI 集成，记录复现步骤和备选方案，提交用户决定。不能只隐藏失败或改为普通双页后继续发布。
- [ ] 若验收通过，记录确认的页映射、缓存上限、iframe 隔离和资源释放方式，作为后续任务的已验证实现边界。

### Task 3：身份隔离的本地书籍与位置

**Files:** 新增 `src/lib/reader/local-store.ts`、`tests/browser/reader/store-browser.mjs`；共用 Task 2 fixture，不再建立第二套测试服务器。

**Interfaces:**
- `readerStore.getFile(key:ReaderKey):Promise<ReaderFile|null>`、`saveFile(key:ReaderKey,file:File):Promise<ReaderFile>`、`removeFile(key:ReaderKey):Promise<void>`。
- `readerStore.getLocation(key:ReaderKey,hash:string):Promise<ReaderLocation|null>`、`saveLocation(key:ReaderKey,location:ReaderLocation):Promise<void>`。
- `readerStore.getSettings(userId:string):Promise<ReaderSettings>`、`saveSettings(userId:string,settings:ReaderSettings):Promise<void>`、`clearUser(userId:string):Promise<void>`。

- [ ] 在真实 IndexedDB 编写失败测试：账号 A/B 同 bookId 不串文件；同哈希替换保留定位，不同哈希不套旧 CFI；移除文件原子清位置；额度失败不覆盖旧书；旧任务迟到不能覆盖新文件；关闭页面重开恢复文件/设置。
- [ ] 运行 `node tests/browser/reader/store-browser.mjs`，确认实现前失败。
- [ ] 建立一个明确版本的 IndexedDB，文件与位置事务写入，文件 SHA-256 用 Web Crypto。写入绑定当前文件哈希；同一 key 的替换/移除/位置写入序列化，不能让旧 debounce 在移除后重建位置。配额/不可用返回指定错误码，供 UI 提供仅本次阅读。
- [ ] 相同浏览器测试通过；检查日志和请求体没有书籍正文，Blob 数据不写 localStorage。
- [ ] 将 Task 3 结果写入工作记录。

### Task 4：阅读 iframe 的真实活动与焦点

**Files:** 新增 `src/lib/reader/reader-activity.ts`、`tests/unit/reader/activity.test.ts`、`tests/browser/reader/reader-activity-browser.mjs`；修改 `src/lib/use-reading.ts`。

**Interfaces:**
- `createReaderActivityScope(onTrustedInput:()=>void):ReaderActivityScope`，提供 `registerDocument(doc:Document):()=>void`、`hasReaderFocus():boolean`、`dispose():void`。
- `useReading` 新增 `registerReaderDocument(doc:Document):()=>void`，所有阅读实例共享当前 visit 的活动序列，不暴露任意设置累计时长的函数。
- 内容文档注册和销毁由 Task 2 的 onDocument 完成；只能访问当前创建的实际文档，不监听任意来源 postMessage。

- [ ] 编写失败测试：仅 isTrusted 指针/键盘输入更新活动；程序化布局/定位/动画不更新；注册撤销与 visit/identity 变化后旧文档失效；普通输入不解除主动休息或 prompt。
- [ ] 运行 `npm test -- tests/unit/reader/activity.test.ts` 和 `node tests/browser/reader/reader-activity-browser.mjs`，记录失败。
- [ ] 保留现有隐藏/失焦/心跳规则，修正站内 iframe 聚焦识别，并同时订阅内容窗口 blur/focus 与顶层 visibility。不能仅凭 activeElement 是 iframe 永久忽略真正外部失焦；离开后 15 秒调用原有 rest。活动只累加原有序列，由已有 heartbeat 上报。
- [ ] 浏览器测试通过：在真实 iframe 中阅读超过 15 秒不误暂停；切换另一标签页立即暂停；真正切换窗口经过 15 秒暂停；返回恢复遵从当前会话状态；modal 键盘不穿透。对时间边界使用受控时钟加一个真实时间回归，避免仅伪造事件验证焦点。
- [ ] 记录结果，禁止改动服务端时长阈值以让测试通过。

### Task 5：离屏房间停画

**Files:** 修改 `src/components/room/RoomScene.tsx`；新增 `src/lib/use-intersection-active.ts`、`tests/browser/reader/reader-scene-browser.mjs`。

**Interfaces:** `useIntersectionActive(ref:RefObject<Element|null>):boolean`；场景本地可见状态传入 SceneLifecycle，用于停止持续 invalidate，不传入 useReading。

- [ ] 写浏览器失败测试：房间可见时有动画，滚出视口后不持续绘制；返回恢复；设置减少动画、低功耗或页面隐藏仍受原规则约束；席位更新不丢失。
- [ ] 运行 `node tests/browser/reader/reader-scene-browser.mjs`，确认离屏时原有持续帧请求仍存在的失败。
- [ ] 增加 IntersectionObserver 状态与清理，停画不销毁共读会话，离屏不自动设置休息。场景可见时恢复按需帧请求，处理不支持 observer 的保守回退。
- [ ] 同一测试通过，同时确认 reading heartbeat 仍继续。测试统计通过现有 renderer/运行时只读探针完成，不新增生产调试 API。
- [ ] 记录结果。

### Task 6：房间下方纸书阅读区

**Files:** 新增 `src/components/reader/{RoomBookReader,ReaderToolbar,ReaderContents}.tsx`、`src/styles/reader.css`、`tests/browser/rooms/room-reader-browser.mjs`；修改 `src/components/room/ReadingApp.tsx`、`src/app/layout.tsx`、`src/components/reader/PaperBook.tsx`。

**Interfaces:**
- `RoomBookReader` props：`{userId:string;book:Book;state:ReadingState|null;seconds:number;connection:'connected'|'offline'|string;onRest:()=>Promise<void>;onResume:()=>Promise<void>;onExit:()=>void;registerDocument:(doc:Document)=>()=>void;pageSound:boolean}`。
- 当前身份/书籍作为组件 key；内部再用递增 generation 和 AbortController 废弃晚到结果。UI 通过 Task 3 store 和 Task 2 engine 操作，不直接写数据库/累计时长。

- [ ] 写失败浏览器用例：进入房间仍从顶部显示，点击“读这本书”定位正文；没有文件提示关联当前书名；导入/刷新恢复/替换确认/移除/仅本次阅读；身份切换和文件替换中迟到结果不回填。文本元数据不改变 snap.book。
- [ ] 运行 `node tests/browser/rooms/room-reader-browser.mjs`，确认缺少阅读区的失败。
- [ ] 实现文件状态与纸书视图、目录、字号/行距、纸色/夜间、普通双页/仿真翻页选项，默认遵从减少动画设置。正文区域接近视口或主动打开才动态 import 引擎，顶层 ssr:false 只在客户端组件内使用。
- [ ] 纸书样式包含轻纹理、中缝/页块阴影；正文不使用整本截图。工具栏有可访问名称；键盘翻页仅限阅读区，排除输入/选择/弹窗；滚轮仍滚动页面。sticky 阅读状态栏避让现有音乐 dock，结束按钮复用 openExit，不新建退出流程。
- [ ] 实现可信输入桥接与位置节流保存；正常离开时 flush，异步清理必须遵守 hash/generation。暂停仍保留正文，prompt 显示现有确认弹窗；新身份立即清空旧画面。文件存储文案说明当前浏览器及清除网站数据影响。
- [ ] 在 1280×900、1440×900、1920×1080 验证版面/长标题/章节面板/播放器；窄窗口不溢出。文件拒绝、解析失败和容量异常均可重选，房间继续可用。原有纸书/其它设备阅读不强制上传。
- [ ] 全部该任务用例通过，保存实际截图与准确的功能状态。

### Task 7：共享 EPUB 上传、读取与删除后端（新增）

**Spec:** `../specs/2026-10-18-shared-epub-library-addendum.md`，用户已确认补充设计。

**Files:** 新增 `cloudflare/migrations/0010_reader_uploads.sql`、`src/server/cloudflare/reader/reader-files.ts`、`src/lib/reader/shared-api.ts`、`tests/integration/cloudflare/reader-files.test.ts`；修改 `env.ts`、`router.ts`、`coordinator.ts`、`admin-delete.ts`、`worker.ts`、`wrangler.jsonc` 和部署说明。

**Interfaces:** `SharedUpload={id:string;bookId:string;title:string;author:string;filename:string;bytes:number;sha256:string;createdAt:string;mine:boolean;canDelete:boolean}`。`GET /api/reader/uploads?bookId=&page=` 返回 `{items:SharedUpload[],page,pages,total,pageSize:12}`，只列 ready；`POST /api/reader/uploads` 接受 `{bookId,filename,bytes,sha256}` 预约；`PUT /api/reader/uploads/:id/body` 流式上传并校验 SHA-256；`GET /api/reader/uploads/:id/content` 经登录校验流式返回 EPUB；`POST /api/reader/uploads/:id/delete` 接受 `{confirmation:filename}`。客户端分别导出 `listUploads(bookId?:string,page?:number)`、`uploadEpub(bookId:string,file:File,signal:AbortSignal,onProgress?:(percent:number)=>void)`、`downloadEpub(upload:SharedUpload,signal:AbortSignal):Promise<File>`、`deleteUpload(upload:SharedUpload):Promise<void>`。

- [ ] 编写失败集成测试：匿名全部拒绝，正式账号跨用户读取允许，普通用户删别人拒绝、删自己允许，管理员可删任意；必须精确确认文件名，Origin 错误拒绝，下载没有用户身份字段/公共缓存；每页12个。
- [ ] 编写失败测试：并发 pending+ready+未清理对象容量总量不超过5GiB；单文件30MiB上限；伪报长度/哈希、缺必要ZIP条目、加密标记、错误归档拒绝；上传中删账号/书目、过期预约和重传不能重新发布。R2失败不出现ready；删除失败保留清理任务，重试完成；管理员原有彻底删书/删账号也登记相应对象清理。
- [ ] 运行 `npm test -- tests/integration/cloudflare/reader-files.test.ts` 验证失败，再实现迁移、短事务预约/确认与私有R2读写。短状态操作使用现有协调队列和业务版本，长文件上传不占队列。文件键用随机ID，不拼邮箱/原文件名；全部文件入口服务端校验账号，限时预约15分钟，容量预约原子完成。
- [ ] 将删除outbox和对象引用的隐藏/删除放进同一D1事务；R2删除失败有可重试任务，定时重试并回收过期pending。给原有管理员删除写入清理outbox，保持其活动阅读保护和审计。
- [ ] 同一集成测试通过；新增迁移在本地可重放，Worker测试使用隔离R2；私有bucket配置按官方Wrangler绑定，未配置时明确显示上传未就绪而非假成功。更新本地浏览器测试助手的R2绑定，不接生产bucket。

### Task 8：共享书库与上传管理界面（新增）

**Files:** 新增 `src/app/library/page.tsx`、`src/components/reader/{SharedLibrary,SharedUploads,UploadEpub}.tsx`、`tests/browser/bookshelf/shared-library-browser.mjs`；修改 `RoomBookReader.tsx`、`AdminBooks.tsx`、导航与 `reader.css`。

**Interfaces:** 消费Task7的SharedUpload与客户端API；当前用户权限来自已有会话。房间阅读区使用当前book.id查询上传版本，下载后复用Task2引擎/Task3本地缓存；库页上传需明确确认书名/作者再调用原有登记书目接口，不从文件名静默覆盖资料。

- [ ] 浏览器失败测试：账号A上传自制EPUB，账号B在共享库及当前书阅读区可打开；A可删自己的，B看不到该删除操作且直调被拒绝，管理员可删全部。管理员管理页列上传版本。未登录状态说明登录要求。
- [ ] 运行 `node tests/browser/bookshelf/shared-library-browser.mjs` 确认失败，再实现上传/进度/重试/取消和版本选择，删除需确认文件名。旧请求在取消/账号切换后不回填。上传客户端先做归档和解析验证，服务端仍独立验证。
- [ ] 增加“共享书库”导航入口，活动房间离开仍经过已有结束确认。上传来源列表分页，不一次渲染所有文件。删除版本保留阅读记录；管理员原有彻底删书文案明确包括文件和关联内容。
- [ ] 验证下载前重新检查ready权限、文件哈希匹配；缓存只做当前身份的性能优化，不能从已删除版本自动重建共享条目。已打开正文保留本地位置并说明文件已撤下。
- [ ] 运行同一浏览器测试通过；音乐、结束阅读弹窗、长文件名和窄窗口无覆盖或横向溢出，所有上传测试只使用自制样本。

### Task 9：整体回归、开销核验与交付

**Files:** 新增 `docs/features/room-epub-reader.md`；必要时完善上述测试；更新 `.planning/room-reader/`。

**Interfaces:** 使用现有 `tests/helpers/cloudflare-local.mjs` 隔离 Worker/D1，不对生产写数据。所有共享本地端口 3121 的脚本串行执行。

- [ ] 执行 `npm test`、`npm run build:cloudflare`，通过后串行执行新的 reader 浏览器脚本和既有 `tests/browser/music/music-browser.mjs`、`tests/browser/rooms/room-picker-browser.mjs`、`tests/browser/ui/profile-display-browser.mjs`。重建后验证浏览器使用的是最新资源；若修代码，重跑对应失败检查。
- [ ] 验证首页/普通书架没有加载 EPUB/翻页引擎，阅读区有文件时才请求对应 chunk。记录新增 JS 压缩体积、样书首次可读耗时、重复开关十次后 iframe/Blob URL/监听器/缓存页释放，房间离屏后持续绘制停止；无统一环境基准时只报告本次条件和结果。
- [ ] 安全浏览器用例拦截所有外部请求，确认恶意 EPUB 无脚本执行、无读取站点 Cookie、无本站写请求；正常按钮仍可操作。测试退出/重开、账号切换、接管、确认弹窗与正在播放音乐的组合。
- [ ] 编写用户文档与资源/协议记录，更新关于页相关说明时只说明已通过验证的本地 EPUB、计时与文件边界，不承诺微信读书正文或云同步。
- [ ] 按 requesting-code-review 技能安排一次独立最终审查；审查重点是当前位置信任源、iframe 焦点、文件隔离、内容网络隔离、资源释放及旧功能回归。修复实际发现并重验，再进入发布。
- [ ] 读取并核对远程 main 与 cloudflare-rebuild 最新 SHA；采用现有上传脚本与 EXPECTED_MAIN_HEAD / EXPECTED_BRANCH_HEAD 发布，经 Cloudflare 目标 Worker 构建成功后只读验证线上入口、chunk 与样式。不在生产上传测试书或删除用户内容。
- [ ] 最终说明已上线功能、测试证据、仿真翻页实测结果和仍有的限制；如 Task 2 未通过，不执行本任务发布。

## 计划自审

九个任务覆盖书面设计及用户确认的共享上传补充：文件资源隔离 → 阅读/翻页可行性关口 → 本地状态 → 活动/焦点 → 场景离屏 → 页面集成 → 共享文件后端 → 共享书库界面 → 回归交付。五类 Review Focus 各有归属测试。原任务7变为任务9；共享存储取代Global Constraints中的仅本地/无迁移限制，Task7迁移0010和私有R2配置是明确例外。其它计时和阅读约束不变。

计划审阅后沿用用户此前明确选择的当前会话直接执行，再做一次独立最终审查；无需重新选择执行方式。当前没有安装依赖、编写产品代码或执行此计划中的测试。
