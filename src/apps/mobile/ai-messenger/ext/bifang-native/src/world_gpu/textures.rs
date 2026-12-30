//! Pure-Rust procedural painterly textures (256x256 RGBA + tangent-space normal maps)
//! and dynamic 512x256 screen atlas (Studio IDE monitors, Calendar, Arcade cartridge).
//! Ported from `world-scene/environment/StylizedTextures.ts` & `InteractiveProps.ts`.

use std::f32::consts::PI;

use nsh_gpu::wgpu::{self as gpu};

pub const TEX_SIZE: u32 = 256;
pub const TEX_LAYERS: u32 = 12;
pub const TEX_MIPS: u32 = 9;

pub const TEX_NEUTRAL: u32 = 0;
pub const TEX_GRASS: u32 = 1;
pub const TEX_PLAZA_STONE: u32 = 2;
pub const TEX_PATH_STONE: u32 = 3;
pub const TEX_WOOD: u32 = 4;
pub const TEX_ROOF_TILE: u32 = 5;
pub const TEX_PLASTER: u32 = 6;
pub const TEX_SAND: u32 = 7;
pub const TEX_FABRIC: u32 = 8;
pub const TEX_FOLIAGE: u32 = 9;
pub const TEX_GRAIN: u32 = 10;
pub const TEX_SHALE: u32 = 11;

pub const SCREEN_W: u32 = 512;
pub const SCREEN_H: u32 = 256;

struct Seeded(u32);

impl Seeded {
    fn new(seed: u32) -> Self {
        Self(seed)
    }

    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.0 as f32) / (u32::MAX as f32 + 1.0)
    }
}

