//! Procedural coat generation shared by every native target.
pub const ROOT_COUNT: usize = 32_000;
pub const STRIDE: usize = 12;

fn surface(x: f32, y: f32, z: f32) -> [f32; 3] {
    let p = 3.05_f32;
    let r = (x.abs().powf(p) + y.abs().powf(p) + z.abs().powf(p)).powf(-1.0 / p);
    [0.258 * r * x, 0.242 * r * y, 0.254 * r * z]
}
fn signed_pow(v: f32) -> f32 {
    v.signum() * v.abs().powf(2.05)
}

/// Generate roots and comb vectors in the vertex format consumed by WGSL.
pub fn roots() -> Vec<f32> {
    let mut out = vec![0.0; ROOT_COUNT * STRIDE];
    let mut seed = 7821_u32;
    let random = |seed: &mut u32| {
        *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        ((*seed >> 8) as f32) / (u32::MAX >> 8) as f32
    };
    for i in 0..ROOT_COUNT {
        let y = 2.0 * ((i as f32 * 0.754_877_666_25 + 0.5) % 1.0) - 1.0;
        let phi = std::f32::consts::TAU * ((i as f32 * 0.569_840_291 + 0.5) % 1.0);
        let radius = (1.0 - y * y).sqrt();
        let x = radius * phi.cos();
        let z = radius * phi.sin();
        let point = surface(x, y, z);
        let nx = signed_pow(x) / 0.258;
        let ny = signed_pow(y) / 0.242;
        let nz = signed_pow(z) / 0.254;
        let nl = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
        let swirl = (15.0 * y + 7.0 * z + (23.0 * x).sin()).sin();
        let tuft = (19.0 * x - 8.0 * z + 3.0 * swirl).cos();
        // w tags the three coat layers. The renderer keeps the undercoat
        // compact and lets sparse guard hairs catch the rim light.
        let layer = match i % 16 {
            0 => 0.98,
            1..=4 => 0.68 + 0.22 * random(&mut seed),
            _ => 0.06 + 0.46 * random(&mut seed),
        };
        let base = i * STRIDE;
        out[base..base + 3].copy_from_slice(&point);
        out[base + 4..base + 7].copy_from_slice(&[nx / nl, ny / nl, nz / nl]);
        out[base + 8..base + 12].copy_from_slice(&[
            0.33 * swirl + 0.52 * x + 0.48 * (random(&mut seed) - 0.5),
            -0.63 + 0.35 * tuft + 0.45 * (random(&mut seed) - 0.5),
            0.32 * tuft - 0.2 + 0.5 * (random(&mut seed) - 0.5),
            layer,
        ]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn layered_roots_cover_the_body() {
        let roots = roots();
        assert_eq!(roots.len(), ROOT_COUNT * STRIDE);
        let layers: Vec<_> = roots.chunks_exact(STRIDE).map(|v| v[11]).collect();
        assert!(layers.iter().any(|v| *v < 0.55));
        assert!(layers.iter().any(|v| *v > 0.65 && *v < 0.94));
        assert!(layers.iter().any(|v| *v > 0.95));
        assert!(roots.iter().all(|v| v.is_finite()));
    }
}
