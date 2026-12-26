import { days, nextCheck, sources, type BriefingPlan } from "../domain/briefing";
import type { ConnectorSession } from "../runtime/host";
import { navigation } from "../navigation";
import { ListGroup, ListRow } from "../ui";

export function BriefingRow(p: { session: ConnectorSession; plan: BriefingPlan }) {
  return <ListGroup title="定时任务">
    <ListRow testID="open-briefing" title="晨报" divider={false}
      subtitle={days[p.plan.days] + " · " + sources[p.plan.source]} value={nextCheck(p.plan)}
      onPress={() => navigation.push({ name: "briefing", session: p.session })}/>
  </ListGroup>;
}
