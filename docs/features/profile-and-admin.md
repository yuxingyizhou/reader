# 资料、选书和管理

个人资料的琥珀收藏每页4枚，按弹窗宽度使用两列收缩网格，保持既有时长排序。图片静态展示，点开单颗才加载三维视图。角色选项使用房间同款PlushReader模型的静态预览，选择与用户名一同保存。

重新生成六种角色预览：`node scripts/assets/render-avatar-previews.mjs`。只生成公开模型图片，不包含账号、昵称或阅读资料。

选书弹窗通过 `catalog_books_page` 每页取6本，优先当前读者最近使用的公共书目；未使用过的书目使用稳定顺序，支持书名/作者搜索。这里是公共书目，不是私人书架列表。

管理入口仍是“我的账户 → 管理用户账户”。管理员可管理账号和公共书目；普通读者无法调用管理接口。删除账号需输入其完整邮箱；删除公共书目需输入完整书名。弹窗说明会永久清除的关联数据，服务端再次核对确认内容。管理员账号受保护；相关读者仍在阅读时拒绝删除。

删除操作通过既有协调队列和事务执行，写入审计。这里只添加权限与交互，不自动删除生产数据。测试使用本地隔离数据库：

```sh
node tests/browser/ui/profile-display-browser.mjs
node tests/browser/admin/admin-catalog-browser.mjs
npm test -- tests/integration/cloudflare/admin-catalog.test.ts
```
