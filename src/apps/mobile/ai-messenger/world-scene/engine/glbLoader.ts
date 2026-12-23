import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

const GZIP_PREFIX = "data:application/octet-stream+gzip;base64,";

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function loadGlb(url: string): Promise<GLTF> {
  const loader = new GLTFLoader();

  if (url.startsWith(GZIP_PREFIX)) {
    const bytes = base64ToBytes(url.slice(GZIP_PREFIX.length));
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const ds = new DecompressionStream("gzip");
    const decompressed = await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
    return new Promise((resolve, reject) => {
      loader.parse(decompressed, "", resolve, reject);
    });
  }

  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    if (comma < 0) throw new Error("Invalid GLB data URL");
    const bytes = base64ToBytes(url.slice(comma + 1));
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return new Promise((resolve, reject) => {
      loader.parse(buf, "", resolve, reject);
    });
  }

  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}
