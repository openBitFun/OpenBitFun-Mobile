# OpenBitFun Mobile · 毕方

独立的 NSH 手机交互原型（与现有的 OpenBitFun Remote Controller 是两款独立产品）。以**原生站内 IM + 同一只长期私人助理（毕方）**为核心：默认打开和毕方的私人对话，需要找人办事时直接在站内单聊发出用户确认的正文，再回到毕方继续跟进。账号下已连接的电脑只用于给毕方提供跨设备感知与受托执行，用户不在这里手动操作远端终端或文件。

## 两分钟试用

1. 直接问毕方「昨晚 Mac 上那个回归怎么样了？」。它会带出公司 MacBook Pro 的 iOS 截图回归记录和来源入口。设备离线时会说明只能参考既有记录。这条私人查询没有收件人。
2. 打开左上「会话 → 陈工」，试试直接回话，或者点「昨天那个深色模式问题修好了吗？」这条来信，选择「引用这条消息，私下问毕方」。在毕方的回答里打开来源，核对后返回。
3. 点「拟一句回给陈工」，改字后先取消一次。再确认发送一份新草稿，在陈工的会话里核对正文。私下补充和设备日志留在来源会话。
4. 在私人对话里随手写下另一件事。点这条消息或长按历史消息，可以留作备忘，或者把原话整理成待确认的任务提案。备忘在「此刻」查看，提案经确认才会产生执行任务。

初次打开也可以点「帮我约小林看展」，私下商量时间并选择是否记住偏好。已开始聊天后，从「此刻 → 我的约定」仍可进入。右上「我的毕方」可以改颜色和材质；重开后会恢复。设备与工作专题在「此刻」和会话抽屉里，私人对话顶部只有在受托工作有可处理的授权时才出现入口。云端执行留待后续版本。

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

看展和核对 Mac 回归都在本机演示。小林与陈工是演示联系人。小林的回信由演示按钮触发，陈工的来信属于预置样例。主对话和专题可以记录自由文本。自由对话模型、跨账号 IM、系统通知、日历写入和连接真实电脑仍待接入。

NSH Storage 在当前应用保存对话、约定进度、已确认的记忆、毕方装扮和演示任务状态。重开会回到私人主对话；本机存档不包含未发送的输入草稿。设备和运行状态均为演示数据。「我的毕方」里的重置操作会清除本次演示记录。

[产品方案](../docs/ai-messenger/README.md) · [验收路径](../docs/ai-messenger/PROTOTYPE_PLAN.md)
