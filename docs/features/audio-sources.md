# 声音素材

本项目的环境声音默认关闭；素材随静态资源本地托管。

| 文件 | 原始作品、作者 | 授权 |
| --- | --- | --- |
| public/sounds/rain.audio（MP3 数据） | [SV100344.ogg](https://commons.wikimedia.org/wiki/File:SV100344.ogg)，Shizhao，2005 年雨声实录，约 30 秒 | 作者声明全球公开领域（PD-self） |
| public/sounds/page.audio（MP3 数据） | [Turning a page.ogg](https://commons.wikimedia.org/wiki/File:Turning_a_page.ogg)，planish / John Rose，硬皮书翻页录音 | 作者声明公开领域（PD-author；原 PDSounds） |

2026-09-29 核对说明页。最终使用 Wikimedia 官方生成的 MP3 版本：

- [雨声 MP3](https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a0/SV100344.ogg/SV100344.ogg.mp3)
- [翻页 MP3](https://upload.wikimedia.org/wikipedia/commons/transcoded/6/6b/Turning_a_page.ogg/Turning_a_page.ogg.mp3)

OGG 和 MP3 文件直接交给 Web Audio 均能解码，但本机浏览器环境对媒体 URL 返回了 204 空响应；普通 `.audio` 静态资源路径返回完整 MP3 数据并能解码。资源使用该路径、application/octet-stream 类型，由 Web Audio 读取格式，不触发媒体下载拦截。播放时低通滤波、低音量、渐入渐出及雨声循环交叉淡化。柔和噪声采用程序生成粉红噪声并滤波，仅作为可选模式。

MP3 SHA256：rain 17a51c65921d5a8ee050161c8a4df899b55c800053a8e33313c27bdacaf682cd；page 6d9ae4d3653745c8039b7a7be87c656e2a6c61863d68cf5fe531bc1ce9cd79b6。
