#!/usr/bin/env node

import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const appDir = path.join(repoRoot, "src/apps/mobile/ai-messenger");
const entry = path.join(appDir, "world-scene/main.ts");
const outDir = path.join(appDir, "world");

const result = await build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: ["safari16", "chrome110"],
  loader: { ".webp": "dataurl" },
});

const rawJs = result.outputFiles[0].text;
const safeJs = rawJs.replace(/<\/script/gi, "<\\/script");

function buildHtml(previewMode, sceneMode = false) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
  <title>Bifang World Diorama</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; }
    html, body, #scene-root {
      margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
      background: #f4eee5; touch-action: none; font-family: "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
    }
    canvas { display: block; width: 100%; height: 100%; touch-action: none; }
    #bifang-bubble {
      position: fixed; left: 0; top: 0; z-index: 10; pointer-events: none;
      max-width: 184px; padding: 6px 11px; border-radius: 14px;
      background: rgba(255, 252, 246, 0.94); color: #161614;
      border: 1px solid rgba(22, 22, 20, 0.08);
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.12);
      font-size: 12px; font-weight: 600; line-height: 1.35;
      opacity: 0; transition: opacity 180ms ease;
    }
    #bifang-bubble.visible { opacity: 1; }
    #world-toast {
      position: fixed; left: 50%; top: 72px; transform: translateX(-50%); z-index: 12;
      pointer-events: none; padding: 6px 12px; border-radius: 999px;
      background: rgba(22, 22, 20, 0.72); color: #f8f7f4; font-size: 12px;
      opacity: 0; transition: opacity 180ms ease;
    }
    #world-toast.visible { opacity: 1; }
    #morph-overlay {
      position: fixed; left: 18px; top: 18px; z-index: 18; width: min(320px, calc(100vw - 36px));
      padding: 12px 14px 11px; border: 1px solid rgba(146, 190, 220, 0.22); border-radius: 16px;
      background: rgba(255, 252, 246, 0.92); color: #27332f; box-shadow: 0 16px 34px rgba(74, 61, 45, .16);
      border-color: rgba(91, 128, 113, .24);
      backdrop-filter: blur(14px); opacity: 0; transform: translateY(-8px); pointer-events: none;
      transition: opacity 180ms ease, transform 180ms ease;
    }
    #morph-overlay.visible { opacity: 1; transform: translateY(0); }
    #morph-overlay .kicker { color: #4d8174; font-size: 10px; font-weight: 800; letter-spacing: .10em; text-transform: uppercase; }
    #morph-overlay strong { display: block; margin-top: 3px; font-size: 20px; letter-spacing: -.04em; }
    #morph-overlay .copy { margin-top: 4px; color: #718078; font-size: 11px; line-height: 1.35; }
    #morph-overlay .meta { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    #morph-overlay .meta span { padding: 4px 7px; border-radius: 999px; background: rgba(74, 125, 114, .10); color: #5f766d; font-size: 10px; }
    @media (max-width: 640px) {
      #morph-overlay { left: 12px; top: 12px; width: calc(100vw - 24px); padding: 10px 12px 9px; border-radius: 14px; }
      #morph-overlay strong { font-size: 18px; }
      #morph-overlay .copy { font-size: 11px; line-height: 1.3; }
      #morph-overlay .meta { margin-top: 6px; }
      #morph-overlay .meta span { padding: 3px 6px; }
    }
    #preview-toolbar {
      position: fixed; left: 12px; right: 12px; bottom: 14px; z-index: 20;
      display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: center;
      padding: 8px 10px; border-radius: 16px;
      background: rgba(255, 252, 246, 0.90); border: 1px solid rgba(89, 119, 105, .18);
      box-shadow: 0 12px 26px rgba(72,61,46,.12); backdrop-filter: blur(12px);
    }
    #preview-toolbar .tag { color: #4d8174; font-size: 11px; font-weight: 700; margin-right: 4px; }
    #preview-toolbar button {
      font-family: inherit; appearance: none;
      border: 1px solid rgba(89, 119, 105, .20); background: rgba(255,255,255,.58);
      color: #3f5149; border-radius: 10px; padding: 5px 10px; font-size: 12px; cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="scene-root"></div>
  <div id="bifang-bubble"></div>
  <div id="world-toast"></div>
  <div id="morph-overlay"><div class="kicker">${sceneMode ? "BIFANG / SCENE STUDY" : "BIFANG / FORM STUDY"}</div><strong id="morph-overlay-title"></strong><div class="copy" id="morph-overlay-copy"></div><div class="meta"><span id="morph-overlay-structure"></span><span id="morph-overlay-motion"></span><span id="morph-overlay-material"></span></div></div>
  ${previewMode ? "<script>window.__BIFANG_WORLD_PREVIEW__ = true;</script>" : ""}
  <script>${safeJs}</script>
