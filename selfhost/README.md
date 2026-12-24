# Reader 服务器版

默认运行 Node、MySQL 和本地私有文件服务。Web 使用 Next.js 静态导出。真实 RSS、封面和 Open Library 通过 HTTPS 访问，新增订阅无需修改配置。每次连接时检查 DNS 结果，拒绝私网和本机地址，重定向由各服务逐跳校验。OpenList 地址在导入专栏时填写。

## 运行配置

[手机接入与地址设置](../docs/android-server.md) 包含局域网、公网数字 IP 和 HTTPS 反代示例。

保留已有数据库和文件卷。新环境用 node selfhost/init.mjs 初始化密钥，已有环境沿用原值。设置 APP_ORIGIN 为浏览器访问的完整源（不带尾斜杠）。本机默认 http://localhost:17840。对外服务通过反向代理提供 HTTPS。新库自动创建待初始化的管理员。测试账号、测试卷和测试密钥仅限本机。

邮件与飞书默认不发送。确认配置后设置 NOTIFICATIONS_ENABLED=1 启用真实通知。邮件还需 RESEND_API_KEY 和 EMAIL_FROM。不要在副本上开启。真实站点不要运行下文的样本导入和演练命令。

## 账号与注册

首次连接空库时，打开账户窗口，输入 admin@outlook.com、初始密码 123456 和至少 12 位的新密码。初始密码不能建立正常登录会话。除默认 localhost 地址外，初始化还必须提供与服务器 ADMIN_BOOTSTRAP_SECRET 一致的随机密钥。初始化完成后清除该变量并重新创建 API 容器。保留数据库卷时重建不会重置账号。迁移现有用户时先导入数据再首次启动服务。

管理员在“我的账户”可多次修改邮箱或密码，修改后其他会话失效。账号管理页可直接创建用户，或打开默认关闭的“开放注册”。公开注册仅创建普通用户，不验证邮箱归属，不能据此授予额外权限。关闭注册不影响已创建账号。邮箱按去除两端空格和转为小写后的值唯一约束。

## 网易云音乐

首次初始化默认勾选启用，地址留空。推荐自行部署 [NeteaseCloudMusicApi Enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced)，重启或升级保留已有设置。管理员可在后台的“网易云音乐”分区关闭服务或填写受信任的 HTTPS API 根地址。测试连接只读取扫码密钥，保存后实时生效。启用状态、地址和修订号存放在 MySQL 的 server_music 表，备份时应包含这张表和 server_accounts。音乐凭证的加密密钥由 AUTH_SECRET 和服务地址派生，旧站的绑定无法直接复用。更换地址会清除已有连接、待确认的二维码和登录请求，用户需要重新扫码。

## 三处数据清单

| 存储 | 内容 | 对账与处置 |
|---|---|---|
| D1 reader-rebuild | [74 张表和 21 个触发器](inventory.md)，包括用户、凭证、书目、书架、阅读账本、书签笔记、RSS、公开快照、专栏、任务和审计 | 以原主键导入，逐表核行数、关联、唯一键、空值及时间。用户密码哈希原样保留，认证日期转 UTC DATETIME(3)，业务时间保留毫秒。旧会话不导入，要求重新登录。 |
| R2 reader-epub-library | reader_uploads.object_key 对应 epub/，book_covers.object_key 对应 covers/ | 本地 /data 以对象键的 SHA-256 命名，DB 保留键。内容另算 SHA-256 并比对字节数。仅经鉴权 API 读取。全量需双向核对清单，单列 pending、uploading、缺件、孤儿和两张 cleanup 表，不在演练中清理。 |
| AuthRuntime / auth-v1 | auth_rate 限流计数 | 可重建。本机以进程内临时计数运行，重启会清空。 |
| ReadingCoordinator / reading-v1 | WebSocket、串行队列和在途请求 | 连接重建，账本、租约、幂等回执和权限以 D1 为准。停写时先排空任务。仅单 Node 实例，已用两名测试读者验证事件与人数。 |
| ReadingCoordinator / rss-feed:规范化 URL | rss_archive_feed、rss_archive_articles，以及旧 KV rss-feed:metadata 和 rss-feed:items:N | 可能是历史文章唯一副本。每源保留 sequence、article_id、URL、published_at、summary_json、body_json、refresh_due 和旧分块。日期未知和正文为空都必须保留。 |
| OpenList | 专栏 PDF 和 MP3 | 不搬原件。迁移连接、章节、媒体映射和进度，核验授权与 Range。 |

