import { Canvas, Path2D, token } from "nsh";

const paths = {
  chat: "M20.5 11.3c0 4.3-3.8 7.5-8.6 7.5-1.3 0-2.6-.2-3.7-.7L4 20l1.2-4c-1.2-1.3-1.8-2.9-1.8-4.7 0-4.3 3.8-7.5 8.5-7.5s8.6 3.2 8.6 7.5Z",
  now: "M5 4h13a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 1-2ZM8 4v16m3-11h5m-5 4h4",
  topic: "M9 4 6 20M17 4l-3 16M4 9h16M3 15h16",
  person: "M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4.5 20c.5-4 3.1-6 7.5-6s7 2 7.5 6",
  check: "M4 12l5 5L20 6",
  down: "M5 9l7 7 7-7",
  plus: "M12 5v14M5 12h14",
  send: "M12 19V5m-6 6 6-6 6 6",
  close: "m7 7 10 10M17 7 7 17",
  stop: "M6 6h12v12H6Z",
} as const;

export function ControlIcon(p: { name: keyof typeof paths; size?: number; inverted?: boolean }) {
  const size = p.size ?? 22;
  return <Canvas style={{ width: size, height: size, pointerEvents: "none" }} draw={(cx, bounds) => {
    cx.scale(bounds.width / 24, bounds.height / 24);
    const ink = token(p.inverted ? "primary-foreground" : "foreground");
    const path = new Path2D(paths[p.name]);
    cx.strokeStyle = ink;
    cx.fillStyle = ink;
    cx.lineWidth = 1.8;
    cx.lineJoin = "round";
    cx.lineCap = "round";
    if (p.name === "stop") cx.fill(path);
    else cx.stroke(path);
  }}/>;
}
