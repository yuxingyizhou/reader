# 网易云音乐 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在纸间提供安全的网易云扫码连接、本人歌单、搜索和跨页音乐播放器。

**Architecture:** 同源 Worker 接口只转发白名单动作，D1 存储绑定本站账号的加密凭证和扫码挑战。根布局保持唯一音频元素，站内使用 Next 客户端导航；音乐流来自网易 CDN，不经 Worker 中转。上游请求独立于阅读 Coordinator 的全局指令队列，慢音乐请求不能阻塞所有人的阅读心跳。

**Tech Stack:** 现有 Next 16.4.0 / React 19 / TypeScript / Cloudflare Worker / D1 / Web Crypto / HTMLAudioElement / Vitest / Playwright。新增纯客户端二维码库仅在上游不返回 qrimg 时评估，本计划优先使用上游返回的二维码图。

**Spec:** `docs/superpowers/specs/2026-10-12-netease-music-design.md`（用户已确认）。

## Global Constraints

- Cookie 和网易 uid 只留在服务端，加密后落 D1；不返回网易账号 profile。
- 音乐绑定要求本站邮箱账号登录；不得以客户端 uid/userId 作为权限。
- 不解灰，不突破会员/版权限制，不修改网易歌单。
- 不新增 Docker/Redis/DO 类；复用现有部署，PC 优先、约十人、免费套餐优先。
- 不在刷新后自动发声；外链和手动刷新不承诺不断歌。
- 缺配置或上游不可用需明确提示，不能伪造真实扫码或播放成功。
- 所有音乐响应 no-store；请求/错误日志不记录 Cookie、账号资料、播放 URL。

## Review Focus

1. 账号退出/切换时二维码确认迟到：不能替上一账号重新保存连接或恢复歌单（Task 2 / 4）。
2. 同时打开两个二维码面板：旧挑战不可覆盖新的连接，重复轮询受限（Task 2）。
3. 上游输出账号字段、Cookie、异常跳转/超大响应：前端只能取得白名单 DTO（Task 1 / 3）。
4. 原有 location.assign 导致整页刷新：站内跳转仍保留同一个 audio，阅读结束可取消（Task 5）。
5. 曲目失效、仅试听或浏览器拒绝播放：不显示虚假的播放中状态，不永久循环请求（Task 4 / 6）。

## 文件结构与接口

- `src/lib/music/types.ts`：`MusicTrack={id:string,title:string,artists:string[],album:string,coverUrl:string|null,durationMs:number}`；`MusicPlaylist={id:string,title:string,coverUrl:string|null,trackCount:number}`；`MusicConnection={enabled:boolean,connected:boolean,requiresLogin:boolean}`；`QrChallenge={id:string,image:string,expiresAt:string}`；`QrState={state:'waiting'|'confirming'|'connected'|'expired'}`；`Playback={url:string,trial:boolean,expiresAt:string|null}`。
- `src/server/cloudflare/music/upstream.ts`：固定上游动作、超时/体积/URL 限制、DTO 提取。
- `src/server/cloudflare/music/vault.ts`：AES-GCM 与 D1 凭证/挑战原子条件写入。
- `src/server/cloudflare/music/router.ts`：站内认证、Origin、参数与限流；不加入阅读串行队列。
- `src/lib/music/api.ts`：客户端同源接口，不能传 cookie/uid/任意 endpoint。
- `src/components/music/MusicProvider.tsx`：唯一 audio、队列与身份生命周期。
- `src/components/music/{MusicDock,MusicPanel,NeteaseLogin,PlaylistView,SearchView}.tsx`：分工清楚的播放器界面；`src/styles/music.css` 为样式。
- 现有 `src/app/layout.tsx`、导航页面组件和声音模块集成；`Env`、配置样例、部署说明随接口任务更新。

### Task 1：上游适配与信息过滤

**Files:** 新增 `src/lib/music/types.ts`、`src/server/cloudflare/music/upstream.ts`、`tests/integration/cloudflare/music-upstream.test.ts`；修改 `src/server/cloudflare/env.ts`。

**Interfaces:** `netease(env:Env,action:NeteaseAction,params:Record<string,string|number>,cookie?:string):Promise<unknown>` 是唯一上游请求入口；`toTrack(raw:unknown):MusicTrack|null`、`toPlaylist(raw:unknown):MusicPlaylist|null` 和 `toPlayback(raw:unknown):Playback` 提供精简数据。

