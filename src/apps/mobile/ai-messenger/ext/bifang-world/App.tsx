import { mount, safeArea, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Cabin } from "./Cabin";

function Preview() {
  const near = signal(false);
  const night = signal(false);
  const sleeping = signal(false);
  const mood = signal("idle");
  const delivered = signal(false);
  const cue = signal<{ seq: number; kind: "deliver" | "check"; color: string } | null>(null);
  const actions = [
    ["running", "翻资料"], ["awaiting", "等确认"], ["deliver", "送交付"], ["check", "摘便签"],
  ] as const;
  function preview(key: typeof actions[number][0]) {
    sleeping.set(false);
    if (key === "deliver" || key === "check") {
      near.set(false);
      mood.set("idle");
      if (key === "deliver") delivered.set(true);
      cue.set({ seq: (cue()?.seq ?? 0) + 1, kind: key, color: "amber" });
    } else mood.set(key === mood() ? "idle" : key);
  }
  const cards = ["board", "code", "star", "grid"];
  const lights = ["quiet", "online", "busy", "waiting"];
  const card = signal(0);
  const light = signal(0);
  const touches = signal(0);
  const ready = signal(false);
  const ink = () => night() ? "#F9ECD3" : "#203D38";
  const paper = () => night() ? "#263044" : "#FAF7EF";
  const stroke = () => night() ? "#3E485B" : "#D7D1C4";
  const pet = () => {
    sleeping.set(false);
    touches.set(touches() + 1);
  };
  return <View style={{ flex: 1, backgroundColor: "#E0DDD3" }}>
    <Cabin near={near()} night={night()} sleeping={sleeping()} pet={touches()} mood={mood()} cue={cue()}
      room={{ period: night() ? "night" : "afternoon", theme: "warm-wood", day: new Date().getDate(),
        radio: lights[light()], cartridge: cards[card()], weekday: new Date().getDay(), notes: [], delivered: delivered(), bedtime: night() }}
      onInteract={target => {
        if (target === "radio") light.set((light() + 1) % lights.length);
        else if (target === "cartridge") card.set((card() + 1) % cards.length);
        else pet();
      }}
      onPet={pet} onReady={() => ready.set(true)} />
    <View style={{
      position: "absolute", top: safeArea().top + 14, left: 20, right: 20,
      flexDirection: "row", justifyContent: "space-between", alignItems: "center", pointerEvents: "box-none",
    }}>
      <Text style={{ fontSize: 22, fontWeight: "700", color: ink() }}>毕方小屋</Text>
      <Button testID="change-light" onPress={() => night.set(!night())}
        style={{ backgroundColor: paper(), borderRadius: 24, paddingVertical: 11, paddingHorizontal: 18 }}>
        <Text style={{ color: ink(), fontWeight: "600", fontSize: 14 }}>{night() ? "切到午后" : "切到夜晚"}</Text>
      </Button>
    </View>
    <View style={{ position: "absolute", left: 20, right: 20, bottom: Math.max(18, safeArea().bottom) + 82,
      flexDirection: "row", gap: 6 }}>
      {actions.map(([key, label]) => <Button testID={"demo-" + key} onPress={() => preview(key)}
        style={{ flex: 1, backgroundColor: mood() === key ? "#16655B" : paper(), borderRadius: 22,
          minHeight: 44, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: mood() === key ? "#FFFFFF" : ink() }}>{label}</Text>
      </Button>)}
    </View>
    <View style={{
      position: "absolute", left: 20, right: 20, bottom: Math.max(18, safeArea().bottom) + 10,
      backgroundColor: paper(), borderRadius: 28, flexDirection: "row", gap: 6, padding: 7,
      borderWidth: 1, borderColor: stroke(), alignItems: "center",
    }}>
      <Button testID="change-camera" accessibilityLabel={near() ? "看小屋" : "看毕方"} onPress={() => near.set(!near())}
        style={{ flex: 1, paddingVertical: 13, alignItems: "center" }}>
        <Text style={{ color: ink(), fontSize: 15, fontWeight: "600" }}>{near() ? "看小屋" : "看毕方"}</Text>
      </Button>
      <Button testID="pet" onPress={pet} activeStyle={{ opacity: 0.74 }}
        style={{ backgroundColor: "#16655B", borderRadius: 22, flex: 1.35, paddingVertical: 13, alignItems: "center" }}>
        <Text style={{ color: "#FFFBF1", fontWeight: "700", fontSize: 15 }}>{ready() ? "摸摸头" : "准备中…"}</Text>
      </Button>
      <Button testID="rest" onPress={() => { mood.set("idle"); sleeping.set(!sleeping()); }}
        style={{ flex: 1, paddingVertical: 13, alignItems: "center" }}>
        <Text style={{ color: ink(), fontWeight: "600", fontSize: 15 }}>{sleeping() ? "叫醒它" : "打个盹"}</Text>
      </Button>
    </View>
  </View>;
}

mount(Preview);
