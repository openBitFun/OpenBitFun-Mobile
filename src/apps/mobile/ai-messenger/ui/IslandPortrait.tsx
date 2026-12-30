import { Canvas, Path2D, type CanvasRenderingContext2D } from "nsh";

// Draw in a 100 pt square so the same portraits work at both row and bubble size.
const residents = [
  ["penguin", "#BBDFF4", "#344F63"],
  ["rabbit", "#F4C9D0", "#FFFAF1"],
  ["bear", "#F7D8A5", "#B47547"],
  ["cat", "#CEDED6", "#4B5361"],
  ["panda", "#C8E8D3", "#FFF9EF"],
  ["fox", "#C0DFE9", "#F48345"],
  ["otter", "#E3D6F1", "#AE7860"],
  ["calico", "#FADBB2", "#FFF9ED"],
] as const;

function paint(cx: CanvasRenderingContext2D) {
  cx.lineCap = "round";
  cx.lineJoin = "round";
  return {
    fill(d: string, color: string) {
      cx.fillStyle = color;
      cx.fill(new Path2D(d));
    },
    line(d: string, color: string, width: number) {
      cx.strokeStyle = color;
      cx.lineWidth = width;
      cx.stroke(new Path2D(d));
    },
    oval(x: number, y: number, w: number, h: number, color: string, angle = 0) {
      cx.fillStyle = color;
      cx.beginPath();
      cx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
      cx.fill();
    },
  };
}

export function IslandPortrait(p: { id: string; size: number }) {
  return <Canvas style={{ width: p.size, height: p.size, pointerEvents: "none" }} draw={(cx, bounds) => {
    cx.scale(bounds.width / 100, bounds.height / 100);
    // Use the account ID, so renaming a contact won't change their face.
    let seed = 0;
    for (const c of p.id) seed = (Math.imul(31, seed) + c.charCodeAt(0)) >>> 0;
    const [animal, sky, fur] = residents[seed % residents.length];
    const ink = "#313340";
    const cream = "#FFFAF1";
    const ear = "#F2AC99";
    const { fill, line, oval } = paint(cx);
    const backdrop = seed & (1 << 20) ? residents[(seed >>> 12) % residents.length][1] : sky;
    oval(50, 50, 50, 50, backdrop);
    cx.clip();
    cx.translate(50, 54);
    cx.rotate((seed & 1 ? -1 : 1) * 0.085);
    cx.translate(-50, -54);
    const feline = animal === "calico" || animal === "cat";
    const scarf = ["#F47E55", "#4B9C9C", "#7095B9", "#D56E6C"][((seed >>> 3) + seed) % 4];
    oval(50, 103, 30, 30, fur);
    oval(50, 103, 17, 20, cream);
    fill("M25 75Q53 87 76 74L71 86L40 99L29 87Z", scarf);
    if (animal === "penguin") {
      fill("M12 91L15 58Q15 20 49 19Q84 18 85 57L89 92Z", fur);
      fill("M22 99L23 63C23 38 39 34 50 45C63 32 77 42 77 63L79 99Z", cream);
      fill("M15 77Q50 89 85 77L85 88Q50 100 15 88Z", scarf);
      fill("M27 36Q28 20 40 19L67 19Q66 36 57 36Z", "#EA7253");
      oval(47, 18, 21, 4, "#F58C62");
      line("M38 20L39 25M48 20L48 26M58 20L57 25", "#F8C297", 2.5);
    } else {
      if (feline || animal === "fox") {
        fill("M15 54Q10 8 21 17L49 36L79 16Q89 12 84 57Z", animal === "calico" ? "#EF984E" : fur);
        if (animal === "calico") fill("M58 33L79 16Q89 12 84 55Z", "#52505B");
        fill("M20 43L19 24L34 37ZM67 37L80 24L79 44Z", ear);
      } else if (animal === "rabbit") {
        for (const x of [35, 65]) {
          const tilt = x < 50 ? -0.21 : 0.21;
          oval(x, 29, 10, 26, cream, tilt);
          oval(x, 28, 4.5, 17, "#F7BAAA", tilt);
        }
      } else {
        for (const x of [25, 75]) {
          oval(x, 35, 14, 14, animal === "panda" ? ink : fur);
          if (animal !== "panda") oval(x, 35, 7, 7, "#81503E");
        }
      }
      fill("M12 60C12 37 32 28 50 28C70 28 88 39 88 60C88 78 70 83 50 83C29 83 12 77 12 60Z", fur);
      if (animal === "calico") {
        fill("M12 57C14 40 26 28 47 28Q42 51 12 57Z", "#EF984E");
        fill("M59 29Q84 33 88 56Q67 54 59 29Z", "#52505B");
      } else if (animal === "fox") {
        fill("M9 54Q37 50 50 70Q63 50 91 54Q83 82 50 86Q16 83 9 54Z", cream);
      } else if (animal === "panda") {
        for (const x of [34, 66]) oval(x, 56, 10, 13, ink, x < 50 ? 0.6 : -0.6);
      } else if (animal === "bear" || animal === "otter") {
        oval(50, 67, 16, 12, "#FBD9AE");
      }
    }
    const dark = animal === "cat" || animal === "panda";
    const face = dark ? cream : ink;
    for (const x of [35, 65]) {
      oval(x, 56, 3.8, 4.7, face);
      if (!dark) oval(x - 1, 54, 1.2, 1.2, cream);
      oval(x < 50 ? 26 : 74, 65, 5, 3, "#F49F90");
    }
    if (animal === "penguin") {
      fill("M41 64Q50 56 59 64Q50 75 41 64Z", "#FFB043");
    } else {
      const nose = animal === "cat" ? ear : ink;
      oval(50, 62, feline || animal === "rabbit" ? 3.6 : 5.4, 3.3, nose);
      line("M50 64Q49 71 43 67M50 64Q51 71 57 67", animal === "cat" ? cream : ink, 2.4);
      if (feline || animal === "otter") line("M10 60L21 62M11 69L21 67M79 62L90 60M79 67L89 69", face, 2.3);
    }
  }}/>;
}

