# v2 交付进度

2026-09-29 新增纠正已实现：讨论允许删除，撤下/删除不占名额；旧撤下稿保留本人可见且能删除。SQL006 用 active 部分唯一索引和账户锁支持空位复用，恢复或重新发表仍检查容量；删除清除文字、保留请求墓碑，防止旧请求复活。SQL007 提供每页最多五条的阅读记录和一句话接口，前后页替换、书籍筛选、尾页删除回退均验证。79 项测试、类型检查、独立 Next/OpenNext 构建、Worker 17 项浏览器 fixture、双标签身份隔离和 dry-run（gzip 1244.86 KiB）通过，独立审查无重要缺陷。线上需管理员追加006/007；上传以最新回执为准。


2026-09-29 最新追加：私人笔记调整为可选 50 字「一句话」，汇入个人资料并允许删除，保留时长/访问/琥珀；旧长笔记和结束收据保留。自定义用户名、每本书独立随机且唯一的匿名 ID/名称已加入。公开讨论采用作者简介（200 字、最多四行卡片）与 6000 字 Markdown 全文窗口，支持预览、草稿隔离和编辑后恢复原未发表草稿。

73 项测试、类型检查、独立 npm ci 的 Next/OpenNext 构建、Worker 15 项浏览器 fixture、双标签正文/简介身份隔离及 Wrangler dry-run 通过（gzip 1244.35 KiB）。截图已经人工查看。独立审查发现的编辑清除草稿问题已修复并回归验证。生产 003、004、005 需项目管理员按实际缺失顺序执行；本地未执行生产 SQL，未冒充正式 Cloudflare 发布。用户自行处理后台建号，本次不添加账户创建功能。上传结果以最新 ignored receipt 与 main 为准。


2026-09-29 追加需求：结束阅读不强制笔记。已新增 003 增量迁移并调整结束窗口和关联提示；空白结束保留阅读时间、释放席位，之后可添加笔记，重试不会覆盖后补笔记。66 项测试、类型检查、独立目录 Next/OpenNext 构建、本地 Worker 10 项浏览器 fixture 及双标签身份隔离通过。用户明确表示自己处理后台建号，本次不追加账户创建功能。生产 SQL3 需管理员执行，上传结果以最新本地回执为准。

2026-09-29：用户批准具体设计并要求实施，邮件配置留待后续。本次源码已实现真实书籍、每次结束私人文字、单书累计五小时可见琥珀、三篇总结加一次后续感想的独立匿名讨论、账号入口、自然录音与 Cloudflare Worker 配置。

新增增量 SQL 本地验证，全部 60 项测试通过，类型检查和 Next/OpenNext 构建通过。Worker dry-run gzip 1115.35 KiB；真实本地 Worker 浏览器 fixture 9 项通过，另有双标签身份切换草稿隔离通过。已独立审阅并修复重要发现。详细证据在 docs/verification/verification.md。

Resend SDK 示例已接入独立脚本，默认收件人按最新要求改为 yuxingyizhou05@outlook.com。API Key 通过 .env.local 的 RESEND_API_KEY 配置，替换 re_xxxxxxxxx；dry-run 已验证，没有发送邮件。账户验证仍由 Supabase SMTP 承担，开关默认 false。

已按授权 fast-forward 更新 yuxingyizhou/reader main，功能提交 e4974c18014cd98637b1d1ca3f76fcd865ca6ca4；73 份源码文件哈希核对通过。提交与文件哈希回执记录在 artifacts/reader-v2-upload-receipt.json。排除真实环境变量、构建产物、截图和备份，保留远端 LICENSE 与已有内容。

平台待办：现有 Supabase 执行 SQL2（readyz 返回 migration_required）；Cloudflare 控制台登录并连接仓库；配置 Site URL/回调；后续配置 Resend SMTP 并启用邮件开关。没有冒充正式发布、邮件送达或十人长测完成。

Cloudflare 构建排障：用户日志报告 OpenNext 导入 esbuild 失败。旧锁文件只安装了 AWS/Wrangler 各自嵌套的 esbuild，本机从上级 Nuxt 项目解析 esbuild@0.27.7，导致之前验证遗漏。已在项目外临时目录全新安装旧锁文件，复现相同错误；显式添加 esbuild@0.27.7 后重新全新安装，OpenNext 导入及原生转换、60 项业务测试、Next/OpenNext 完整构建与 Wrangler dry-run 通过。dry-run gzip 1115.44 KiB、26 个静态资源，未发布 Worker。修复上传回执仍以 artifacts/reader-v2-upload-receipt.json 为准。