### RSS 完整性阻断条件

library_content_items 中的订阅、library_rss_article_state 中的文章状态及快照、library_rss_archives 中保留的收藏，不能证明覆盖全部历史。清缓存仅置 refresh_due。按 rss.ts 的 feedUrl 保留查询串并去掉 fragment，按源去重，不能按用户重复搬。已退订、改过地址的对象可能无法从当前 D1 反查。

rss-export.mjs 只读遍历单个冻结对象，保留原始 JSON，并对旧分块缺失报错。不要用会删除旧 KV 的 migrate() 做探查。SQL 与 KV 并存时分别封存，不静默合并。此工具未接入线上 Worker。正式迁移前须核对命名空间对象清单与已知源的差集，逐源核行数、游标、正文哈希和收藏引用。孤立对象、无元数据的旧分块、未能读取的对象须人工处置，任一未解决都不切换。

### 密钥和范围

OpenList、飞书等密文依赖旧 AUTH_SECRET。真实迁移时须在隔离密钥环境验证解密并重封装，同时核查 JEV_CREDENTIAL_KEY、MUSIC_CREDENTIAL_KEY 等。禁止将正式密钥写入样本或仓库。

001.sql 是 MySQL 独立建表脚本。inventory.mjs 比较列名、表及外键数量。索引列长度、排序规则、SQLite CHECK、触发器和全部查询语义仍需逐项验证。DB 适配只覆盖本轮路径，版本守卫在事务中加锁。migrate.mjs 追加 MySQL 归档表、索引和业务触发器。jobs.mjs 每分钟尝试取得 MySQL 任务锁，检查每日简报，每十分钟处理清理和整理任务。服务器版封面任务使用独立锁分批运行。异常后下一轮重试调度，发出结果不明的简报不能盲目重发。管理员、外部服务和未测试的写操作仍需验证。样本导入仅接受指定表、一份 EPUB 与一张合成封面，逐行比较，冲突即回滚数据库。磁盘文件不在 MySQL 事务内，失败时可能留下未引用文件。重试先验哈希。

## 隔离样本复现

在仓库根目录使用 Node 24、Docker Compose 和 Edge。先安装根项目锁定依赖并按项目说明构建 out。以下命令只在开发机上的独立检出、独立数据卷中运行。请先停止占用 17840 端口的其他服务，或使用另一台开发机。已有 .env 或 sample/test.json 时跳过对应的生成命令。生成器拒绝覆盖旧文件。不要把样本或 .env 发给他人。

~~~powershell
$env:COMPOSE_PROJECT_NAME = 'reader-sample-only'
$env:READER_LAB_FIXTURES = '1'
$env:NOTIFICATIONS_ENABLED = '0'
npm.cmd ci --prefix selfhost
node selfhost/init.mjs
node selfhost/inventory.mjs
node --test selfhost/rss-export.test.mjs
node selfhost/build.mjs
node selfhost/dist/sample.js
docker build -t reader-api:lab selfhost
docker build -f selfhost/Webfile -t reader-web:lab .
docker compose -f selfhost/compose.yaml up -d --wait
Get-Content -Raw -Encoding utf8 selfhost/sample/test.json | docker compose -f selfhost/compose.yaml exec -T api node check.js
node selfhost/smoke.mjs
node selfhost/browser.mjs
node selfhost/home.mjs
node selfhost/business.mjs
~~~

