import { mount } from "nsh";
import AppShell from "../AppShell";
import { memoryPersistence } from "../store";

// Reject once on each path. The second attempt must address the same native row.
const { save, forget } = memoryPersistence;
let attempted = "";
let rejectedDelete = false;
memoryPersistence.save = async (item, conversationId) => {
  if (!attempted) {
    attempted = item.id;
    throw new Error("Injected save failure");
  }
  if (item.id !== attempted || conversationId !== "") throw new Error("Retry changed record");
  await new Promise<void>(resolve => setTimeout(resolve, 2000));
  await save(item, conversationId);
};
memoryPersistence.forget = async id => {
  if (!rejectedDelete) {
    rejectedDelete = true;
    throw new Error("Injected delete failure");
  }
  await forget(id);
};
mount(AppShell);
