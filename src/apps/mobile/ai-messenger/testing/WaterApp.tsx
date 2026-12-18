import { host, mount, signal } from "nsh";
import { NativeWaterTracker } from "../components/NativeWaterTracker";

function WaterApp() {
  const json = signal("{}");
  const source = JSON.stringify({
    version: 1, goalMl: 1800, cupsMl: [150, 300, 500], sections: host.params?.["sections"],
  });
  return <NativeWaterTracker title="每日饮水" source={source}
    stateJson={json()} onSave={async next => { json.set(next); }}/>;
}
mount(WaterApp);
