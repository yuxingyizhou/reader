# 私人专栏

在「书库 → 专栏 → 导入专栏」选择 OpenList 站点，输入账号，进入一个课程目录。预览按同目录的完整文件名配对，并将同编号的不同标题列为独立章节。遇到重名副本时，选择要使用的 PDF 和 MP3，或将每个文件单独导入。只有一种媒体的章节也可以确认。

导入后可在同一讲翻阅 PDF 和播放音频。播放条可拖动进度、调倍速，也可开启连续播放。切换 Reader 页面后播放器会保留。PDF 页码和播放进度由当前账号保存。PDF 可手动标记读完，音频播完后标记听完。此进度独立于书籍阅读时长。

用「重新扫描」查看新增、变化和找不到的文件。确认后更新文件引用，已导入章节的进度保留。更换 OpenList 密码后，从「导入专栏」用新凭证选择原目录并重新确认。

## 站点配置

先应用 Cloudflare 增量迁移 `0027_private_series.sql`。将可访问的 OpenList 站点填入 Worker 变量 `SERIES_OPENLIST_ORIGINS`。使用完整 HTTPS Origin，不填路径或尾斜杠。多个站点用英文逗号分隔。本地将同样的值填入 `.dev.vars`。

OpenList 账号需有 WebDAV 读取权限。基本路径可以指向课程的上级目录，例如 `/学习/播客`，Reader 会从该账号的 `/dav/` 根目录浏览。生产环境使用独立的只读账号。 [OpenList 权限说明](https://doc.oplist.org/guide/advanced/webdav)

如 OpenList 对媒体请求返回 302，可将可信的 HTTPS 媒体 Origin 录入 `SERIES_MEDIA_REDIRECT_ORIGINS`。媒体返回必须支持 HTTP Range。Worker 会转发区间并流式响应，浏览器通过 Reader 同源地址读取。OpenList 凭证仅发送给原站。使用 OpenList 的本地代理并保留 Range 时，可以省略媒体跳转变量。

当前验收样本的配置示例

```dotenv
SERIES_OPENLIST_ORIGINS=https://openlist.example.com
SERIES_MEDIA_REDIRECT_ORIGINS=https://ykj-eos-wx2-01.eos-wuxi-3.cmecloud.cn,https://hcyykj-eos-hhht5-01.eos.huhehaote-8.cmecloud.cn,https://ykj-eos-dg5-01.eos-dongguan-6.cmecloud.cn
```

凭证通过 Reader 界面提交并加密存储。修改 Worker 的 AUTH_SECRET 后，需要重新连接旧专栏。D1 保存目录快照和进度，原始媒体由 OpenList 保存。

## 本地验收

先执行 `npm run build:cloudflare` 准备网站及同版本 PDF.js 静态资源。运行以下两条命令检查专栏。

```sh
npm test -- tests/integration/cloudflare/series.test.ts
node tests/browser/library/series-browser.mjs
```

Worker 测试覆盖账号隔离、跨设备写入冲突、重复导入、重扫以及跳转和 Range。浏览器用例使用合成 PDF 和音频，覆盖导入选择、阅读、播放与手机布局。
