# 纸间 · PC 共读书房

独立Mekuru业务复刻：PC上的原创3D书房、10席共读、单人房、匿名/邮箱身份、邀请、阅读计时和时间书架。无聊天、摄像头、麦克风、排行或支付。Next.js/React + Three.js/React Three Fiber + Supabase Auth/PostgreSQL RPC/Realtime；正式账户邮件通过Resend SMTP。完整部署地址和逐步操作见 [部署操作](docs/deployment.md)。

## 本地运行

要求Node.js 24.x，在本目录运行：

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

打开 http://localhost:3100。没有Supabase配置时可以看原创书房与操作入口，进入阅读会明确提示服务未连接，不伪造用户/记录。填配置后重新启动Next.js；NEXT_PUBLIC变量在构建时写入浏览器产物。

## Supabase设置

1. 创建一个由你管理的Supabase项目，先使用独立测试项目验证。
2. 在SQL Editor运行 `supabase/migrations/202609290001_reading.sql`，创建业务表、RPC、RLS、私有实时策略和系统共读房。此文件可重复执行；未来升级采用新版本迁移，不改已发布历史。
3. Authentication启用Anonymous Sign-Ins和Email认证；启用手动身份关联。保持邮箱验证。设置Site URL为实际网站HTTPS地址，Redirect URLs添加精确的 `/auth/callback` 地址（本地添加 http://localhost:3100/auth/callback）。
4. 配置Resend发信域名DNS并验证；Supabase Custom SMTP填写Resend官方提供的SMTP配置和API凭证。不要把SMTP凭证放前端环境变量。
5. 按认证要求配置密码长度至少10、注册/匿名登录限流；Realtime禁用公开频道，业务使用 `room:<uuid>` 私有频道。
6. 从Project Settings取项目URL和publishable key，填写 `.env.local`。无需把service_role或数据库密码交给网页。

匿名会话与正式账户使用同一auth.users.id。先验证邮箱，再设置密码；升级保留记录。登录已有账户不合并另一匿名身份。邮箱未配置时保持NEXT_PUBLIC_EMAIL_AUTH_ENABLED=false，界面只提供访客流程；邮件配置完成并测试后改为true重新部署。不能声称未测试的注册功能已验证。匿名用户也是authenticated，生产SQL不把此角色当正式账户。

## Vercel全托管

- 导入 [yuxingyizhou/reader](https://github.com/yuxingyizhou/reader)，本仓库的源码直接位于根目录，**Root Directory设为 `./`**，Framework选择Next.js，Node.js选择24.x。若将项目放到其他仓库的mekuru子目录，Root Directory才设为mekuru。
- Build Command为 `npm run build`、Install Command为 `npm ci`；生产环境设置两个Supabase NEXT_PUBLIC变量；邮件验收后再设置NEXT_PUBLIC_EMAIL_AUTH_ENABLED=true。预览部署使用独立测试项目的变量。
- 先验收预览URL，再发布生产。用户自行绑定域名；网站入口和HTTPS由Vercel提供，无需在自有服务器安装服务。
- Vercel只处理页面和有限时长HTTP请求，业务心跳与持久Realtime直连Supabase。所有席位/账本与跨实例限流在数据库，不能依赖函数本地内存或定时器。
- 健康检查 `/api/healthz`；依赖就绪 `/api/readyz`（没配置/服务故障为503）。
- Supabase SMTP验证、生产访问网络、私有频道授权、真实并发与账本需要在你控制的项目完成验收。

Vercel是本项目选择，未声称原站宿主已证实。免费计划适合试运行；Vercel Hobby有个人非商业/额度条件，Supabase Free闲置一周会暂停且没有自动备份，不把免费额度当长期可用保障。没有替你购买套餐。

## 阅读规则

- 心跳15秒、租约45秒，超过20秒的未确认间隔不补计；重复seq不重复记账。
- 隐藏立即休息；失焦15秒休息；休息5分钟释放座位。
- 2小时无输入暂停确认，15分钟未确认结束；确认后不补算提示期间。
- 同一身份一次有效阅读，刷新恢复同标签访问，另一标签/设备明确接管，旧epoch失效。
- UTC账本按Asia/Shanghai日界拆分。5小时解锁琥珀装帧提示。
- 断线只显示已确认时间和最多15秒本地估计；不会把未确认时间宣称已保存。异常可能损失最后未确认片段。

## 验证

`test:browser` 是无Supabase配置构建的入口/降级验收。已经配置项目后，运行下面的真实接入测试会创建两个独立访客及短时阅读记录；使用你明确准备验收的项目：

```powershell
$env:HOSTED_SMOKE_CONFIRMED='yes'
# 本地已配置生产服务默认使用3110；可用BASE_URL覆盖。
npm run test:hosted
```

当前本地接入预览运行于 http://localhost:3110。报告位于 `artifacts/hosted-smoke-report.json`；它只包含检查、状态和确认秒数，不含会话凭证。邮件功能尚未配置。

```powershell
npm test
npm run typecheck
npm run build
npm run start
# 另开终端：
npm run test:browser
```

浏览器脚本默认Windows Chrome路径；其他系统设置CHROME_PATH或修改为已安装Playwright浏览器。截图在artifacts。PGlite测试实际执行生产SQL，但模拟Supabase auth/realtime schema；不等同于真正跨连接并发或完整Auth/Realtime服务测试。

真实独立项目负载：设置 `LOAD_TEST_SUPABASE_URL`、`LOAD_TEST_SUPABASE_KEY`、`LOAD_TEST_ISOLATED_PROJECT=yes`，默认120秒；设置 `LOAD_TEST_SECONDS=7200`执行2小时长测，然后 `npm run test:load`。脚本创建11个匿名身份及测试房、10人并发入座、第11人房满、心跳幂等/账本和P95，最后离席/清理连接。匿名限流可能阻止一次建11人，应按官方允许的测试设置核实，不能在生产取消限流。记录未执行的项目，不能用本地PGlite证明远端稳定性。

## 数据备份与升级

管理电脑准备pg_dump，使用PGHOST/PGPORT/PGUSER/PGDATABASE/PGPASSWORD环境变量运行 `node scripts/backup.mjs`；凭证不进入命令参数。输出public与reading_private业务schema备份到backups（邀请版本、确认凭证与限流等私有业务表也需恢复）。**不包含完整Auth身份**；同项目恢复与跨项目恢复不同，跨项目需要先按Supabase支持的方式恢复身份并保持用户ID，再恢复业务依赖。只在独立测试项目验证恢复，不要清空生产。

升级先备份、验证迁移与旧应用兼容，再发布。Vercel回滚应用不回滚数据库。私人资料和阅读账本经RLS保护，邀请凭证不放日志。

## 实施范围

完整装修、伙伴申请、书籍管理、复杂分享卡和固定排期后续再做。手机/平板暂缓。当前实现/验证结果见 `docs/verification.md`。

