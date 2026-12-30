# 箱庭视觉参考

这套箱庭的视觉验收会持续参考几类成熟作品和开源实现。参考的是空间层次、角色可读性和动效节奏，资源与代码仍然保持自有实现。

- [Animal Crossing: New Horizons](https://www.nintendo.com/us/store/products/animal-crossing-new-horizons-switch/)。用连续的地面、门廊和小尺度物件，让不同功能自然落在同一处生活空间里。
- [Kenney 资产库](https://kenney.nl/assets)。用清楚的轮廓、有限的色板和接触阴影保证手机尺寸下的识别度。
- [Godot 3D demo projects](https://github.com/godotengine/godot-demo-projects/tree/master/3d)。参考低成本 3D 场景的层次、镜头和可交互物件组织方式。
- [Bevy 3D examples](https://github.com/bevyengine/bevy/tree/main/examples/3d)。参考程序化几何、状态驱动动画和跨平台渲染的拆分方式。
- [wgpu examples](https://github.com/gfx-rs/wgpu/tree/trunk/examples)。参考 wgpu 的资源生命周期、深度排序和低功耗帧调度。

当前实现把这些原则落在几处。

- 毕方继续使用白色眼睛、眼睑、天线和三层毛发，避免 NPC 视觉语言覆盖主角。
- WebView 使用 BitFun companion spritesheet，native 使用相同状态契约的程序化低模角色。两条路径共享房间位置、状态颜色和交互结果。
- NPC 只有工作、移动、交流、派发等需要持续变化的状态才保持渲染时钟。待命、离线和静态交接不会持续占用刷新。
- 交接线、状态环和进度条使用统一的状态色。文字和会话内容留在宿主层，避免在小画布里堆叠难读的标签。

检查新资产时，先看手机竖屏远景的轮廓和遮挡，再看特写的眼神、毛发层次和接触阴影，最后检查减少动态效果和夜间模式下的功耗路径。