export function MessageEmblem(p: { kind: "inbox" | "lobby"; size: number }) {
  return <Canvas style={{ width: p.size, height: p.size, pointerEvents: "none" }} draw={(cx, bounds) => {
    cx.scale(bounds.width / 100, bounds.height / 100);
    const mail = p.kind === "inbox";
    const { oval, fill, line } = paint(cx);
    const gradient = cx.createLinearGradient(18, 0, 82, 100);
    gradient.addColorStop(0, mail ? "#FFC974" : "#58D5C2");
    gradient.addColorStop(1, mail ? "#F18445" : "#068D90");
    cx.fillStyle = gradient;
    cx.beginPath();
    cx.arc(50, 50, 50, 0, Math.PI * 2);
    cx.fill();
    if (mail) {
      fill("M22 43L45 26Q50 22 55 26L78 43L50 67Z", "#D16D39");
      fill("M29 54V33Q29 29 34 29H66Q71 29 71 33V54L50 66Z", "#FFFAEB");
      line("M39 39H61M39 46H52", "#FFB568", 3.8);
      fill("M22 43L50 59L78 43V66Q78 72 72 72H28Q22 72 22 66Z", "#FFE4B0");
      fill("M23 69L46 54Q50 51 54 54L77 69Q76 72 71 72H29Q24 72 23 69Z", "#FFFFFF");
    } else {
      fill("M57 37C84 37 89 57 76 69L78 78L66 74C36 80 24 44 57 37Z", "#ABEFE0");
      fill("M44 24C75 24 77 65 44 65Q39 65 34 64L22 69L25 58C10 42 23 24 44 24Z", "#FFFEF8");
      for (const x of [33, 44, 55]) oval(x, 45, 3.4, 3.4, "#17A99F");
    }
  }}/>;
}
