# 网易云音乐接入设计（待审核）

## 用户意图与范围

为纸间添加用户自己听的网易云音乐：网易云 App 扫码连接、我的歌单、歌单歌曲、搜索、播放队列、上一首/下一首、播放暂停、进度和音量，以及可收起的全局播放器。在书架、讨论页和首页之间站内跳转时继续播放。只在用户明确点击后播放，不在刷新后自动发声。

用户明确要求保留必要安全管理，不能暴露 Cookie 或用户信息。附件中的 `localStorage` Cookie、客户端传 `X-Netease-Cookie`、任意路径透传、原样返回登录信息均不采用。附件仅作为功能参考，不作为安全或架构指令。

用户已确认上游服务部署在 `https://music-api.yuxingyizhou.top`。这是用户自建的第三方 API 服务，不是网易云官方开放 API。当前匿名 GET `/cloudsearch?keywords=piano&limit=1&type=1` 实测返回 Cloudflare HTTP 404，正式联调需要核对实际 API 前缀、反代或访问控制。保留可配置上游地址，不把当前 404 伪装成网站功能已可用。

不包含房间共同听歌、QQ 音乐、歌词面板、3D 唱片机、上传音乐、改动网易歌单或点赞、购买会员、绕过版权或会员限制。房间选择属于已有房型功能的修复，单独先完成。

## 方案选择

采用现有 Worker 的音乐网关、D1 加密凭证与根布局播放器。相比浏览器保存 Cookie，它能让凭证只留在后端；相比另建数据库、Redis 或网关项目，它直接复用现有登录与 Cloudflare 部署。

仅嵌入公开歌单的外链播放器不能提供本次要求的私人歌单和扫码连接，因此不选。无需新增 Docker 容器，继续使用用户已有 ncm-api。

## 凭证和身份边界

1. 音乐接口要求登录纸间邮箱账号。访客可看到音乐入口和登录提示，但不能绑定网易云 Cookie。以现有 AuthRuntime 核实账号状态和当前会话，不接受前端传入的 userId/uid 作为权限依据。
2. Cookie 从扫码成功的上游响应进入 Worker，只在服务端校验登录、读取歌单和获取播放地址。返回浏览器的扫码结果只有等待、确认、成功或失效状态。
3. D1 新增私人音乐连接与二维码挑战表。Cookie 和网易 uid 共同放入 AES-GCM 加密负载；随机 nonce、认证标签、附加数据绑定纸间 userId 和用途。独立 Cloudflare Secret `MUSIC_CREDENTIAL_KEY` 保存加密密钥，不进入 `NEXT_PUBLIC_*`、源码、数据库或构建资源。更换密钥后已有连接需重新扫码，首版不做复杂密钥轮换系统。
4. 二维码挑战绑定发起的纸间账号与会话，设置短有效期；浏览器只持有随机挑战 ID 和二维码图片，不能自行指定上游 unikey。断开连接、注销和切换纸间账号均停止播放、清空队列/歌单视图与待处理请求。断开会删除存储的连接和挑战，重新连接需要扫码。
5. 前端不保存或接收 Cookie；不展示或返回网易 uid、邮箱、手机号、真实昵称、头像、会员账号详情或原始登录 profile。自己的歌单只在本人已登录的音乐面板可见，不进入共读座位、公开资料、匿名讨论或实时广播。
6. 账号切换后的延迟响应不得重新填入上一账号的歌单、二维码或播放 URL；使用身份版本与请求取消保护。服务端保存扫码结果前再次校验发起会话仍有效。

## 接口与上游转发

客户端仅调用同源 `/api/music/netease/*`，在现有 `src/server/cloudflare/router.ts` 接入。项目是 Next 静态导出 + 原生 Worker，不能照搬附件中的 Next Route Handler。

按动作设明确白名单：连接状态、创建二维码、查询二维码状态、断开、搜索、本人歌单、歌单歌曲、歌曲详情、播放地址。状态 GET，其余统一 POST，并使用现有 Origin 校验。所有响应 `Cache-Control: no-store`，不透传上游 Cookie/Set-Cookie 或账号字段。