home.mjs 在独立浏览器上下文通过 IP 入口进入公共与个人书房。business.mjs 会修改样本资料、创建书目和文章、导入 56 篇测试 RSS、测试公开与撤回、检查专栏分段读取和进度冲突、测试双人入座和离座。首次绑定飞书时只向本地模拟接收器发送测试卡。仅在合成库执行。fresh-lab.mjs 另建空库验证首次导入、重复导入、冲突、文件哈希和重启。演练脚本停止独立项目后保留数据卷。

浏览器默认用 Edge。若系统下载工具截走本机 HTTP 请求，可能出现 Nginx 返回 206 而浏览器收到 204。安装 Playwright Chromium headless shell 后可设 $env:BROWSER_CHANNEL='headless-shell' 对照。设 $env:READER_TEST_MEDIA_RELAY='1' 时，仅在测试浏览器内通过 Playwright 转发媒体请求，仍走本站鉴权和 Nginx。转发成功不代表本机直连成功。

在 PowerShell 7 使用 UTF-8。打开 http://localhost:17840/bookshelf/ 。仅 Web 映射到回环地址。测试登录用下面命令在本机查看，第一位有书，第二位用于隔离检查。

~~~powershell
(Get-Content -Raw selfhost/sample/test.json | ConvertFrom-Json).logins | Select-Object email,password
~~~

恢复演练用 node selfhost/restore-lab.mjs。只适用于小型合成样本。暂停本机演练站写入，内存中保存 SQL 和 tar，在随机新项目恢复，用 manifest.mjs 比较每张表的行数和排序后的行哈希，核对私有文件字节数、哈希、原密码、书签笔记和阅读位置，Edge 打开正文后切回原样本站。保留隔离卷。仅在未修改原始样本进度时运行。停止本地站用 docker compose -f selfhost/compose.yaml stop。

## 隔离测试专用

以下仅用于模拟测试。READER_LAB_FIXTURES=1 时使用测试接收器，并只放行指定的真实 RSS 地址。正常使用请关闭模拟模式。稳定性测试通过 soak.yaml 单独启用模拟模式。

~~~dotenv
READER_LAB_FIXTURES=1
READER_RSS_URLS=https://www.johndcook.com/blog/feed/,https://openai.com/news/rss.xml,https://eli.thegreenplace.net/feeds/all.atom.xml,https://blog.cloudflare.com/rss/
~~~

node selfhost/live-rss.mjs 使用第二个样本账号，抓取四个公开源，对照缓存并导入订阅。追加 --schedule 会占用该账号当天的一次简报名额，拒绝替换现有绑定。脚本安排下一分钟左右的定时任务，验证签名卡片、本次更新和同日去重，最后解除临时绑定。只在未绑定机器人且当天未发送的测试账号使用。若强行中断，检查账号的简报设置。日志 LOCAL_DIGEST_RECEIVED 仅输出卡片长度和摘要。测试任务显示 sent 仅表示本地接收成功，外部飞书未参与。运行 node selfhost/live-rss.mjs --verify-restored 可在演练站重启后分页查看所有缓存，检查文章 ID 去重及抓取时间。该检查临时取消样本账号的展示天数限制，退出时恢复。

## 旧归档验证

fresh-lab.mjs 在临时 MySQL 使用原 RssArchive 和内存 SQLite 生成 61 篇样本，依次执行 exportFeed 和 importArchive。来源序号保存在 source_sequence，站内分页使用新的全局 seq。保留无日期和空正文，验证导入重跑、冲突、截断回滚及跨页排序。仅支持完整单源 SQL 流，混合 KV、来源错配和未完成流均拒绝入库。正式对象枚举、旧 KV 对账和真实全量导入仍需单独演练。

## 只读 OpenList 联调

