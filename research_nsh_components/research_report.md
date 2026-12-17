# NSH 0.9 与 0.10 移动端组件与生成式 UI 选型

2026-12-17 · OpenBitFun Mobile · HarmonyOS

> **当前状态（2026-12-18）**：应用分支已切换到 NSH CLI 0.10.0 与
> `nsh-platform-harmonyos 0.10.0`。已在 HarmonyOS 6.1.1 模拟器完成真实构建、安装、模型请求和原生饮水小应用交互验收。下文 0.9.x 内容保留为组件兼容性调研记录，不再代表当前应用依赖。

**建议先试第三方 [a2ui-nsh](https://github.com/yerlytech/a2ui-nsh) 的组件注册和数据绑定，基础控件优先用 NSH 自带的 `nsh/base`，聊天细节按需参考 [shadcn-nsh 0.20.0](https://github.com/aningdev/shadcn-nsh/tree/v0.20.0/packages/ui)。** 模型从有限的组件中选择布局、字段和动作，客户端掌握排版、业务计算和持久化。现有轻卡片继续走 GenUICard，已生成的 OpenUI 小应用继续用原有运行时打开。

## 版本选择与实测

鸿蒙开发采用 NSH CLI 0.9.0 和 [nsh-platform-harmonyos 0.9.1](https://github.com/huacnlee/nsh-platform-harmonyos/tree/v0.9.1)。0.9.1 包含键盘避让时机和布局修复。[平台依赖](https://github.com/huacnlee/nsh-platform-harmonyos/blob/v0.9.1/Cargo.toml)仍指定 nsh-core 和 nsh-engine 0.9。等平台支持 0.10 并完成 HAP 和模拟器验证后，再切换默认 CLI。

[NSH 0.10.0](https://github.com/longbridge/nsh/releases/tag/v0.10.0) 新增异步 computed 和 Loading，适合按数据加载状态显示卡片。主题字号和圆角规则、Slider 和 Combobox 的 ref 有变化，升级时需要回归中文排版、焦点和输入控件。

| 对象 | NSH CLI 0.10.0（138a434）实测 |
| --- | --- |
| 当前应用副本 | nsh check、nsh build 及 Water.test.tsx 无界面测试通过。生成的 Rust 工作区将 bifang-native 和 nsh-oauth2 的 nsh-core 统一为 0.10.0，独立 Cargo 清单仍为原版本。构建字节码无法证明鸿蒙平台兼容 |
| a2ui-nsh d8a0182 | 原版手机示例 3 个无界面测试通过，类型检查在无障碍角色和布局样式处失败。临时副本给 computed 的回调显式标注 AccessibilityOptions、ViewStyle 等返回类型后，类型检查和 3 项测试全部通过 |
| [shadcn-nsh v0.20.0](https://github.com/aningdev/shadcn-nsh/tree/v0.20.0) | 按标签锁定 lucide 1.82.0 后，nsh check apps/gallery 在 0.9 通过，0.10 报 slider.tsx 的 SliderRef 与 ViewRef 不匹配。标签 README 明确要求 0.9.0 |
| [nsh-longbridge](https://github.com/longbridge/nsh-longbridge#nsh-versions) | 按上游版本表，0.10 可用默认分支、支持完整主题表达式。这项只核对了版本说明 |

在升级前的应用副本中，CLI 0.10.0 配合鸿蒙插件 0.9.0 生成的 ARM64 runner 同时解析了 nsh-core 0.9.0 和 0.10.0。可在生成的 .nsh/harmonyos/runner 下执行 `cargo tree --target aarch64-unknown-linux-ohos -d` 复核。开发分支改用插件 0.9.1，继续用 CLI 0.9.0，pnpm run check、nsh check 和 nsh build 均已通过。已在鸿蒙模拟器验证使用新版插件的独立饮水演示包。

## 最值得试的生成式 UI 实现

[yerlytech/a2ui-nsh](https://github.com/yerlytech/a2ui-nsh/tree/d8a01828853c09c7d350de9251626453762922a1) 是 Apache-2.0 的社区实现。它接收 Google A2UI 1.0 消息，通过本地注册的 NSH TSX 组件渲染，支持数据更新、校验和动作回传。与现有 OpenUI Lang 的输入格式不同，现有内容不能直接传给该渲染器。

| 层次 | 可借鉴的组件或接口 | 对产品的价值 |
| --- | --- | --- |
| [基础目录](https://github.com/yerlytech/a2ui-nsh/tree/d8a01828853c09c7d350de9251626453762922a1/src/catalog/basic) | 18 个组件，包括 Card、Row、Column、List、TextField、ChoicePicker、DateTimeInput、Slider、Button | 会话里选时间、填资料、改目标，优先用小范围的标准组件 |
| [xlarge 扩展目录](https://github.com/yerlytech/a2ui-nsh/tree/d8a01828853c09c7d350de9251626453762922a1/src/catalog/xlarge) | 22 个组件，包括 Form、Field、Table、Metric、Chart、Confirm、Calendar、Steps、Wizard、Conversation | 可参考业务表单、汇总页和多步操作。Form、Table 等属于该项目的自定义扩展，需要显式注册 |
| [渲染器](https://github.com/yerlytech/a2ui-nsh/tree/d8a01828853c09c7d350de9251626453762922a1/src/renderer) | 组件注册、数据绑定、动作分发 | 用已有饮水组件验证自定义组件接入，页面刷新时保留用户输入 |

[覆盖表](https://github.com/yerlytech/a2ui-nsh/blob/d8a01828853c09c7d350de9251626453762922a1/docs/catalog-parity.md) 说明部分属性通过校验后会被渲染器忽略。生成提示只应列出客户端实际支持的属性。其 [Chart](https://github.com/yerlytech/a2ui-nsh/blob/d8a01828853c09c7d350de9251626453762922a1/src/catalog/xlarge/Chart.tsx) 使用 Canvas，支持迷你趋势、折线、柱和环形图。值得借鉴的是图表下面同步列出数值，手机上可以直接看清数据。

**本地验证** 使用 NSH CLI 0.9.0（24aaed6），在临时目录检出 d8a0182，执行以下命令均通过。

```sh
nsh check .
nsh build
nsh build examples/xl-phones/App.tsx
nsh test examples/xl-phones/phone_walk.test.tsx
```

根入口仅展示版本。更有价值的是[手机示例](https://github.com/yerlytech/a2ui-nsh/tree/d8a01828853c09c7d350de9251626453762922a1/examples/xl-phones)的 3 项无界面测试全部通过，覆盖列表与详情切换、必填校验和输入后派发一次提交动作、长页面滚动。该测试用示例数据，没有连接真实模型或客户端 SQLite。上游列出的移动验证包括 iOS 和 Android 模拟器。本次没有在 HarmonyOS 上运行该库，上轮鸿蒙饮水演示也没有使用这个库。

## NSH 组件库筛选

| 优先级 | 来源 | 推荐用途和版本判断 |
| --- | --- | --- |
| 优先复用 | [NSH 0.9 Plot](https://github.com/longbridge/nsh/blob/v0.9.0/website/elements/plot.md) 和 nsh/base | 本地类型已包含 Plot。先封装周趋势柱状图、折线图和进度环，日期、数值、选择、底部面板可复用 Calendar、DatePicker、NumberInput、Select、Sheet。模型只选择图表类型和数据字段 |
| 按需引入 | [shadcn-nsh](https://github.com/aningdev/shadcn-nsh/tree/v0.20.0/packages/ui) · [预览](https://shadcn-nsh.aning.dev/) | 纯 TSX，优先看 message、bubble、message-scroller、trace、skeleton。实测 v0.20.0 的 Gallery 在 NSH 0.9.0 上通过检查，0.10.0 下需要适配 SliderRef |
| 按需引入 | [nsh-longbridge 兼容提交](https://github.com/longbridge/nsh-longbridge/tree/311180756a0d971617620b5c64c86b2e53e7554e) · [预览](https://longbridge.github.io/nsh-longbridge/) | Stepper、FilterChip、SelectionBar、NumberInput 适合分步填写、分类筛选和批量操作。[版本表](https://github.com/longbridge/nsh-longbridge#nsh-versions) 指出默认分支面向 0.10，0.9 要固定提交并复核主题表现 |
| 移动交互参考 | [nsh-miuix 0.1.5](https://github.com/ShintoKosei/nsh-miuix/tree/v0.1.5) | NumberPicker、RangeSlider、BottomSheet、整行设置适合目标设置。Rust 依赖 nsh-core/base 0.9，项目独立原生扩展仍声明 nsh-core 0.8.1，接入前要核对实际依赖和鸿蒙构建 |
| 会话与数据展示参考 | [Nacre](https://github.com/Lemenxzy/nacre) · [预览](https://nacre.chuzilaoxu.uk) | nacre/chat 的消息引用、时间线、筛选表格值得看。0.2.0 的公开验证基于 0.9 nightly，正式版兼容性待测 |
| 视觉参考 | [hero-nsh](https://github.com/c-w-xiaohei/hero-nsh) 和 [Open Intelligent NSH](https://github.com/jixoai/open-intelligent-nsh) | 前者看日历、表格和选择器，后者看视觉控件。生成协议由应用另行提供 |
| 专项选用 | [nsh-graph](https://github.com/JetSquirrel/nsh-graph)、[nsh-o11y](https://github.com/JetSquirrel/nsh-o11y)、[nsh-icon](https://github.com/native-shell/nsh-icon) | 分别用于关系图、密集时序图和按需打包图标。普通统计先用 Plot |
| 交互契约参考 | [nsh-ui-sdk](https://github.com/realmorrisliu/nsh-ui-sdk) | 可研究无样式交互组件和 Agent Bridge 的语义动作、契约测试 |

上述组件库依据版本说明、源码或类型声明筛选，未逐一在鸿蒙构建。后续可从 [NSH Directory](https://nsh.dev/directory) 和 [GitHub 目录](https://github.com/longbridge/nsh-showcases/tree/main/directory) 跟踪新增实现。

## 本轮已落地的原生试做

在开发分支里，饮水记录增加了一个受限的区块目录。模型可以通过 `native_water.sections` 选择 `trend` 和 `history`，也可以传空数组隐藏两个区块。客户端只渲染已注册的 NSH 组件，七天日期、缺失日期的位置、柱状图最大值、总量、SQLite 状态和动作都由宿主计算。

- `ui/WeeklyBars.tsx` 使用 `nsh/base/plot` 的 `Plot`、`Bar` 和 `Grid`，没有引入 WebView 或第三方图表包。
- `domain/water.ts` 的 `waterWeek` 按本地日历生成七个位置，覆盖跨月和闰日。未知、重复区块在前后端都会拒绝。
- 原生 Rust 工具新增了 `WaterSection` schema。修改区块时保留旧目标、快捷杯量和已有记录，相关 Rust 测试通过。
- 鸿蒙演示包使用 `nsh-platform-harmonyos 0.9.1` 生成 HAP 并安装到鸿蒙模拟器。模拟器上确认趋势图、中文标签、两侧留白、缺失日期、记一杯、撤销和重启恢复。完整客户端的 ARM64 runner 已解析为单一 `nsh-core 0.9.0`，完整客户端已生成未签名 HAP。

本轮验证命令包括 `nsh check .`、`nsh build`、4 项 domain 测试、2 项 NSH 无界面饮水测试、Rust 原生工具测试，以及独立鸿蒙 HAP 的安装和截图检查。模拟器使用示例数据和 NSH Storage，聊天工具调用使用模拟模型，尚未验证真实模型与完整客户端的端到端流程。

## 在现有小应用里怎么试

1. **饮水记录**。保留 NativeWaterTracker 的水杯表现，先让模型选择目标值、快捷杯量和数据绑定。组件负责左右内边距、字号和换行。用户点“喝了 250 ml”时，宿主校验杯量、生成时间、写入 SQLite 并刷新今日总量和周趋势。
2. **记账**。用金额输入、分类选择、日期、确认按钮、最近记录和分类统计拼出第二个场景。关键验收是复用相同渲染器和表单组件，只添加记账的业务动作与数据处理。金额和汇总由宿主计算。
3. **接入判断**。在鸿蒙模拟器上验证中文长文本和两侧留白、键盘遮挡、滚动、重复点击、关闭重开后数据恢复，以及数据更新时保留输入。模型输出先经过现有类型和大小限制，再检查引用、绑定路径和允许的动作。无法渲染时保留文本摘要。若两个场景都能复用，再扩大组件范围。

[Google A2UI](https://github.com/google/A2UI) 可用于界面与数据分开更新，[json-render](https://github.com/vercel-labs/json-render) 可参考组件清单和本地实现映射。需要兼容已有 [OpenUI](https://github.com/thesysdev/openui) 内容时保留其 WebView 路径。更多跨框架对比见[生成式 UI 补充笔记](findings_genui.md)。
