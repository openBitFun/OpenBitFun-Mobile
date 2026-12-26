import { mount } from "nsh";
import AppShell from "../AppShell";
import { hostSession } from "../runtime/host";

// Enter the same authenticated session without invoking iOS Password AutoFill
// for the test token. The test supplies every HTTP response.
mount(AppShell);
void hostSession.refresh(0, { address: "https://host.example.test", token: "test-only" });
