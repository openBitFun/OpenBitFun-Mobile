import { createNavStack } from "nsh/base";

export type Route =
  | { name: "home" }
  | { name: "conversation"; id: string }
  | { name: "agents" }
  | { name: "agent"; id: string }
  | { name: "new_group" }
  | { name: "new_task"; conversationId: string }
  | { name: "task"; id: string }
  | { name: "artifact"; id: string };

export const navigation = createNavStack<Route>([{ name: "home" }]);
