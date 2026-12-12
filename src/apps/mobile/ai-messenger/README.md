# OpenBitFun Mobile · 毕方

毕方的 NSH 手机端。进入工作区后，底部为「对话 / 此刻 / 我的」。产品边界见[产品方案](../docs/ai-messenger/README.md)，开发顺序见[个人助理路线图](../docs/ai-messenger/PERSONAL_AGENT_ROADMAP.md)。

## 两分钟试用

1. 首次打开可以登录 OpenBitFun 或先进入本地体验。在「我的 → 模型」核对模型连接，回到「对话」给毕方发一条消息。
2. 在私人对话中让毕方记住一条偏好，确认后去「我的」查看记忆。打开左上角会话列表可切换专题。
3. 已登录且有兼容在线主机时，可询问电脑会话进度并核对来源。站内单聊的跨账号收发需准备两个真实账号。

## 在新页面复用 UI

NSH 页面从 `../ui` 导入通用组件。页面持有状态并处理回调。例如，新建任务页把表单校验结果传给提交按钮。

```tsx
import { Action, FormField } from "../ui";

<>
  <FormField label="任务名称" value={title()} onChange={value => title.set(value)}/>
  <Action variant="primary" title="交给毕方" disabled={!canCreate()} onPress={create}/>
</>
```

| 位置 | 职责 |
| --- | --- |
| `ui/` | `Copy`、`ControlIcon` 提供文字和图标。`Action`、`FormField`、`ListRow`、`SegmentedControl`、`PageHeader`、`Feedback` 提供操作、输入、导航和反馈。助理对话和站内单聊共用 `MessageComposer`；页面传入收件人、草稿和可用操作。组件使用 NSH 控件和主题语义色，通过属性接收内容、状态和事件。 |
| `components/` | 用通用组件组合业务界面。比如欢迎页和账号页共用 `PendingLoginPanel`，任务卡和详情共用 `TaskStatusBadge`。 |
| `screens/` | 页面读取业务状态、调用导航、处理键盘和触觉反馈。`Home` 管理主导航、侧栏和会话草稿，三个标签页各自负责内容。 |

表单的 `testID` 会传给实际输入框，按钮的 `testID` 会传给可点按的控件。新增页面可以直接用这些标识编写模拟器交互用例。浅色和深色使用同一组语义色名称，映射见 [NSH 主题](theme/openbitfun.json)。

## 运行与检查

使用 NSH 0.8.1。从仓库根目录进入原型：

```sh
cd src/apps/mobile/ai-messenger
nsh check .
nsh run . --target web
```

运行领域和主题用例需要 Node.js 22.12 或以上版本：

```sh
node --experimental-strip-types --test domain/*.test.ts
node --test theme/tokens.test.mjs
nsh build
```

平台入口：

```sh
nsh package . --target ios-simulator --run
nsh run . --target ios
nsh run . --target android
```

在 macOS 上可用以下命令重跑 UIKit 聊天用例。分支上的 Bifang iOS prototype 工作流还会安装独立模拟器包、终止并重启进程，验证看展进度和装扮。构建产物含模拟器用的应用包与界面截图。

```sh
mkdir -p .nsh/review
nsh test App.ios.test.tsx --target ios
```

HarmonyOS / OpenHarmony（ArkUI, API 20+）可使用社区扩展：

```sh
nsh add nsh-platform-harmonyos
nsh run . --target harmonyos
```

[HarmonyOS 平台扩展](https://github.com/huacnlee/nsh-platform-harmonyos)

## 数据和演示范围

正常启动使用干净状态。小林、陈工和固定交付文案属于演示用例。手机端已有 SDK 模型对话、记忆持久化、Relay 单聊和远端设备客户端；设备端能力与真实账号投递需要在线联测。Gmail、日历、周期执行和系统推送的交付进度见路线图。

[产品方案](../docs/ai-messenger/README.md) · [验收路径](../docs/ai-messenger/PROTOTYPE_PLAN.md)
