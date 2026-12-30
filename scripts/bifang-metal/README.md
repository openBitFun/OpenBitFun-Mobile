# 毕方小屋渲染对照

这里是独立的 iPhone 模拟器实验。产品只加载共享的 `world-scene`，不引用此目录。iOS 和 Android 的 WebView 都使用同一份 HTML。预览时可用 `node scripts/build-world-scene.mjs` 生成 `src/apps/mobile/ai-messenger/world/preview.html`，两端在独立 WebView 打开，依次检查小屋、看毕方、点击头部和昼夜切换。

## 运行对照应用

需要 macOS、完整 Xcode、可用的 iOS 18+ 模拟器、Chrome 和仓库的 pnpm 依赖。从仓库根目录执行以下命令。Xcode 或 Chrome 位置特殊时分别设置 `DEVELOPER_DIR` 和 `CHROME_BIN`。

```sh
export SIM="iPhone 17 Pro"
bash scripts/bifang-metal/run.sh
```

点击顶部切换渲染方式，底部切换机位、昼夜或摸毕方。首次构建通过 Chrome 从场景代码导出网格、贴图和毛发根，生成物在临时目录。Metal 直接读取导出结果。场景代码变化后重新导出，只有改 Swift 或 Metal 时可传 `--reuse-assets`。实验依赖 `assets.mjs` 中的源码定位，场景结构变化后需要复核定位。

## 采样

用空闲的独立模拟器，关闭其他 WebView。每次启动只测一种实现，避免切换后仍驻留上一个渲染器。下面四条命令应分次运行。

```sh
xcrun simctl launch --terminate-running-process "$SIM" com.openbitfun.lab.bifangmetal -bench
xcrun simctl launch --terminate-running-process "$SIM" com.openbitfun.lab.bifangmetal -bench -web
xcrun simctl launch --terminate-running-process "$SIM" com.openbitfun.lab.bifangmetal -bench -eco
xcrun simctl launch --terminate-running-process "$SIM" com.openbitfun.lab.bifangmetal -bench -web -eco
```

`-bench` 每半秒在应用数据目录的 `Documents/frames.txt` 写入进程号、单调时钟秒数、累计提交帧数。用相邻采样点的帧数差除以时间差。这里统计渲染调用或命令提交，无法识别 GPU 完成或实际呈现的帧。Web 基线随显示刷新，在本次 60 Hz 环境中 `-eco` 限为约 30 帧。产品采用独立的自适应调度。

### 2026-12-15，M4，iOS 26.3 模拟器

午后、小屋全景、固定站位、渲染分辨率 804 × 1748。每组独立启动三次，交错顺序。超过 20 帧后再预热两秒，采样约 8 秒。下表为中位数。

| 实现 | 提交帧/秒 | 主机进程 CPU 估算功率 mW（范围） | 模拟器 GPU ms/s | 进程内存 MiB |
| --- | ---: | ---: | ---: | ---: |
| Three.js | 60 | 267.85（156.55–417.89） | 93.9 | 161.4 |
| Three.js 低帧率 | 30 | 104.81（88.61–326.83） | 64.7 | 160.1 |
| Metal | 60 | 12.92（8.96–54.97） | 81.3 | 28.5 |
| Metal 低帧率 | 30 | 6.72（5.18–28.53） | 40.3 | 28.4 |

- 主机侧另行采集 `proc_pid_rusage`。进程 CPU 估算功率为 `ri_energy_nj` 增量除以采样秒数再除以一百万。内存为每秒一次的 `ri_phys_footprint` 均值。Metal 只取应用，Web 加上对应模拟器的三个 WebKit 进程。未计入系统合成器和 SimMetalHost。
- GPU 时间取该模拟器的 SimMetalHost 在 IORegistry 中的 `accumulatedGPUTime` 增量，换算为每秒毫秒数。包括模拟器其他绘制，不可换算为电量或与 CPU 功率相加。
- Metal 只实现小屋，材质、动画和交互简化。Web 侧保留其他房间代码。主机后台负载变化大，一次 Web 基线为 52.2 帧。数据仅用于选择优化方向。
- 真机复测应固定设备、亮度、环境温度和交互脚本，分别覆盖静置、连续摸头、房间切换、后台暂停。使用 [Power Profiler](https://developer.apple.com/documentation/xcode/measuring-your-app-s-power-use-with-power-profiler) 验证耗电。
