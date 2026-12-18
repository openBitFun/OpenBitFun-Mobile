import { mount } from "nsh";
import { View } from "nsh";
import { MiniAppMessageCard } from "../components/MiniAppMessageCard";

function MiniAppCards() {
  return <View class="gap-4 p-5">
    <MiniAppMessageCard conversationId="primary" card={{ appId: "ready-app", title: "旅行清单", description: "可持续编辑的原生页面", revision: 2, phase: "ready" }}/>
    <MiniAppMessageCard conversationId="primary" card={{ appId: "checking-app", title: "饮水记录", description: "正在检查布局", revision: 1, phase: "checking" }}/>
    <MiniAppMessageCard conversationId="primary" card={{ appId: "repairing-app", title: "阅读计时", description: "正在修正", revision: 1, phase: "repairing", repairAttempt: 2, detail: "正在调整窄屏布局" }}/>
    <MiniAppMessageCard conversationId="primary" card={{ appId: "failed-app", title: "旧清单", description: "没有通过检查", revision: 1, phase: "failed", detail: "布局校验失败" }}/>
  </View>;
}

mount(MiniAppCards);
