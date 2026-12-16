# Reader 自托管实例发现与 Android 客户端接入

## 交付范围

目标是让同一份 APK 连接不同用户自行部署的 Reader。首次启动先填写服务器地址，识别实例后再登录。当前只交付 Node 服务端和对接协议。安卓端待实现的部分见下文。Cloudflare 旧版不提供此协议。

## 部署

在服务器的 `selfhost/.env` 中选择下面一组配置。每套部署只接受一个规范访问地址。保留原有数据库密码和 AUTH_SECRET。新库在非默认地址初始化时需要配置独立的随机 `ADMIN_BOOTSTRAP_SECRET`，由站长先在网页完成初始化。不要把这个密钥填进客户端。

### 局域网 IPv4

```dotenv
APP_ORIGIN=http://192.168.1.20:17840
READER_WEB_BIND=192.168.1.20
READER_WEB_PORT=17840
```

替换为服务器实际网卡地址。仅在可信网络使用，防火墙只允许需要访问的网段。支持 10/8、172.16/12 和 192.168/16。手机上的 localhost 指手机自身。

### 公网 HTTPS 域名（推荐）

```dotenv
APP_ORIGIN=https://reader.example.com
READER_WEB_BIND=127.0.0.1
READER_WEB_PORT=17840
```

由同机反向代理终止 TLS，转发至 127.0.0.1:17840。保留原始 Host（含非标准端口）、Origin、WebSocket 升级头和 Range。证书须对访问域名有效。标准端口省略，不能带子路径、末尾斜杠、用户名、查询串或片段。

### 公网数字 IPv4 和 HTTP 端口（需显式开启）

**明文 HTTP 暴露密码、会话和阅读内容，还可能被篡改。** 优先使用 HTTPS 或 VPN。以下 IP 为文档占位符，必须换成真实公网单播 IPv4。默认拒绝公网 HTTP，开启后仍拒绝 HTTP 域名。

```dotenv
APP_ORIGIN=http://<公网IPv4>:17840
READER_WEB_BIND=0.0.0.0
READER_WEB_PORT=17840
READER_ALLOW_PUBLIC_HTTP=1
```

0.0.0.0 会监听所有 IPv4 网卡，可改为指定网卡。只开放必要的 Web 端口，限制来源。存在 NAT 时 APP_ORIGIN 以手机实际访问的外部地址和端口为准。关闭公网 HTTP 时将开关改为 0 并改用 HTTPS 地址。

部署包含新接口的镜像后执行 `docker compose -f selfhost/compose.yaml up -d --wait`。默认只绑定 127.0.0.1:17840。手机浏览器访问服务根地址后的 `/api/instance` 即可检查连通性。只填写 Reader 地址，不能填写 OpenList 或音乐 API 地址。

## 接口契约 v1

`GET /api/instance` 不带账号、Cookie 或令牌。正常返回 HTTP 200 和禁止缓存的 JSON。示例：

```json
{
  "product": "reader",
  "apiVersion": 1,
  "instanceId": "42be709f-a9fb-4c9a-a99f-9df39f2e9d71",
  "origin": "http://192.168.1.20:17840",
  "transport": "lan-http",
  "warning": "CLEARTEXT_HTTP",
  "auth": "email-password-cookie",
  "setupRequired": false,
  "registrationEnabled": false
}
```

- `instanceId` 是 MySQL 表 `server_instance` 中的随机 UUID。重启和更新镜像不会改变它。空库重新初始化会生成新值，整库还原则会沿用原值。它只用于区分实例，不证明服务器身份。
- `transport` 为 https、lan-http、public-http 或仅本机开发的 loopback。客户端自行校验协议，不依赖服务端提示判断明文风险。
- 421 表示请求 Host 与配置不符，检查地址和反代。405 表示方法不支持。503 表示服务未就绪。404、HTML、重定向和不兼容版本均不可继续提交凭证。
- `setupRequired` 为真时提示管理员先初始化。仅在 `registrationEnabled` 为真时显示自行注册入口。注册使用 `POST /api/auth/register`，JSON 包含 email、password，成功后再登录。

## Android 待实现任务

