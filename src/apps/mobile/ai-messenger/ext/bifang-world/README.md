# 毕方小屋 · Rust + wgpu

iOS 和 Android 共用 `Cabin.tsx`、Rust 和 WGSL。独立预览用 `App.tsx` 控制镜头、日夜、摸头和打盹，无需账号。主应用的 GPU 版本由 `screens/WorldScreen.tsx` 接收相同的渲染器事件，并连接对话、换装、日历、便签和房间切换。

## 在主应用里看

```sh
pnpm install --frozen-lockfile
pnpm run build:world-scene
pnpm run preview:world-gpu app-build
pnpm run preview:world-gpu app-ios --port 8814
pnpm run preview:world-gpu app-android --port 8813
```

点小屋底座左侧的木牌去工作室，右侧去花园。两处都有回小屋的木牌。拖动始终用于观察房间，全景和近景都不会用它切换场景。近景拖动毕方可以压弯局部毛束，松手后毛尖回弹。点右上角放大镜切换远近。点镜子和窗户可以换装、调整装修和天色。点空白区域切换对话层。镜头随底部对话高度调整。

### 小屋里的工作

全景里可以直接点家具，也可以点跟随镜头的标签。清爽模式和近景会收起标签。

- **待办墙**。选择颜色和日期，新增、勾选、恢复或删除本地待办。面板保留完整列表，场景最多展示八张纸，优先展示未完成且日期较早的事项。点「委托毕方」将文字填入委托编辑页，保存草稿或带到对话都需要手动操作。勾选待办与执行委托相互独立。
- **墙上日历**。只列出本地日期为今天的待办，与待办墙共享完成状态。iOS 沿用已有的近期日程与本机提醒组件，打开面板不会请求日历权限。
- **茶几工作台**。信封的封蜡依次优先显示待处理（红）、进行中（青）、草稿（紫）。打开列表可以返回相关对话、手机任务或电脑会话。工作室的工作台也使用这份列表。
- **床头书架**。最近的交付物排在前面，可打开详情。下一层显示毕方记住的内容和管理入口。

- **左前方的设备电台**。点收音机可看同一账号下的电脑和活跃会话，也能查找电脑上的工作，引用到主对话草稿。电台天线和刻度窗共用信号色。绿灯代表有可用电脑，蓝灯代表有会话运行，橙灯优先提示待确认。没有可用电脑、目录未就绪或账号未授权时灰灯待机。暂停访问、状态未知和版本不兼容的电脑不会点亮电台。电台不会自行开启访问或发送指令。
- **右前方的小应用卡带机**。点击换卡，屏幕和卡带一同更新。本分支用三张预览卡展示五子棋、正则游乐场和每日占卜的图案。选卡只在当前应用进程保留。两件物品也可以从总览的「空间与能力」进入。

#### 合并小应用分支时

`world/cartridges.ts` 中的 `library` 对接 `wgq/miniapp-migration`。待该分支的页面和路由合入后，将 `catalog` 指向 store 的 `miniAppCatalog`，并提供 `open(id)`，在其中通过 `navigation.push({ name: "miniapp_runner", id, source: "list" })` 打开应用。目录按置顶和最近使用排序。新 ID 默认使用四色方格。渲染端只接收图案键和灯色，不需要应用源码、设备名称或会话标题。

#### 渲染与构建

`domain/cabinWork.ts` 统一计算工作分组。`world-scene/main.ts` 提供家具位置和触摸范围，导出后由两套渲染器共用。变更几何后执行 `pnpm run build:world-scene` 和 `pnpm run preview:world-gpu assets`。

毕方的小手默认收在绒毛里。抱信和托书使用道具坐标，翻页时右手跟随书页下角，左手托住封面。睡前双手交错揉眼，动作跟随脸部。单只手由可伸缩的手臂和独立手掌组成，换装时跟随身体颜色。光滑款跳过指尖绒毛，收手后停止绘制。近景会随持物动作调整视角。

