# Supabase 历史数据库

以下记录旧实现的迁移与接口约定。当前 Reader 使用仓库根目录的 Cloudflare 配置和 D1 迁移。

在独立的 Supabase 测试项目中，以迁移账户依次运行 migrations 下的 001 至 007，验证后再应用到生产。已有项目只按编号顺序追加尚未执行的迁移：003 允许空结束，004 提供每书唯一匿名身份，005 将新私人笔记改为 50 字「一句话」并支持删除、单独手写阅读简介与 6000 字公开正文，006 改为撤下/删除释放当前发表额度，007 提供每页五条记录接口。需要平台已有 `auth.users`、`auth.uid()`、`realtime.messages` 和 `realtime.send(jsonb,text,text,boolean)`；不要把测试 harness 中的基础设施 shim 复制到真实项目。迁移可重复应用，不清空已有资料、席位或账本。

Data API 只暴露 `public`；保持 `reading_private`、`auth`、`realtime` 非公开。浏览器只使用 publishable/anon key 与用户 JWT，不需要 service_role。游客通过 Supabase 匿名登录获得 `authenticated` 角色，随后调用 `bootstrap_profile()`；游客与正式用户都有自己的资料、单人房和时间记录。身份升级保持用户 UUID 即保留记录，登录另一个身份不合并记录。

## RPC 与事务规则

`../../docs/contracts.md` 定义返回的 camelCase JSON。另有：

- `service_ready() -> boolean`：可由 `anon`、`authenticated` 执行，只返回 `true`。
- `page_turn(p_visit_id uuid,p_epoch uuid) -> void`：验证当前用户、访问 epoch、有效席位、阅读状态和房间访问权限；每个用户最多每 10 秒一次，由数据库发送空 `page_turn` 事件，不增加时间。

每个用户只有一个未结束访问，每个房间席位只有一个未结束访问；数据库唯一索引与锁同时保护。写操作先锁自己的 profile，再按 UUID 顺序锁相关房间；清理不会反向取得别人的 profile 锁。同一 `clientId` 可恢复访问；显式接管会换 epoch，旧 epoch 的命令和重试立即拒绝。切换房间时先验证目的地空位，失败保留原席位。修改昵称/角色会广播，正常无状态变化的心跳不会广播。

命令必须使用数据库返回的 epoch 和下一个 seq。成功命令将完整参数与确认快照持久化；相同 seq、相同参数返回原确认，不重新结算时间，修改参数拒绝。离开时 `visit=null`，`visitSeconds` 保留本次最终累计；离开重试也返回确认。新命令必须严格递增，遗漏 seq 拒绝。命令每分钟最多 120 次、加入最多 60 次、修改资料/房间每分钟最多 20 次、快照每分钟最多 120 次，限流存在数据库中。

心跳通常每 15 秒，租约为当前服务器时间加 45 秒。超过 20 秒的未确认区间不入账；租约过期、没有合法席位、休息或提示状态都不入账。休息 5 分钟释放席位；2 小时无活动进入提示，截断计时到 2 小时边界；15 分钟没有确认则结束。活动标记不能越过已到期提示/结束边界，只有明确 `confirm` 才从当前时刻恢复。快照与入座都会清理过期状态，无须在 Vercel 运行常驻清理进程。断线/刷新重新加入不补记未确认时间，已提交时间不丢失。

全部计时来自 `clock_timestamp()`；没有调用者提供的秒数、用户 UUID 或时间戳参数。时刻保存为 `timestamptz` UTC 瞬间，JSON 使用带时区的标准字符串。时间片在 Asia/Shanghai 午夜拆分，资料累计、本次累计、每日统计和今日统计都由同一 `reading_segments` 账本派生。v2 琥珀按同用户同书归集达到 18000 秒，由服务端唯一约束生成一次；浏览器无直接写入奖励权限。

v2 正常结束调用 finish_book_session，003 后笔记可选；留空仍保存访问与确认时长并释放席位，有正文时笔记与结束在同一事务，保留正文/seq 重试凭证并重新过滤已撤销的房间权限。异常结束记录可用 save_reading_note 补写。005 后新文字最多 50 个 Unicode 字符；my_reading_one_lines 只返回本人的文字记录。delete_reading_note 先检查会话归属，仅删除文字，保留时长、琥珀和结束收据；旧结束请求重试不会恢复已删除的文字。旧长笔记和对应收据不截断。

004 的私有匿名映射按用户、书籍分配随机 UUID 和随机名称，两个全局唯一索引防止重名/重 ID，原公开内容和三加一名额保持。005 的 publish_summary 增加可选尾参数 p_excerpt，edit_summary 同样增加尾参数；移除旧签名避免 PostgREST 重载歧义，旧客户端省略简介时使用最多 200 字预览。

006 用 not withdrawn and not deleted 的部分唯一索引替代原 slot 全量唯一约束，分配最小空位。发表/恢复撤下稿继续先锁账户并检查最多三篇总结及一篇后续；旧撤下稿自动不占名额。delete_summary 只接受本人帖子，清除正文/简介并保留最小请求墓碑，避免延迟发布重试重新生成已删内容。撤下本人可见、删除不再列表显示。

