# OpenBitFun Mobile · 毕方

毕方的 NSH 手机端。启动后直接进入「消息」，底部为「消息 / 社区 / 此刻 / 我的」。产品边界见[产品方案](../docs/ai-messenger/README.md)，开发顺序见[个人助理路线图](../docs/ai-messenger/PERSONAL_AGENT_ROADMAP.md)。

## 两分钟试用

1. 在「消息」点置顶的「毕方」。可以先写草稿，连接模型或远端毕方后再发送。
2. 在私人对话中让毕方记住一条偏好，确认后去「我的」查看记忆。点消息页右上角的加号可新建专题或添加站内联系人。
3. 在「社区」登录后，可从消息列表进入大厅或搜索伙伴发私信。点搜索框右侧的筛选图标只看未读，再点一次恢复全部会话。打开列表不会将社区消息标为已读。站内单聊的跨账号收发需准备两个真实账号。
4. 点「消息」右上角的灯塔「小岛」进入 3D 场景，点场景里的「消息」返回列表。创建形象时也可以直接返回。
5. 在岛上点底部「聊天」进入社区大厅。点伙伴的发言气泡可引用回复，点人物或团子可发私信、在大厅 @TA 或托助理传话。点「展开」进入同一会话，文字草稿会保留。

岛上只展示最近 90 秒的大厅公开发言。私信只显示未读数量，点开后才能看到正文。查看人物卡不会清除未读。角色位置和举手机动作由本地场景根据社区状态与发言推算。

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
| `screens/` | 页面读取业务状态、调用导航、处理键盘和触觉反馈。`MessengerScreen` 管理会话列表、详情和底部标签。`WorldScreen` 按需启动 3D 场景。 |

表单的 `testID` 会传给实际输入框，按钮的 `testID` 会传给可点按的控件。新增页面可以直接用这些标识编写模拟器交互用例。浅色和深色使用同一组语义色名称，映射见 [NSH 主题](theme/openbitfun.json)。

## 运行与检查

使用 NSH CLI 0.10.0。从仓库根目录进入原型。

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

在 macOS 上可用以下命令验证消息首页、私信草稿和进出小岛的转场。

```sh
mkdir -p .nsh/review
nsh test WorldPhone.ios.test.tsx IslandQuickChat.ios.test.tsx --target ios
```

HarmonyOS / OpenHarmony（ArkUI, API 20+）可使用社区扩展：

```sh
nsh run . --target harmonyos
```

[HarmonyOS 平台扩展](https://github.com/huacnlee/nsh-platform-harmonyos)

## 数据和演示范围

正常启动使用干净状态。小林、陈工和固定交付文案属于演示用例。手机端已有 SDK 模型对话、记忆持久化、Relay 单聊和远端设备客户端。设备端能力与真实账号投递需要在线联测。

「我的 → 通知与数据」可设置私信、提及、助理和免打扰。系统通知需要主动开启。社区离线提醒还需要带推送宿主的安装包、有效登录和已启用对应通道的社区服务。未接通时保留本地提醒。构建与联调见[移动消息通知与社区离线推送](../docs/ai-messenger/IM_NOTIFICATIONS.md)。

[产品方案](../docs/ai-messenger/README.md) · [验收路径](../docs/ai-messenger/PROTOTYPE_PLAN.md)
