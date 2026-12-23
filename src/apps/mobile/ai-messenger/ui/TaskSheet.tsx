import { platform, windowSize, Scroll, View, type JSX } from "nsh";
import { Dialog, Sheet } from "nsh/base";

export function TaskSheet(p: {
  open: boolean; title: string; close: () => void; large?: boolean; children?: JSX.Element;
}) {
  if (platform.os === "ios") return <Dialog presentation="pageSheet" open={p.open}
    accessibilityLabel={p.title} detents={p.large ? ["large"] : ["medium", "large"]} grabber
    class="flex-1 bg-grouped" onOpenChange={e => { if (!e.open) p.close(); }}>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="pt-3 pb-[env(safe-area-inset-bottom)]">
      {p.children}
    </Scroll>
  </Dialog>;
  return <Sheet open={p.open} side="bottom" closeOnSwipe accessibilityLabel={p.title}
    onOpenChange={e => { if (!e.open) p.close(); }} backdropClass="android:bg-black/35" popupClass="bg-card rounded-t-3xl">
    <View style={{ maxHeight: windowSize().height * 0.9 }}><Scroll keyboardShouldPersistTaps="handled">{p.children}</Scroll></View>
  </Sheet>;
}
