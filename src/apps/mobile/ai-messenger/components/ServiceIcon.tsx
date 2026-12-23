import { Image, View } from "nsh";
import github from "../assets/services/github.svg";
import gmail from "../assets/services/gmail.png";
import type { PluginIntent } from "../domain/plugins";

// GitHub's mark-github-24 (Primer Octicons) and Google's Gmail product mark
// https://www.gstatic.com/images/branding/product/2x/gmail_2020q4_96dp.png
export function ServiceIcon(p: { service: PluginIntent; large?: boolean }) {
  const size = p.large ? 72 : 40;
  const google = p.service === "gmail";
  const mark = size * (google ? 0.84 : 0.66);
  return <View class={`items-center justify-center shrink-0 ${google ? "bg-white border border-separator" : "bg-black"}`}
    style={{ width: size, height: size, borderRadius: size * 0.24, borderCurve: "continuous" }}>
    <Image src={google ? gmail : github} style={{ width: mark, height: mark, objectFit: "contain" }}/>
  </View>;
}
