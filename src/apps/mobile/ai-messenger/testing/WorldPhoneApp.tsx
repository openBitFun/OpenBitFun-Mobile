import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import { createPhoneTransition, PhoneOverlay } from "../components/PhoneOverlay";
import type { PhoneTabKey } from "../store";
import type { CommunityTabKey } from "../components/CommunitySheet";
import { Copy } from "../ui";

function WorldPhonePreview() {
  const phone = createPhoneTransition();
  const tab = signal<PhoneTabKey>("im");
  const communityTab = signal<CommunityTabKey>("lobby");
  // Drive the GPU frame events explicitly so slow and missing frames are testable.
  return <View class="flex-1">
    {phone.phase() === "closed" ? (
      <View>
        <Button testID="open-phone" onPress={() => phone.open(true)}><Copy>手机</Copy></Button>
        <Button testID="instant-phone" onPress={() => phone.open(false)}><Copy>减少动态效果</Copy></Button>
      </View>
    ) : null}
    {phone.phase() === "raising" ? (
      <Button testID="phone-ready" onPress={phone.ready}><Copy>亮屏</Copy></Button>
    ) : null}
    {phone.phase() === "lowering" ? (
      <Button testID="phone-closed" onPress={phone.closed}><Copy>收起</Copy></Button>
    ) : null}
    <PhoneOverlay
      phase={phone.phase()}
      tab={tab()}
      communityTab={communityTab()}
      chatSpace="lobby"
      clock={0}
      onTabChange={next => tab.set(next)}
      onCommunityTabChange={next => communityTab.set(next)}
      onChatSpaceChange={() => {}}
      onLocateAgent={() => {}}
      onOpenGuestbook={() => {}}
      onClose={() => phone.close(true)}
    />
  </View>;
}

mount(WorldPhonePreview);