可用 `SERIES_OPENLIST_ORIGINS` 限制 OpenList 站点。服务器版默认允许 PDF 和音频跳转到公网 HTTPS 域名，最多 5 次。设置 `SERIES_MEDIA_REDIRECT_ORIGINS` 后，每一跳都必须匹配列表中的源。两个列表相互独立，多项以英文逗号分隔，仅写协议和主机，不能带末尾斜杠或签名链接。重新运行 docker compose -f selfhost/compose.yaml up -d --wait。WebDAV 账号的基本路径已是课程父级时，从根目录 / 浏览。下载仅允许 GET Range，跳转不携带 WebDAV 凭证。媒体列表留空时可自动适配新的公网 CDN 域名。

用第一个演练账号在专栏页选择真实站点并导入。应用在演练库加密保存连接，原文件留在 OpenList。测试库和恢复卷可能含目录、密文与进度，勿对外分发。模拟测试仍用 dav.reader.test。

联调脚本只适用于测试账号。在 PowerShell 7 设 $env:READER_TEST_SERIES 为已导入的专栏 ID 后运行 node selfhost/openlist.mjs。它在 Edge 验证首尾分段、第二账号无权读取、PDF 渲染、播放与重开续播，会更新第一讲的播放进度。也可不设该 ID，改设 DAV_ORIGIN、DAV_USER、DAV_FOLDER 并通过标准输入传入测试密码，脚本将执行导入，歧义文件分开保留。勿对正式库运行。

## 数据样本和离线稳定性基线

在仓库根目录运行 node selfhost/import-local.mjs 书架.csv 订阅.opml --apply，将 CSV 和 OPML 送入 localhost:17840 第一个演练账号。省略 --apply 仅检查书架。另用 --weread --apply 从标准输入读取临时 Key，直接调用微信读书官方网关，通过本机 RPC 预览和导入未匹配书目，跳过缺少状态的条目。原站 CSV 优先，同一身份的不同记录按内容摘要分开保留。没有导入远程 EPUB、原站密码或阅读账本。

使用 node selfhost/start-soak.mjs 1440 启动独立的 Docker Compose 项目。它要求当前演练库包含测试账号及 EPUB、至少 130 条书目、35 个订阅和第二个账号可读的 OpenAI 归档。源库仅使用事务快照和只读 tar，小样本操作期间避免修改文件。新卷与演练站分开，禁用外网和宿主机映射。副本的订阅改为内部模拟源并增设六个测试订阅，验收要求至少 40 个来源全部刷新成功，邮件不发送，飞书卡片只在进程内验签。应用、数据库和代理合计限制为 2 核，探针另计。此测试不能代替真实 Ubuntu 主机验收。

每分钟并发执行进度读写、文件哈希验证、跨账户拒绝、缓存读取和 RSS 刷新，每十分钟检查一次书架。每天一次的简报在启动约两分钟后首次触发。维持电脑唤醒和 Docker 运行，日志在 selfhost/sample/项目名 下。用 node selfhost/soak-status.mjs 项目名 核对报告，追加 --wait 则等待探针结束再生成。探针结束后如需停止副本，使用 docker compose -p 项目名 -f selfhost/compose.yaml stop，并保留数据卷。不要对 reader-rehearsal 执行清理。

feed-race.mjs 是一次性并发回归入口。只允许在可丢弃的副本里运行。每轮 4 个新源同时写入，每源 56 篇，共 12 轮。归档写入先锁定该源的元数据行，使用单次 READ COMMITTED 事务减少不同源之间的间隙锁冲突。仅在 MySQL 明确返回死锁并已回滚时重试，最多 3 次。

## 上线前仍需完成

- 全库对账、真实 R2 分页清单、DO 导出覆盖证明。生产库保持唯一写入方。
- 实测 RSS 和简报在中断后的恢复与去重，验证账本跨日、安卓和更多 OpenList 存储节点。测试副本关闭外发。
- 在目标 2 核 2 GB Ubuntu 上拉取预构建镜像，限制测试域访问。负载重叠运行至少 24 小时，核验 OOM、异常重启、重复通知和整机重启。短时容器内存快照不能作为容量结论。
- 先演练停写、最终全量导入和回滚。增量必须覆盖新增、修改和删除。正式写入前可切回旧入口，写入后先冻结并保全新库和文件，验证回补后才回切。保留旧站和备份。

