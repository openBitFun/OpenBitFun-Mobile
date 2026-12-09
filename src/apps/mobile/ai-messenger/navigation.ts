import { createNavStack } from "nsh/base";
import { dispatch } from "./store";

export type Route =
  | { name: "home" }
  | { name: "conversation"; id: string }
  | { name: "agents" }
  | { name: "agent"; id: string }
  | { name: "new_topic" }
  | { name: "new_group" }
  | { name: "new_task"; conversationId: string }
  | { name: "task"; id: string }
  | { name: "artifact"; id: string };

export const navigation = createNavStack<Route>([{ name: "home" }]);

export function openConversation(id: string) {
  dispatch({ type: "mark_read", conversationId: id });
  const stack = navigation.routes();
  const top = stack[stack.length - 1];
  if (top?.name === "conversation" && top.id === id) return;
  if (stack.length === 1 && top?.name === "home") {
    navigation.push({ name: "conversation", id });
    return;
  }
  navigation.setRoutes([{ name: "home" }, { name: "conversation", id }]);
}
