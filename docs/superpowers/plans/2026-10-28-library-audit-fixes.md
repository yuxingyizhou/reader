# 书库布局与微信阅读回顾修复计划

> **For agentic workers:** Use the parallel-agent workflow for independent UI and backend tasks; root integrates and verifies all changes.

**Goal:** 修复 Astra 审查确认的问题，并让用户保存、更新、删除微信年度快照，与本站年度计时并列回顾和导出。

**Spec:** `docs/research/2026-10-28-ui-weread-export-audit.md`，用户已要求“修复”。

**Architecture:** 保留 Next/Worker/D1 和现有上海时区合格阅读账本。只新增私人年度快照，不写回原阅读记录或琥珀。无完整逐书同周期证据时展示来源，不伪造合并时长。现有共享发布仍为主动选择的书籍资料与个人评分。

**Constraints:** 原阅读器、房间、十分钟门槛、个人 Jev、评分和所有现有功能保留；不碰 main。管理式 checkout 无 Git，发布采用 GitHub 增量树并排除之前未发布的本地阅读器变更。

## Task 1 — 展示首屏与私人导航（root）
- [x] 添加浏览器断言：三个PC/平板尺寸的普通搜索首屏可用、少量书不复制充数、附属接口失败仍可查书、封面失败占位。
- [x] 紧凑标题/单排真实书脊，推荐按需展开；拆分核心与附属加载，保留分享/主题/减少动画。
- [x] 接通私人统计状态指标回书架筛选，无法接通的图表不呈现虚假可点击状态。

## Task 2 — 私人年度快照与本站计时（backend agent）
- [x] RED→GREEN：真实Worker测试覆盖登录/归属/Origin、保存读取更新、幂等、较小值修正、revision删除、旧获取结果与并发、撤销会话、上海跨年及合格visit跨日。
- [x] `0017_reading_reports.sql` 新表 `library_weread_annual_snapshots`，按owner/year唯一；规范化数据无凭据；变更经协调器/CAS。
- [x] `/api/library/weread/annual` GET读取、POST获取并保存（兼容旧请求）、DELETE按revision删除。GET/POST返回 `{report,snapshotRevision}`；读取不依赖接入是否启用。
- [x] `/api/library/reading/annual?year=YYYY` 返回 `{year,timeSeconds,readDays,months,daily,asOf}`，仅合格visit对应segments按上海年月日拆分。复用事实源，不从书架可见行推导。
- [x] 年份检查统一上海时区；外部数据保持阅读与收听口径、未知桶不补零。

## Task 3 — 回顾与导出界面（report UI agent）
- [x] RED→GREEN浏览器：私人统计直接微信入口，年份可正常编辑、DISABLED正确提示、官方Key链接、读取保存快照/更新/删除、JSON/PNG导出、焦点/暗色/平板。
- [x] 保留原本人书库完成年卡片，新增“本站计时”和“来源对照”，微信请求清Key并保存，不保存凭据。
- [x] 来源对照并列两边年度值、更新时间和缺项，不输出假的精确去重和热力图；卡片不自动公开。
- [x] 支持显式JSON导出安全规范化统计与口径，删除仅移除外部快照；本站/琥珀保持原账本。

## Task 4 — 集成与交付（root）
- [x] 全套测试、类型检查、浏览器与生产构建；迁移证明旧表数据不变。
- [x] 独立审查并修复重要问题，记录验证/局限。
- [ ] 仅上传本轮增量到 cloudflare-rebuild，验证CF部署；不纳入其他阅读器本地修改。

## Review focus
接口部分失败、异步请求跨账户/跨年份、上游修正为较小值、无日明细和未知时长、快照删除与重新获取并发，均应保留明确可恢复状态。后续再做微信笔记采集、第三方备份导入和完整canonical书目映射；本轮不以这些未知范围阻塞已确认修复。

## 验证进度

2026-10-28：布局浏览器原搜索y=1224明确RED，修复后1440×1000、1024×768、768×1024首屏搜索、单书脊、封面失败占位、设置失败隔离、统计导航GREEN。公开分享/Jev/私人投影原回归GREEN，扩展年度导出浏览器GREEN。初轮全套70文件401测试通过；Astra复查发现相同facts刷新竞态，已补内部fetch_generation，两条真实Worker竞态RED→GREEN，定向20测试及类型检查通过。最终发布副本验证与发布继续。

最终验证：隔离实际发布副本70文件403测试通过，类型检查与生产构建通过；迁移43旧表/21合成旧行和旧schema不变，9新增library相关表，可重复迁移，无FK违规。布局、原公开分享/Jev、扩展年度PNG/JSON浏览器均GREEN。Astra已复核fetch_generation并关闭P1，无未关闭发布阻断项。发布仅含23文件增量，排除其他8条未发布阅读器路径。