1. 首次启动显示空白服务器地址框。允许完整 HTTPS 域名和带端口的 HTTP 数字 IPv4。裸域名默认 HTTPS，裸 IP 加端口先让用户确认协议。禁止自动降级、跳过证书校验、跨源重定向和 URL 内嵌凭证。HTTP 要在输入密码前明确提示风险并取得确认。
2. 使用无 Cookie 的客户端探测实例。校验 product、apiVersion、auth 和规范化后的 origin。响应不能指示客户端把密码转发到另一个地址。失败保留输入，提供测试连接和重试。
3. 将 ReaderApi.kt 固定 ORIGIN、Cookie 读写、附件 URL 校验、SeriesPlayback.kt 媒体请求统一改用当前实例。写请求发送 `Origin: <规范地址>`。登录用 `POST /api/auth/sign-in/email`，JSON 包含 email 和 password。按响应保存 HttpOnly 会话 Cookie，用 `GET /api/session` 确认 user.id。退出用 `POST /api/auth/sign-out`。沿用现有书库、专栏、RSS 和进度接口。
4. 现有 APK 禁用明文并要求 Secure Cookie，需要客户端适配。HTTPS 继续强制 Secure。仅在明确确认的 HTTP 数字 IP 上允许该源的非 Secure、HttpOnly 会话。Cookie、媒体、下载和后台同步必须严格匹配协议、主机、端口。禁止将明文许可扩展到任意第三方请求。
5. 每次只激活一台服务器。新地址验证成功且确认切换后，停止旧播放，取消旧请求和同步，尝试旧站退出，离线时也清除旧登录态。以 origin、instanceId、user.id 联合隔离数据库、离线 EPUB、笔记、进度、待同步任务和缓存。保留原站离线数据，切回仍需重新登录。相同地址换实例时重新验证，禁止将旧队列写入新库。

## 验收

服务端运行 `node --test selfhost/instance.test.mjs`。按 README 构建本地镜像后执行 `node selfhost/instance-check.mjs`，需本机 17849 端口空闲。测试使用单独 Compose 项目和临时数据卷，仅连接回环地址，模拟三种入口的 Host 和 Origin，核对初始化、登录、Cookie 属性、退出、实例 ID 稳定性和错误来源拒绝。测试完成后清理临时项目。

客户端联调另需真机测试同一 Wi-Fi、真实公网 HTTPS 证书、公网 HTTP 风险确认、A/B 两站同邮箱切换、断网重试、同地址重装、文件下载和专栏拖播。服务端模拟验证不覆盖这些场景。

## Android 0.8 本机来源进度

登录用户可选用 `POST /api/local/progress`。沿用本站 Cookie 和 Origin 校验。请求体上限 32 KiB，包括上次成功写入本机的 cursor（初始 0）与至多 64 条 updates。每项提供 key、rev（初始 0）、value。key 是 pdf、audio 或 rss 与 32 位小写十六进制摘要，以冒号连接。摘要取 UTF-8 文本 SHA-256 的前 16 字节。媒体按规范 WebDAV 文件 URL 计算。文章用订阅地址摘要、冒号、文章标识摘要拼接后再计算摘要。文章标识优先用 GUID 或 Atom ID，然后回退到链接、标题。

媒体 value 包含 position、complete，可选 pageOffset（0 至 1）。订阅 value 只包含 read、starred。接口不接收原文、网络地址和网盘密码。MySQL 自动建表 device_progress，按用户隔离。服务端返回 results、changes、cursor、more，单次下发最多 128 项。写入时 rev 不匹配会返回 accepted=false 和最新值，客户端先保留本机修改，用户选择后再提交或采用云端。应用 changes 和 results 时只接受更高版本。同步完成后才推进游标。

此接口仅供本机来源客户端使用。现有网页的目录、归档和进度仍使用原业务表，二者没有自动映射。测试可用 selfhost/instance-check.mjs，包含未登录拒绝、版本冲突与非法字段检查。

## Android 0.9 自托管同步

部署新版本时同时更新静态 Web 与 Node 服务，启动会创建 device_documents。旧版 local/progress 接口继续兼容旧客户端。0.9 使用新的同步记录，初次连接从本机已有数据和 Web 业务表建立映射，不会导入仅存于旧版 device_progress 的其他设备数据。

