import * as T from "three";

export const span = 5.5;

// A single sheet extends past both outer islands. Use vertex alpha to soften
// the edges in the web fallback. The native shader shades in world space.
export function passage() {
  const geometry = new T.PlaneGeometry(34, 13, 96, 36);
  const points = geometry.getAttribute("position");
  const colors = [];
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i);
    const depth = Math.cos(y * 2 + Math.sin(x)) * 0.04;
    const edge = Math.max(Math.abs(x) / 17, Math.abs(y) / 6.5);
    colors.push(0.45 + depth, 0.81 + depth, 0.78 + depth, 1 - T.MathUtils.smoothstep(edge, 0.55, 1));
  }
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
  const surface = new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false,
  }));
  surface.userData.mode = 30;
  surface.rotation.order = "YXZ";
  surface.rotation.y = Math.PI / 4;
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.18;
  return surface;
}
