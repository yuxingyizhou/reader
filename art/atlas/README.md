# 晴日群岛场景资产

自然、文学、哲学和藏书船四组模型均由 scripts/assets/atlas_samples.py 原创建模，无新增外部模型或贴图。未打包周边已有的雕像、房屋或码头。Blender 中保留可编辑网格和基础材质，Reader 运行时复用 surfaces.ts 的纹理、日照和阴影。

- 自然地理：X 横向、Y 高度、Z 向港口（导出后的 Three.js 坐标）。海面 Y=0。俯视以河谷贯穿峰丛，正面检查四级跌水和河滩，侧面检查峰壁与林冠。连续顶点色按法线和高度模拟岩面风化。林木按坡度和河岸距离分布，西坡设木栈道。岩缝按周边高度差估算环境遮蔽。
- 文学岛保留临水市街，向北扩展纪念广场、住宅、印刷作坊及藏书楼。海岸书局是场景招牌。调整 Blender 中的 grade 时应同步 streets.ts 的 literaryRise。两个平滑过渡区分别在 Z 0.674 至 0.034 和 −1.6 至 −2.8，高差为 0.19 与 0.611。栈桥、河道、街路、树丛与纪念像由 Reader 拼装。
- 远景和低性能模式加载 -low。桌面按相机距离加载并缓存精模，近景再显示细小构件。历史岛和科学岛的细节组由 Three.js 直接生成。水流和窗灯由 samples.ts 接入场景时间。

在仓库根目录运行以下命令重建，使用 Blender 5.3 和项目的 meshoptimizer。必须在两次导出后执行最后一步。

    blender -b -t 4 --factory-startup --python-exit-code 1 -P scripts/assets/atlas_samples.py -- --blockout
    blender -b -t 4 --factory-startup --python-exit-code 1 -P scripts/assets/atlas_samples.py -- --full
    node scripts/assets/pack-atlas.mjs

源文件在 art/atlas，压缩后的运行时资产在 public/atlas。再次运行生成器会覆盖同名文件。
