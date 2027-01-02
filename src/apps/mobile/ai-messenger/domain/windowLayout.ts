// Use the current window, including after a fold or rotation. A wide phone
// in landscape has room for columns horizontally but not for a full-height UI.
export function windowLayout(size: { width: number; height: number }) {
  const shortLandscape = size.width > size.height && size.height < 540;
  const sidebarWidth = size.width >= 760 && size.height >= 540
    ? Math.min(388, Math.max(320, Math.round(size.width * 0.39))) : 0;
  return { shortLandscape, sidebarWidth };
}
