# 朝生暮死 · 阅读书房

PC 优先、约十人共读的私人阅读网站。记录真实纸质书或电子书，支持封面书架、想读/在读/已读、筛选排序、书籍详情及批量导入。

本分支重建为 **Next.js 静态页面 + Cloudflare Worker + D1 + SQLite Durable Objects**。不再依赖 Supabase、Vercel 或 OpenNext。免费套餐优先；旧数据不迁移，旧 main 和旧网站保留。

- 邮箱密码登录、后台建号、用户名自定义；公开注册和邮件找回暂未开放。
- 实时 3D 单人日光书房、双人书房与六人阅读客厅；房主可切换双人/六人房型，暂停恢复、服务端确认计时与显式接管。十人房退出新建和公开列表。
- 可在个人资料选择小狐狸、小棕熊、小兔子、熊猫、小绵羊或垂耳小狗。房间布局与人物按参考重建，完整场景开销和查看操作见 [多人 Room V2](docs/room-v2-shared.md)。
- 进入前明确选择单人、双人或六人房型；已有共读房可在入座前切换房型。换房会先确认结束当前阅读，取消则继续原会话。
- [网易云音乐](docs/netease-music.md)：扫码连接、私人歌单、搜索和跨页播放器；凭证只在服务端加密保存。需配置 Worker 加密 Secret 和功能开关，访客不可连接。
- 单次实际阅读满 10 分钟才保存记录并计入累计时长和琥珀进度；结束阅读可不写笔记。记录可单独删除并扣除对应时长，私人「一句话」最多 50 字、允许删除，记录每页五条。
- 同本书累计五小时生成琥珀，关联已有笔记。
- 每本书独立随机匿名身份；最多三篇总结和一篇后续体会。撤下或删除释放名额。总结 6000 字，简介 200 字，列表展示简介并限制四行，全文独立阅读。
- 私人书架每页 24 本，在读书籍优先，支持批量彻底删除；导入预览可批量修改新增书的阅读状态。CSV/JSON 最多 2 MB、500 本，原子批次最多 50 本且受字节预算约束。
- [通过 ISBN 查询资料](docs/open-library-isbn.md)：手动添加和编辑时预览 Open Library 的书名、作者及封面，确认后应用；保存 Cover ID；可配置服务端 AppCode 使用极速数据兜底，缺失时仍可手动填写。
- 微信读书可在正式登录后用个人 Key 预览导入，重建分支已开启，不保存 Key，保留微信返回的真实封面。支持 [再次同步](docs/weread-sync.md) 阅读状态、最近阅读时间和累计时长；琥珀使用两边时长的较大值，达到五小时形成，重复同步不叠加。

完整部署操作：[Cloudflare 重建部署](docs/cloudflare-rebuild.md)。先创建新 `reader-rebuild` D1，填写真实 ID 和 HTTPS 网站 Origin，再设置 `AUTH_SECRET` 与一次性管理员 Secret。不要直接部署配置里的本地占位值。

```sh
npm ci
npm run build:cloudflare
npm run deploy:cloudflare
```

本地开发复制 `.dev.vars.example` 到 `.dev.vars`，替换随机测试密钥，运行：

```sh
npx wrangler d1 migrations apply DB --local
npm run build:cloudflare
npm run preview:cloudflare
```

地址 `http://localhost:3121`。`next dev` 只调试页面，不提供原生 Worker API。新数据库迁移只使用 `cloudflare/migrations`；`supabase/` 与原浏览器 fixture 仅为历史回归参考。

验证：`npm test`、`npm run typecheck`、`npm run test:cloudflare-account`、`npm run test:cloudflare-browser`。真实本地浏览器测试创建隔离 Worker/D1 和 `example.com` 测试账户，不接触正式服务。负载测试与完整备份恢复方法见部署说明；备份包含认证和私人数据，不能提交仓库。

[最新验证记录](docs/cloudflare-verification.md) 区分本地实测、预算投影与尚未完成的远端验收。

[独立审查记录](docs/cloudflare-final-review.md)：五项重要问题已修复，150 项测试及真实页面回归通过。身份切换浏览器回归可用 `npm run test:cloudflare-identity`。

私人 EPUB 可以在“我的书架 → 添加 / 导入书籍 → EPUB”上传，文件仅本人账户读取；管理员可管理删除，不能读取他人正文。书籍详情可直接阅读，不加载 3D。阅读位置、书签和私人标注同账户同步，支持撤销标记、独立删除评论和 Markdown/JSON 导出。详见 [EPUB 阅读](docs/room-epub-reader.md)。

## 书库与阅读统计

「书库展示」的更多菜单提供展示资料、Jev 推荐和动画偏好。「分享管理」用一个开关发布或撤回全部书目。文章、订阅及阅读记录可按类别单独开启。公开阅读记录包含五星书目和按年度汇总的读完数量。开启书库或更改公开范围时生成一份新快照。阅读统计使用未移除的书籍，分布图按已读书籍计算，联合作者沿用原署名。总页数仅汇总已知书目页数。
