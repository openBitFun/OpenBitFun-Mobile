import { mount, View, signal } from "nsh";
import { Button } from "nsh/base";
import AppShell from "../AppShell";
import { activeTab, reminderRevision, skippedLogin } from "../store";
import { reminderSource } from "../components/LocalReminders";
import { Copy } from "../ui";

const text = "和设计同事核对这一版的发布说明，带上昨天整理的反馈";
let failed = true;
let cancelled = false;
let scheduled = false;
let cancelAttempts = 0;
reminderSource.pending = async () => {
  if (failed) { failed = false; throw new Error("fixture"); }
  return JSON.stringify(scheduled && !cancelled ? [{ id: "review", text, dueAt: Date.now() + 3600000 }] : []);
};
reminderSource.cancel = id => {
  if (id !== "review" || !cancelAttempts++) throw new Error("fixture");
  cancelled = true;
};

function ReminderApp() {
  skippedLogin.set(true);
  activeTab.set("此刻");
  const installed = signal(false);
  return <View class="flex-1">
    <AppShell/>
    {!installed() ? <Button testID="scheduled" class="absolute right-4 bottom-32 min-h-11" onPress={() => {
      installed.set(true);
      scheduled = true;
      reminderRevision.set(reminderRevision() + 1);
    }}><Copy>注入本机提醒</Copy></Button> : null}
  </View>;
}
mount(ReminderApp);
