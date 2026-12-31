# 思想地理 · 晴日群岛

公开页仅读取现有公开快照。每组最多六个分类，按固定地标顺序排列。分类名称不会被建筑样式改写。没有分类的书在公开地图与目录中归入其它，原始分类仍为空。地图不自动推断策展关系。

- Atlas 负责屏幕标签、封面、无障碍按钮、暂停、全屏和按需导入。切回目录会销毁 WebGL 资源并保留相机参数。
- controller 管理透视相机、自由漫游、帧率、场景时钟、投影与资源回收。场景时间按前台活动秒数累计，1800 秒一昼夜。减少动态效果偏好会暂停初始动画。
- island、models、ocean 分别构造地形与合批、地标建筑、海面和船只。streets 提供街巷、桥台、码头与建筑的共同坐标，并用于地形整平和植被避让。中间航道用于五或六个分类的布局。改变海岸半径、岛心或航线时须同时检查船体净空。
- surfaces 在浏览器生成 128 × 128 的彩色、法线和粗糙度／金属度贴图。不同色调共享同类材质贴图，无外部材质下载。未引入 KTX2 或其他 GPU 压缩格式。

江南建筑的屋面曲线、临水街巷与塔檐比例参考本机 jiangnan-project 的 buildings.mjs 和 water-town.mjs，使用独立的 Three.js 几何实现。

参考用户提供的《思想地理-光影材质版.html》的地形、材质和地标方向。除下列纪念像外，模型与贴图由本项目代码生成。未复制原型的引擎包、示例藏书或封面。Three.js、GLTFLoader、RoomEnvironment 和 BufferGeometryUtils 来自工程已有的 three 包，遵循 MIT 许可证。真实封面继续通过 Reader 现有授权接口提供。

## 本机验证

执行 npm run build 和 npx vitest run public-atlas book-cover-routes library-http。匿名打开已发布的书库，使用 atlas=1 和 atlas=0 分别验证地图及目录。切换分类、缩放、搜索、后退和前进，检查返回的相机、搜索栏、选中分类和图片。使用 WEBGL_lose_context 模拟丢失上下文并确认目录仍可用。仅在隔离副本上撤回发布，再以原 ETag 请求图片，应返回 404。

## 静态纪念像

- 用户提供的 karl-marx-bust.stl，候选来源 [Low poly Karl Marx bust](https://www.printables.com/model/824393-low-poly-karl-marx-bust)。本地使用 meshoptimizer 进行顶点合并和减面，改为 Y 轴朝上，添加铜材质，导出 14000 面的 marx.glb。公开分发前需核实作者及许可。
- 用户提供的 鲁迅001.3mf，作者 FanXiXi，[鲁迅](https://www.nexprint.cn/zh/models/G8340012)，CC BY-NC，限非商业使用。变更包括坐标转换、减面至 15000 个三角面和铜材质，导出 luxun.glb，保留署名。

气候与昼夜参考江南项目的时段比例、天气持续时间和雨雪消退时长。1800 秒一昼夜。控制面板分别支持固定时间、固定天气和自动模式。

navigation.ts 参考本机江南项目的手势判定、灵敏度、双指中心与距离计算，使用视点自由转向。左拖环视、右拖平移、滚轮沿指针进退。画布获得焦点时使用 WASD 或方向键移动，Q 降 E 升，Shift 加速。