#[inline]
fn srgb_u8(v: f32) -> u8 {
    (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

#[inline]
fn srgb_to_lin(s: f32) -> f32 {
    if s <= 0.04045 {
        s / 12.92
    } else {
        ((s + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn lin_to_srgb(l: f32) -> f32 {
    let c = l.max(0.0);
    if c <= 0.003_130_8 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

#[inline]
fn rgb(r: u8, g: u8, b: u8) -> [f32; 4] {
    [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0, 1.0]
}

#[inline]
fn rgba(r: u8, g: u8, b: u8, a: f32) -> [f32; 4] {
    [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0, a]
}

#[inline]
fn gray(v: u8) -> f32 {
    v as f32 / 255.0
}

#[inline]
fn rounded_rect_sdf(px: f32, py: f32, x: f32, y: f32, w: f32, h: f32, r: f32) -> f32 {
    let hw = w * 0.5;
    let hh = h * 0.5;
    let rr = r.min(hw).min(hh);
    let qx = (px - (x + hw)).abs() - (hw - rr);
    let qy = (py - (y + hh)).abs() - (hh - rr);
    qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - rr
}

/// Toroidally tileable software canvas (sRGB color + scalar height buffer).
struct TileCanvas {
    size: usize,
    color: Vec<[f32; 4]>,
    height: Vec<f32>,
}

impl TileCanvas {
    fn new(size: usize, fill_col: [f32; 4], fill_h: f32) -> Self {
        let n = size * size;
        Self {
            size,
            color: vec![fill_col; n],
            height: vec![fill_h; n],
        }
    }

    #[inline]
    fn idx(&self, x: i32, y: i32) -> usize {
        let s = self.size as i32;
        let wx = x.rem_euclid(s) as usize;
        let wy = y.rem_euclid(s) as usize;
        wy * self.size + wx
    }

    #[inline]
    fn blend_col(&mut self, x: i32, y: i32, src: [f32; 4], cov: f32) {
        let a = (src[3] * cov).clamp(0.0, 1.0);
        if a <= 0.001 {
            return;
        }
        let i = self.idx(x, y);
        let dst = self.color[i];
        let inv = 1.0 - a;
        self.color[i] = [
            dst[0] * inv + src[0] * a,
            dst[1] * inv + src[1] * a,
            dst[2] * inv + src[2] * a,
            1.0,
        ];
    }

    #[inline]
    fn blend_h(&mut self, x: i32, y: i32, h: f32, cov: f32) {
        let a = cov.clamp(0.0, 1.0);
        if a <= 0.001 {
            return;
        }
        let i = self.idx(x, y);
        self.height[i] = self.height[i] * (1.0 - a) + h * a;
    }

    fn fill_rect_col(&mut self, x: i32, y: i32, w: i32, h: i32, col: [f32; 4]) {
        for dy in 0..h {
            for dx in 0..w {
                self.blend_col(x + dx, y + dy, col, 1.0);
            }
        }
    }

    fn fill_rect_h(&mut self, x: i32, y: i32, w: i32, h: i32, hv: f32) {
        for dy in 0..h {
            for dx in 0..w {
                self.blend_h(x + dx, y + dy, hv, 1.0);
            }
        }
    }

    fn fill_circle_col(&mut self, cx: f32, cy: f32, r: f32, col: [f32; 4]) {
        let x0 = (cx - r - 1.0).floor() as i32;
        let x1 = (cx + r + 1.0).ceil() as i32;
        let y0 = (cy - r - 1.0).floor() as i32;
        let y1 = (cy + r + 1.0).ceil() as i32;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let d = (x as f32 + 0.5 - cx).hypot(y as f32 + 0.5 - cy);
                let cov = (r + 0.6 - d).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_col(x, y, col, cov);
                }
            }
        }
    }

    fn fill_circle_h(&mut self, cx: f32, cy: f32, r: f32, hv: f32, alpha: f32) {
        let x0 = (cx - r - 1.0).floor() as i32;
        let x1 = (cx + r + 1.0).ceil() as i32;
        let y0 = (cy - r - 1.0).floor() as i32;
        let y1 = (cy + r + 1.0).ceil() as i32;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let d = (x as f32 + 0.5 - cx).hypot(y as f32 + 0.5 - cy);
                let cov = (r + 0.6 - d).clamp(0.0, 1.0) * alpha;
                if cov > 0.0 {
                    self.blend_h(x, y, hv, cov);
                }
            }
        }
    }

    fn fill_ellipse_col(&mut self, cx: f32, cy: f32, rx: f32, ry: f32, rot: f32, col: [f32; 4]) {
        let bound = rx.max(ry) + 1.5;
        let (cr, sr) = (rot.cos(), rot.sin());
        let x0 = (cx - bound).floor() as i32;
        let x1 = (cx + bound).ceil() as i32;
        let y0 = (cy - bound).floor() as i32;
        let y1 = (cy + bound).ceil() as i32;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let dx = x as f32 + 0.5 - cx;
                let dy = y as f32 + 0.5 - cy;
                let lx = (dx * cr + dy * sr) / rx.max(0.5);
                let ly = (-dx * sr + dy * cr) / ry.max(0.5);
                let d = lx.hypot(ly);
                let cov = ((1.0 - d) * rx.min(ry) * 0.7 + 0.5).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_col(x, y, col, cov);
                }
            }
        }
    }

    fn fill_round_rect(
        &mut self,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        r: f32,
        col: Option<[f32; 4]>,
        hv: Option<f32>,
    ) {
        let x0 = (x - 1.5).floor() as i32;
        let x1 = (x + w + 1.5).ceil() as i32;
        let y0 = (y - 1.5).floor() as i32;
        let y1 = (y + h + 1.5).ceil() as i32;
        for py in y0..=y1 {
            for px in x0..=x1 {
                let sdf = rounded_rect_sdf(px as f32 + 0.5, py as f32 + 0.5, x, y, w, h, r);
                let cov = (0.65 - sdf).clamp(0.0, 1.0);
                if cov > 0.0 {
                    if let Some(c) = col {
                        self.blend_col(px, py, c, cov);
                    }
                    if let Some(hh) = hv {
                        self.blend_h(px, py, hh, cov);
                    }
                }
            }
        }
    }

    fn stroke_round_rect(
        &mut self,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        r: f32,
        lw: f32,
        col: [f32; 4],
    ) {
        let half = lw * 0.5;
        let x0 = (x - half - 1.5).floor() as i32;
        let x1 = (x + w + half + 1.5).ceil() as i32;
        let y0 = (y - half - 1.5).floor() as i32;
        let y1 = (y + h + half + 1.5).ceil() as i32;
        for py in y0..=y1 {
            for px in x0..=x1 {
                let sdf = rounded_rect_sdf(px as f32 + 0.5, py as f32 + 0.5, x, y, w, h, r);
                let cov = (half + 0.65 - sdf.abs()).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_col(px, py, col, cov);
                }
            }
        }
    }

    fn stroke_segment(
        &mut self,
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        radius: f32,
        col: Option<[f32; 4]>,
        hv: Option<f32>,
    ) {
        let min_x = (x0.min(x1) - radius - 1.0).floor() as i32;
        let max_x = (x0.max(x1) + radius + 1.0).ceil() as i32;
        let min_y = (y0.min(y1) - radius - 1.0).floor() as i32;
        let max_y = (y0.max(y1) + radius + 1.0).ceil() as i32;
        let vx = x1 - x0;
        let vy = y1 - y0;
        let len2 = (vx * vx + vy * vy).max(1e-5);
        for py in min_y..=max_y {
            for px in min_x..=max_x {
                let wx = px as f32 + 0.5 - x0;
                let wy = py as f32 + 0.5 - y0;
                let t = ((wx * vx + wy * vy) / len2).clamp(0.0, 1.0);
                let dx = wx - vx * t;
                let dy = wy - vy * t;
                let d = dx.hypot(dy);
                let cov = (radius + 0.65 - d).clamp(0.0, 1.0);
                if cov > 0.0 {
                    if let Some(c) = col {
                        self.blend_col(px, py, c, cov);
                    }
                    if let Some(hh) = hv {
                        self.blend_h(px, py, hh, cov);
                    }
                }
            }
        }
    }

    fn stroke_quad_bezier(
        &mut self,
        p0: (f32, f32),
        p1: (f32, f32),
        p2: (f32, f32),
        lw: f32,
        col: Option<[f32; 4]>,
        hv: Option<f32>,
    ) {
        let steps = 8;
        let r = lw * 0.5;
        let mut prev = p0;
        for i in 1..=steps {
            let t = i as f32 / steps as f32;
            let u = 1.0 - t;
            let nx = u * u * p0.0 + 2.0 * u * t * p1.0 + t * t * p2.0;
            let ny = u * u * p0.1 + 2.0 * u * t * p1.1 + t * t * p2.1;
            self.stroke_segment(prev.0, prev.1, nx, ny, r, col, hv);
            prev = (nx, ny);
        }
    }

    fn stroke_cubic_bezier(
        &mut self,
        p0: (f32, f32),
        p1: (f32, f32),
        p2: (f32, f32),
        p3: (f32, f32),
        lw: f32,
        col: Option<[f32; 4]>,
        hv: Option<f32>,
    ) {
        let steps = 16;
        let r = lw * 0.5;
        let mut prev = p0;
        for i in 1..=steps {
            let t = i as f32 / steps as f32;
            let u = 1.0 - t;
            let nx = u * u * u * p0.0
                + 3.0 * u * u * t * p1.0
                + 3.0 * u * t * t * p2.0
                + t * t * t * p3.0;
            let ny = u * u * u * p0.1
                + 3.0 * u * u * t * p1.1
                + 3.0 * u * t * t * p2.1
                + t * t * t * p3.1;
            self.stroke_segment(prev.0, prev.1, nx, ny, r, col, hv);
            prev = (nx, ny);
        }
    }

    fn fill_roof_scallop(
        &mut self,
        cx: f32,
        top_y: f32,
        half_w: f32,
        row_h: f32,
        col: [f32; 4],
        outline: [f32; 4],
    ) {
        let arc_cy = top_y + row_h * 0.55;
        let x0 = (cx - half_w - 2.0).floor() as i32;
        let x1 = (cx + half_w + 2.0).ceil() as i32;
        let y0 = (top_y - 2.0).floor() as i32;
        let y1 = (arc_cy + half_w + 2.0).ceil() as i32;
        for py in y0..=y1 {
            let fy = py as f32 + 0.5;
            let ty = ((fy - top_y) / row_h.max(1.0)).clamp(0.0, 1.0);
            let h_grad = if ty < 0.8 {
                gray(117) + (ty / 0.8) * (gray(212) - gray(117))
            } else {
                gray(212) + ((ty - 0.8) / 0.2) * (gray(56) - gray(212))
            };
            for px in x0..=x1 {
                let fx = px as f32 + 0.5;
                let dx = fx - cx;
                let sdf = if fy <= arc_cy {
                    (dx.abs() - half_w).max(top_y - fy)
                } else {
                    dx.hypot(fy - arc_cy) - half_w
                };
                let cov = (0.7 - sdf).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_col(px, py, col, cov);
                    self.blend_h(px, py, h_grad, cov);
                }
                let rim = (1.1 - sdf.abs()).clamp(0.0, 1.0);
                if rim > 0.0 {
                    self.blend_col(px, py, outline, rim);
                }
            }
        }
    }

    fn albedo_rgba(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.size * self.size * 4);
        for c in &self.color {
            out.push(srgb_u8(c[0]));
            out.push(srgb_u8(c[1]));
            out.push(srgb_u8(c[2]));
            out.push(255);
        }
        out
    }

    fn normal_rgba(&self, strength: f32) -> Vec<u8> {
        height_to_normal_rgba(&self.height, self.size, strength)
    }
}

