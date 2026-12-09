# 书目补全

在「我的书架 → 书库更多操作 → 整理资料」可以打开全库管理。单本从书籍详情进入，选中的书可从书架的批量管理进入。「书目整理设置」预填 12 个主类和 48 个主题。已有自定义词表可继续使用，也可在设置里载入首发词表后再编辑。

## 试跑与启用

1. 在「30 本试跑」选 12 本有 ISBN 的书、10 本无 ISBN 但有书名和作者的书，以及 8 本同名或译本疑难书。第一组至少标出 4 本中文译本。
2. 运行「试跑 · 只预览」，对系统匹配的版本逐本标注正确或错配，再下载报告。只预览期间书架和公开快照保持原值。
3. 至少 10 本匹配正确且零错配才可启用新书自动补齐和历史批量入队。报告按 30 本统计「可公开简介」，低于 15 本时，可继续补充具备明确授权的中文书目来源。
4. 在「书目整理设置」启用新书入架后补齐。历史书目在「批量补齐与待核对」按缺项筛选。管理员可另开「同步到已经公开的书」。这两项默认关闭。

书目不确定时可打开候选版本、补充出版信息或自行到豆瓣核对。简介可来自 Wikidata 的可复用事实，或由所有者提供允许储存和公开展示的文案、署名及许可链接。授权文案仅用于展示。整理记录列出来源和书目版本，支持撤回书目字段及来源公开授权。

## 本地目录

部署或预览前，先依照本项目的 Cloudflare 迁移流程应用 `0024_book_organizer_v1.sql`。Worker 沿用现有的十分钟定时触发，每轮最多领取两本。超过 30 本的历史批次使用本地目录或已有缓存查询 Open Library 书目。低频在线查询和其他 ISBN 查询共用请求节流。

[下载 Open Library 官方 editions、works 和 authors 数据包](https://openlibrary.org/developers/dumps)。本地准备一份仅含书名和 ISBN 的 JSON 数组，例如 `[{"title":"示例书","isbn":"9780306406157"}]`。用脚本生成可导入 D1 的 SQL。

```text
python scripts/maintenance/prepare-organizer-open-library.py books.json editions.tsv.gz works.tsv.gz authors.tsv.gz catalog.sql
```

输出包含版本和结构化书目字段。无 ISBN 的离线记录可用于人工核对。先在本地 D1 验证 SQL 和匹配结果，再按项目已有的 D1 数据导入流程导入目标环境。许可依据见 [Open Library 目录许可](https://openlibrary.org/help/faq/using) 和 [Wikidata 结构化数据许可](https://www.wikidata.org/wiki/Wikidata:Licensing)。