脚本将产品源码同步到忽略的 `.nsh/gpu-app` 或 `.nsh/gpu-app-android`，启用 `world/nativeCabin.ts` 并给应用 ID 增加 `.gpu` 后缀。这个安装包拥有单独的数据目录。只在原始目录修改 TSX，重新运行命令同步。两个构建目标仍包括 `bifang-native` 和 `nsh-oauth2`。常规 `nsh build` 保留已发布 SDK 的 WebView 路径。

GPU 版的三个空间共用一个 gpuView。点木牌后，毕方沿木廊穿门，镜头跟随它移动，抵达后恢复房间交互。系统开启减少动态效果时直接到达。若前台等待 5 秒仍未收到渲染器就绪事件，本次世界页改用 WebView。这个超时只能处理未就绪，无法恢复宿主进程崩溃。

iOS 主应用在竖屏、默认对话高度下运行 `pnpm run preview:world-gpu review-app 8814`，验证摸头、镜头、换卡、设备电台、三处家具、日历和切房。测试会增加一次摸头计数并切换小应用卡带。

### 毕方的动作

- 进行中的工作让毕方到茶几翻阅资料。需要处理的事情优先，毕方会收起书、捧着红蜡封的信等你。
- 新交付物进入应用后，毕方会把书送上架，再跳回原位。新勾选的待办会触发摘纸动作，恢复勾选能把便签放回墙上。面板打开时暂存动作，回到小屋全景再播放。历史记录只恢复物件状态。
- 本地时间 23 点至次日 5 点，或手动选择深夜，空闲 14 秒后毕方会回床休息。摸头、靠近或收到工作会唤醒它。

两套渲染器共用 `world-scene/cabinLife.ts` 的轨迹、`world-scene/cabinProps.ts` 的道具和 `world-scene/paws.ts` 的小手。导出时按每秒 24 个样本烘焙动作，Rust 在相邻样本间插值。动画时钟随场景暂停。运行 `pnpm run check` 和 `pnpm run preview:world-gpu test` 检查循环、状态切换、着色器和离屏渲染。

## 独立预览

在仓库根目录执行。首次运行会编译 NSH CLI、宿主和渲染器，需要等待。两个平台可分开启动。独立预览中点卡带机或收音机，可以循环切换四种图案或信号色。底部的「翻资料」「等确认」「送交付」「摘便签」可在没有账号的情况下演示动作。「打个盹」可直接预览入睡过程。

```sh
pnpm install --frozen-lockfile
pnpm run preview:world-gpu ios --port 8814
pnpm run preview:world-gpu android --port 8813
```

- 需要 Node、Chrome（可设 `CHROME_BIN`）、Rust stable 及目标平台的 Rust 标准库。Apple Silicon 上使用 `rustup target add --toolchain stable aarch64-apple-ios-sim aarch64-linux-android`。
- iOS 需要完整 Xcode、已安装的模拟器运行时。可用 `DEVELOPER_DIR` 指定 Xcode。
- Android 使用已启动的设备或模拟器。需要 JDK 17+、Android SDK 平台 35、Build Tools 36.0.0 和 NDK。可设 `JAVA_HOME`、`ANDROID_HOME`、`ANDROID_BUILD_TOOLS` 和 `ANDROID_NDK_HOME`。设备多于一台时在命令后追加 `--device` 和设备名或序列号。
- 默认从同级的 `nsh` 仓库读取源码，或用 `NSH_SOURCE` 指定仓库。找不到所需提交时，从 longbridge/nsh 获取固定提交。源码快照、CLI 和宿主构建缓存放在被忽略的 `.nsh` 下。无需修改系统 CLI、Cargo 注册表或同级仓库。

## 源码版本