/// 3x3 wrap-around Sobel height -> tangent-space normal RGBA (alpha = height).
pub fn height_to_normal_rgba(height: &[f32], size: usize, strength: f32) -> Vec<u8> {
    let s = size as i32;
    let at = |x: i32, y: i32| -> f32 {
        let wx = x.rem_euclid(s) as usize;
        let wy = y.rem_euclid(s) as usize;
        height[wy * size + wx]
    };
    let mut out = Vec::with_capacity(size * size * 4);
    for y in 0..s {
        for x in 0..s {
            let tl = at(x - 1, y - 1);
            let t = at(x, y - 1);
            let tr = at(x + 1, y - 1);
            let l = at(x - 1, y);
            let r = at(x + 1, y);
            let bl = at(x - 1, y + 1);
            let b = at(x, y + 1);
            let br = at(x + 1, y + 1);
            let gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
            let gy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
            let mut nx = -gx * strength;
            let mut ny = -gy * strength;
            let mut nz = 1.0_f32;
            let inv = 1.0 / (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
            nx *= inv;
            ny *= inv;
            nz *= inv;
            let h = at(x, y);
            out.push(srgb_u8(nx * 0.5 + 0.5));
            out.push(srgb_u8(ny * 0.5 + 0.5));
            out.push(srgb_u8(nz * 0.5 + 0.5));
            out.push(srgb_u8(h));
        }
    }
    out
}

/// CPU box-downsample mipmap chain for sRGB RGBA8 albedo textures.
pub fn generate_albedo_mips(base: &[u8], base_size: u32) -> Vec<Vec<u8>> {
    let mut mips = vec![base.to_vec()];
    let mut w = base_size;
    while w > 1 {
        let prev = mips.last().unwrap();
        let nw = (w / 2).max(1);
        let mut next = vec![0u8; (nw * nw * 4) as usize];
        for y in 0..nw {
            for x in 0..nw {
                let mut lr = 0.0_f32;
                let mut lg = 0.0_f32;
                let mut lb = 0.0_f32;
                for dy in 0..2 {
                    for dx in 0..2 {
                        let pi = (((y * 2 + dy) * w + (x * 2 + dx)) * 4) as usize;
                        lr += srgb_to_lin(prev[pi] as f32 / 255.0);
                        lg += srgb_to_lin(prev[pi + 1] as f32 / 255.0);
                        lb += srgb_to_lin(prev[pi + 2] as f32 / 255.0);
                    }
                }
                let ni = ((y * nw + x) * 4) as usize;
                next[ni] = srgb_u8(lin_to_srgb(lr * 0.25));
                next[ni + 1] = srgb_u8(lin_to_srgb(lg * 0.25));
                next[ni + 2] = srgb_u8(lin_to_srgb(lb * 0.25));
                next[ni + 3] = 255;
            }
        }
        mips.push(next);
        w = nw;
    }
    mips
}

/// CPU box-downsample + renormalization mipmap chain for tangent-space normal maps.
pub fn generate_normal_mips(base: &[u8], base_size: u32) -> Vec<Vec<u8>> {
    let mut mips = vec![base.to_vec()];
    let mut w = base_size;
    while w > 1 {
        let prev = mips.last().unwrap();
        let nw = (w / 2).max(1);
        let mut next = vec![0u8; (nw * nw * 4) as usize];
        for y in 0..nw {
            for x in 0..nw {
                let mut nx = 0.0_f32;
                let mut ny = 0.0_f32;
                let mut nz = 0.0_f32;
                let mut h = 0.0_f32;
                for dy in 0..2 {
                    for dx in 0..2 {
                        let pi = (((y * 2 + dy) * w + (x * 2 + dx)) * 4) as usize;
                        nx += prev[pi] as f32 / 255.0 * 2.0 - 1.0;
                        ny += prev[pi + 1] as f32 / 255.0 * 2.0 - 1.0;
                        nz += prev[pi + 2] as f32 / 255.0 * 2.0 - 1.0;
                        h += prev[pi + 3] as f32 / 255.0;
                    }
                }
                let inv = 1.0 / (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
                let ni = ((y * nw + x) * 4) as usize;
                next[ni] = srgb_u8(nx * inv * 0.5 + 0.5);
                next[ni + 1] = srgb_u8(ny * inv * 0.5 + 0.5);
                next[ni + 2] = srgb_u8(nz * inv * 0.5 + 0.5);
                next[ni + 3] = srgb_u8(h * 0.25);
            }
        }
        mips.push(next);
        w = nw;
    }
    mips
}

fn build_layer_pair(layer: u32) -> (Vec<u8>, Vec<u8>) {
    let s = TEX_SIZE as usize;
    let sf = TEX_SIZE as f32;
    match layer {
        TEX_NEUTRAL => {
            let c = TileCanvas::new(s, rgb(255, 255, 255), 0.5);
            (c.albedo_rgba(), c.normal_rgba(0.0))
        }
        TEX_GRASS => {
            let mut c = TileCanvas::new(s, rgb(0xEC, 0xEE, 0xE8), gray(0x80));
            let mut rnd = Seeded::new(101);
            for i in 0..64 {
                let x = rnd.next() * sf;
                let y = rnd.next() * sf;
                let rx = 18.0 + rnd.next() * 34.0;
                let ry = 14.0 + rnd.next() * 26.0;
                let col = if i % 2 == 0 {
                    rgba(255, 255, 245, 0.22)
                } else {
                    rgba(182, 204, 175, 0.24)
                };
                c.fill_ellipse_col(x, y, rx, ry, rnd.next() * PI, col);
            }
            for i in 0..220 {
                let x = rnd.next() * sf;
                let y = rnd.next() * sf;
                let h = 5.0 + rnd.next() * 9.0;
                let lean = (rnd.next() - 0.5) * 6.0;
                let col = if i % 3 == 0 {
                    rgba(255, 255, 248, 0.40)
                } else {
                    rgba(155, 180, 145, 0.34)
                };
                let hv = if i % 2 == 0 { gray(0xA8) } else { gray(0x66) };
                c.stroke_quad_bezier(
                    (x, y),
                    (x + lean * 0.5, y - h * 0.5),
                    (x + lean, y - h),
                    1.5,
                    Some(col),
                    Some(hv),
                );
            }
            (c.albedo_rgba(), c.normal_rgba(2.2))
        }
        TEX_PLAZA_STONE => {
            let mut c = TileCanvas::new(s, rgb(0xC8, 0xC4, 0xBC), gray(0x36));
            let mut rnd = Seeded::new(202);
            let rows = 4;
            let cols = 4;
            let rh = sf / rows as f32;
            let cw = sf / cols as f32;
            for r in 0..rows {
                let off = if r % 2 == 0 { 0.0 } else { cw * 0.5 };
                for col in -1..=cols {
                    let x = col as f32 * cw + off + 3.0;
                    let y = r as f32 * rh + 3.0;
                    let w = cw - 6.0;
                    let h = rh - 6.0;
                    let v = (228.0 + (rnd.next() - 0.5) * 26.0).clamp(0.0, 255.0) as u8;
                    let bv = (190.0 + (rnd.next() - 0.5) * 30.0).clamp(0.0, 255.0) / 255.0;
                    c.fill_round_rect(
                        x,
                        y,
                        w,
                        h,
                        7.0,
                        Some(rgb(v, v.saturating_sub(2), v.saturating_sub(5))),
                        Some(bv),
                    );
                    c.stroke_round_rect(
                        x + 1.0,
                        y + 1.0,
                        w - 2.0,
                        h - 2.0,
                        6.0,
                        2.0,
                        rgba(255, 255, 252, 0.45),
                    );
                }
            }
            for i in 0..320 {
                let sx = (rnd.next() * sf) as i32;
                let sy = (rnd.next() * sf) as i32;
                let col = if i % 2 == 0 {
                    rgba(110, 104, 96, 0.09)
                } else {
                    rgba(255, 255, 255, 0.16)
                };
                c.fill_rect_col(sx, sy, 2, 2, col);
            }
            (c.albedo_rgba(), c.normal_rgba(3.0))
        }
        TEX_PATH_STONE => {
            let mut c = TileCanvas::new(s, rgb(0xC2, 0xBB, 0xB0), gray(0x48));
            let mut rnd = Seeded::new(303);
            for r in 0..2 {
                for col in 0..2 {
                    let x = col as f32 * 128.0 + 5.0;
                    let y = r as f32 * 128.0 + 5.0;
                    let v = (232.0 + (rnd.next() - 0.5) * 24.0).clamp(0.0, 255.0) as u8;
                    c.fill_round_rect(
                        x,
                        y,
                        118.0,
                        118.0,
                        12.0,
                        Some(rgb(v, v.saturating_sub(3), v.saturating_sub(6))),
                        Some(gray(0xC8)),
                    );
                }
            }
            (c.albedo_rgba(), c.normal_rgba(2.8))
        }
        TEX_WOOD => {
            let mut c = TileCanvas::new(s, rgb(0xE6, 0xDE, 0xD4), gray(0x88));
            let mut rnd = Seeded::new(404);
            let plank_h = 32;
            for r in 0..8 {
                let shade = (224.0 + (rnd.next() - 0.5) * 26.0).clamp(0.0, 255.0) as u8;
                let y0 = r * plank_h;
                c.fill_rect_col(
                    0,
                    y0,
                    s as i32,
                    plank_h,
                    rgb(shade, shade.saturating_sub(4), shade.saturating_sub(8)),
                );
                c.fill_rect_col(0, y0, s as i32, 2, rgba(80, 55, 35, 0.28));
                c.fill_rect_h(0, y0, s as i32, 2, gray(0x34));
                for g in 0..4 {
                    let gy = y0 as f32 + 6.0 + g as f32 * 6.5;
                    let col = if g % 2 == 0 {
                        rgba(105, 78, 52, 0.12)
                    } else {
                        rgba(255, 250, 240, 0.14)
                    };
                    let hv = if g % 2 == 0 { gray(0x70) } else { gray(0x9C) };
                    c.stroke_cubic_bezier(
                        (0.0, gy),
                        (80.0, gy + 3.0),
                        (176.0, gy - 3.0),
                        (sf, gy),
                        1.2,
                        Some(col),
                        Some(hv),
                    );
                }
            }
            (c.albedo_rgba(), c.normal_rgba(2.5))
        }
        TEX_ROOF_TILE => {
            let mut c = TileCanvas::new(s, rgb(0xDE, 0xD8, 0xD0), gray(0x50));
            let rows = 8_i32;
            let cols = 6_i32;
            let rh = sf / rows as f32;
            let cw = sf / cols as f32;
            let outline = rgba(70, 40, 30, 0.28);
            for r in -1..=rows {
                let off = if r.rem_euclid(2) == 0 { 0.0 } else { cw * 0.5 };
                for col in -1..=cols {
                    let cx = col as f32 * cw + off + cw * 0.5;
                    let cy = r as f32 * rh;
                    let v = (225 + (r * 7 + col * 13).rem_euclid(24) - 12).clamp(0, 255) as u8;
                    c.fill_roof_scallop(
                        cx,
                        cy,
                        cw * 0.55,
                        rh,
                        rgb(v, v.saturating_sub(2), v.saturating_sub(4)),
                        outline,
                    );
                }
            }
            (c.albedo_rgba(), c.normal_rgba(3.4))
        }
        TEX_PLASTER => {
            let mut c = TileCanvas::new(s, rgb(0xF4, 0xF2, 0xEE), gray(0x80));
            let mut rnd = Seeded::new(505);
            for i in 0..85 {
                let x = rnd.next() * sf;
                let y = rnd.next() * sf;
                let r = 16.0 + rnd.next() * 34.0;
                let col = if i % 2 == 0 {
                    rgba(220, 214, 205, 0.18)
                } else {
                    rgba(255, 255, 252, 0.22)
                };
                let hv = if i % 2 == 0 { gray(110) } else { gray(155) };
                c.fill_circle_col(x, y, r, col);
                c.fill_circle_h(x, y, r, hv, 0.16);
            }
            (c.albedo_rgba(), c.normal_rgba(1.8))
        }
        TEX_SAND => {
            let mut c = TileCanvas::new(s, rgb(0xEF, 0xEA, 0xE0), gray(0x80));
            let mut rnd = Seeded::new(606);
            for y in (0..s).step_by(16) {
                let yf = y as f32;
                c.stroke_cubic_bezier(
                    (0.0, yf),
                    (64.0, yf + 6.0),
                    (192.0, yf - 6.0),
                    (sf, yf),
                    4.0,
                    Some(rgba(210, 198, 175, 0.34)),
                    Some(gray(0xB4)),
                );
            }
            for i in 0..240 {
                let sx = (rnd.next() * sf) as i32;
                let sy = (rnd.next() * sf) as i32;
                let col = if i % 2 == 0 {
                    rgba(255, 255, 255, 0.26)
                } else {
                    rgba(170, 152, 126, 0.18)
                };
                c.fill_rect_col(sx, sy, 2, 2, col);
            }
            (c.albedo_rgba(), c.normal_rgba(2.2))
        }
        TEX_FABRIC => {
            // Herringbone twill. Bake the crossing yarns into the mip chain so the
            // pattern resolves to a quiet solid color in a wide shot.
            let mut c = TileCanvas::new(s, rgb(242, 240, 235), 0.5);
            let mut rnd = Seeded::new(717);
            for y in 0..s {
                for x in 0..s {
                    let yarn = |k: usize| [0.0, 0.68, 1.0, 0.68][k % 4];
                    let lane = (x / 4 % 8).abs_diff(4);
                    let over = (lane + y / 4) % 4 < 2;
                    let h = if over { yarn(x) } else { yarn(y) };
                    // Faint bands of dyed warp yarn survive the first few mip levels.
                    let warp = if x % 32 < 3 { 9.0 } else { 0.0 };
                    let slub = 3.5 * (x as f32 * PI / 16.0).cos() + 2.5 * (y as f32 * PI / 8.0).sin();
                    let v = 216.0 + 17.0 * h + if over { 10.0 } else { 0.0 } + rnd.next() * 16.0 + slub - warp;
                    let i = y * s + x;
                    c.color[i] = rgb(v as u8, v as u8, (v - 3.0) as u8);
                    c.height[i] = 0.37 + 0.24 * h - warp * 0.004;
                }
            }
            (c.albedo_rgba(), c.normal_rgba(1.65))
        }
        TEX_GRAIN => {
            // Continuous grain for furniture. Periodic bends match at both tile edges.
            let mut c = TileCanvas::new(s, rgb(242, 234, 224), 0.5);
            let mut rnd = Seeded::new(808);
            for y in 0..s {
                let v = 2.0 * PI * y as f32 / sf;
                for x in 0..s {
                    let u = 2.0 * PI * x as f32 / sf;
                    // Bend the latewood around a pair of eyes. Using periodic
                    // distances prevents visible joins across long rails.
                    let knot = (1.0 - u.cos()) * 1.6 + (1.0 - (v * 2.0 + u.sin()).cos()) * 2.2;
                    let curl = (-1.8 * knot).exp();
                    let grain = v + 0.076 * (u + 2.0 * v).sin() + 0.030 * (2.0 * u - 3.0 * v).sin()
                        + 0.32 * curl;
                    let broad = (grain * 6.0).sin();
                    let ring = (grain * 19.0 + 2.0 * broad).sin();
                    let pore = (grain * 43.0 + ring).cos().max(0.0);
                    let shade = 227.0 + 10.0 * broad + 9.0 * ring - pore * pore * 19.0
                        + 7.0 * rnd.next() - 23.0 * curl;
                    let i = y * s + x;
                    c.color[i] = rgb((shade + 1.0) as u8, (shade - 6.0 + 5.0*broad) as u8, (shade - 12.0 + 7.0*broad) as u8);
                    c.height[i] = 0.54 + 0.07 * ring - 0.09 * pore;
                }
            }
            (c.albedo_rgba(), c.normal_rgba(2.1))
        }
        TEX_SHALE => {
            // Clouded mineral bands and a sparse scatter of quartz inclusions.
            // The paving texture has mortar lines which do not belong on boulders.
            let mut c = TileCanvas::new(s, rgb(240, 240, 239), 0.5);
            let mut rnd = Seeded::new(909);
            for y in 0..s {
                for x in 0..s {
                    let u = 2.0 * PI * x as f32 / sf;
                    let v = 2.0 * PI * y as f32 / sf;
                    let warp = (u * 3.0 + v.sin()).cos() + 0.64 * (v * 4.0 - u * 2.0).sin();
                    let strata = (v * 7.0 + 2.4 * u.cos() + warp * 0.8).sin();
                    let vein = (1.0 - 10.0 * strata.abs()).max(0.0);
                    let grain = rnd.next() - 0.5;
                    let shade = 226.0 + 9.0 * warp + 6.0 * strata + 22.0 * vein + 12.0 * grain;
                    let i = y * s + x;
                    c.color[i] = rgb(shade as u8, shade as u8, (shade - 1.0 - 4.0 * warp) as u8);
                    c.height[i] = 0.50 + 0.06 * warp + 0.08 * grain - 0.04 * vein;
                }
            }
            for i in 0..240 {
                let x = rnd.next() * sf;
                let y = rnd.next() * sf;
                let r = 0.65 + rnd.next() * 1.8;
                let fleck = if i % 3 == 0 { rgba(95, 92, 113, 0.32) } else { rgba(255, 254, 242, 0.77) };
                c.fill_ellipse_col(x, y, r * 1.7, r, rnd.next() * PI, fleck);
            }
            (c.albedo_rgba(), c.normal_rgba(1.65))
        }
        TEX_FOLIAGE | _ => {
            let mut c = TileCanvas::new(s, rgb(0xE6, 0xEC, 0xE4), gray(0x80));
            let mut rnd = Seeded::new(707);
            for i in 0..160 {
                let x = rnd.next() * sf;
                let y = rnd.next() * sf;
                let r = 8.0 + rnd.next() * 14.0;
                let col = if i % 2 == 0 {
                    rgba(255, 255, 248, 0.28)
                } else {
                    rgba(155, 180, 152, 0.28)
                };
                let hv = if i % 2 == 0 { gray(175) } else { gray(95) };
                c.fill_circle_col(x, y, r, col);
                c.fill_circle_h(x, y, r, hv, 0.30);
            }
            (c.albedo_rgba(), c.normal_rgba(2.2))
        }
    }
}

/// Builds and uploads the 256x256 mipmapped albedo & tangent-space normal arrays.
pub fn build_stylized_texture_arrays(
    device: &gpu::Device,
    queue: &gpu::Queue,
) -> (gpu::TextureView, gpu::TextureView, gpu::Sampler) {
    let albedo_tex = device.create_texture(&gpu::TextureDescriptor {
        label: Some("island-albedo-array"),
        size: gpu::Extent3d {
            width: TEX_SIZE,
            height: TEX_SIZE,
            depth_or_array_layers: TEX_LAYERS,
        },
        mip_level_count: TEX_MIPS,
        sample_count: 1,
        dimension: gpu::TextureDimension::D2,
        format: gpu::TextureFormat::Rgba8UnormSrgb,
        usage: gpu::TextureUsages::TEXTURE_BINDING | gpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let normal_tex = device.create_texture(&gpu::TextureDescriptor {
        label: Some("island-normal-array"),
        size: gpu::Extent3d {
            width: TEX_SIZE,
            height: TEX_SIZE,
            depth_or_array_layers: TEX_LAYERS,
        },
        mip_level_count: TEX_MIPS,
        sample_count: 1,
        dimension: gpu::TextureDimension::D2,
        format: gpu::TextureFormat::Rgba8Unorm,
        usage: gpu::TextureUsages::TEXTURE_BINDING | gpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });

    for layer in 0..TEX_LAYERS {
        let (albedo_base, normal_base) = build_layer_pair(layer);
        let a_mips = generate_albedo_mips(&albedo_base, TEX_SIZE);
        let n_mips = generate_normal_mips(&normal_base, TEX_SIZE);
        let mut mw = TEX_SIZE;
        for (mip, data) in a_mips.iter().enumerate() {
            queue.write_texture(
                gpu::TexelCopyTextureInfo {
                    texture: &albedo_tex,
                    mip_level: mip as u32,
                    origin: gpu::Origin3d { x: 0, y: 0, z: layer },
                    aspect: gpu::TextureAspect::All,
                },
                data,
                gpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(mw * 4),
                    rows_per_image: Some(mw),
                },
                gpu::Extent3d { width: mw, height: mw, depth_or_array_layers: 1 },
            );
            queue.write_texture(
                gpu::TexelCopyTextureInfo {
                    texture: &normal_tex,
                    mip_level: mip as u32,
                    origin: gpu::Origin3d { x: 0, y: 0, z: layer },
                    aspect: gpu::TextureAspect::All,
                },
                &n_mips[mip],
                gpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(mw * 4),
                    rows_per_image: Some(mw),
                },
                gpu::Extent3d { width: mw, height: mw, depth_or_array_layers: 1 },
            );
            mw = (mw / 2).max(1);
        }
    }

    let albedo_view = albedo_tex.create_view(&gpu::TextureViewDescriptor {
        dimension: Some(gpu::TextureViewDimension::D2Array),
        ..Default::default()
    });
    let normal_view = normal_tex.create_view(&gpu::TextureViewDescriptor {
        dimension: Some(gpu::TextureViewDimension::D2Array),
        ..Default::default()
    });
    let sampler = device.create_sampler(&gpu::SamplerDescriptor {
        label: Some("island-tex-sampler"),
        address_mode_u: gpu::AddressMode::Repeat,
        address_mode_v: gpu::AddressMode::Repeat,
        address_mode_w: gpu::AddressMode::ClampToEdge,
        mag_filter: gpu::FilterMode::Linear,
        min_filter: gpu::FilterMode::Linear,
        mipmap_filter: gpu::MipmapFilterMode::Linear,
        anisotropy_clamp: 4,
        ..Default::default()
    });
    (albedo_view, normal_view, sampler)
}

/// Crisp 5x7 pixel font bitmaps for calendar digits 0-9.
const DIGITS_5X7: [[u8; 7]; 10] = [
    [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110], // 0
    [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110], // 1
    [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111], // 2
    [0b01110, 0b10001, 0b00001, 0b00110, 0b00001, 0b10001, 0b01110], // 3
    [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010], // 4
    [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110], // 5
    [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110], // 6
    [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000], // 7
    [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110], // 8
    [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100], // 9
];

/// Dynamic 512x256 RGBA8 sRGB screen atlas:
/// - Top row: 4 studio monitors at `(i * 128, 0, 128, 96)`
/// - Bottom-left: Cabin calendar at `(0, 128, 128, 128)`
/// - Bottom-mid: Arcade cartridge screen at `(128, 128, 128, 128)`
pub struct ScreenAtlas {
    pub pixels: Vec<u8>,
}

impl Default for ScreenAtlas {
    fn default() -> Self {
        let mut s = Self {
            pixels: vec![255u8; (SCREEN_W * SCREEN_H * 4) as usize],
        };
        for i in 0..4 {
            s.draw_monitor(i, i < 2, 0.0);
        }
        s.draw_calendar(26);
        s.draw_cartridge("board");
        s
    }
}

impl ScreenAtlas {
    #[inline]
    fn put(&mut self, x: i32, y: i32, col: [u8; 4]) {
        if x < 0 || y < 0 || x >= SCREEN_W as i32 || y >= SCREEN_H as i32 {
            return;
        }
        let i = ((y as u32 * SCREEN_W + x as u32) * 4) as usize;
        self.pixels[i..i + 4].copy_from_slice(&col);
    }

    fn rect(&mut self, x: i32, y: i32, w: i32, h: i32, col: [u8; 4]) {
        for dy in 0..h {
            for dx in 0..w {
                self.put(x + dx, y + dy, col);
            }
        }
    }

    fn disc(&mut self, cx: i32, cy: i32, r: i32, col: [u8; 4]) {
        let r2 = (r * r) as f32;
        for dy in -r..=r {
            for dx in -r..=r {
                if ((dx * dx + dy * dy) as f32) <= r2 + 0.5 {
                    self.put(cx + dx, cy + dy, col);
                }
            }
        }
    }

    fn ellipse_ring(&mut self, cx: f32, cy: f32, rx: f32, ry: f32, thick: f32, rot: f32, col: [u8; 4]) {
        let (cr, sr) = (rot.cos(), rot.sin());
        let bound = rx.max(ry) + thick + 2.0;
        for py in (cy - bound) as i32..=(cy + bound) as i32 {
            for px in (cx - bound) as i32..=(cx + bound) as i32 {
                let dx = px as f32 - cx;
                let dy = py as f32 - cy;
                let lx = (dx * cr + dy * sr) / rx.max(1.0);
                let ly = (-dx * sr + dy * cr) / ry.max(1.0);
                let dist = (lx.hypot(ly) - 1.0).abs() * rx.min(ry);
                if dist <= thick * 0.5 {
                    self.put(px, py, col);
                }
            }
        }
    }

    /// Draws Studio monitor `desk_idx` (0..4) into `(desk_idx * 128, 0, 128, 96)`.
    pub fn draw_monitor(&mut self, desk_idx: usize, active: bool, now_sec: f32) {
        let ox = (desk_idx.min(3) as i32) * 128;
        let w = 128;
        let h = 96;
        let bg = if active { [0x0C, 0x19, 0x2C, 255] } else { [0x15, 0x1D, 0x2B, 255] };
        let bar = if active { [0x13, 0x29, 0x44, 255] } else { [0x1F, 0x29, 0x3B, 255] };
        self.rect(ox, 0, w, h, bg);
        self.rect(ox, 0, w, 16, bar);
        // 3 window dots
        self.disc(ox + 9, 8, 3, [0xFB, 0x71, 0x85, 255]);
        self.disc(ox + 19, 8, 3, [0xFB, 0xBF, 0x24, 255]);
        self.disc(ox + 29, 8, 3, [0x34, 0xD3, 0x99, 255]);

        if !active {
            self.rect(ox + 22, 34, 82, 7, [0x3B, 0x4B, 0x61, 255]);
            self.rect(ox + 22, 48, 56, 5, [0x33, 0x41, 0x55, 255]);
            return;
        }

        let accents: [[u8; 4]; 4] = [
            [0x38, 0xBD, 0xF8, 255],
            [0x34, 0xD3, 0x99, 255],
            [0xC4, 0xB5, 0xFD, 255],
            [0xFB, 0xBF, 0x24, 255],
        ];
        let shift = ((now_sec * 1.4 + desk_idx as f32) as usize) % 3;
        for i in 0..6 {
            let y = 24 + i as i32 * 10;
            let indent = (((i + desk_idx) % 2) * 8) as i32;
            let len = (26 + ((i * 23 + desk_idx * 17 + shift * 11) % 44)) as i32;
            self.rect(ox + 8 + indent, y, len, 5, accents[(i + desk_idx) % 4]);
        }
        // Live vertical bar telemetry on right
        let base_x = ox + 84;
        for i in 0..5 {
            let bh = (12.0 + (now_sec * 2.8 + i as f32 * 0.9 + desk_idx as f32).sin().abs() * 34.0) as i32;
            let col = if i % 2 == 0 {
                [0x22, 0xD3, 0xEE, 255]
            } else {
                [0x34, 0xD3, 0x99, 255]
            };
            self.rect(base_x + i * 8, h - 10 - bh, 5, bh, col);
        }
        // Blinking cursor
        if (now_sec * 6.0).sin() > 0.0 {
            self.rect(ox + 44, 24 + (shift + 2) as i32 * 10, 4, 6, [0xF8, 0xFA, 0xFC, 255]);
        }
    }

    /// Draws Cabin Calendar into `(0, 128, 128, 128)`.
    pub fn draw_calendar(&mut self, day: u32) {
        let ox = 0;
        let oy = 128;
        self.rect(ox, oy, 128, 128, [0xFA, 0xF5, 0xEA, 255]);
        self.rect(ox, oy, 128, 30, [0xD9, 0x77, 0x57, 255]);
        // Subtle header pill bar representing weekday label
        self.rect(ox + 38, oy + 12, 52, 6, [0xFF, 0xF4, 0xEC, 255]);

        // Crisp scaled 5x7 day digits
        let d = day.clamp(1, 31);
        let digits: Vec<usize> = if d >= 10 {
            vec![(d / 10) as usize, (d % 10) as usize]
        } else {
            vec![d as usize]
        };
        let scale = 9;
        let gap = 8;
        let total_w = digits.len() as i32 * (5 * scale) + (digits.len() as i32 - 1) * gap;
        let start_x = ox + (128 - total_w) / 2;
        let start_y = oy + 46;
        let ink = [0x2B, 0x21, 0x1A, 255];
        for (di, &val) in digits.iter().enumerate() {
            let dx_off = start_x + di as i32 * (5 * scale + gap);
            let bmp = DIGITS_5X7[val];
            for (row, bits) in bmp.iter().enumerate() {
                for col in 0..5 {
                    if (bits >> (4 - col)) & 1 == 1 {
                        self.rect(
                            dx_off + col * scale,
                            start_y + row as i32 * scale,
                            scale,
                            scale,
                            ink,
                        );
                    }
                }
            }
        }
    }

    /// Draws Arcade Kiosk cartridge screen into `(128, 128, 128, 128)`.
    pub fn draw_cartridge(&mut self, kind: &str) {
        let ox = 128;
        let oy = 128;
        let bg = match kind {
            "star" => [0x1E, 0x1B, 0x4B, 255],
            "code" => [0x0F, 0x17, 0x2A, 255],
            _ => [0x18, 0x2B, 0x2D, 255],
        };
        self.rect(ox, oy, 128, 128, bg);
        match kind {
            "board" => {
                let grid = [0x94, 0xA3, 0xB8, 255];
                for i in 1..4 {
                    self.rect(ox + i * 32 - 1, oy + 12, 3, 104, grid);
                    self.rect(ox + 12, oy + i * 32 - 1, 104, 3, grid);
                }
                self.disc(ox + 48, oy + 48, 11, [0xF8, 0xFA, 0xFC, 255]);
                self.disc(ox + 80, oy + 80, 11, [0x38, 0xBD, 0xF8, 255]);
            }
            "code" => {
                for i in 0..4 {
                    self.rect(ox + 16, oy + 22 + i * 20, 42 + (i % 2) * 38, 9, [0x38, 0xBD, 0xF8, 255]);
                }
                self.rect(ox + 16, oy + 102, 64, 9, [0x34, 0xD3, 0x99, 255]);
            }
            "star" => {
                self.disc(ox + 64, oy + 64, 22, [0xFD, 0xE0, 0x47, 255]);
                self.ellipse_ring(
                    (ox + 64) as f32,
                    (oy + 64) as f32,
                    46.0,
                    16.0,
                    4.0,
                    -0.3,
                    [0xC4, 0xB5, 0xFD, 255],
                );
            }
            _ => {
                let cols = [
                    [0x38, 0xBD, 0xF8, 255],
                    [0x34, 0xD3, 0x99, 255],
                    [0xFB, 0xBF, 0x24, 255],
                    [0xFB, 0x71, 0x85, 255],
                ];
                for (idx, col) in cols.iter().enumerate() {
                    let gx = ox + (idx as i32 % 2) * 64 + 8;
                    let gy = oy + (idx as i32 / 2) * 64 + 8;
                    self.rect(gx, gy, 48, 48, *col);
                }
            }
        }
    }

    /// Draws brass-framed Cabin Houseplate plaque (`NO.XXX`) into `(256, 128, 256, 128)`.
    pub fn draw_doorplate(&mut self, number: &str) {
        let ox = 256;
        let oy = 128;
        let w = 256;
        let h = 128;
        // Deep warm espresso walnut plaque interior + crisp brass double border
        self.rect(ox, oy, w, h, [0x3B, 0x26, 0x18, 255]);
        self.rect(ox + 6, oy + 6, w - 12, h - 12, [0xD4, 0xA8, 0x5D, 255]);
        self.rect(ox + 12, oy + 12, w - 24, h - 24, [0x4A, 0x30, 0x1E, 255]);
        // Subtle corner brass rivets
        for (rx, ry) in [(22, 22), (w - 22, 22), (22, h - 22), (w - 22, h - 22)] {
            self.disc(ox + rx, oy + ry, 5, [0xF3, 0xD2, 0x8A, 255]);
        }

        let clean: String = number
            .trim()
            .to_ascii_uppercase()
            .chars()
            .filter(|c| c.is_ascii_digit() || matches!(c, 'N' | 'O' | '.' | '-'))
            .take(8)
            .collect();
        let text = if clean.is_empty() { "NO.001" } else { clean.as_str() };
        let scale = 6;
        let gap = 5;
        let total_w = text.len() as i32 * (5 * scale) + (text.len() as i32 - 1).max(0) * gap;
        let start_x = ox + (w - total_w) / 2;
        let start_y = oy + (h - 7 * scale) / 2;
        let ink = [0xFF, 0xF1, 0xD0, 255];

        const GLYPH_N: [u8; 7] = [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001];
        const GLYPH_O: [u8; 7] = [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110];
        const GLYPH_DOT: [u8; 7] = [0, 0, 0, 0, 0, 0b00100, 0b00100];
        const GLYPH_DASH: [u8; 7] = [0, 0, 0, 0b11111, 0, 0, 0];

        for (ci, ch) in text.chars().enumerate() {
            let bmp = match ch {
                '0'..='9' => DIGITS_5X7[(ch as u8 - b'0') as usize],
                'N' => GLYPH_N,
                'O' => GLYPH_O,
                '.' => GLYPH_DOT,
                '-' => GLYPH_DASH,
                _ => [0; 7],
            };
            let cx = start_x + ci as i32 * (5 * scale + gap);
            for (row, bits) in bmp.iter().enumerate() {
                for col in 0..5 {
                    if (bits >> (4 - col)) & 1 == 1 {
                        self.rect(cx + col * scale, start_y + row as i32 * scale, scale, scale, ink);
                    }
                }
            }
        }
    }

    pub fn upload(&self, queue: &gpu::Queue, tex: &gpu::Texture) {
        self.upload_region(queue, tex, SCREEN_W, SCREEN_H);
    }

    pub fn upload_monitors(&self, queue: &gpu::Queue, tex: &gpu::Texture, cabin: bool) {
        // The workbench uses the first tile, the island studio uses all four.
        self.upload_region(queue, tex, if cabin { 128 } else { SCREEN_W }, 96);
    }

    fn upload_region(&self, queue: &gpu::Queue, tex: &gpu::Texture, width: u32, height: u32) {
        queue.write_texture(
            gpu::TexelCopyTextureInfo {
                texture: tex,
                mip_level: 0,
                origin: gpu::Origin3d::ZERO,
                aspect: gpu::TextureAspect::All,
            },
            &self.pixels,
            gpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SCREEN_W * 4),
                rows_per_image: Some(SCREEN_H),
            },
            gpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_all_layers_and_mip_chains() {
        for layer in 0..TEX_LAYERS {
            let (albedo, normal) = build_layer_pair(layer);
            assert_eq!(albedo.len(), (TEX_SIZE * TEX_SIZE * 4) as usize);
            assert_eq!(normal.len(), (TEX_SIZE * TEX_SIZE * 4) as usize);
            if layer > 0 {
                // Ensure painterly layers have real tonal variation, not flat fills.
                let first = albedo[0];
                assert!(albedo.chunks_exact(4).any(|p| p[0] != first));
            }
            if layer == TEX_PLAZA_STONE {
                let a_mips = generate_albedo_mips(&albedo, TEX_SIZE);
                let n_mips = generate_normal_mips(&normal, TEX_SIZE);
                assert_eq!(a_mips.len(), TEX_MIPS as usize);
                assert_eq!(n_mips.len(), TEX_MIPS as usize);
                assert_eq!(a_mips.last().unwrap().len(), 4);
                assert_eq!(n_mips.last().unwrap().len(), 4);
            }
        }
    }

    #[test]
    fn screen_atlas_draws_all_tiles() {
        let mut atlas = ScreenAtlas::default();
        assert_eq!(atlas.pixels.len(), (SCREEN_W * SCREEN_H * 4) as usize);
        atlas.draw_monitor(2, true, 1.5);
        atlas.draw_calendar(12);
        atlas.draw_cartridge("star");
        atlas.draw_doorplate("NO.007");
        // Verify calendar terracotta header row at (10, 132)
        let ci = ((132 * SCREEN_W + 10) * 4) as usize;
        assert_eq!(&atlas.pixels[ci..ci + 3], &[0xD9, 0x77, 0x57]);
        // Verify arcade star center yellow at (192, 192)
        let si = ((192 * SCREEN_W + 192) * 4) as usize;
        assert_eq!(&atlas.pixels[si..si + 3], &[0xFD, 0xE0, 0x47]);
        // Verify brass border inside doorplate tile at (264, 136)
        let di = ((136 * SCREEN_W + 264) * 4) as usize;
        assert_eq!(&atlas.pixels[di..di + 3], &[0xD4, 0xA8, 0x5D]);
    }
}
