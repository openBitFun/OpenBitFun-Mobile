import { mount } from "nsh";
import AppShell from "../AppShell";
import { applySpeechEvent, speechSource } from "../store";

// Exercise the production composer without requesting permissions or recording
// on the simulator. An old recognizer can still deliver results after stop.
const phrase = "明早帮我看看 GitHub 上新合入的改动";
const levels = [0, .08, .28, .55, .85, .52, .13, .24, .02, 0, .04, .42, .66, .32, .58, .9, .61, .18, .08, 0];
let index = 0;
speechSource.level = () => levels[index++ % levels.length];
speechSource.start = async sessionId => {
  const event = { type: "speech_state" as const, session_id: sessionId, active: true, is_final: false };
  if (sessionId === 3) throw new Error("未获得麦克风权限，请在 iPhone 设置中允许毕方使用麦克风。");
  setTimeout(() => applySpeechEvent({ ...event, transcript: phrase }), 200);
  if (sessionId === 2) applySpeechEvent({ ...event, session_id: 1, is_final: true, active: false, transcript: "过期结果" });
};
speechSource.stop = () => "";
mount(AppShell);