- POST /api/local/library 沿用会话和 Origin 校验。请求带 cursor、archive、subscriptions、initial 和 updates。初始两个游标为 0，后续原样带回响应里的游标和订阅集合摘要。单批最多 64 条，正文不超过 2,000,000 字节。more 为真时继续拉取。
- 每条写入包含 key、上次收到的 rev 和 value。按账户串行对账。results 的 accepted 为假时保留本机修改并与云端版本比较。changes 只接收版本较新的条目。blocked 代表本批未接收的键。删除标记优先，客户端不提交删除指令。
- 专栏按 WebDAV 目录和资源路径映射。PDF 页内偏移由设备端保存，Web 原有表保存页码。安卓直连 RSS 与 OpenList。同步接口不会向设备返回网页保存的网盘密码，也不会覆盖已有凭据。Web 读取文件仍使用自己的连接配置。
- 服务端继续抓取 RSS。手机补回的文章按账户隔离，不写共享归档。Web 首批列表合并最近 50 条设备记录，单篇详情遵循 Web 正文长度限制。图片不进入同步包。
- POST /api/local/epub 接收 EPUB 原始字节。X-Reader-Book 为 UTF-8 JSON 的 Base64，含 title、author、filename 和 hash。单文件上限 30 MiB。上传到私有文件目录并校验后，再用 MySQL 事务写入书架和版本。同账号现有可见书籍中的相同 SHA-256 复用已有版本。未成功提交时可能留下不可访问的孤立文件，备份时应对账。
- 书签和批注按书籍、文件哈希和 UUID 区分。Android 记录章节内比例，Web 使用 EPUB CFI，跨引擎定位会有误差。同步记录不包含共读计时账本。

在隔离测试机运行 selfhost/instance-check.mjs 可验证维护的三种入口配置、会话校验、专栏重放与删除。该脚本仅操作随机命名的测试项目。

### Android 0.9.2 目录与离线重连

1. 登录后以同源 Cookie 和 Origin 调用 POST `/api/local/library`。首次请求使用 `{"directory":{},"cursor":0,"updates":[]}`。已有本地记录时，directory 为 source 或 catalog 键到 rev 的映射，待提交的本地修改传 -1。响应 members 在版本不变时省略 value。
2. 再发送 `{"accountFirst":true,"updates":[],"cursor":0,"archive":0}`，之后持久化并带回 cursor、archive 和 subscriptions。收到 more 时继续请求。已删除的记录通过更高 rev 的 `{"deleted":true}` 传递，过期写入不能覆盖删除标记。不要把目录临时缺项当作用户删除请求。
3. 客户端主动删除须对 source 或 catalog 使用已有正版本号，将 value 设为仅包含 deleted 的对象。book 使用同一协议从书架隐藏，保留原文件。0.9.2 的同步器能上传 dirty 记录，但应用界面必须实际保存删除标记，直接删除 SQLite 行无法通知服务器。目录删除不会调用网盘删除接口。
4. RSS 与 OpenList 由手机直接读取。同步仅对账本账号私有记录和已有归档，不提供任意网址代理。HTTP 仅适合可信测试网络。正式站应使用 HTTPS。

### 从旧版服务器升级

本次新增 device_documents 和 device_progress 两张表。旧版更新器会拒绝跨数据库指纹的自动安装。通过一键脚本安装的站点，先在后台检查 Main 渠道版本，再由服务器管理员在 /opt/reader 运行以下一次性升级。将 REV 替换成目标完整提交号。脚本核对 Main 镜像、旧版和目标数据库指纹，停机备份并验证恢复服务。若目标已变化或数据库版本不匹配，将停止升级。不要手改 updates.json。

```bash
set -e
cd /opt/reader
REV=替换为完整提交号
curl -fsSL "https://raw.githubusercontent.com/yuxingyizhou/reader/$REV/selfhost/updater.py" -o migrate-library.py
systemctl stop reader-updater.service
trap 'systemctl start reader-updater.service' EXIT
python3 migrate-library.py migrate-library "$REV"
systemctl start reader-updater.service
trap - EXIT
```

完成后仍由原有更新器处理数据库版本相同的更新。