- [ ] 写红测：搜索和播放映射正确；原始 cookie/profile 字段被丢弃；拒绝非白名单路径、任意代理参数、非 HTTPS/未知媒体主机、重定向、超时和大响应。
- [ ] 运行 `npm test -- tests/integration/cloudflare/music-upstream.test.ts --pool=forks`，确认在缺适配实现时失败。
- [ ] 实现明确动作映射；POST 体传 Cookie，8 秒超时，最大响应 2 MiB，搜索最多 30 项、歌单歌曲每页最多 50 项；`song/url/v1` 固定 standard 音质且不给 unblock 参数。
- [ ] 运行同一测试至通过；匿名只读核验 `/cloudsearch`、`/search` 与可能的 `/api/` 前缀，记录实际可用上游地址。已知 404 未解决时保留配置接口、清楚报告问题，不把不通的路径写成已验证。

### Task 2：安全扫码与连接存储

**Files:** 新增 `cloudflare/migrations/0008_music.sql`、`src/server/cloudflare/music/vault.ts`、`tests/integration/cloudflare/music-vault.test.ts`；修改 `src/server/cloudflare/env.ts`、`.dev.vars.example`、`.env.example`。

**Interfaces:** `sealMusic(key:string,userId:string,purpose:string,value:unknown):Promise<string>` / `openMusic<T>(...):Promise<T>`；`createChallenge(env:Env,actor:Actor,upstreamKey:string,image:string,now:number):Promise<QrChallenge>`；`claimPoll(db:D1Database,actor:Actor,id:string,now:number):Promise<string>`；`saveConnection(env:Env,actor:Actor,id:string,cookie:string,neteaseUid:string,now:number):Promise<boolean>`；`disconnectMusic(db:D1Database,userId:string):Promise<void>`。

- [ ] 写红测：数据库不可搜索到明文 Cookie/uid；改 userId 或用途不能解密；别的账号/会话不能轮询；超时、旧挑战、并发轮询、断开后迟到成功、注销后迟到成功不可写入。
- [ ] 运行 `npm test -- tests/integration/cloudflare/music-vault.test.ts --pool=forks`，确认失败。
- [ ] 新建连接表（本站 user_id 主键、密文、更新时间）和挑战表（随机 id、本站 user_id/session_id、加密 unikey、期限、最近轮询）；挑战 5 分钟有效，轮询间隔至少 2 秒。新挑战使旧挑战失效。
- [ ] 使用独立 Secret `MUSIC_CREDENTIAL_KEY` 和随机 12 字节 IV 的 AES-GCM；AAD 绑定 userId/用途。凭证写入用 SQL 条件检查挑战仍有效、发起 session 仍存在且未过期，和取消操作在 D1 batch 中完成；不能只依赖请求开始时检查。
- [ ] 同一测试通过；新增迁移可重放；文档写明密钥更换后需重新扫码。

### Task 3：同源音乐接口与权限

**Files:** 新增 `src/server/cloudflare/music/router.ts`、`src/lib/music/api.ts`、`tests/integration/cloudflare/music-routes.test.ts`；修改 `src/server/cloudflare/router.ts`、`tests/integration/cloudflare/harness.ts`、`wrangler.jsonc` 和本地配置样例。

**Interfaces:** `routeMusic(request:Request,env:Env):Promise<Response>`；客户端 `musicApi.connection()`, `.createQr()`, `.checkQr(id)`, `.disconnect()`, `.search(q,page)`, `.playlists(page)`, `.tracks(id,page)`, `.details(ids)`, `.playback(id)`；响应采用现有固定 error 格式。

- [ ] 写红测：未登录/匿名不可绑定；Origin 伪造拒绝；每账号歌单和凭证隔离；自行指定 cookie/uid/proxy 被拒绝；返回值和 Set-Cookie 均不泄漏；上游 404 返回明确固定错误。
- [ ] 测试运行失败后实现路由和验证。状态 GET，动作 POST；通过 AuthRuntime 取得 actor。绑定限流每账号 5 次/10 分钟，搜索/播放各 30 次/分钟，二维码检查另外使用 Task 2 间隔。
- [ ] 配置 `MUSIC_ENABLED`（缺省关闭）、`NETEASE_API_BASE`（用户已确认的 HTTPS 地址）、独立 Secret。允许可选 Cloudflare Access 客户端 ID/Secret；不能假设未配置的 Header 自带保护。
- [ ] fixtures 验证全链扫码成功时 browser JSON 只有 connected；记录、构建输出和错误消息无凭证。接口测试通过，阅读心跳不因挂起音乐上游请求被串行阻塞。

