# 琥珀渲染

收藏卡片使用 `public/images/amber/specimen-{0..3}.webp`，按书籍ID稳定选择。图片由同一个程序化Three.js模型生成，没有使用外部贴图。只有点击已形成的琥珀，才延迟加载交互模型。原有文字入口继续打开书籍/私人笔记；五小时资格以服务器 `amberCreatedAt` 为准。

模型在 `src/components/amber/model.ts`：闭合圆润壳体、透射/吸收材质、书本/页块、少量碎屑、程序化环境和接触阴影。透射是实时屏幕空间近似，并非路径追踪。内部不透明部件按材质合并，减少绘制调用。

重新生成静态预览（安装项目开发依赖后，在项目根目录运行；本机需Chrome）：

```sh
node scripts/assets/render-amber-posters.mjs --bake
```

交互验证：

```sh
node tests/browser/ui/amber-browser.mjs
```

测试覆盖列表不创建WebGL、拖动/键盘、空闲停止绘制、关闭释放上下文、嵌套弹窗焦点、WebGL不可用的静态回退和笔记入口。交互仅在输入或尺寸变化时绘制，没有自动旋转；设备像素比上限1.5。关闭时释放几何、材质、纹理、环境和渲染器。

2026-10-18 本机参考：720×640、DPR1，Windows Chrome/ANGLE RTX4060Laptop，12个热身后同步帧的中位完成时间0.5ms，最慢0.7ms；几何缓冲约1.08MiB、18次绘制调用。此数字不包含所有GPU/浏览器内存，也不能推算其它设备性能或首次着色器编译耗时。四张WebP合计约32KB。脚本将当前测量写入 `artifacts/amber-performance.json`。
