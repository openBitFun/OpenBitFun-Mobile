import { colorScheme, platform, reduceMotion, token, type ViewStyle } from "nsh";

// Android reports the SDK level. RuntimeShader is available from API 33.
// Keep the solid card classes on older devices and off the shader's surface.
export const hasAndroidGlass = platform.os === "android" && Number(platform.version) >= 33;

export function androidGlass(interactive = false): ViewStyle | undefined {
  if (!hasAndroidGlass) return undefined;
  const dark = colorScheme() === "dark";
  return {
    glassEffect: interactive && !reduceMotion() ? "regular interactive" : "regular",
    // NSH resolves theme colors to #RRGGBBAA. Replace the existing alpha.
    glassTintColor: token("card").slice(0, 7) + (dark ? "cc" : "26"),
    backdropFilter: "blur(16px)",
  };
}
