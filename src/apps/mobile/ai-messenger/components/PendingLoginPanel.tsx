import { View } from "nsh";
import { Action, Copy } from "../ui";

type PendingLoginProps = {
  code?: string | null;
  showMethods?: boolean;
  onOpen: () => void;
  onCheck: () => void;
  onCancel: () => void;
};

export function PendingLoginPanel(p: PendingLoginProps) {
  return <View class="rounded-2xl bg-secondary p-4 gap-3">
    <View class="gap-1">
      <Copy size={14} bold>等待完成登录</Copy>
      {p.showMethods ? <Copy size={12} muted>支持 GitHub 账号或邮箱验证码</Copy> : null}
    </View>
    {p.code ? <Copy size={22} bold>{p.code}</Copy> : null}
    <View class="self-start">
      <Action variant="quiet" title="重新打开登录页" onPress={p.onOpen}/>
    </View>
    <View class="flex-row gap-2">
      <Action grow variant="primary" title="已完成登录" onPress={p.onCheck}/>
      <Action variant="quiet" title="取消" onPress={p.onCancel}/>
    </View>
  </View>;
}
