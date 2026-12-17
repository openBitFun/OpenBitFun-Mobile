import * as THREE from "three";

// Project the four panes in world space. A fibre in the window beam gets
// the same patch of sunlight as the floor or blanket underneath it.
export const windowLight = /* glsl */ `
  uniform vec3 paneLight;
  float panes(vec3 p) {
    vec2 uv = p.xy + (p.z + 2.28) * vec2(0.33,0.53) - vec2(1.05,1.42);
    vec2 edge = vec2(0.87,0.61) - abs(uv);
    float pane = smoothstep(-0.085,0.105,min(edge.x,edge.y));
    float frame = min(abs(uv.x),abs(uv.y-0.14));
    return pane * mix(0.22,1.0,smoothstep(0.0,0.085,frame));
  }
`;

const shadeCabin = /* glsl */ `
  float occlusion(vec2 point, vec2 center, vec2 halfSize, float blur) {
    vec2 d = abs(point-center)-halfSize;
    return 1.0 - smoothstep(0.0,blur,length(max(d,0.0)));
  }

  vec3 shadeRoom(vec3 p, vec3 light) {
    if (abs(p.x)>2.53 || p.y<0.0) return light;
    // Soft falloff in corners, along the skirting and under large furnishings.
    vec2 edge = smoothstep(vec2(0.0),vec2(0.52),p.xz+2.32);
    float wall = min(edge.x,edge.y);
    float corner = 1.0 - (1.0-edge.x)*(1.0-edge.y);
    float ao = (0.72 + 0.28*corner) * (0.64 + 0.36*max(wall,smoothstep(0.0,0.36,p.y)));
    if (p.y < 0.035) {
      ao *= 1.0 - 0.60*occlusion(p.xz,vec2(-1.32,-1.32),vec2(0.59,0.89),0.29);
      ao *= 1.0 - 0.52*occlusion(p.xz,vec2(-0.35,-1.98),vec2(0.2),0.18);
      if (p.y < 0.004) ao *= 1.0 - 0.38*occlusion(p.xz,vec2(0.35,0.55),vec2(1.17,0.97),0.08);
    }
    if (p.z < -2.27) {
      ao *= 1.0 - 0.39*occlusion(p.xy,vec2(-1.34,1.35),vec2(0.76,0.06),0.19);
      ao *= 1.0 - 0.34*occlusion(p.xy,vec2(1.05,1.42),vec2(0.94,0.67),0.15);
    }
    if (p.x < -2.30) ao *= 1.0 - 0.32*occlusion(p.yz,vec2(1.38,0.35),vec2(0.39,0.55),0.16);
    vec3 bounce = mix(vec3(0.98,0.87,0.79),vec3(1.0),smoothstep(0.0,1.75,p.y));
    float falloff = smoothstep(-2.19,-1.74,p.z);
    return light * bounce * ao * (vec3(1.0) + paneLight * panes(p) * falloff);
  }
`;

export function finishCabin(root: THREE.Group, paneLight: THREE.Color) {
  // Room materials shared by the studio are left unchanged outside the cabin.
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material;
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.paneLight = { value: paneLight };
      shader.vertexShader =
        "varying vec3 cabinPosition;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          "#include <project_vertex>\n cabinPosition = (modelMatrix * vec4(transformed,1.0)).xyz;",
        );
      shader.fragmentShader =
        "varying vec3 cabinPosition;\n" +
        windowLight +
        shadeCabin +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          "outgoingLight = shadeRoom(cabinPosition, outgoingLight);\n#include <opaque_fragment>",
        );
    };
  });
}

// Fine yarn, slate-coloured flecks and soft mottling. The mip chain keeps the
// weave quiet when the scene is reduced to the height of a chat header.
export function linen(repeatX: number, repeatY: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const data = ctx.createImageData(256, 256);
  THREE.MathUtils.seededRandom(381);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const yarn = x % 4 === 0 || y % 4 === 0 ? 0.88 : 1;
      const n = (214 + THREE.MathUtils.seededRandom() * 55 + 9 * Math.cos(y * 0.39) * Math.sin(x * 0.59)) * yarn;
      data.data[i] = data.data[i + 1] = data.data[i + 2] = n;
      data.data[i + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