## RSS 清理与压缩

登录后在「书库 → 文章管理 → 清理 RSS 数据」选择 30、90 或 180 天。按最近阅读、打开、状态更新时间和已知发布日期保护近期内容。收藏、未读和同一链接已手动保存的文章会跳过。默认保留阅读历史，单独清理历史会清除已读标记及阅读时间。每日自动清理默认关闭，启用后约 24 小时开始首次执行。

清理只影响当前账号。系统保留同步删除标记以阻止旧设备和订阅源重新补回文章。旧版安卓可能仍显示本机副本，请同步升级客户端。手机上有尚未同步的改动时先完成同步，再预览清理范围。正文使用 Gzip 和内容去重，旧数据在启动后分批转换。共享归档、其他账号仍引用的正文继续保留。预计值按逻辑数据量计算，InnoDB 会复用释放的空间，磁盘文件可能不会立即缩小。

本版增加 rss_bodies、rss_retention 和正文引用列。使用标准 /opt/reader、main 渠道和 reader-updater.service 的主机可在服务器上运行已核对来源的脚本。它只接受上一代兼容结构，固定升级至 main-f62cf26305。已完成迁移的主机会核对运行版本后退出。

```sh
sudo python3 -I selfhost/migrate-rss.py
```

- 运行前请预留至少数据库卷和文件卷合计用量的 1.25 倍再加 1 GiB 的 Docker 可用空间。迁移期间请保持终端连接，避免手动重启或更新容器。
- 脚本先拉取固定摘要的镜像，再停止更新器和站点。原始 MySQL、EPUB 和封面卷作为冷备份留在本机，脚本复制并逐文件核对工作卷。配置备份与卷名清单保存在 /opt/reader/migration-backups/编号/，含密钥，请勿公开。原卷由已停止的 reader-rss-backup-编号 容器引用。它们不会随日常备份轮换而删除，请通过后台核实后再清理。整机损坏仍需异机备份。
- 新版在工作卷上建表。校验关键表记录数、数据库结构、镜像、首页、就绪接口和更新器。成功后保留更新偏好和历史日志，清空不兼容的回滚候选。后续相同数据库结构的版本可在后台更新。新工作卷由 compose.yaml 按实际名称引用，请保留该配置。
- 迁移失败会尝试自动切回原卷、原配置和原镜像。若断电或进程被强行终止，先检查现场并重新执行脚本。检测到未完成标记时仅恢复原版本，恢复完成后再执行一次才会升级。旧版不能直接读取新版压缩数据。失败副本可能占用空间，按 volumes.json 和当前实际挂载情况核对后再处理。


## 备份与存储管理

已完成 RSS 迁移的标准 systemd 安装，在发布镜像后从对应提交下载并校验 selfhost/updater.py，运行
`sudo python3 -I updater.py upgrade <完整的 main 提交 SHA>`。脚本核对两份镜像和数据库结构，备份原更新器。
切换镜像时短暂停服并备份数据库及文件，启动检查失败时尝试恢复旧版。保留更新渠道和定时设置。请勿在升级期间手动操作 Docker。

管理员打开「系统更新 → 备份与存储管理 → 查看空间」。数据库卷已包含 RSS，镜像含共享层，部署分区可能与 Docker 数据分区不同。
默认每天检查一次，更新成功后也会检查。保留最近 3 份完整备份，未完成备份保留 7 天，可调整。最新完整备份不可手动删除。
迁移备份仅手动清理，建议先验证数据并做好异机备份。清理会永久移除对应的旧数据库、旧文件卷、保护容器和配置副本。
未能核实挂载、归属或存在其他容器引用的迁移备份会锁定。Docker 删除操作无法整体撤销，部分失败时刷新并核实剩余资源。
旧镜像仅清理未标记、未被容器引用且不在当前、回滚、待安装和更新候选中的 Reader 镜像。
