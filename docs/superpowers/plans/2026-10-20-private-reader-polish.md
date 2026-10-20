# 私人EPUB与交互完善实施计划

> 当前会话按executing-plans直接实施，最后独立审查。用户已明确范围及隐私变更，不重复请求许可。

**Goal:** 可撤销标注、私人EPUB书架和直接阅读形成完整流程。
**Architecture:** owner私有书目表+原R2文件服务；原state/outbox；复用useReading/RoomBookReader的独立静态/read，不另造计时。
**Spec:** docs/superpowers/specs/2026-10-20-private-reader-polish-design.md
**Constraints:** PC默认布局和计时不变；PDF/连续滚动/APK暂缓；私有文件全部服务端owner检查；管理员只metadata/delete；managed checkout/no.git；发布cloudflare-rebuild基线2630032，main保留。

## Review Focus
1. 仅评论取消标记后仍可定位、导出和删除；空记录不能复活。
2. 管理员或另一账户拿到旧文件/私人book ID仍不可读，metadata不进入公共目录；删除账号不使私人book变公共。
3. 两个同hash上传并发确认，R2多余对象正确清理，不跨owner复用。
4. 直接阅读URL/旧会话/身份变化不能重复join或静默接管；草稿失败不丢失；后台和十分钟规则不变。
5. 本书设置升级仍保留旧默认与CFI；Ctrl+F/B在iframe和输入/菜单内不误触。

## Tasks
- [x] 1 标注：先写取消/评论-only/删除独立/导出红测；扩展AnnotationValue mark:none和服务端非空校验、菜单/列表/覆盖层；跑单测和真实浏览器交互。
- [x] 2 私有服务：先写旧文件owner/admin正文拒绝、private book和删除/重复红测；migration0012 private_books+旧文件书架回填；register_private_shelf_book RPC；public catalog/get/room/state/discussion边界；owner list/content/recent，management显式admin；重复/清理与本人删书，跑真实D1/R2测试。
- [x] 3 书架：EPUB添加标签页、预览/本人确认、版本列表、取消共享导航、旧library兼容。UploadEpub重用界面但不再add_book自动公开，先private shelf/register；本人文件名确认删除、管理员独立metadata列表。真实两账户UI。
- [x] 4 直接页：新DirectReader与/read/page.tsx，useReading禁startup恢复选项，精确upload auto-open与加载失败重试，复用退出/草稿保护。书架/最近入口连线，不改变普通首页。浏览器真实计时/刷新/退出/未登录保护。
- [x] 5 阅读质量：本书设置+排版预设+代码表格处理、Ctrl/Cmd+F/B，输入/editor/菜单优先；保原PC基线与平板布局。引擎配置重排/位置和快捷键浏览器验证。
- [ ] 6 回归/文案/独立审查/发布：完整单测构建；新场景和旧阅读器、书架/admin/计时、PC基线、权限迁移回归；修复P1/P2；受保护上传+Cloudflare成功+线上只读哈希。

Inline ledger: .planning/reader-polish/progress.md。每任务写实测结果；迁移先于worker部署，测试只用自制EPUB、本地D1/R2，不写生产。

Final local verification: 51 files / 317 tests PASS, production build PASS; independent review3 Important fixed with RED→GREEN; owner/admin, direct-session, bookmark/progress, desktop/tablet layouts and reading interaction browser suites PASS. Remote release follows existing protected cloudflare-rebuild upload, main untouched.
