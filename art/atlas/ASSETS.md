# 晴日群岛资产清单

| 源文件 | 运行文件 | 构成 |
| --- | --- | --- |
| academy.blend | academy.glb | 海岬、石砌护墙、柱廊、剧场、庭院与树木 |
| library-ship.blend | library-ship.glb | 三桅商船、装帧书架、船舱、帆索与甲板 |
| karst.blend | karst.glb | 峰谷、水系、木栈道、观景亭和樱花林 |
| bookshop.blend | bookshop.glb | 民国街区与藏书楼 |

以上模型由本项目 Blender 脚本生成。相同文件名加 -low 为远景版本。每个区域按材质合批，地形及部件生成逻辑在 scripts/assets/atlas_samples.py，按 Reader 坐标 +Y 向上，船首朝 +Z，源文件通过坐标变换适配 Blender。导出使用 Meshopt 压缩，花簇裁切图 bloom.png 由同一 Blender 脚本生成，其余纹理由 Reader 运行时生成，未加入第三方贴图。原创建模部分未单独声明开放素材许可。

## 沿用资产和依赖

- luxun.glb 来自用户提供的鲁迅001.3mf，原作者 FanXiXi。按原项目记录为 CC BY-NC，仅限非商业使用，已减面、转换坐标并重新配置材质。[来源](https://www.nexprint.cn/zh/models/G8340012)
- marx.glb 来自用户提供的 karl-marx-bust.stl，沿用原工程减面和铜材质版本。[候选来源](https://www.printables.com/model/824393-low-poly-karl-marx-bust) 的作者、原雕塑权利和实际文件许可尚未核实，公开分发前需确认。
- Three.js、GLTFLoader、RoomEnvironment 和 meshoptimizer 均使用项目已有依赖，遵循 MIT 许可。未将截图、封面或概念图烘焙到模型中。

## 细节分级

- 全图使用低模或本地合批的建筑主体。中景根据相机与岛屿中心的距离切换，藏书船按实时船位计算。
- 近景单独显示 Detail 前缀的网格和场景细节组。近景和中景共享精模文件。窄屏和低配设备优先使用简模。
- 在仓库根目录执行 `node scripts/assets/review-atlas.cjs 42` 可用 Edge 和 Three.js 复查柱廊、樱花和船舷的固定机位样板。输出在仓库上级目录。此脚本独立于 Reader 页面，仅用于几何对比。
