import { Canvas, Path2D, token } from "nsh";

const paths = {
  filter: "M3 6h18M6 12h12M9 18h6",
  cartridge: "M4 5h13l3 3v12H4V5Zm4 0v7h8V5M8 17h8M6 2h10",
  radio: "M3 8h18v12H3V8Zm1 0 14-6M8.5 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM15 12h3M15 16h3",
  chat: "M20.5 11.3c0 4.3-3.8 7.5-8.6 7.5-1.3 0-2.6-.2-3.7-.7L4 20l1.2-4c-1.2-1.3-1.8-2.9-1.8-4.7 0-4.3 3.8-7.5 8.5-7.5s8.6 3.2 8.6 7.5Z",
  now: "M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9-1.9 4.6-1.9-4.6-4.6-1.9 4.6-1.9L12 3.5ZM18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z",
  topic: "M9 4 6 20M17 4l-3 16M4 9h16M3 15h16",
  people: "M12 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM2 20c.5-4 2.8-6 6.5-6s6 2 6.5 6M15 5a3.5 3.5 0 0 1 0 6.5M17 14c3 .6 4.5 2.5 5 6",
  person: "M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4.5 20c.5-4 3.1-6 7.5-6s7 2 7.5 6",
  check: "M4 12l5 5L20 6",
  down: "M5 9l7 7 7-7",
  up: "M5 15l7-7 7 7",
  back: "M15 6l-6 6 6 6",
  chevron: "M9 6l6 6-6 6",
  menu: "M4.5 7.5h15M4.5 12h15M4.5 16.5h15",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  send: "M12 19V5m-6 6 6-6 6 6",
  close: "m7 7 10 10M17 7 7 17",
  walk: "M14 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5 13l2-4 5-2 3.5 5 3.5 1M12 7l-2 7 4 2.5 2 5M10 14l-2 4-4 3",
  stop: "M6 6h12v12H6Z",
  laptop: "M4.5 6.5A1.5 1.5 0 0 1 6 5h12a1.5 1.5 0 0 1 1.5 1.5v8.5h-15V6.5ZM2.5 17.5h19",
  shield: "M12 3.5l7 2.8v5.2c0 4.4-2.9 7.5-7 9-4.1-1.5-7-4.6-7-9V6.3l7-2.8Z",
  clock: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 7.5v4.5l3 1.8",
  doc: "M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1ZM14 3.5V8h4M9 12h6M9 15.5h4.5",
  memory: "M6.5 4.5h11a1 1 0 0 1 1 1V20l-6.5-3.8L5.5 20V5.5a1 1 0 0 1 1-1Z",
  zoomIn: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21M7.5 10.5h6M10.5 7.5v6",
  zoomOut: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21M7.5 10.5h6",
  palette: "M12 3.5a8.5 8.5 0 1 0 0 17h1.4a2.1 2.1 0 0 0 1.6-3.4 2.1 2.1 0 0 1 1.6-3.4h1.9A2 2 0 0 0 20.5 11.7 8.5 8.5 0 0 0 12 3.5ZM8.5 10.5h.01M11.5 8h.01M15 9.5h.01",
  bell: "M18 15.5V11a6 6 0 1 0-12 0v4.5L4.5 17.5h15L18 15.5ZM10 20a2 2 0 0 0 4 0",
  cpu: "M7.5 7.5h9v9h-9v-9ZM9.5 3.5v2M14.5 3.5v2M9.5 18.5v2M14.5 18.5v2M3.5 9.5h2M3.5 14.5h2M18.5 9.5h2M18.5 14.5h2",
  alert: "M12 4L3.5 19h17L12 4ZM12 9.5v4.5M12 16.5h.01",
  paperclip: "M15.5 7.5l-6.4 6.4a2.2 2.2 0 1 0 3.1 3.1l7.1-7.1a4 4 0 1 0-5.7-5.7L6.2 11.6a5.8 5.8 0 0 0 8.2 8.2l6.1-6.1",
  link: "M10 14a4 4 0 0 1 0-5.7l2.3-2.3a4 4 0 0 1 5.7 5.7l-1.3 1.3M14 10a4 4 0 0 1 0 5.7L11.7 18a4 4 0 1 1-5.7-5.7l1.3-1.3",
  calendar: "M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 17.5v-11ZM8 3.5V6M16 3.5V6M5 9.5h14",
  image: "M4.5 6.5A2 2 0 0 1 6.5 4.5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11ZM9 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5.5 17l4.2-4.2a1 1 0 0 1 1.4 0l2.1 2.1a1 1 0 0 0 1.4 0l1.9-1.9a1 1 0 0 1 1.4 0L19 14.5",
  waveform: "M4 10v4M8 6v12M12 3v18M16 8v8M20 10v4",
  mic: "M12 4a3 3 0 0 0-3 3v4.5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3ZM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5M9 20.5h6",
  copy: "M9 9h9.5A1.5 1.5 0 0 1 20 10.5v9a1.5 1.5 0 0 1-1.5 1.5H9A1.5 1.5 0 0 1 7.5 19.5v-9A1.5 1.5 0 0 1 9 9ZM5.5 15H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 3h9a1.5 1.5 0 0 1 1.5 1.5V5",
  search: "M10.8 18.5a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4ZM16 16l4 4",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4.5V11h-6.5",
  edit: "M15.5 5.5l3 3L8.5 18.5H5.5v-3L15.5 5.5ZM13.5 7.5l3 3",
  trash: "M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5L17.5 7M10 11v6M14 11v6",
  apps: "M4.5 5.5A1.5 1.5 0 0 1 6 4h3.5A1.5 1.5 0 0 1 11 5.5V9a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 9V5.5ZM13 5.5A1.5 1.5 0 0 1 14.5 4H18a1.5 1.5 0 0 1 1.5 1.5V9A1.5 1.5 0 0 1 18 10.5h-3.5A1.5 1.5 0 0 1 13 9V5.5ZM4.5 14.5A1.5 1.5 0 0 1 6 13h3.5a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18v-3.5ZM13 14.5A1.5 1.5 0 0 1 14.5 13H18a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5h-3.5A1.5 1.5 0 0 1 13 18v-3.5Z",
  grid: "M4.5 5.5A1.5 1.5 0 0 1 6 4h4v6H4.5V5.5ZM14 4h4a1.5 1.5 0 0 1 1.5 1.5V10H14V4ZM4.5 14H10v6H6a1.5 1.5 0 0 1-1.5-1.5V14ZM14 14h5.5v4.5A1.5 1.5 0 0 1 18 20h-4v-6Z",
  cards: "M7 6.5A1.5 1.5 0 0 1 8.5 5h9A1.5 1.5 0 0 1 19 6.5v10a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 7 16.5v-10ZM5 8.5v9A1.5 1.5 0 0 0 6.5 19H15",
  eyeOff: "M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12ZM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM4.5 4.5l15 15",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  pin: "M9 4.5h6l-1 5 3 3v1.5H7V12.5l3-3-1-5ZM12 14v6",
  server: "M5 4.5h14v5H5v-5ZM5 14.5h14v5H5v-5ZM8 7h.01M8 17h.01",
  mail: "M4 6.5A2 2 0 0 1 6 4.5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-11ZM5 6l7 5.5L19 6",
  map: "M3 5.5 9 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21ZM9 3v15.5M15 5.5V21",
  home: "M3.5 10.5 12 3.5l8.5 7V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19v-8.5ZM9.5 20.5v-6h5v6",
  phone: "M8.5 3.5h7A1.5 1.5 0 0 1 17 5v14a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19V5a1.5 1.5 0 0 1 1.5-1.5ZM11.5 17.5h1",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  leaf: "M19 5c-6.5 0-11 3.2-12.5 8.5-.6 2-.3 4 .5 5.5 1.5.8 3.5 1.1 5.5.5C17.8 18 19 13.5 19 5ZM5 19c2.5-2.5 5.5-5 9-6.5",
} as const;

