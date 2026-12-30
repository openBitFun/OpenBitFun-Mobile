// Run after NSH generates the standalone project and before hvigor signs the HAP.
import { copyFileSync,readFileSync,writeFileSync } from "node:fs"
import { join } from "node:path"

const root=process.argv[2]
if (!root) throw new Error("Pass the NSH-generated HarmonyOS project directory")
const dir=join(root,"entry/src/main/ets/entryability")
const entry=join(dir,"EntryAbility.ets")
let source=readFileSync(entry,"utf8")
if (!source.includes('from "./RemotePush"')) {
  for (const [pattern, replacement] of [
    ["export default class EntryAbility extends UIAbility {",`import { RemotePush } from "./RemotePush";
export default class EntryAbility extends UIAbility {
  private remotePush: RemotePush = new RemotePush();
  onDestroy(): void { this.remotePush.stop(); }`],
    ["onCreate(want: Want): void {",`onCreate(want: Want): void {
    this.remotePush.start(this);
    this.remotePush.press(want);`],
    ["onNewWant(want: Want): void {",`onNewWant(want: Want): void {
    this.remotePush.press(want);`],
  ]) {
    if (source.split(pattern).length!==2) throw new Error("Unknown NSH EntryAbility template")
    source=source.replace(pattern,replacement)
  }
  writeFileSync(entry,source)
}
copyFileSync(new URL("./RemotePush.ets",import.meta.url),join(dir,"RemotePush.ets"))
