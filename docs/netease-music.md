# 网易云音乐

音乐在首页、书架和讨论页右下角进入。先登录纸间邮箱账号，生成二维码，用网易云 App 扫码确认；面板提供本人歌单、搜索和播放队列。站内跳转保持播放器；手动刷新不自动播放。音乐暂停环境和翻页声音；主动开启环境音或总静音会暂停音乐。

## Worker 配置

使用原来的 `reader-rebuild-preview` Worker 和 `reader-rebuild` D1，不需新容器。迁移 `0008_music.sql` 必须先执行，正常 `npm run deploy:cloudflare` 会先应用迁移。

### 先确认自动构建的分支设置

2026-10-12 用户提供的失败日志实际执行 `npx wrangler preview`，错误为缺少 `previews` 块。这是分支预览流程；正式站只读检查已返回新版资源、音乐连接接口和单人/双人/六人选择。它不能证明音乐迁移已完成，仍应按下列正式部署脚本执行一次。

在 Worker **Settings → Build → Branch control** 把生产分支设为 `cloudflare-rebuild`，关闭 **Enable Preview Builds**。Worker 名称虽然带 `preview`，当前绑定的是网站使用的数据库，应按生产部署操作。[Cloudflare 分支设置](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)

在 **Settings → Build** 确认：

| 设置 | 值 |
| --- | --- |
| 根目录 | `/` |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npm run deploy:cloudflare` |
| 生产分支 | `cloudflare-rebuild` |

设置保存后触发新的生产构建。日志应执行 `npm run deploy:cloudflare`，先应用 D1 迁移，再发布 Worker。预览命令字段可保留默认值，关闭预览后不会运行；以后需要分支预览时另行配置隔离 D1、DO、Origin 和 Secret。当前不要把正式 D1 填进错误提示的 `<REPLACE_ME>` 来凑出预览配置。[Cloudflare 构建命令说明](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)

在 [Cloudflare 控制台](https://dash.cloudflare.com/) → Workers & Pages → `reader-rebuild-preview` → Settings → Variables and Secrets：

| 名称 | 类型 | 值 |
| --- | --- | --- |
| `NETEASE_API_BASE` | 文本 | `https://music-api.yuxingyizhou.top`，有 API 前缀则包含前缀 |
| `MUSIC_ENABLED` | 文本 | `true` 开启，`false` 关闭；未配置默认关闭 |
| `MUSIC_CREDENTIAL_KEY` | Secret | 随机 32 字节的 Base64 密钥 |

