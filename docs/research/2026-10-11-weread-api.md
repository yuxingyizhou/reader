# 微信读书书架接入调查

调查日期：2026-10-11。范围：公开页面与第一方文档；没有收集 API Key、Cookie，没有调用个人接口，也没有检验真实账号。

## 结论及证据等级

**已确认**：微信读书已经提供官方个人 API Key 与 Agent Gateway，不必把 Cookie 逆向接口作为书架导入的基础。微信读书官网提供登录后获取 Key 的入口，并列出书架、书籍详情、阅读进度、笔记划线和阅读统计能力。[微信读书官方 Skill 页面](https://weread.qq.com/r/weread-skills)

**已确认**：腾讯组织下的官方仓库明确把 Key 绑定到单个用户身份。**未确认**：该资料没有给出第三方多用户应用注册流程、OAuth 委托授权、商业接入许可或平台级 SLA。因此可以确认“存在官方接口”，不能等同于“任意第三方网站已经获得平台授权”。[官方 README](https://github.com/Tencent/WeChatReading/blob/main/README.md)

## 请求协议

官方网关为 `POST https://i.weread.qq.com/api/agent/gateway`，使用 `Authorization: Bearer <用户的 Key>`，JSON 业务参数和 `api_name`、`skill_version` 平铺同一层。Key 格式为 `wrk-…`，身份由服务端关联，不能用传入其他人的 `vid` 选择账号。实际调用形式例如：

```json
{"api_name":"/shelf/sync","skill_version":"1.0.5"}
```

抓取时 `skills/SKILL.md` 顶部版本为 **1.0.5**，README 仍显示 1.0.4；接入应跟随主 Skill 文件版本。返回 `upgrade_info` 时停止导入并处理版本升级；`errcode` 非零时视为失败。没有发现上述文档包含数值 QPS、日配额或接口价格，不能承诺不限次数或永久免费。[官方接口调用规范](https://github.com/Tencent/WeChatReading/blob/main/skills/SKILL.md)

## 书架字段及完整性

`/shelf/sync` 无请求参数，文档未定义分页游标或 `count` 参数。不能套用笔记接口的分页方式，也不能虚构“每页 100 本”的 upstream 协议。

| 返回字段 | 可用于本项目 |
|---|---|
| `books[].bookId` | 外部来源 ID，去重/再导入识别 |
| `books[].title`, `author`, `cover` | 书名、作者、封面 |
| `books[].category`, `readUpdateTime` | 分类、微信读书最近阅读时间 |
| `books[].finishReading` | 值为 1 时标记读完 |
| `books[].secret` | 私密来源标记；不可导入后自动公开 |
| `readerLink`, `deepLink` | 上游提供的打开阅读/详情链接 |
| `albums[]` | 独立的有声书数组，不是电子书 |
| `mp` | 文章收藏入口，不含具体文章 |
| `archive[]` | 书单名称与 `bookIds` |

官方口径的书架总数包含电子书、有声书和文章收藏入口。首版若只导入 `books[]`，页面必须说“电子书条目”，不能说已完整导入全部微信读书藏书。[官方书架文档](https://github.com/Tencent/WeChatReading/blob/main/skills/shelf.md)

## 想读 / 在读 / 已读状态

`/book/getprogress` 接受 `bookId`，返回 `book.progress`、`book.isStartReading`、`book.finishTime`、`book.recordReadingTime` 和最后更新时间。`progress` 是 **0–100 的整数**，1 是 1%，只有 100 且有完成时间才表示读完；时间值按秒解读。`/book/info` 支持书名、作者、封面、简介、ISBN、出版社等书籍元数据，部分字段可能为空。[官方书籍/进度文档](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md)

**产品映射建议，非上游字段定义**：明确完成映射“已读”；已开始或 1–99% 映射“在读”；无进度证据的未完成条目显示“待确认”，让用户选择“想读/在读”。仅凭 `finishReading != 1` 或 `readUpdateTime` 不足以断言“想读”。官方概况工作流只查最近 **5 本电子书**的进度，以避免大书架逐本调用。首版一次导入书架并确认状态，详情时再按需查进度，符合该节约调用方向。[官方概况工作流](https://github.com/Tencent/WeChatReading/blob/main/skills/profile.md)

## 笔记与阅读时间的边界

官方提供笔记本概览 `/user/notebooks`，它用 `lastSort` 游标分页；个人划线 `/book/bookmarklist` 与想法 `/review/list/mine` 是另行获取的内容。书签数量不等于可导出的书签正文。首版无需取这些私人内容，更不应把它们自动变成本站公开阅读总结。[官方笔记文档](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md)

阅读统计支持固定自然周/月/年/总计，时长单位为秒，不是每次本站阅读会话。**产品决策建议**：不把外部累计时长加入本站“5 小时琥珀”计时；这样不会把同一次阅读重复计数，也不会伪造本站的结束记录。[官方统计文档](https://github.com/Tencent/WeChatReading/blob/main/skills/readdata.md)

## 内部接口、第三方实现与可用性

Obsidian 插件源码仍包含 Cookie、浏览器 Header、会话刷新和 `weread.qq.com/api/user/notebook` 等调用。这仅证明第三方客户端使用过网页会话接口，不是腾讯为多用户网站提供的官方 OAuth API。无需采用这条路线。[第三方插件第一方源码](https://github.com/zhaohongxuan/obsidian-weread-plugin/blob/main/src/api.ts)

官方仓库有用户提交的 API Key “用户不存在”问题和书架写操作请求；这些是**用户报告**，不是官方确认的普遍故障或权限规则。没有本人 Key 的真实验证，就只能把账号可用性留作上线时的用户测试。当前公开文档列出的书架能力为读取，不能声称本站的删除/状态修改会同步回微信读书。[用户 Key 报告](https://github.com/Tencent/WeChatReading/issues/12)、[书架写操作请求](https://github.com/Tencent/WeChatReading/issues/5)

微信读书通用协议存在第三方接入与数据使用条款；该通用协议并未在本次阅读中提供针对“多用户 Cloudflare 网关”的独立许可说明。这里只记录文档边界，不作合同适用性结论。[官网链接的服务协议](https://weread.qq.com/web/copyright)

## 首版可持续导入方案

以下为实现建议，非官方功能承诺：

1. 保留手工添加、CSV/JSON 文件批量导入，即使外部 Key 失效也能管理个人书架。
2. 微信读书导入由已登录用户主动发起；用户在官网自行取得个人 Key，在一次性输入框填写，不在聊天中发送凭证。
3. Cloudflare 服务端只转发固定 `/shelf/sync` 和必要的按需只读查询，检查本站身份；Key 仅用于当前请求，禁止持久化、日志、URL 参数和共享缓存，响应使用 `no-store`。
4. 提供导入预览、选择条目、重复项提示与状态确认；只保存当前用户选择的书籍元数据/阅读状态，不导入私人笔记，不更改本站阅读记录、计时或琥珀。
5. 外部 API 出错时显示可重试或文件导入；无 Key 的开发/CI 只用文档样例模拟，不宣传“真实账号接入已验证”。

**仍需确认**：官方对第三方多用户 Web App 的明确使用条件、费用/频率/权限范围、Key 撤销/过期规则、真实账号响应与大书架返回边界、封面外链的长期可用性。没有找到公开说明不代表没有限制，后续不能把这些缺失项写成已确认特性。