</body>
</html>`;
}

fs.mkdirSync(outDir, { recursive: true });
const embeddedHtml = buildHtml(false);
const previewHtml = buildHtml(true);
// A scene route is intentionally separate from the morphology card gallery.
// Each link opens a complete spatial study with its own environment.
const sceneHtml = buildHtml(true, true);

const tsOut = `// Generated by scripts/build-world-scene.mjs. Do not edit manually.
export const WORLD_SCENE_HTML: string = ${JSON.stringify(embeddedHtml)};
`;

fs.writeFileSync(path.join(outDir, "sceneHtml.generated.ts"), tsOut, "utf8");
fs.writeFileSync(path.join(outDir, "preview.html"), previewHtml, "utf8");
fs.writeFileSync(path.join(outDir, "scene.html"), sceneHtml, "utf8");
const sceneEntries = [
  ["wind-platform", "风膜台", "羽膜 / 流带", "风道、风旗和悬空木台，让膜面先成为空间里的受力器官。"],
  ["root-canopy", "根冠林", "花冠 / 脊柱", "根系穹顶与天窗光束，把向上生长的轮廓放回尺度关系里。"],
  ["nest-cave", "巢光洞", "巢穴 / 茧房", "洞口、巢环和温度不同的卵石，观察保护与探出的连续动作。"],
  ["river-crossing", "溪页渡口", "流带 / 折页 / 迁徙", "浅溪、石板和厚纸页，让流动、折叠和跟随发生在同一条路径上。"],
  ["star-archipelago", "星岛回廊", "星簇 / 轨道 / 群岛", "五座浮岛围绕中央空洞，连接线只在靠近时出现。"],
];
const sceneIndexHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>毕方 · 场景探索</title><style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#f5f1e9;color:#2c3733;font-family:ui-rounded,"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif}body{padding:20px 16px 32px;background:radial-gradient(circle at 86% -12%,#fffdf9 0 25%,transparent 54%),linear-gradient(152deg,#f5f1e9,#eaf0eb)}.shell{max-width:1100px;margin:auto}.head{padding:8px 4px 20px}.eyebrow{color:#4c7f73;font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}.head h1{margin:9px 0 0;color:#26342f;font-size:32px;letter-spacing:-.07em}.head p{max-width:700px;margin:10px 0 0;color:#66756e;font-size:13px;line-height:1.65}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.scene{display:flex;min-height:170px;flex-direction:column;justify-content:space-between;padding:18px;border:1px solid rgba(81,120,106,.20);border-radius:20px;background:rgba(255,253,249,.78);box-shadow:0 12px 28px rgba(67,59,47,.10);text-decoration:none;color:inherit}.scene:hover{transform:translateY(-2px)}.num{color:#d78262;font-size:11px;font-weight:800;letter-spacing:.10em}.scene h2{margin:7px 0 0;color:#2d3b35;font-size:22px;letter-spacing:-.05em}.scene .form{margin-top:7px;color:#4d8174;font-size:11px;font-weight:700}.scene p{margin:12px 0 0;color:#64746c;font-size:12px;line-height:1.55}.enter{align-self:flex-end;margin-top:12px;color:#4d8174;font-size:11px;font-weight:800}@media(max-width:640px){body{padding:13px 11px 24px}.head h1{font-size:28px}.grid{grid-template-columns:1fr;gap:11px}.scene{min-height:148px;padding:16px}}
</style></head><body><main class="shell"><header class="head"><div class="eyebrow">BIFANG / SCENE EXPLORATION</div><h1>毕方 · 场景探索</h1><p>这次直接进入完整空间。每个入口都包含环境、前景物件、毕方动作和可以观察的局部关系。它们是并列原型，不代表最终产品结构。</p></header><section class="grid">${sceneEntries.map(([id,title,form,copy],i)=>`<a class="scene" href="scene.html?scene=${id}"><div><div class="num">${String(i+1).padStart(2,"0")}</div><h2>${title}</h2><div class="form">${form}</div><p>${copy}</p></div><div class="enter">进入完整场景 ↗</div></a>`).join("")}</section></main></body></html>`;
fs.writeFileSync(path.join(outDir, "scene-index.html"), sceneIndexHtml, "utf8");
const morphologyVariants = [
  ["fan", "羽膜", "横向翼展", "把身体拉成一张可折叠的翼面。", "平面 / 展开", "收拢 · 呼吸"],
  ["crown", "花冠", "垂直生长", "让注意力沿着一根轴向上长出层次。", "轴向 / 层叠", "上扬 · 绽放"],
  ["nest", "巢穴", "内向收拢", "用包裹感保护一个正在形成的核心。", "包裹 / 向心", "合拢 · 守护"],
  ["orbit", "轨道", "环绕中心", "把变化变成围绕毕方运行的有序轨迹。", "环形 / 节律", "旋转 · 脉冲"],
  ["spine", "脊柱", "轴向连接", "用一条连续骨架表达前后相连的过程。", "骨节 / 连续", "伸展 · 传导"],
  ["river", "流带", "连续曲面", "让形体像一条柔软的带子，保持方向又允许转弯。", "曲面 / 流动", "漂移 · 回弹"],
  ["constellation", "星簇", "点线网络", "用稀疏节点组成可以被重新连线的关系图。", "节点 / 连线", "闪烁 · 聚散"],
  ["tactile", "触台", "多点交互", "把几个可触的动作压缩成一件小型器物。", "台面 / 组件", "按压 · 回应"],
  ["book", "折页", "可展开结构", "像一本会留下折痕的立体册页，打开才看到下一层。", "折叠 / 层页", "翻开 · 留痕"],
  ["caravan", "迁徙", "分段队列", "让形体由多个相互牵引的段落组成。", "队列 / 牵引", "跟随 · 停驻"],
  ["cocoon", "茧房", "包裹保护", "先把变化藏进外壳，再从缝隙里露出回应。", "壳体 / 缝隙", "收缩 · 孵化"],
  ["archipelago", "群岛", "离散节点", "把整体拆成彼此可感知的浮岛，保持距离也保持关系。", "岛屿 / 桥接", "漂浮 · 连接"],
];
const galleryCards = morphologyVariants.map(([key, title, subtitle, copy, structure, motion], index) => `
  <article class="card" data-family="${structure.split(" /")[0]}">
    <a class="card-link" href="preview.html?morph=${key}" aria-label="查看${title}形态">
      <div class="media"><img alt="${title} 形态预览" src="morphology-${key}.png"><span class="index">${String(index + 1).padStart(2, "0")}</span><span class="open">查看动态原型 ↗</span></div>
      <div class="copy"><div class="name"><b>${title}</b><span>${subtitle}</span></div><p>${copy}</p><div class="meta"><span>${structure}</span><span>${motion}</span></div></div>
    </a>
  </article>
`).join("");
const galleryHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>毕方 · 形态探索</title><style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#f5f1e9;color:#2c3733;font-family:ui-rounded,"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif}body{padding:22px 18px 46px;background:radial-gradient(circle at 84% -12%,#fffdf9 0 24%,transparent 52%),linear-gradient(152deg,#f5f1e9 0%,#eaf0eb 100%)}.shell{max-width:1180px;margin:auto}.head{display:flex;justify-content:space-between;align-items:flex-end;gap:26px;padding:2px 4px 20px}.eyebrow{display:flex;align-items:center;gap:8px;color:#4c7f73;font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}.eyebrow i{display:block;width:8px;height:8px;border-radius:50%;background:#d98262;box-shadow:0 0 0 5px rgba(217,130,98,.14)}h1{margin:9px 0 0;font-size:34px;letter-spacing:-.07em;line-height:1.05;color:#26342f}.lead{max-width:600px;margin:10px 0 0;color:#66756e;font-size:14px;line-height:1.6}.note{max-width:270px;padding:12px 14px;border:1px solid rgba(81,120,106,.20);border-radius:16px;background:rgba(255,253,249,.68);color:#6f8178;font-size:11px;line-height:1.65;box-shadow:0 8px 24px rgba(76,65,50,.05)}.note strong{color:#426c61}.bar{display:flex;align-items:center;gap:9px;margin:0 0 14px;padding:10px 12px;border:1px solid rgba(81,120,106,.18);border-radius:14px;background:rgba(255,253,249,.72);color:#61736b;font-size:11px}.bar .dot{width:7px;height:7px;border-radius:50%;background:#d98262;box-shadow:0 0 0 4px rgba(217,130,98,.12)}.bar strong{color:#446c61}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.card{position:relative;overflow:hidden;border:1px solid rgba(81,120,106,.22);border-radius:20px;background:rgba(255,253,249,.82);box-shadow:0 12px 28px rgba(67,59,47,.10);transition:transform 170ms ease,box-shadow 170ms ease}.card:hover{transform:translateY(-3px);box-shadow:0 17px 34px rgba(67,59,47,.16)}.card-link{display:block;color:inherit;text-decoration:none}.media{position:relative;aspect-ratio:1.46;overflow:hidden;background:#0d1724}.media:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(11,19,30,.04) 48%,rgba(13,22,32,.42) 100%);pointer-events:none}.media img{display:block;width:100%;height:100%;object-fit:cover;filter:saturate(.95) contrast(1.03)}.index{position:absolute;left:12px;top:11px;z-index:2;padding:4px 7px;border:1px solid rgba(255,255,255,.58);border-radius:999px;background:rgba(12,21,31,.42);color:#f8f3e7;font-size:10px;letter-spacing:.08em}.open{position:absolute;right:12px;bottom:10px;z-index:2;padding:5px 8px;border:1px solid rgba(255,255,255,.38);border-radius:999px;background:rgba(12,21,31,.46);color:#fffaf1;font-size:10px}.copy{padding:13px 14px 14px}.name{display:flex;align-items:baseline;gap:8px}.name b{font-size:17px;letter-spacing:-.04em;color:#2d3b35}.name span{font-size:11px;color:#789087}.copy p{min-height:38px;margin:7px 0 11px;color:#61716a;font-size:12px;line-height:1.55}.meta{display:flex;gap:6px;flex-wrap:wrap}.meta span{padding:4px 7px;border-radius:999px;background:#edf3ee;color:#57766b;font-size:10px}.foot{margin-top:20px;color:#7b8a82;font-size:11px;text-align:center}.foot b{color:#4b7669;font-weight:700}@media(max-width:960px){body{padding:17px 14px 36px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.note{max-width:240px}}@media(max-width:640px){body{padding:13px 11px 28px}.head{display:block;padding:2px 3px 15px}.head h1{font-size:28px}.note{max-width:none;margin-top:13px}.lead{font-size:13px}.bar{font-size:10px}.grid{grid-template-columns:1fr;gap:12px}.media{aspect-ratio:1.58}.copy p{min-height:0}.foot{margin-top:15px}}
</style></head><body><div class="shell"><header class="head"><div><div class="eyebrow"><i></i>BIFANG / FORM EXPLORATION</div><h1>毕方 · 形态探索</h1><p class="lead">这是一个只看“形态”的选择页。每张卡都是独立方向，不绑定箱庭房间，也不预设产品功能。先比较轮廓、节奏和动作，再决定哪些值得继续。</p></div><div class="note"><strong>仅供探索</strong><br>这里保留毕方的生命感作为比例参照，周围结构全部可以被替换、拆分或放弃。</div></header><div class="bar"><span class="dot"></span><span><strong>12 个独立方向</strong> 点击卡片进入动态原型，拖动查看空间结构。</span></div><main class="grid">${galleryCards}</main><div class="foot">形态资产会继续沉淀。最终只保留你认可的方向。</div></div></body></html>`;
fs.writeFileSync(path.join(outDir, "morphology-gallery.html"), galleryHtml, "utf8");

console.log(
  `Built Bifang World Diorama (${(embeddedHtml.length / 1024).toFixed(1)} KB embedded HTML, ` +
    `${(previewHtml.length / 1024).toFixed(1)} KB preview HTML)`,
);
