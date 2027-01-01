# Reader 公开书库 V3

本次基于 a4c0dfc 的独立工作区。交付不包含站点数据、密钥、示意封面、岛屿或音频资产。未部署到生产站点。

## 访客界面

- 以提供的 V3 HTML 为视觉基准，保留悬浮导航、问问我的书库、馆主介绍及吸附工具栏。默认显示封面目录。已有 atlas=1、article、articles、newsletter、reading、exhibit 和书籍深链接继续可用。
- 主题仅在显式提交时调用 Jev。输入关键词切回普通匹配。只有 slug、查询和发布版本都一致时才恢复历史结果。地图按需加载，离开后保留已有场景。
- 公开状态和评分分别授权。阅读评价仅使用已读且评分为 1 至 5 的书。未公开逐本字段时使用经授权的旧摘要。年度计数使用完成日期。没有合并微信与本站时长。
- 订阅卡按来源筛选。新增 RSS 收藏范围包括仍在订阅及归档中的收藏。保存公开内容时刷新快照，取消单篇收藏后需更新公开内容。带查询参数、凭据或疑似令牌的链接仅展示标题。旧文章保留在同一列表。

## 馆主操作和数据

1. 在私人书库打开馆主预览。展示设置中可独立开启逐本阅读状态、评分、RSS 收藏、所选摘记。旧配置默认不启用这些新范围。
2. 在阅读摘记中选书。手动同步需站点已启用微信读书，并由馆主当次输入自己的 API Key。Key 不持久化。只有唯一匹配的微信读书来源可联网同步。未映射的版本应先人工确认。批量按笔记本匹配，逐本串行，失败后可以输入密钥继续。热门划线仅按单书手动获取。
3. JSON 导入不需要 Key。选书后导入 UTF-8 JSON 对象，支持官方单书 updated、reviews、items 数组，可附 chapters。示例 `{"updated":[{"bookmarkId":"sample","markText":"测试摘记","chapterUid":1,"range":"0-4"}]}`。带 bookId 的记录须匹配已关联版本。未提供 bookId 时由用户确认选择。单次文件上限 1.5 MB，单书存储上限 1.8 MB。
4. 选中前确认有权分享。最多公开 300 字短摘和 500 字补充心得。长文仅供本人查看。匹配的关联划线供馆主核对，须单独选择才可公开。修改上游正文后重置选中状态，保留补充心得。上游缺记录时不自动删除或撤回，请在馆主端主动撤回。
5. 逐条授权和全局开关同时生效。访客请求按已发布书目顺序读取当前选中的精简字段，不在发布快照中保存原始笔记。撤回后新请求即生效，已打开的页面需要刷新。对含书名、摘要等敏感内容的文本仍需人工核对。

接口参考 [微信读书 Gateway](https://github.com/Tencent/WeChatReading/blob/main/skills/SKILL.md)、[笔记](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md)、[单书阅读](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md)。

## 数据迁移与回滚

从 main-a4c0dfcba0 升级时，MySQL 沿用既有 device_documents 表，不需要手工建表。摘记使用 private:notes: 专属前缀，更新设备文档和下发增量时均排除该前缀，删除书目时一并清理。旧站点后台可继续检查更新并执行备份、停机、启动和健康检查。安装前保留可恢复的数据库及配置备份。

已经手工安装 main-1fdf3fa5fa 并创建 library_book_notes 的实例继续使用该表，不移动数据。该版本的指纹与旧站不同，仍需在服务器手动升级。D1 继续按顺序应用 cloudflare/migrations/0028_library_notes.sql。

回退旧版前关闭新增公开范围、更新快照并暂停设备同步。旧版无法识别新增私有文档，设备同步可能将其标记为删除。应先备份升级后数据，回退时配套还原升级前备份，保留升级后的摘记供再次升级时恢复。后台切换镜像本身不会恢复数据库。

## 修改文件

- src/components/library 下的 PublicLibraryPage.tsx、PublicBookCollection.tsx、useLibraryRoute.ts、MuseumPanels.tsx、museum.module.css、LibraryShareDialog.tsx、OwnerTools.tsx、NotesDialog.tsx、atlas/Guide.tsx、atlas/chart.module.css
- src/lib 下的 library/api.ts、library/models.ts、weread/client.ts
- src/server/cloudflare/library 下的 publications.ts、public-stars.ts、router.ts、service.ts、notes.ts
- cloudflare/migrations/0028_library_notes.sql、selfhost/migrate.mjs、selfhost/server.mjs、selfhost/device-sync.mjs、selfhost/check-note-compat.mjs、src/server/cloudflare/library/note-documents.ts、src/server/cloudflare/admin/admin-delete.ts、src/server/cloudflare/shelf/shelf-delete.ts
- tests/browser/library/public-library-ui-browser.mjs、tests/integration/cloudflare/library-http.test.ts、tests/unit/library-notes.test.ts、tests/unit/weread.test.ts

## 验证与已知缺口

- node selfhost/build.mjs、npm run typecheck、npm run build 通过。npm test 第一轮 507 通过、3 跳过。后续单书日期和热门划线等调整后，npm test -- tests/unit/library-notes.test.ts tests/integration/cloudflare/library-http.test.ts tests/unit/weread.test.ts 通过 24 项。两组计数重叠。
- 使用本地静态构建和 Playwright Edge 运行 tests/browser/library/public-library-ui-browser.mjs。浏览器接口为测试夹具，截图位于 artifacts/public-library-ui/。图片中的书名、头像与统计仅为测试数据。目录在 390、768、1440、1920 宽度下完成分页、详情、刷新、后退、前进和焦点检查。另测了 Jev 结果恢复、旧文章链接、来源筛选、已读跳转、地图直达和返回、馆主摘记入口。HTTP 测试使用隔离的本地 Cloudflare 测试库。
- 最终摘记弹窗样式调整后重新运行类型检查、前端构建和 Edge 浏览器测试均通过。390px 下展开同步与导入后未出现横向溢出。
- 兼容版已在隔离的 MySQL 8.4 空库验证私有文档读写、归属隔离、授权及清理。更新器测试 18 项通过，1 项跳过。未连接真实微信读书账号或生产站点。未验证真实封面网络表现、真实设备帧率、强制 WebGL 失败及持续切换内存。未增加第三方公开书评抓取、自动同步或年度时长公开。单书起读和完成日期只保留在私有摘记中。