007 的 my_reading_history_page(p_book_id,p_page) 和 my_reading_one_lines_page(p_page) 返回 items、total、page、pages、pageSize=5。页号从 1 开始，按 started_at/ID 稳定排序，每次替换五条；删除最后一页的一句话时自动回退至有效页。只统计本人数据，保留旧 RPC 的兼容。新页面要求作者单独写简介，正文仍是 6000 字。讨论使用私有表与随机匿名名，publish_summary 由 profile 锁及名额唯一约束执行三加一限制；请求 UUID 用于网络重试去重，不在公开列表返回。旧未关联书籍访问保留，计时不自动归入某书。

邀请凭证由两次随机 UUID 生成，只存 SHA-256 哈希，原始凭证仅由 `rotate_invite` 返回一次。有效凭证交换得到当前邀请版本的房间读取权限；重发、撤销、开放方式变化会删除旧成员权限。房主始终有权限，房主离开不关房、不结束其他读者访问。已经失去访问权限的读者只能结束自己的访问，收到不包含其他读者和房间名称的最小退出确认；不能通过旧命令确认重放获取旧私人快照。

## Realtime 设置与验证

关闭 Supabase Realtime 的 **Allow public access**，频道使用 `room:<uuid>` 且 `private:true`。数据库 `snapshot_changed` 只含 roomId、reason、serverNow，订阅者重新取授权快照，不发送他人访问 epoch、累计或邀请凭证。

频道 SELECT RLS 与当前房间访问权限一致。客户端可以发表 Presence，Presence 只用于连接提示，不授权席位或累计。客户端没有 Broadcast INSERT 权限；翻页经 `page_turn` RPC 发送，禁止客户端伪造 `snapshot_changed`。原因是 Realtime 在频道加入/更新 JWT 时缓存发送权限，不能用 INSERT RLS 的 event/payload 条件逐条验证 WebSocket 广播。[Supabase Realtime 授权文档](https://supabase.com/docs/guides/realtime/authorization) 说明权限缓存与撤销后的更新边界。

撤销邀请或改变权限时，前端收到状态变化应重新查询快照，失败即退出频道；新订阅会由 RLS 拒绝。RLS 修改不会立即逐出已有连接：恶意旧连接在平台重新验证/JWT 过期前可能仍收到最小变化提示。因此不得把私人业务数据直接放进频道 payload。真实项目需验证接管通知、频道授权探测、JWT 刷新、重连、事务回滚不广播，以及数据库逻辑复制传播。

## 测试范围

`npm test -- tests/unit/database.test.ts` 在 PGlite PostgreSQL 中直接执行生产迁移和 RPC。仅 Supabase Auth 与 Realtime 基础设施用最小 shim 替代，业务 SQL 没有替代实现。普通测试用 `authenticated` 角色与不同 auth.uid() 检查真实授权；过期边界由测试管理员修改已有访问时间。确定性跨午夜测试由管理员直接调用生产私有拆分函数；低权限用户不能执行该函数，生产不存在可注入时钟或测试开关。

测试覆盖匿名重复引导、公开/单人/邀请权限、10 席第 11 人、访问/席位唯一约束、恢复/接管/旧 epoch、换座失败保持原席、严格 seq 与重复确认、20 秒缺口、45 秒过期、休息 5 分钟、2 小时提示/15 分钟结束、禁止挂机恢复、退出确认、Shanghai 午夜与拆分重试、个人 RLS、邀请轮换/撤销与历史确认隐私、Presence 不能授予席位、客户端不能伪造广播、翻页 10 秒限流和迁移重复应用。

PGlite 是单进程数据库，不能替代真实多连接并发争抢、Supabase Auth JWT/匿名升级、托管 Realtime 的权限探测/缓存/广播传输、跨进程重启和备份恢复验收。这些项目必须在独立 Supabase 测试项目和实际网络中执行；本地测试成功不表示十人两小时远端验收已经完成。

## 备份与恢复

升级前使用平台支持的 PostgreSQL 备份方式导出业务数据与 `reading_private`（邀请哈希、成员版本、确认凭证、限流记录也属于业务数据），加密保存并限制访问；邀请哈希不是可公开资料。业务导出不等于完整 Auth 身份备份。恢复到另一个 Supabase 项目需要先按平台支持流程恢复/迁移 Auth 身份并保持 UUID，再恢复 profiles、rooms、room_seats、reading_visits、reading_segments 及私有表，最后重新应用迁移、RLS 和权限。数据库外的匿名浏览器会话、邮件配置、JWT 签名与 Realtime 配置需要独立验证。

务必在独立项目演练恢复，确认旧账本总额、所有权、邀请版本、重复确认与新加入行为正确。已过期的访问经 RPC 自动释放，未确认断线区间不补记。Vercel 回滚不回滚数据库；迁移失败停止新版写入，保留错误与备份，不执行自动删表回滚。不在此目录保存托管凭证或真实用户备份。
# 书架增量迁移

已安装 001–007 后，依次运行 `202610110008_personal_bookshelf.sql`、`202610110009_bookshelf_import.sql`、`202610110010_weread_preview_guard.sql`。迁移只增加私人书架、来源绑定和导入收据；保留旧记录、琥珀和匿名身份。检查 `select public.bookshelf_service_ready();` 为 true。操作细节见 [书架指南](../../docs/features/weread-import.md)。

