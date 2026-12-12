# Reader 服务器版 · 隔离演练

基线为 cloudflare-rebuild 的 0c5be8f。这里只验证首轮样本，禁止接正式域名或真实库。前端直接使用项目的 out 静态导出。Node 复用现有路由、Better Auth、阅读协调器和房间权限检查。仅放行样本所需的 API 和 RPC。无真实邮件、飞书和定时任务。

## 三处数据清单

| 存储 | 内容 | 对账与处置 |
|---|---|---|
| D1 reader-rebuild | [74 张表和 21 个触发器](inventory.md)，包括用户、凭证、书目、书架、阅读账本、书签笔记、RSS、公开快照、专栏、任务和审计 | 以原主键导入，逐表核行数、关联、唯一键、空值及时间。用户密码哈希原样保留，认证日期转 UTC DATETIME(3)，业务时间保留毫秒。旧会话不导入，要求重新登录。 |
| R2 reader-epub-library | reader_uploads.object_key 对应 epub/，book_covers.object_key 对应 covers/ | 本地 /data 以对象键的 SHA-256 命名，DB 保留键。内容另算 SHA-256 并比对字节数。仅经鉴权 API 读取。全量需双向核对清单，单列 pending、uploading、缺件、孤儿和两张 cleanup 表，不在演练中清理。 |
| AuthRuntime / auth-v1 | auth_rate 限流计数 | 可重建。本机以进程内临时计数运行，重启会清空。 |
| ReadingCoordinator / reading-v1 | WebSocket、串行队列和在途请求 | 连接重建，账本、租约、幂等回执和权限以 D1 为准。停写时先排空任务。仅单 Node 实例，未验证多人共读。 |
| ReadingCoordinator / rss-feed:规范化 URL | rss_archive_feed、rss_archive_articles，以及旧 KV rss-feed:metadata 和 rss-feed:items:N | 可能是历史文章唯一副本。每源保留 sequence、article_id、URL、published_at、summary_json、body_json、refresh_due 和旧分块。日期未知和正文为空都必须保留。 |
| OpenList | 专栏 PDF 和 MP3 | 不搬原件。迁移连接、章节、媒体映射和进度，核验授权与 Range。 |

### RSS 完整性阻断条件

library_content_items 中的订阅、library_rss_article_state 中的文章状态及快照、library_rss_archives 中保留的收藏，不能证明覆盖全部历史。清缓存仅置 refresh_due。按 rss.ts 的 feedUrl 保留查询串并去掉 fragment，按源去重，不能按用户重复搬。已退订、改过地址的对象可能无法从当前 D1 反查。

rss-export.mjs 只读遍历单个冻结对象，保留原始 JSON，并对旧分块缺失报错。不要用会删除旧 KV 的 migrate() 做探查。SQL 与 KV 并存时分别封存，不静默合并。此工具未接入线上 Worker。正式迁移前须核对命名空间对象清单与已知源的差集，逐源核行数、游标、正文哈希和收藏引用。孤立对象、无元数据的旧分块、未能读取的对象须人工处置，任一未解决都不切换。

### 密钥和范围

OpenList、飞书等密文依赖旧 AUTH_SECRET。真实迁移时须在隔离密钥环境验证解密并重封装，同时核查 JEV_CREDENTIAL_KEY、MUSIC_CREDENTIAL_KEY 等。禁止将正式密钥写入样本或仓库。

001.sql 是 MySQL 独立建表脚本。inventory.mjs 比较列名、表及外键数量。索引列长度、排序规则、SQLite CHECK、触发器和全部查询语义仍需逐项验证。DB 适配只覆盖本轮路径，版本守卫在事务中加锁。不要直接开放其余写接口。样本导入仅接受指定表、一份 EPUB 与一张合成封面，逐行比较，冲突即回滚数据库。磁盘文件不在 MySQL 事务内，失败时可能留下未引用文件。重试先验哈希。

## 本机复现

在仓库根目录使用 Node 24、Docker Compose 和 Edge。先安装根项目锁定依赖并按项目说明构建 out。以下命令只在开发机运行。已有 .env 或 sample/test.json 时跳过对应的生成命令。生成器拒绝覆盖旧文件。不要把样本或 .env 发给他人。

~~~powershell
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
~~~

在 PowerShell 7 使用 UTF-8。打开 http://localhost:17840/bookshelf/ 。仅 Web 映射到回环地址。测试登录用下面命令在本机查看，第一位有书，第二位用于隔离检查。

~~~powershell
(Get-Content -Raw selfhost/sample/test.json | ConvertFrom-Json).logins | Select-Object email,password
~~~

恢复演练用 node selfhost/restore-lab.mjs。只适用于小型合成样本。暂停本机演练站写入，内存中保存 SQL 和 tar，在随机新项目恢复，核对六表计数、原密码、文件哈希、书签笔记和阅读位置，Edge 打开正文后切回原样本站。保留隔离卷。仅在未修改原始样本进度时运行。停止本地站用 docker compose -f selfhost/compose.yaml stop。

## 上线前仍需完成

- 全库对账、真实 R2 分页清单、DO 导出覆盖证明。生产库保持唯一写入方。
- 补齐 RSS、简报的任务锁、重试与发送去重，验证账本跨日、多人共读、安卓和专栏。测试副本关闭外发。
- 在目标 2 核 2 GB Ubuntu 上拉取预构建镜像，限制测试域访问。负载重叠运行至少 24 小时，核验 OOM、异常重启、重复通知和整机重启。短时容器内存快照不能作为容量结论。
- 先演练停写、最终全量导入和回滚。增量必须覆盖新增、修改和删除。正式写入前可切回旧入口，写入后先冻结并保全新库和文件，验证回补后才回切。保留旧站和备份。
