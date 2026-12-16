# 朝生暮死 · Reader

Reader 把个人书架、共读书房、文章订阅和音频专栏放在同一个网站。可以带一本纸书进房间计时，也可以上传 EPUB、用 RSS 跟读作者，或者一边听课一边读 PDF。

本文对应 **`server/mysql-selfhost` 服务器版**。应用已在本地 Docker 环境运行。原 Cloudflare 站点仍独立运行，真实数据全量迁移、恢复验收和服务器长期负载验证尚未完成。两个部署不会自动同步。

## 使用入口

服务器版可在管理员后台检查版本、停机更新和回滚。首次部署请先阅读[发布镜像及安装更新服务](docs/server-updates.md)。

| 入口 | 可以做什么 |
| --- | --- |
| 首页与书房 | 单人阅读、公共或邀请共读、计时与休息、阅读记录和私人笔记 |
| 书库 → 书架 | 手动添加、ISBN 查询、CSV / JSON 书单、EPUB 导入、管理封面和分类、预览书目整理建议 |
| 书库 → 专栏 | 从 OpenList 扫描 PDF 和 MP3，预览配对，连续读讲义、倍速播放、分别保存进度 |
| 书库 → 文章管理与订阅管理 | 导入 OPML，刷新 RSS / Atom，按日期浏览、搜索和收藏，清理空分类，配置飞书简报 |
| 阅读统计与公开书库 | 回顾年度阅读、评分和作者，选择要公开的内容并分享链接 |
| 我的账户 → 管理用户账户 | 开关公开注册，创建或停用读者账号，管理书目、上传文件、封面和网易云音乐服务 |

## 运行结构

浏览器访问 Nginx。Nginx 提供 Next.js、React、TypeScript 构建的静态文件，把同源 `/api/` 和 WebSocket 请求转发给 Node.js。Three.js 绘制书房，EPUB.js 和 PDF.js 处理阅读内容。Better Auth 负责登录和会话。

| Compose 服务 | 用途 | 需要持久保存 |
| --- | --- | --- |
| `web` | Nginx 静态页面和反向代理 | 镜像内的静态产物可重新构建 |
| `api` | Node.js 单实例、共读连接、后台任务 | `files` 卷挂载到 `/data`，存放私人 EPUB 和封面 |
| `db` | MySQL 8.4，保存账号、书目、进度、笔记、RSS 归档和站点设置 | `database` 卷挂载到 `/var/lib/mysql` |

