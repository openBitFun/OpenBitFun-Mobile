# 毕方世界美术资源

这份资源包用于后续继续调整毕方和箱庭，也方便其他页面、设备感知和小应用复用角色资产。**可编辑源文件是模型、材质、动作和 WGSL 程序**。PNG 和视频用于核对视觉状态，避免把截图重新用成角色贴图。

## 开始复用

- 毕方身体轮廓、三层绒毛、毛束梳理和触摸压毛在 [plush.ts](../../world-scene/plush.ts)。眼睛、鸟喙、腮红、触须和动作装配在 [bifang.ts](../../world-scene/bifang.ts)。
- 毕方的眼神、眨眼、呼吸和交互表达在 [motion.ts](../../world-scene/motion.ts)。在小屋里的读书、递信、检查和休息动作在 [cabinLife.ts](../../world-scene/cabinLife.ts)，手部和道具连接在 [paws.ts](../../world-scene/paws.ts) 与 [cabinProps.ts](../../world-scene/cabinProps.ts)。
- 小屋的房型和家具在 [cabin.ts](../../world-scene/cabin.ts)、[cabinStations.ts](../../world-scene/cabinStations.ts)、[cabinProps.ts](../../world-scene/cabinProps.ts)。工作室、花园和空间布局由 [main.ts](../../world-scene/main.ts) 组装。
- 潮汐水面几何在 [passage.ts](../../world-scene/passage.ts)，共享水面上的光线、水纹、泡沫、岸边反光和毕方脚下涟漪在 [cabin.wgsl](../../ext/bifang-world/native/src/cabin.wgsl) 的 `mode == 30`。镜头、毕方路径和过渡动效在 [travel.rs](../../ext/bifang-world/native/src/travel.rs)，WGSL uniform 在 [motion.rs](../../ext/bifang-world/native/src/motion.rs)。

源代码适合抽成后续应用共享的角色资源。复用时保留外形和表情参数，把物品互动和房间动作放在各功能自己的组件里，避免复制整套小屋。

## 预览图库

图片来自 Rust + wgpu 离屏渲染或 iPhone 17 模拟器。它们是视觉参考，模拟器图像包含场景 UI，离屏图像不含产品界面。

| 内容 | 参考图 |
| --- | --- |
| 小屋白天 | [cabin-day.png](references/cabin-day.png) |
| 工作室 | [studio-day.png](references/studio-day.png) |
| 花园 | [garden-day.png](references/garden-day.png) |
| 小屋到花园的旅程 | [transition-to-garden.png](references/transition-to-garden.png) |
| 小屋到工作室的旅程 | [transition-to-studio.png](references/transition-to-studio.png) |
| 毕方读书 | [bifang-reading.png](references/bifang-reading.png) |
| 毕方互动 | [bifang-interaction.png](references/bifang-interaction.png) |
| 毕方休息 | [bifang-resting.png](references/bifang-resting.png) |

[打开 iPhone 17 完整往返录像](previews/iphone17-journey.mp4) · [水面关键帧](previews/iphone17-water-transition.png)

资源列表和图像来源状态见 [catalog.json](catalog.json)。

## 重新生成

从仓库根目录运行：

```sh
BIFANG_SNAPSHOTS=/tmp/bifang-world-art pnpm run preview:world-gpu test
```

这会在支持 wgpu 的 Mac 上生成日常场景、工作室、花园、光线变化和毕方动作的离屏帧。测试输出目录需预先存在。WGSL 源码会以同一命令验证。若需要更新手机状态图，启动 iOS 模拟器并使用 `review-app` 测试，再用 `xcrun simctl io <模拟器名称> screenshot <文件名>` 截图。

用于应用的烘焙网格和图集由 `pnpm run preview:world-gpu assets` 生成至 `ext/bifang-world/native/src/baked/`。它们属于构建中间物，通常不直接修改或把截图塞入其中。几何或织物纹理改变后，也可运行 `pnpm run build:world-scene` 刷新 Web 场景。

## 资源与授权边界

毕方的身体和毛根由 Rust 参数曲面、确定性发束算法生成。家具主体使用 Three.js 几何代码组装。潮汐水面材质与环境反光由 WGSL 生成。代码内的脸部、家具和环境色来自本原型的程序化绘制和场景配置。

此资源包未使用外部购买或下载的模型、贴图、字体或音乐。把角色模块带到其他产品时，继续带上相应源文件、版本记录和本项目授权信息。