### Task 4：播放器状态与扫码面板

**Files:** 新增上述音乐组件、`src/styles/music.css`、`tests/unit/music-player.test.ts`、`tests/browser/music/music-browser.mjs`；修改根布局。

**Interfaces:** Context 暴露 `connection,queue,currentTrack,playing,volume,currentTime,duration,mode,error` 与 `play(track,queue)`, `pause()`, `next()`, `previous()`, `seek(seconds)`, `setVolume(n)`, `setMode(mode)`, `clear()`。UI 不维护第二份 audio，不读取凭证。

- [ ] 写红测：迟到播放地址/搜索/歌单在账号切换后不更新；断开立即清空；播放拒绝后 playing=false；刷新不自动播放；二维码关闭/到期停止轮询。
- [ ] 运行红测后实现唯一 audio、请求取消和身份版本；内存队列和按用户动作获取播放 URL，失效仅重试一次，试播标志如实提示。
- [ ] 做迷你 Dock、歌单/搜索/队列面板和二维码连接。未配置显示明确状态，未登录提示去本站登录；只显示「已连接网易云」，不展示真实网易昵称或头像。
- [ ] 浏览器检查键盘操作、收起/展开、歌单翻页、队列/单曲循环、停止和断开；检查 LocalStorage/SessionStorage、响应和 DOM 不含测试 Cookie/uid。

### Task 5：跨页连续播放与声音协调

**Files:** 修改 `ReadingApp.tsx`、`BookshelfApp.tsx`、`DiscussionApp.tsx`、`JournalPanel.tsx`、现有跳转组件及 `src/lib/audio.ts`；新增小型 `src/lib/music/audio-focus.ts`；扩展 `tests/browser/music/music-browser.mjs`、`tests/browser/rooms/reading-home-browser.mjs`。

**Interfaces:** `requestAudioFocus(source:'music'|'ambient'|'mute'):void` / `subscribeAudioFocus(listener):()=>void`。站内路由使用 `next/link` 或 `useRouter().push`；阅读结束后的目标路径继续通过原有确认流程保存。

- [ ] 红测固定同一个 audio 元素在首页→书架→讨论→首页不变，播放位置继续；取消结束阅读不跳转；账号退出立即停止。
- [ ] 依照安装版本 Next 文档改站内导航，外链保持普通链接；保留书架 intent、邀请 token、阅读会话恢复、十分钟门槛及可空笔记。
- [ ] 开始音乐暂停环境/翻页音；开启环境音暂停音乐；「总静音」暂停两边。音量偏好可本地保存，Cookie、账号数据和播放 URL 不可保存。
- [ ] 运行音乐和首页恢复浏览器测试至通过；检查重复布局挂载不会生成多个播放器。

### Task 6：配置、真实联调、审查和发布

**Files:** 新增 `docs/features/netease-music.md`；修改 README 和验证记录；测试与必要修复归相应模块。

- [ ] 文档给出上游路径检查、禁止共享个人默认 Cookie、Secret 生成和 Cloudflare 填写方法、可选私有上游配置、二维码操作和断开/密钥更换行为。密钥不要求用户贴到聊天。
- [ ] `npm run typecheck`、全量 `npm test -- --pool=forks --reporter=dot`、`npm run build:cloudflare`；隔离真实 Worker 音乐/身份/导航浏览器回归通过。
- [ ] 上游匿名搜索和允许播放的公开歌曲真实联调；个人扫码由用户在上线页面授权。若上游仍 404 或缺 Secret，功能保留明确配置提示，说明真实联调尚未完成，不能声称全部可用。
- [ ] 按 requesting-code-review 调独立审查，重点凭证/DTO、扫码竞态、账号切换、播放器/导航和阅读回归；修复重要问题。
- [ ] 检查远端 SHA，使用已授权 `upload-reader.mjs` 上传 `cloudflare-rebuild`；migration 部署步骤保留，main 不变。核验正式页面、健康接口、功能配置状态后交付入口与用户需完成的操作。

## 执行方式

沿用用户此前选择：当前会话直接实施，每项完成记录进展，最后一次独立审查。没有本地 `.git`，阶段验证不制造无意义远端部署，最终以 Git Data API 提交可复核改动。计划需用户审核后开始音乐产品实现；房间选择修复已独立进行。
