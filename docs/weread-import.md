# 历史：Supabase 版私人书架与微信读书导入

重建分支的新部署与配置请看 [Cloudflare 重建部署](cloudflare-rebuild.md)。下文旧 Supabase 迁移不应用到 D1。

入口：部署网站的 `/bookshelf`（主页“我的书架”）。个人资料继续保留用户名、阅读时间、私人一句话和琥珀。

书架支持封面、想读 / 在读 / 已读、书名与作者筛选、四种排序和每页 24 本。点击书查看详情、修改资料与状态、从书架移除或进入阅读和讨论；移除不删除账本、笔记或琥珀，页面提供撤销，刷新之后也可从“已移除的书”打开详情，显式恢复。读书记录仍每页五条，结束笔记可留空，私人一句话最多 50 字、可删除。琥珀只使用本站确认的累计五小时，和手工“已读”状态分开。

## 先更新 Supabase

打开 [现有项目 SQL Editor](https://supabase.com/dashboard/project/jciumvnpumifyxqqyddg/sql/new)。保留已安装的 001–007，按顺序执行以下三份完整 SQL；新项目从 001 开始依次执行。

1. [008：私人书架](../supabase/migrations/202610110008_personal_bookshelf.sql)
2. [009：导入事务与重试收据](../supabase/migrations/202610110009_bookshelf_import.sql)
3. [010：微信预览限流与完整就绪探测](../supabase/migrations/202610110010_weread_preview_guard.sql)

```sql
select public.service_ready(), public.books_service_ready(), public.bookshelf_service_ready();
```

三个值均应为 true。`bookshelf_service_ready()` 是只读检查，不会占用微信预览额度。迁移保留原书目 ID、阅读记录、笔记、琥珀和匿名身份；旧阅读条目自动进入自己的书架，不改变用户已经选择的状态或移除状态。管理员需要执行迁移，浏览器 publishable key 没有迁移权限。

## Cloudflare 部署

在 [Cloudflare 控制台](https://dash.cloudflare.com/) 打开已连接 [reader 仓库](https://github.com/yuxingyizhou/reader) 的 Worker（不是静态 Pages）。分支 `main`，根目录 `./`：

| 设置 | 值 |
| --- | --- |
| 构建命令 | `npm run build:cloudflare` |
| 部署命令 | `npm run deploy:cloudflare` |
| 构建变量 `NODE_VERSION` | `24` |
| 构建变量 `NEXT_PUBLIC_SUPABASE_URL` | 已有项目 URL |
| 构建变量 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 已有 publishable key |
| 构建变量 `NEXT_PUBLIC_EMAIL_AUTH_ENABLED` | 当前邮件未配置时 `false` |

普通 `npm run build` 不生成 OpenNext Worker，不应作为这里的构建命令。升级源码后重新构建；在 Worker **Settings → Variables and Secrets** 添加文本运行时变量 `WEREAD_IMPORT_ENABLED=true`，保存并部署变量变更。默认关闭微信导入，手工 / 文件仍可用。不要把个人微信 Key 配成环境变量，更不要加 `NEXT_PUBLIC_`。

访问 `/api/bookshelf/config` 应返回 `{"wereadImportEnabled":true}`（且 no-store），`/api/readyz` 应返回 `{"status":"ready","version":3}`。Worker 与 Next 开发模式的开关均由服务端读取，前端只查询公开布尔开关。Workers 的默认域名在部署成功页面或 Domains & Routes 查看，不能由项目名推测账户后缀。

## 使用文件导入

“添加 / 导入书籍 → 文件导入”，下载 CSV 模板，填写 UTF-8 文件；也支持 JSON 数组或 `{"items":[...]}`。

```json
[{"title":"活着","author":"余华","status":"want","isbn":null}]
```

支持 `title, author, isbn, status, coverUrl, intro, sourceUrl, externalId, externalReadAt`，可选字段可留空。Goodreads 的 Title / Author / ISBN13 / Exclusive Shelf / Book Id 等导出列也能读取。文件最多 2,000,000 bytes、500 本，超过明确拒绝；未识别状态需在预览中确认。ISBN 校验码不正确或作者缺失的行无法提交。JSON 未支持的字段明确拒绝；Goodreads 私人评论 / 笔记列不会导入。

封面允许 Open Library 封面和可信 qpic.cn 图片主机；来源链接允许微信读书、Goodreads 和 Open Library 的 HTTPS 地址。缺失、失败或不支持的封面显示文字封面。CSV 导出只有本人可见书目元数据，公式字符转义，不包含阅读记录、私人笔记或 Key。

## 使用微信读书

1. 登录本站正式账户。访客仍可用手工 / 文件，微信在线预览需正式账户。
2. 自行在 [微信读书官方页面](https://weread.qq.com/r/weread-skills) 登录并获取个人 `wrk-…` Key。
3. 在网站“微信读书”密码框填写 Key，点击“预览微信电子书”；不要在聊天或截图中发送 Key。
4. Key 在本次请求结束后清空。预览不会写书架；确认状态与匹配操作，再点击“确认并导入”。关闭窗口、切账号或离开页面会清空临时输入与书单，并停止后续批次。
5. 最多选 500 本，每批最多 50 条；大微信书架完整预览（安全上限 10,000 本 / 8 MB），超过 500 不静默截断。页面显示未选择数量。分批选择其余书籍重新预览即可，已导入来源默认跳过。
6. “更新已有资料”保留本人状态，“只关联来源”也不改变状态；有多版本候选必须自己选择。已关联账本的书名和作者不能改成另一部书，其他版本可另建。
7. 若显示连接中断，点击“确认上一批结果并继续”；它使用同一请求 ID，不重复写入，不恢复已移除的书、不覆盖后来手工修改的状态。只统计实际收到确认的批次，关闭页面后重新导入也会按来源去重。

首版只取电子书书架以及最近五本未完成书籍的进度。有声书、文章收藏入口只报数量，不导入；不查询私人划线与想法，不回写微信读书。外部进度 / 日期与本站时间分开。

所有导入只进入本人私有表。首次明确进入阅读 / 讨论时，会确认登记书名与作者到公共目录，才复用已有读书及匿名讨论流程；来源、ISBN、书架状态和私密标记不会通过公共目录展示。每本书的匿名身份和三篇总结加一次感想规则保持不变。

## 接口与验证边界

服务端验证本站访问令牌真实用户，拒绝访客及伪造 / 过期令牌；数据库按账户最多允许每分钟三次预览。网关固定 POST 地址和官方 `1.0.6` 版本，业务参数平铺；升级提示可以和书架数据一并返回，预览继续校验实际数据。单请求十秒、整次预览二十秒超时，错误信息使用固定中文提示，不返回上游原始错误或 Key。响应 no-store。[腾讯官方接入规范](https://github.com/Tencent/WeChatReading/blob/main/skills/SKILL.md)

开发与 CI 使用静态文档 fixture，不能等同于真实微信账户联调。生产数据库迁移、Cloudflare 实际发布和本人 Key 联调由管理员按上述步骤完成；接入条件、实际配额与费用应以微信读书当前官方要求为准。