在自己的终端生成密钥，将结果填入 Secret，别发到聊天或提交源码：

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"
```

也可在项目目录运行 `npx wrangler secret put MUSIC_CREDENTIAL_KEY`，在终端粘贴密钥。更换密钥后原音乐连接需重新扫码；密文无法用新密钥解开，会提示重新连接。关闭音乐功能不会删除凭证，用户可明确「断开连接」删除凭证与所有待确认二维码。

本分支 `wrangler.jsonc` 已将 `MUSIC_ENABLED` 设为 `true`，但没有加密 Secret 时仍保持不可连接；添加 Secret 后才可扫码。控制台修改开关时，也同步修改仓库的变量，避免下次部署恢复源代码里的值。本地调试使用 `.dev.vars`，只放测试密钥。

### 二维码提示配置错误

`GET /api/music/netease/connection` 会验证实际 Worker 的地址和 AES-GCM 密钥可用性，而非仅检查字段存在。响应只返回固定诊断代码，不返回密钥、解码内容、Cookie 或账号资料：

| `configurationError` | 处理方式 |
| --- | --- |
| `MUSIC_UNCONFIGURED` | 当前 Worker 的 `MUSIC_ENABLED` 应为文本 `true` |
| `MUSIC_CREDENTIAL_KEY_MISSING` | 在当前 Worker 添加 `MUSIC_CREDENTIAL_KEY` Secret，保存并部署 |
| `MUSIC_CREDENTIAL_KEY_INVALID` | Secret 只粘贴上面命令的生成结果，不包含命令、变量名或引号；必须解码为 32 字节 |
| `MUSIC_API_BASE_MISSING` | 设置当前 Worker 的 `NETEASE_API_BASE` 并部署 |
| `MUSIC_API_BASE_INVALID` | API 地址须为 HTTPS，不含账号、密码、查询参数或锚点 |

生成二维码之前执行相同校验；配置错误不消耗二维码额度，不访问上游，也不修改已有二维码。复制终端结果时首尾的空白和 BOM 会被清理，但不会修复错误的密钥。正常配置下 `enabled:true` 且没有 `configurationError`；这仍不等于完整个人账号扫码和播放验证成功。

## 上游检查与保护

这是用户自建的第三方 API，不是网易云官方开放接口。本次只读探测确认 GET `/search` 与 POST `/cloudsearch` 返回 HTTP 200；`/version` 返回 404，因此不能用该端点判断整个服务无效。完整个人扫码、私人歌单和真实歌曲试听仍需用户在部署后的页面验证，隔离 fixture 的成功不等于真实账号联调成功。

上游需要支持 POST `/login/qr/key`、`/login/qr/create`、`/login/qr/check`、`/login/status`、`/user/playlist`、`/playlist/track/all`、`/cloudsearch`、`/song/detail`、`/song/url/v1`。POST Body 传参，JSON 响应。网页提示「API 路径不可用」时检查反向代理与路径前缀；「服务暂时无法连接」包括超时、阻断或无效响应。

上游服务不得配置所有访客共享的个人默认 Cookie，也不得记录请求体、Cookie 或完整登录响应。建议给上游配置 Cloudflare Access Service Token：在 Access 中建立应用并添加 Service Auth 策略，只允许生成的 Service Token；然后给纸间 Worker 配置 `NETEASE_ACCESS_CLIENT_ID` 和 Secret `NETEASE_ACCESS_CLIENT_SECRET`。仅填写这两个字段而未在上游启用 Access 不会产生访问保护。勿同时开放绕过 Access 的备用域名。

网站端只接受固定动作，不提供任意代理或 Cookie 上传接口；站内 Cookie 只用于本站认证，网易 Cookie 与网易 uid 使用 AES-GCM 加密存 D1。日志、公开座位、个人资料和匿名讨论不会显示网易账号信息。私人歌单名称与音乐资料仅对本人显示，不返回歌单创建者 profile。

## 功能限制与验证

- 访客不能连接音乐，需要管理员创建的邮箱账号。
- 二维码有效 5 分钟，关闭面板停止轮询；同账号新二维码使旧二维码失效。
- 二维码生成每账号 10 分钟最多 5 次；轮询至少间隔 2 秒；搜索等动作每账号每分钟最多 30 次。
- 上游创建失败也占用本次生成额度，防止对故障上游反复请求；配置校验失败不占用额度。达到额度时，接口返回 `429`、`retryable:true`、`retryAfterSeconds` 和 `Retry-After`；面板按实际剩余时间显示倒计时并禁用生成按钮，到期后由用户再次点击，不自动重试。刷新页面、重新登录和重复请求不会清空或延长当前限流窗口。
- 搜索每页 30 首；歌单每页 20 个；歌单歌曲每页 50 首。标准音质，不解灰，不绕过会员或版权，试播如实提示。
- 音频直接从已校验的网易 CDN 播放，凭证不随音频请求发送，不经过 Worker 音频中转。
- 退出/切换纸间账号后停止播放并清空队列。阅读中的跳转仍先确认结束，取消后继续阅读与听歌。

验证命令：`npm test -- --pool=forks`、`npm run typecheck`、`npm run build:cloudflare`、`node tests/music-browser.mjs`。浏览器回归使用独立 D1、测试账号和本地生成 WAV，包含扫码、歌单、搜索、跨页连续播放及注销停止。

## 切歌、歌单和进度定位

上游 POST 请求在 URL 中添加无账号信息的时间戳和随机请求标识，参数及 Cookie 仍仅在请求体内。2026-10-12 对两个公开歌曲 ID 的只读探测复现了固定 URL 返回同一个旧歌曲 ID/音源的问题；改变 URL 后两首返回各自 ID，音源哈希不同。音源返回必须与用户请求的歌曲 ID 匹配，不匹配时显示可重试错误，禁止播放错误歌曲。

浏览其他歌单时继续播放当前歌曲，但旧歌曲列表立即消失，加载完成后才展示新歌单。点击新歌曲后停止旧音源，替换当前队列；晚到的请求不会覆盖新的选择。歌单分页也先清掉上一页歌曲。

进度条拖动时显示选定时间，松开后精确写入音频 `currentTime`；方向键可按 0.1 秒调整。实际音源 metadata 决定时长，试听不会套用完整版时长；音源加载期间禁用跳转并清除旧时间轴。暂停时跳转保持暂停，取消拖动不改变播放位置。浏览器 fixture 使用三首不同 URL 的 WAV 验证实际 `src`、拖动和松开的 `currentTime`、暂停定位、歌单加载期间旧歌曲不可点击及新队列替换。此验证不代替用户本人账号的会员/版权联调。

发布前完整回归为 39 文件、239 项通过，音乐浏览器回归、类型检查、静态构建与 Worker dry-run 均通过。
