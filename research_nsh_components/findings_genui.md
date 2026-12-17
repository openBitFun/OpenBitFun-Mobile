# OpenBitFun Mobile 的生成式 UI 组件选型

以下比较四个上游项目的架构和移动交互。另有第三方 [a2ui-nsh](https://github.com/yerlytech/a2ui-nsh) 已实现 NSH 渲染，项目同版 CLI 的构建和无界面交互验证见[选型报告](research_report.md)。HarmonyOS 设备表现待验证。

| GitHub 一手来源 | 可核对的示例与机制 | 对 NSH 的价值和移植成本 |
| --- | --- | --- |
| [vercel-labs/json-render](https://github.com/vercel-labs/json-render/blob/main/README.md#build-a-ui) | 示例用 `Card` 包含 `Button`，通过 `root`、`elements` 和子节点 ID 组织 JSON。目录定义属性，注册表映射到组件，按钮发出 `press`。另有 React Native 渲染器。 | 最适合首版。服务端生成并校验受限 JSON，客户端按类型分派给已有 NSH 组件。React Native 和依赖 Tailwind 的 shadcn 实现都需要替换。 |
| [google/A2UI](https://github.com/google/A2UI/blob/main/README.md#architecture) | 协议核心维护界面和数据，框架适配层把它们映射到本地组件目录。文档列出 Flutter、SwiftUI、Jetpack Compose 等目标，并提供 [Composer](https://a2ui-project.github.io/composer/) 组合示例。 | 适合持续更新同一张卡片，例如保留用户已选日期，只刷新可选时段。若要兼容完整协议，还需处理目录版本、消息顺序、数据绑定与事件回传。 |
| [thesysdev/openui](https://github.com/thesysdev/openui/blob/main/README.md#why-openui-lang) | OpenUI Lang 支持流式输出，仓库用简单表格、图表、联系表单、设置面板等场景做对比。提供 [SwiftUI](https://github.com/thesysdev/openui/tree/main/packages/swift-lang) 和 [Jetpack Compose](https://github.com/thesysdev/openui/tree/main/packages/kotlin-lang) 适配。 | 可借鉴表单与图表的组合方式。若后端已使用该语言，建议在服务端转为移动端支持的 JSON 子集，避免端上另写增量语法解析器。 |
| [flutter/genui](https://github.com/flutter/genui/blob/main/README.md) | 商品轮播、复选框、滑块和订票表单展示了用户输入如何更新本地模型并回传给智能体。仓库已声明弃用，推荐迁移到 `a2ui_core`、`a2ui_agent`、`a2ui_flutter`。 | 参考移动交互和状态回传。Dart Widget 需要 Flutter 运行时。该仓库提到的 A2UI v0.9 与 NSH 0.9 是独立版本，不能据此推定兼容。 |

## 首版建议与验证场景

以“安排一次会议”为例，先用标题、候选时段列表、备注输入框和确认按钮组成卡片。用户选中时段后，刷新可用性时按稳定 ID 保留仍有效的选择。若原时段已失效，提示用户重选。点击确认后只回传约定的动作名、卡片 ID 与选中值，由宿主处理提交，完成后原位显示结果。

- `ui/` 复用文本、按钮、输入和选择控件，`components/` 组合会话卡片，`screens/` 持有选择、提交和重试状态，`domain/` 校验组件类型、属性、引用与动作。
- 首版可直接接收完整卡片数据。针对流式消息，等卡片通过校验再启用操作。遇到未知类型、缺失引用或循环引用时显示文本摘要，防止单张异常卡片影响整段会话。
- HarmonyOS 验证优先覆盖长中文换行、软键盘遮挡、刷新时输入保留和重复点击提交。后续根据实际需求再补轮播、日期选择与复杂图表。