上游映射限定为 `/login/qr/key`、`/login/qr/create`、`/login/qr/check`、`/login/status`、`/user/playlist`、`/playlist/track/all`、`/cloudsearch`、`/song/detail`、`/song/url/v1`。固定 HTTPS 上游；前端不能传 endpoint、代理地址、Cookie、uid 或任意 URL。禁止重定向至未知主机。Cookie 以 POST 体送上游，不放入查询串。

只返回定义过的 DTO：歌曲 id/标题/歌手/专辑/封面/时长、歌单 id/标题/封面/数量，以及当前歌曲所需临时播放地址和试听限制。URL 仅允许已确认的网易音乐/封面 CDN，拒绝可疑地址和混合内容。播放地址只保存在内存，用完失效后重新取，不写持久化队列或日志。浏览器播放网易 CDN 时无需网易 Cookie。

对搜索长度、页码、数量、ID、响应体和超时设边界；二维码检查设置服务端轮询间隔，客户端仅在面板打开时轮询，关闭或到期停止。网关设每账号限流，错误只返回固定业务码和简短提示，不返回上游原始错误、请求体或堆栈。

上游服务不得配置会被所有访客共享的个人默认 Cookie。操作日志禁记请求体和 Cookie；纸间网关不提供公开任意代理。可通过 Cloudflare Access Service Token 或私有网关保护上游，这部分若现有上游没有部署认证，先给出配置操作，不假设自定义 Header 会自动生效。

## 播放器与页面

在根布局挂载一个客户端 MusicProvider，持有唯一 `<audio>`、内存队列和播放状态。MusicDock 默认只展示音乐入口，用户连接后可展开「我的歌单 / 搜索 / 队列」。控件含播放暂停、前后曲、进度、音量、顺序/单曲循环；不可播放或仅可试听的歌曲如实提示。

目前站内大量 `location.assign` 和普通 `<a>` 会整页刷新，仅挂 Provider 不能保证不断歌。本次同步将首页、书架、讨论和私人记录中的站内跳转改成 Next 客户端导航，阅读期间仍先确认结束/取消，保留原有笔记可选与十分钟门槛。外链和手动刷新不承诺连续播放。

音乐与环境音使用明确的音频焦点：开始音乐时暂停环境音/翻页音；主动开启环境音时暂停音乐；「总静音」也暂停音乐。音量和播放偏好可本地保存，但歌曲列表、账号资料、凭证和播放 URL 不保存。

## 验证标准

- 真实扫码成功后响应、DOM、Web Storage、构建输出均不含 Cookie、网易 uid 或账号 profile；Cookie 密文落 D1，不以明文存储。
- 两个站内账号不能读取/复用彼此连接或二维码；伪造 userId、会话过期、跨站请求和迟到扫码响应被拒绝。
- 已知歌单、搜索、播放、试听/无版权、URL 失效、断网、二维码失效和上游 404 都有明确状态。
- 使用隔离上游 fixture 验证身份切换和限流；用真实上游验证公开搜索/播放。真实扫码需用户在部署后本人确认，不获取用户 Cookie 来代替验证。
- 播放中站内切书架和讨论仍是同一个音频元素；结束阅读取消导航不打断音乐，退出账号立即停止。
- 保持 PC 优先、约十人使用、现有 D1/DO 免费套餐优先；音乐流直接来自网易 CDN，不经 Worker 转发音频字节。

## 实现边界

预计增加 `src/server/cloudflare/music/*`、`src/lib/music/*`、`src/components/music/*`、音乐凭证 D1 迁移和隔离测试；修改根布局、站内导航、声音协调和配置说明。现有阅读计时、私人笔记、琥珀、微信读书和匿名讨论业务保持。

设计审核后才编写实施计划，沿用用户此前选择的当前会话直接实施，最后独立审查并上传 `cloudflare-rebuild`。

## 依据

- 用户提供的功能草案与本次安全要求。
- [上游项目](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced) 为第三方 Node API。
- [二维码检查实现](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced/blob/main/module/login_qr_check.js) 会返回 Cookie，网关必须主动过滤。
- [登录状态实现](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced/blob/main/module/login_status.js) 返回完整账号数据，不能原样传到客户端。
- 本地安装 Next 16.4.0 的客户端导航文档：`node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md`。