专栏推荐自行部署 [OpenList](https://github.com/OpenListTeam/OpenList)，默认不预设站点。书库和数据库不需要另装 Redis、R2 或 D1。当前共读连接和部分限流状态在 Node 进程内，请运行一个 API 实例。

## 首次构建与启动

在开发机或 CI 上准备 **Node.js 24、npm、Docker 和 Docker Compose v2**。在包含 `package.json` 和 `selfhost/` 的仓库根目录执行。Windows PowerShell 如拦截 npm 脚本，可将 `npm` 换成 `npm.cmd`。

```sh
git switch server/mysql-selfhost
npm ci
npm ci --prefix selfhost

# 只在 selfhost/.env 不存在时运行，随机生成数据库密码和应用密钥
node selfhost/init.mjs

# 分别构建静态页面和 API
npm run build
node selfhost/build.mjs
docker build -f selfhost/Webfile -t reader-web:lab .
docker build -t reader-api:lab selfhost

docker compose -f selfhost/compose.yaml up -d --wait
docker compose -f selfhost/compose.yaml ps
```

打开 [本机首页](http://localhost:17840/) 和 [就绪检查](http://localhost:17840/api/readyz)。首次启动会自动建表。镜像名中的 `lab` 是当前 Compose 使用的标签。正常启动默认访问真实服务，模拟模式由 `READER_LAB_FIXTURES` 单独控制。

- 仅运行 `npm run dev` 适合调试前端。完整功能需要同源 API 和数据库。
- 使用全新检出目录安装依赖。若 `node_modules` 是指向仓库外的目录链接，Turbopack 可能无法解析 Next.js。请在独立检出目录执行 `npm ci`。
- API 镜像会复制 `selfhost/node_modules`。跨操作系统或 CPU 架构发布时，在与目标平台兼容的环境安装依赖并构建。小内存服务器只拉取构建好的镜像。使用私有仓库时，将 Compose 中两个本地镜像名改为实际仓库地址和固定版本。

## Android 自托管接入

服务器版提供免登录的 `GET /api/instance`，可检查实例 ID、接口版本和登录方式。默认只监听本机。局域网可配置 HTTP 数字 IP 加端口，公网推荐 HTTPS 域名。公网数字 IP 明文访问会暴露密码和会话，只有显式配置 `READER_ALLOW_PUBLIC_HTTP=1` 才允许。现有安卓客户端仍需适配。

[部署示例、接口协议及安卓验收清单](docs/android-server.md)

## 初始化和注册

1. **全新空库**首次打开账户窗口，邮箱为 `admin@outlook.com`，初始密码为 `123456`。必须设置至少 12 位的新密码，初始密码无法建立正常会话。保留数据卷重建时，已有账号和密码保持不变。
2. **对外提供服务前**设置 `APP_ORIGIN` 为完整 HTTPS 站点源，不带尾斜杠。非默认本机地址首次初始化还需在 `selfhost/.env` 配置随机的 `ADMIN_BOOTSTRAP_SECRET`，在初始化页面输入同一密钥。完成后移除该密钥并重新创建 API 容器。不要将默认本机配置直接映射到公网。
3. 管理员可在“我的账户”反复修改邮箱和密码。到 [账号管理](http://localhost:17840/admin/users/) 创建读者，或打开“开放注册”。开关默认关闭，关闭后已有账号仍能登录。
4. 邮箱去首尾空格并转小写后唯一。自助注册只创建普通用户，当前不核验邮箱归属。仅希望指定的人加入时，保留管理员创建方式。

## 可选服务

以下变量写在 `selfhost/.env`。更改后运行 `docker compose -f selfhost/compose.yaml up -d --wait api`。不要把密钥写进镜像、公开仓库或截图。

| 功能 | 设置与注意事项 |
| --- | --- |
| RSS | 正常模式可以直接订阅公网 HTTPS 源。展示天数留空显示全部已收录文章，来源只提供摘要时需要跳转原文。退订、删除整个分类和清理空分类影响范围不同，先查看确认窗口。 |
| 专栏 | 导入时手动输入 HTTPS 根地址，页面不展示允许的站点列表。服务器版默认允许连接公网 HTTPS 域名。填写 `SERIES_OPENLIST_ORIGINS` 后仅允许列出的 OpenList HTTPS 源，多个用逗号分隔。服务器版默认允许 PDF 和音频跳转到公网 HTTPS 域名，最多 5 次。设置 `SERIES_MEDIA_REDIRECT_ORIGINS` 后，每一跳都必须匹配列表中的源。使用只读账号，实测 PDF 翻页及音频拖播的 Range 支持。 |
| 飞书与邮件 | 真实通知默认关闭。启用前核对收件人和机器人，设置 `NOTIFICATIONS_ENABLED=1`。飞书在订阅管理中绑定，邮件还需 `RESEND_API_KEY` 和 `EMAIL_FROM`。副本保持关闭。 |
| 微信读书与 ISBN | 服务器版默认开启微信读书导入，显式设置 `WEREAD_IMPORT_ENABLED=false` 可关闭。请通过 HTTPS 提交个人 Key。可用 `ISBN_JISU_APPCODE` 配置 ISBN 补查。具体命中率取决于来源。 |
| 书目整理 | 自定义模型服务的可信主机由 `BOOK_ORGANIZER_HOSTS` 控制。Jev 使用独立的 `JEV_CREDENTIAL_KEY`。使用外部服务前确认允许发送的书目信息。 |

在 **书库 → 专栏 → 管理专栏** 可仅移除文件关联，保留章节和进度，重新扫描同一目录即可恢复。删除整个专栏会一并清除章节和进度。两种操作都不会删除 OpenList 原件。

### 网易云音乐

全新安装默认勾选启用，地址留空，保存有效地址后才能连接。推荐自行部署 [NeteaseCloudMusicApi Enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced)。在 **管理后台 → 网易云音乐** 填写你控制或信任的兼容 API 根地址，例如 `https://music.example.com`。不要填网易云官网、歌曲分享页或带登录信息的 URL。服务需支持公网 HTTPS 和扫码登录、搜索、歌单、播放等接口，具体路径见 [上游适配器](src/server/cloudflare/music/upstream.ts)。

先点“测试连接”，再勾选“启用网易云音乐”并保存。测试只请求扫码密钥，不能证明账号登录、歌曲授权或音频播放正常。读者刷新页面后在音乐面板扫码连接。设置保存在 MySQL，无需重新构建。仅关闭开关会保留现有绑定，更换或清空服务地址需要确认，所有用户都要重新扫码。服务会处理登录凭证，请谨慎选择。

## 更新、排查与备份

```sh
# 更新代码后重新执行上面的依赖安装与构建命令，保留 .env 和数据卷
docker compose -f selfhost/compose.yaml up -d --wait
docker compose -f selfhost/compose.yaml logs --tail 100 api web
docker compose -f selfhost/compose.yaml stop
```

- Compose 默认只在本机 `127.0.0.1:17840` 提供 Web。上线时通过 HTTPS 反向代理转发，保留 Host 和 WebSocket 升级头。不要开放 MySQL、API 容器端口或私有文件目录。
- 升级前备份一致时间点的 MySQL、`files` 卷和加密保存的 `selfhost/.env`。不要随意更换 `AUTH_SECRET`，否则旧凭证可能无法解密。请勿使用 `down -v` 停站，它会删除数据卷。更改 Compose 项目名也可能让服务连接到新卷。
- 迁移已有站点请先看 [服务器版迁移与隔离验证](selfhost/README.md)。不要在真实库运行样本初始化、批量测试或恢复脚本。CSV 和 OPML 只覆盖书目和订阅清单，无法恢复账号、历史文章、笔记和文件。
- 排查 RSS 失败时先看单个源的错误、DNS 和 HTTPS 可达性。清除刷新缓存只触发重新抓取，删除订阅会影响历史记录。

## 验证与参考

```sh
node --experimental-transform-types --test selfhost/network.test.mjs selfhost/lab.test.mjs tests/unit/rss-delete.test.mjs tests/unit/rss-management-integrations.test.mjs
npx vitest run tests/unit/rss.test.ts tests/unit/book-cover-errors.test.ts
```

[读者使用说明](docs/usage.md) · [服务器配置与迁移](selfhost/README.md) · [文档索引](docs/README.md) · [原 Cloudflare 运维手册](docs/operations/cloudflare-rebuild.md)

Cloudflare 版使用 Worker、D1、Durable Objects 和 R2。其 Wrangler 预览步骤适用于原分支。服务器版使用上面的 Compose 流程。
