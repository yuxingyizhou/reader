# 第二批浏览器阅读器候选

核查日期：2026-10-18。目标是寻找可直接体验的成品界面，补充此前 epub.js、Foliate-js、Bibi、ッツ、PDF.js 的引擎或演示推荐。未做统一性能实测，不据此宣称内存、体积或速度优势。此次只研究，未接入纸间。

## 候选比较

| 候选 | 直接体验与源码 | 界面与阅读能力 | 接入边界 |
| --- | --- | --- | --- |
| Readest | [网页版](https://web.readest.com/) · [源码](https://github.com/readest/readest) | 成品阅读界面；可调字体、布局与主题，支持分页/滚动、批注、双书并排阅读。官方 README 同时提供截图入口。 | AGPL-3.0；完整应用而非轻量插件。阅读引擎主要是其 fork 的 foliate-js，PDF 用 PDF.js。不能把它误称为完全不同的排版内核。 |
| Flow | [网页版](https://app.flowoss.com/) · [源码](https://github.com/pacexy/flow) | EPUB 成品界面，有自定义排版、主题、搜索、图片预览及标注；README 提供界面截图。适合作为较克制的阅读页交互参考。 | AGPL-3.0；使用 epub.js，界面体验与裸引擎演示不同。官方提供 Docker 自托管，不能推断完整功能可原样纯静态部署。 |
| Koodo Reader | [网页版](https://web.koodoreader.com/) · [源码](https://github.com/koodo-reader/koodo-reader) | 完整书库及阅读工具；单栏/双栏/滚动，字体、行距、段距、边距、颜色可调；有书签、笔记及高亮，README 展示书库和阅读菜单截图。 | AGPL-3.0；提供 Web 和 Docker 路径。功能面较广，接入纸间时会与现有书架、笔记、同步重叠。未验证所有桌面功能在 Web 同样可用。 |
| Thorium Web / Readium Playground | [演示](https://playground.readium.org/) · [源码](https://github.com/edrlab/thorium-web) | 出版物阅读界面，主题、字号、行高、字间距可调，采用 React Aria；可通过 Preferences 定制工具栏与停靠区域。 | BSD-3-Clause；基于 Readium TS-Toolkit 与 Readium CSS。需可分别访问的资源、Readium Publication Manifest 和 Positions List，不能当作直接丢 EPUB 就能接入的控件。 |
| EPUB Browser | [静态演示](https://epub-browser-test.yuhan.tech/) · [源码](https://github.com/dfface/epub-browser) | 书库、目录、主题、阅读进度及标注的成品界面；支持 EPUB/PDF，并有中文界面。 | MIT；Python 先生成静态站点（SSG），或独立运行 Python/SQLite 多用户服务。SSG 的进度与笔记只在当前浏览器；原样接纸间账户仍需适配。 |

## 一手证据

- Readest 的功能、Web 地址和许可证见 [README](https://github.com/readest/readest/blob/main/README.md)；引擎与 Web/服务边界见 [architecture §3.3](https://github.com/readest/readest/blob/main/apps/readest-app/docs/architecture.md)。Web 并非只有 Tauri 桌面壳，官方明确提供浏览器版本。
- Flow 的功能、截图、epub.js 致谢及自托管方式见 [README](https://github.com/pacexy/flow/blob/main/README.md)；许可证见 [LICENSE](https://github.com/pacexy/flow/blob/main/LICENSE)。
- Koodo 的 Web 链接、截图、布局与阅读设置见 [README](https://github.com/koodo-reader/koodo-reader/blob/master/README.md)；许可证见 [LICENSE](https://github.com/koodo-reader/koodo-reader/blob/master/LICENSE)。
- Thorium 的阅读设置、定制、许可证见 [README](https://github.com/edrlab/thorium-web/blob/main/README.md)；输入资源要求、客户端 Navigator 与 Go 解析服务的关系见 [Implementers’ Guide](https://github.com/edrlab/thorium-web/blob/main/docs/ImplementersGuide.md)。
- EPUB Browser 的 SSG/server 差别、演示地址与 MIT 许可证见 [README](https://github.com/dfface/epub-browser/blob/main/README.md)。

## 只读界面核查

主代理在本次研究中以 Chromium 打开五个官方演示，首页均返回 200，并核验：Readest 有导入入口，登录用于同步；Flow 有目录、样书和导入；Koodo 显示中文书库；Readium Playground 可打开 Moby Dick；EPUB Browser 中文演示显示四本书及主题、标注入口。此核查只证明入口可用及界面存在，不代表做过完整兼容性或性能测试。

## 对纸间的判断

先体验 Readest 和 Flow：前者观察排版、批注和双栏工具，后者观察简洁阅读页与目录。这是界面方向建议，并不是把完整应用原样嵌入纸间的建议。若更重视部署结构，EPUB Browser 的静态输出值得单独比较，但有转换流程；Thorium 的出版资源接口则需要额外准备。

若用户所谓“效果”指纸张卷曲的仿真翻页，应单独说明：[StPageFlip](https://github.com/Nodlik/StPageFlip) 是 MIT 的页面翻动库，能翻 HTML/图片页面，但它不是 EPUB 解析、分页和笔记的完整阅读器。与阅读引擎组合仍需要处理动态字号重排、长章分页和选文交互。
