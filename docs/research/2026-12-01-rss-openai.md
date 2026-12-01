# RSS 订阅：OpenAI 默认测试源

核验日期：2026-12-01。范围为官方公开来源和本地只读抓取；未创建生产订阅、未调用付费 API，也未发布测试 Worker。

## 1. 官方 feed 的实际响应

默认地址为 [OpenAI News RSS](https://openai.com/news/rss.xml)。本机真实 Chrome 和 Node 原生 `fetch` 均实际返回 HTTP 200，而不是通过第三方 RSS 镜像取得。

| 项目 | 实测值 |
|---|---|
| 最终地址 | `https://openai.com/news/rss.xml` |
| Content-Type | `text/xml; charset=utf-8` |
| 解压后的 UTF-8 字节数 | 871,932 |
| 根格式 | RSS 2.0，含 dc/content/atom 命名空间声明 |
| channel.title | OpenAI News |
| channel.description | The OpenAI blog |
| channel.link | `https://openai.com/news` |
| item 数量 | 1,433 |
| 首条字段 | title、description、link、guid、category、pubDate |
| content:encoded 数量 | 0 |
| Cache-Control | `public, max-age=0` |
| ETag / Last-Modified | 本次响应没有提供 |

本次首条标题为 “Netomi unlocks the agentic web for the enterprise”。`description` 是摘要；当前 feed 不提供完整正文。应显示摘要与原文链接，不能把摘要标为全文。

原始公开 XML 留存于忽略目录 `artifacts/rss-research/openai-response.txt`，不包含账号凭据。浏览器响应存在源站防护 Cookie；其具体值不作为业务数据保存。浏览工具打开同一地址提示不支持 `text/xml`，属于工具内容类型限制，不代表官方 feed 不可用。

**可达性边界：**以上 200 来自本机浏览器及本机 Node；没有验证 Cloudflare Worker 出口。不能据此承诺云端永不返回 403、429 或超时，也不应绕过上游防护。上线后要从真实 Worker 发起一次受限抓取验证。

## 2. 解析与展示

[RSS 2.0 官方规范](https://www.rssboard.org/rss-specification)规定 XML 根下的 channel 以及条目字段；item 可以只有 title 或 description，guid 不必是可访问 URL，日期使用 RFC 822 类格式。建议以 guid 优先、文章链接次之建立稳定条目标识；无链接时不生成虚假“原文”链接。支持 CDATA 和 XML 转义，禁用 DTD、外部实体和网络解析，拒绝格式错误。

[Atom RFC 4287](https://www.rfc-editor.org/rfc/rfc4287)使用 Atom 命名空间，条目是 entry，身份是 id，日期为 updated/published；链接从 `link` 的 href 取得，优先 rel=alternate 的网页地址。title/summary 的 type 可能为 text、html 或 xhtml，不能统一当可信 HTML 注入页面。首版只输出纯文本标题、日期、摘要和经检查的 HTTP(S) 原文链接。

为避免默认源已有 1,433 条历史条目造成首屏过载，首版最多显示 50 条。需要限制响应字节、字段长度与条目数，不能因 Content-Length 缺失就无限读取。只截取原始字节前 N 位容易截断 XML/CDATA；应使用有界解析或流式识别完整元素。

本机用已安装的 `@xmldom/xmldom` 全量构造该 XML 的 DOM，单次耗时约 58.5 ms。此数是本机墙钟时间，**不能当作 Cloudflare CPU 计费结果**，但说明不能仅以“最终展示 50 条”推断实际解析代价低。

## 3. Cloudflare 免费方案与缓存

[Cloudflare Worker 限额](https://developers.cloudflare.com/workers/platform/limits/)当前普通免费 HTTP 请求 CPU 为 10 ms；等待网络不计 CPU，解析则消耗 CPU。按需拉取技术上可行，但需要用真实部署验证完整 feed 解析预算，或把有界解析放到已有 Durable Object。首版不需要 Cron、付费 OpenAI API、邮箱服务或新增 R2 桶。

[Cache API 文档](https://developers.cloudflare.com/workers/runtime-apis/cache/)说明缓存只在当前数据中心生效，并非全球同步持久库；源响应带 Set-Cookie 时不能直接缓存。应新建只含公开 feed DTO 的 Response，不转发上游 Cookie、账号会话或私有头。若选择 10 分钟 TTL，应在界面提供缓存时间，明确手动刷新可能仍读到未过期缓存；这是一项产品缓存策略，不是上游 max-age=0 的原样透传。

当前 OpenAI 响应没有提供校验器，首版不能假设使用 ETag 就会得到 304。以后上游提供 ETag/Last-Modified 时，再根据 [HTTP Semantics RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-conditional-requests)发送条件请求；收到 304 必须保留旧内容，不能用空响应覆盖已缓存文章。

## 4. 适合现有代码的首版边界

- 复用现有 newsletter 收藏保存每用户 feed URL、名称和 following/paused 状态；保留旧手工条目，不自动删除或公开。
- 增加认证后的按需读取 endpoint；首次添加预览有效 feed 后再保存，空列表提供“使用 OpenAI RSS”默认测试入口，避免替每个用户自动建订阅。
- 只读 feed 文章列表和摘要；暂停时停止主动请求，取消订阅删除本人的来源条目。没有新 D1 文章表时，不宣称支持跨设备已读、永久文章历史或离线全文。
- URL 抓取只接受公开 HTTPS，禁止凭据 URL、内网/本机地址及非预期端口；重定向逐跳重新校验，不能让 fetch 自动跟随到未检查目标。只发送固定 Accept/User-Agent 等头，绝不透传用户 Cookie、Authorization 或所有传入请求头。
- 对 403/429/超时/非 feed XML/超大响应提供明确可重试错误，保存已有订阅与缓存，禁止把失败响应解析成空成功列表。

上线验收：OpenAI 默认源真实抓取；重复刷新不重复建订阅；暂停不抓取；取消仅影响本人；普通文章管理仍可用；坏 XML、超大体积、非法 URL 和跨账户访问都被拒绝。Cloudflare 出口成功与免费 CPU 额度需要单独实测，本研究尚未完成这两项。
