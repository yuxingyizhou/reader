# Reader 服务器更新

适用 Ubuntu x86_64 单机、systemd、Python 3.10+、Docker Engine 和带 --wait 的 Compose v2。网站使用独立域名，建议反向代理 HTTPS 到 127.0.0.1:17840。管理员界面在「管理后台 → 系统更新」。安装、回滚都会中断阅读、播放、上传和任务。更新器不会等待用户退出。

## 首次发布

1. 将完整代码推入 GitHub 的 main 分支，确保 Actions 允许写入 Packages。检查 Reader server images 工作流通过。它用 Node 24 构建并测试，在 GHCR 发布 reader-api 与 reader-web，镜像带有提交、版本和数据库相关文件指纹。
2. Main 渠道跟踪通过构建的 main。Stable 渠道需要在 GitHub 发布正式 Release，标签采用 v1.0.0 格式。只有 main 镜像时先安装 main。两个渠道都通过版本和提交配对，运行时固定镜像摘要。
3. 服务器以 root 登录 GHCR（私有包使用仅有 read:packages 的凭证和 docker login ghcr.io --password-stdin），或把两个镜像包设为公开。主机更新器固定信任 ghcr.io/yuxingyizhou/reader，分叉项目须同步修改 updater.py 的 PREFIX 和后台比较链接。限制仓库发布、包写入和服务器 root 权限。摘要固定不能替代发布者身份验证。

## 首次安装到空环境

在服务器上取同一版部署文件，进入仓库根目录。仅首次生成配置，旧站迁移需沿用原密钥和数据并单独演练。不要将开发机的 .env 上传到仓库。

```bash
umask 077
printf 'DB_PASSWORD=%s\nAUTH_SECRET=%s\nAPP_ORIGIN=https://reader.example.com\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > selfhost/.env
# 修改为实际域名，按 selfhost/README.md 补齐需要的业务配置
sudo bash selfhost/install-updater.sh main
sudo systemctl status reader-updater
```

安装程序使用 /opt/reader 和专用组 reader-control，默认 Compose 项目名 reader。运行目录只读挂载到 API，数据卷和 .env 跨版本保留。不要给其他系统用户加入控制组。安装后立即完成管理员初始化并修改初始密码。先确认管理员可登录、打开书籍、备份可用，再向公众开放。

已有实例不能直接运行空环境安装脚本。保留原 Compose 项目名、卷映射和密钥，在独立副本中验证迁移后再切入口。主机部署文件、更新器自身和 MySQL 版本需人工维护。更新器会使用 /opt/reader/compose.yaml 与 compose.override.yaml 两个文件，不能单独用 -f compose.yaml 启动，否则会绕开版本锁定。

## 操作

- 默认每 6 小时检查并预拉两个镜像。手动检查也会下载镜像。自动安装默认关闭，可指定服务器本地时间的整点小时，默认 04 时。检查、安装、恢复互斥。回滚自动关闭定时安装。
- 先校验配套版本、目标摘要和磁盘空间，再停 Web 和 API。数据库保持运行，暂停其他写入程序。执行 mysqldump 并归档 /data、.env 和版本锁，验证压缩包可读后再切换。启动 API 时执行其迁移，检查容器镜像、API 就绪、网页和反代。停机时页面会尝试重连，重新打开后台可查记录。
- 数据库相关文件指纹不同会阻止在线切换，包括仅修改了相关文件中业务代码的情况。需要人工核对、备份并在副本演练迁移。新增建表或迁移文件必须加入工作流的指纹列表。禁止强行替换指纹绕过检查。
- 保留三个历史版本入口和三套最近成功更新的完整备份。备份在 /opt/reader/backups/ 下，complete 表示已完成。另做加密异地备份并验证恢复。磁盘需能容纳额外一套完整备份和新镜像，定期核对 docker system df 及不完整的备份目录。程序不自动全局清理 Docker 镜像。
- 更新失败时自动重新启动上次通过验证的版本，不用旧数据覆盖现有数据库。若进程中断，systemd 重启后根据 updates.json 中的 pending 恢复。若数据库已损坏，保持停写，在独立空库恢复 database.sql.gz，并在空文件卷恢复 files.tar.gz，核对 env 和 pins.json 后再切换。

## SSH 应急

```bash
sudo -i
cd /opt/reader
journalctl -u reader-updater -n 100
docker compose ps
docker compose logs --tail 80 api web
# 管理界面打不开时，停止更新器并恢复最后通过验证的版本
systemctl stop reader-updater
python3 updater.py recover
systemctl start reader-updater
```

recover 会关闭自动安装。不要执行 docker compose down -v。若首次安装在拉取镜像时失败，修复 GHCR 访问后在 /opt/reader 运行 python3 updater.py init main（仅限无版本锁且无状态文件），然后执行 systemctl daemon-reload 与 systemctl enable --now reader-updater。
