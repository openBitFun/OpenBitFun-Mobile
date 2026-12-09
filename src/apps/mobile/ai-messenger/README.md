# OpenBitFun Mobile · 毕方

独立的 NSH 手机交互原型。默认打开和毕方的私人对话。可以把一件事带到与人的消息里，再回到毕方继续跟进。手机上的现有 OpenBitFun Remote Controller 单独维护。

## 两分钟试用

1. 在「对话」点「帮我约小林看展」。选下午，或补一句「下午，上午有私事」。毕方按这次的时间拟邀请。可以选择把看展时段记作以后也适用的偏好。
2. 打开邀请预览，检查收件人和正文。先试一次取消，再编辑正文并确认分享；打开和小林的会话，核对实际出现的文字。
3. 点「模拟小林回复」。留在两人会话可以看原话，回到毕方可以接着商量；从「此刻」也能找回进度。打开过往会话或重启之后再检验一次。
4. 在右上角打开「我的毕方」，查看偏好的来源或点「忘掉」。结束本轮跟进后再约一次，观察新建议是否仍沿用以前的时段。

看展还在草稿里时，可以点「先聊别的」，稍后从「此刻」接着商量。也可以换一件自己的事。在私人对话里写下一句想法，点「把这句留作备忘」，再到「此刻 → 我的备忘」查看或删除。

工作场景在「会话 → 手机端评审 / 鸿蒙 NSH 适配」和「此刻 → 设备与 OpenBitFun 会话」。可以从私人聊天输入框的「＋」手动建任务，从设备会话进入只读检查或授权委托，再回到来源查看结果。云端执行在 v1 范围之外。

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

HarmonyOS / OpenHarmony（ArkUI, API 20+）可使用社区扩展：

```sh
nsh add nsh-platform-harmonyos
nsh run . --target harmonyos
```

[HarmonyOS 平台扩展](https://github.com/huacnlee/nsh-platform-harmonyos)

## 数据和演示范围

看展流程是确定性的本机交互。小林是演示联系人，回信由演示按钮触发；应用没有把消息投递给真实用户。主对话和专题可以记录自由文本。自由对话模型、跨账号 IM、系统通知、日历写入和连接真实电脑仍待接入。

NSH Storage 在当前应用保存对话、约定进度、已确认的记忆和演示任务状态。重开会回到私人主对话；本机存档不包含未发送的输入草稿。设备和运行状态均为演示数据。「我的毕方」里的重置操作会清除本次演示记录。

[产品方案](../docs/ai-messenger/README.md) · [验收路径](../docs/ai-messenger/PROTOTYPE_PLAN.md)