发布版 0.9.0 的 Android 后端会跳过 `MountItem::GpuView`。本预览使用 [a789b1e7](https://github.com/longbridge/nsh/commit/a789b1e7f12cbbe99585fb7f2351af4b8bd5b920)，其中包含 [Android 呈现支持](https://github.com/longbridge/nsh/commit/c132961ae9edf46f07fdfd8efe27973211cde869) 和 [GpuWaker](https://github.com/longbridge/nsh/commit/7635f2976ed7f018ab966a5b5d7033e4315753eb)。

`native/Cargo.toml` 直接引用这个快照的 `nsh-core` 和 `nsh-gpu`。NSH 通过这些依赖为宿主选择同一份平台源码。仅切换 CLI 仍会使用旧版 Android 后端。Android 启动脚本从该快照编译 Java 和 DEX，应用宿主由 NSH 按实际设备 ABI 构建。NSH 管理窗口与生命周期。

Android 模拟器上首次运行时，组合后端在创建 Surface 时触发 `already connected` 和 `EGL_BAD_ALLOC`，导致首帧没有到达。启动脚本自动将 `scripts/nsh-android-gpu.patch` 应用到隔离快照的 `nsh-engine/src/gpu.rs`。只在 Android 创建 GPU 设备时按顺序尝试独立的 Vulkan 和 GLES 实例，让每个实例只向一个后端提交窗口。若 Vulkan 设备成功打开后才发生错误，这个补丁不会热切换后端。

## 资源和渲染

- 资源导出复用了 `scripts/bifang-metal/assets.mjs --wgpu`。Chrome 离线生成三处空间的家具、木廊、门扇和四阶段目标植物、面部五官参考几何、贴图、日夜窗景和阴影相机。角色主体和毛根由 Rust 程序化生成，运行时无需浏览器或 Three.js。
- `native/src/room.rs` 以参数曲面生成柔和方圆的身体轮廓。`native/src/groom.rs` 确定性生成三层毛发根，覆盖短绒底层、定向毛束和少量轮廓长绒。wgpu 一次上传毛根，`cabin.wgsl` 在 GPU 上做呼吸摆动、睡醒乱毛和触摸倾倒回弹。远景绘制 9,400 根，特写绘制 32,000 根。保留原来的白瓷眼睛、眼睑和鸟喙形状。
- `motion.rs` 计算呼吸、眨眼、打盹、摸头后的蓄力、腾空、回弹、笑眼和天线摆动。独立预览点场景任意位置都能触发摸头。主应用用 `hit.rs` 从当前相机反投影，识别毕方和家具。毕方停留在窗前，暂未漫游。
- `room.rs` 根据时间、墙面主题、日期和便签状态选择材质。导出程序复用 Web 版的调色板和日历绘制，生成 217 个日期组合的图集。每次状态变化仅更新实例缓冲。便签只传颜色和完成状态。清晨、午后共用日间光照，傍晚、夜晚共用夜间光照，窗景按四个时段分别切换。
- 闲置和打盹时在一次绘制后分别延迟 30 和 60 毫秒请求下一帧，实际帧间隔还取决于宿主时钟。摸头期间跟随显示刷新。进入后台、展开对话、弹出键盘或打开面板时停止请求新帧。模拟器测试用于验证行为，不能据此估算手机续航。

## 验证

```sh
pnpm run preview:world-gpu check
pnpm run preview:world-gpu test
# 对已启动的开发会话运行交互测试
pnpm run preview:world-gpu review 8814
pnpm run preview:world-gpu review android
```

`check` 运行 NSH、TypeScript 和 Rust 检查。`test` 额外要求可用的 GPU，真实创建 wgpu 渲染管线并读回像素。`review` 等待渲染器就绪，切换特写、打盹、点醒和昼夜，保存五张截图供检查。预览窗口会回到日间全景。iOS 通过端口接入 NSH 会话。Android 开发宿主不接受附加的测试步骤，改用 ADB 与 UI Automator 捕获实际屏幕并检查毕方的颜色区域。测试时保持预览在前台，多设备时用 `ANDROID_SERIAL` 指定目标。

## 十种第一性原型

打开 [prototype-lab.html](../../world/prototype-lab.html) 查看十种完全不同的世界与交互方向。它们保留毕方作为生命接口，分别尝试注意力、时间、感知、意图、状态、叙事、能力、记忆、触觉和同行十种空间逻辑。每个方向都可以点击完成一次核心行为，用于评审世界模型，不代表最终产品定案。
打开 `world/preview.html?field=1` 可查看基于同一 Three.js 渲染器的「生活表面」高保真原型。它把毕方、任务纸、工作台、设备电台、记忆册、绿植和窗景放在一块连续表面上，点物件会显示具体上下文。
