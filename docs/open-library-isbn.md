# ISBN 查询书籍资料

书架的「添加 / 导入书籍 → 手动添加」及书籍详情的「编辑资料」支持输入 ISBN，优先通过 Open Library 查询书名、作者及该版本的封面。配置后可使用极速数据补充缺失资料。

1. 输入 10 位或 13 位 ISBN，可以包含空格或连接号。
2. 点击「通过 ISBN 查询资料」，核对查询结果及封面。
3. 点击「应用查询资料」，结果才会进入当前表单。
4. 手动补充缺失的作者、修正资料，再预览导入或保存。

查不到、查询失败或关闭弹窗都不会自动保存书籍。切换 ISBN 会取消当前查询并清除旧预览，避免将其他版本的资料应用到当前表单。已经关联本站阅读记录的书籍保留原书名和作者，仅允许更新 ISBN、封面及版本标识。现有微信读书来源地址和私人简介保留；新的有效封面在用户应用后替换旧封面。

## 存储与封面

私人书架的 JSON metadata 新增可选字段，不改动原阅读记录及书籍关联：

```json
{
  "isbn": "9780140328721",
  "title": "Fantastic Mr. Fox",
  "author": "Roald Dahl",
  "openLibraryCoverId": 15152634,
  "openLibraryEditionId": "OL7353617M",
  "openLibraryWorkId": "OL45804W",
  "coverUrl": null
}
```

存在 Cover ID 时统一生成 `https://covers.openlibrary.org/b/id/{id}-M.jpg?default=false`，详情使用 `-L.jpg`。无需定期查询新 URL，也不下载或镜像图片。CSV/JSON 导入导出保留以上三个 Open Library 标识。既有 `coverUrl` 仍兼容；编辑封面链接会清除 Cover ID，使用手动指定的封面。

没有新封面时保留旧封面；新书没有封面或图片加载失败时显示书名、作者组成的文字封面。第三方图片的可用性并非永久保证。Open Library 的中文书目和不同版本覆盖不完整，查到资料仍需用户确认。

## 服务端与额度

- 新接口为 `POST /api/bookshelf/isbn`，只接受 ISBN；要求本站 Origin 和有效登录或访客会话。
- 无需 Open Library API Key，不向上游发送本站 Cookie、账号资料或 Authorization。
- 使用固定 Open Library 主机及校验后的版本、作者路径，拒绝外部跳转；单份 JSON 最多 256 KiB。
- 全站所有书目上游请求通过认证 Durable Object 协调，最多每秒一次；每个用户最多每分钟 20 次查询。作者最多解析四位，查询总预算 20 秒；拥塞时返回可重试提示。
- D1 缓存成功的完整书目及作者资料 28 天，缺失书目或不完整结果 1 小时，不缓存网络失败。只有用户点击查询才访问书目接口，保存和展示书架不会定期刷新元数据。
- 缓存仅含公开书目及过期时间，不包含查询用户、凭证或其他私人资料。封面图片由浏览器直接读取 Covers API，使用懒加载。

部署新增 `cloudflare/migrations/0009_open_library.sql`，建立 `open_library_cache`。仅 Open Library 不需新增 Secret；启用极速数据兜底需按下文设置 Secret。已有项目使用正常部署脚本即可先应用迁移：

```sh
npm run build:cloudflare
npm run deploy:cloudflare
```

本地开发先执行 `npx wrangler d1 migrations apply DB --local`。

## 验证

```sh
npm test -- tests/open-library-metadata.test.ts tests/cloudflare/open-library.test.ts tests/cloudflare/shelf.test.ts tests/bookshelf-import.test.ts --pool=forks
node tests/open-library-browser.mjs
npm run typecheck
npm run build:cloudflare
```

接口测试使用固定上游 fixture 验证认证、Origin、ISBN 校验、缓存、拒绝外部跳转及不返回私人上游字段。浏览器回归使用隔离的本地 Worker/D1 和模拟书目，验证明确应用、Cover ID 保存、已关联身份保留以及无效、缺失和过时结果。2026-10-12 另以真实 Chromium 核验公开 ISBN `9780140328721` 和作者接口，均返回 HTTP 200：书名 Fantastic Mr. Fox、作者 Roald Dahl、Cover ID 15152634。此公开接口核验不等同于正式网站部署验收。

独立只读审查发现修改 ISBN 会提前清除已有 Cover ID。浏览器回归先复现保存后 ID 变为 null，再修复为保留旧封面，校验仅调整连接号以及应用无封面结果后保存都保留原 Cover ID。改变 ISBN 版本会清除旧 Edition/Work 标识，直到应用新查询；仅格式变化保留标识。修复后浏览器回归、19 项相关测试及静态构建通过；完整实现修复前的全套回归为 38 文件、226 项测试通过。

官方依据：[ISBN / Edition API](https://openlibrary.org/dev/docs/api/books)、[Covers API](https://openlibrary.org/dev/docs/api/covers)、[API 使用与限流要求](https://openlibrary.org/developers/api)。

## 极速数据兜底（可选）

在 Cloudflare 的 `reader-rebuild-preview` → Settings → Variables and Secrets 新增 **Secret `ISBN_JISU_APPCODE`**，值只填写阿里云 API 市场提供的 AppCode。不要包含 `APPCODE` 前缀，不使用 AppKey 或 AppSecret；密钥不进入浏览器、日志或源码。保存后部署新版本。未配置时只使用原 Open Library 流程。

固定 HTTPS 接口 `https://jisuisbn.market.alicloudapi.com/isbn/query` 只由 Worker 调用，授权使用 `Authorization: APPCODE …`，不跟随重定向。返回的 ISBN/ISBN10 必须与请求的版本匹配，公开响应仅含书目字段，不转发上游错误原文或凭证。

Open Library 已提供书名、作者及 Cover ID 时不调用付费兜底。未收录、暂时不可用、缺作者或封面时才查询极速数据；部分资料保留 Open Library 原字段，仅补充缺失项。兜底失败时仍可应用已有主源资料。完整合并结果缓存 28 天，缺失或不完整结果 1 小时，不缓存网络错误。同 ISBN 的兜底请求间隔至少 20 秒，全站上限 100 次/24 小时；上限只是防止误耗，不代表供应商赠送额度，也不会自动购买。

极速数据封面使用允许的供应商图片 URL，不伪造 Open Library Cover ID。官方说明 `pic` 链接可能过期；当前不下载或镜像，失效则显示文字封面。用户再次查询或手动替换封面时才更新书架资料。

验证增加 `tests/cloudflare/isbn-fallback.test.ts` 和浏览器预览、应用及封面 URL 持久化场景，所有供应商调用采用 fixture，不消耗真实 AppCode 次数。官方依据：[极速数据 ISBN 文档](https://m.jisuapi.com/api/isbn/)、[阿里云 AppCode 认证](https://help.aliyun.com/zh/api-gateway/traditional-api-gateway/user-guide/call-an-api-operation-by-using-an-appcode)。

本次兜底与音乐共同发布前的完整回归：39 文件、239 项测试通过；ISBN 浏览器回归包含极速数据结果预览、明确应用与封面 URL 保存。独立审查提出的部分作者提示被清除问题已用失败回归复现并修复，保留提示及一小时缓存。生产构建与 Worker dry-run 通过；尚需实际 Worker 配置 AppCode 后验收供应商查询。