export type IconName = keyof typeof paths;
export type IconTone = "default" | "inverted" | "muted" | "link" | "warning" | "danger" | "accent" | "subtle" | "tint";

const TONE_TOKEN = {
  default: "foreground",
  inverted: "primary-foreground",
  muted: "muted-foreground",
  link: "obf-link",
  warning: "obf-warning-ink",
  danger: "destructive",
  accent: "accent-foreground",
  subtle: "im-muted",
  tint: "im-tint",
} as const;

export function ControlIcon(p: { name: IconName; size?: number; inverted?: boolean; tone?: IconTone; selected?: boolean }) {
  const size = p.size ?? 22;
  const resolvedTone = (): IconTone => p.tone ?? (p.inverted ? "inverted" : "default");
  return <Canvas style={{ width: size, height: size, pointerEvents: "none" }} draw={(cx, bounds) => {
    cx.scale(bounds.width / 24, bounds.height / 24);
    const ink = token(TONE_TOKEN[resolvedTone()]);
    const path = new Path2D(paths[p.name]);
    cx.strokeStyle = ink;
    cx.fillStyle = ink;
    cx.lineWidth = 1.85;
    cx.lineJoin = "round";
    cx.lineCap = "round";
    if (p.name === "more") {
      for (const x of [6, 12, 18]) {
        cx.beginPath();
        cx.arc(x, 12, 1.6, 0, Math.PI * 2);
        cx.fill();
      }
      return;
    }
    if (p.selected && p.name === "chat") {
      cx.fill(path);
      cx.stroke(path);
      cx.fillStyle = token("im-surface");
      for (const x of [7.75, 12, 16.25]) {
        cx.beginPath();
        cx.arc(x, 11.5, 1.12, 0, Math.PI * 2);
        cx.fill();
      }
      return;
    }
    if (p.selected && (p.name === "people" || p.name === "person")) {
      cx.fill(new Path2D("M4.5 20C5 10.5 19 10.5 19.5 20Q12 22 4.5 20Z M16.4 7.5a4.4 4.4 0 1 1-8.8 0a4.4 4.4 0 1 1 8.8 0Z"));
      if (p.name === "people") {
        cx.fill(new Path2D("M2 18Q2 13 7 13Q4 15 3 19Z M17 13Q22 13 22 18L21 19Q20 15 17 13Z M6.1 6Q2 6 3 10Q4 13 7.8 11.5Q5.5 9.5 6.1 6Z M17.9 6Q22 6 21 10Q20 13 16.2 11.5Q18.5 9.5 17.9 6Z"));
      }
      return;
    }
    if (p.selected && p.name === "now") cx.fill(path);
    if (p.name === "stop") cx.fill(path);
    else cx.stroke(path);
  }}/>;
}
