import { mount, signal } from "nsh";
import { NativeUiApp } from "../components/NativeUiApp";
import { nativeUiLocalDay, shiftDay, type NativeUiPage } from "../domain/native-ui";

const departure = shiftDay(nativeUiLocalDay(), 5);
const page: NativeUiPage = {
  version: 1, look: "blueprint",
  fields: [
    { id: "day", label: "行程日期", kind: "date", default: departure },
    { id: "place", label: "地点", kind: "text", default: "", required: true },
    { id: "note", label: "提醒", kind: "text", default: "", required: false },
  ],
  collections: [{ id: "trips", label: "行程", fields: ["day", "place", "note"], dateField: "day" }],
  sections: [
    { id: "departure", type: "countdown", title: "距离出发", dateField: "day", detail: departure + "  ·  杭州东站" },
    { id: "packing", type: "checklist", title: "出发前", items: [
      { id: "ticket", label: "确认车票", detail: "提前 30 分钟到站" },
      { id: "hotel", label: "确认入住时间" }, { id: "power", label: "充电宝和数据线" },
    ] },
    { id: "plan", type: "timeline", title: "行程安排", collection: "trips", dateField: "day", titleField: "place", detailField: "note" },
    { id: "add", type: "entry_form", title: "添加行程", fields: ["day", "place", "note"], collection: "trips" },
    { id: "places", type: "record_list", title: "管理行程", collection: "trips", columns: [{ field: "place", label: "地点" }, { field: "day", label: "日期", kind: "date" }] },
  ],
};
function Trip() {
  const state = signal(JSON.stringify({ collections: { trips: [
    { day: departure, place: "西湖", note: "从断桥沿白堤步行" },
    { day: shiftDay(departure, 1), place: "龙井村", note: "上午去茶园" },
  ] } }));
  return <NativeUiApp standalone title="杭州周末" source={JSON.stringify(page)} stateJson={state()} onSave={async value => state.set(value)}/>;
}
mount(Trip);
