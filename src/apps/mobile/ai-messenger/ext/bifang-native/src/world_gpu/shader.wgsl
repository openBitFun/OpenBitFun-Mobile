// Unified WGSL shaders for Bifang World 3D (Metal / Vulkan / GLES via wgpu 30).
// PBR + analytical Studio RoomEnvironment IBL + 256x256 mipmapped Texture2DArray albedo & normal maps
// + 2048x2048 9-tap soft PCF shadows + 4x MSAA + dynamic screen atlas + additive halos.

struct FrameUniforms {
    vp: mat4x4f,
    inv_vp: mat4x4f,
    light_vp: mat4x4f,
    cam_pos: vec4f,      // xyz = camera world pos, w = timeSec
    sun_dir: vec4f,      // xyz = normalized dir to sun, w = exposure
    sun_color: vec4f,    // rgb = linear sun color * intensity, w = fog_density
    hemi_sky: vec4f,     // rgb = linear hemi sky * intensity, w = star_opacity
    hemi_ground: vec4f,  // rgb = linear hemi ground * intensity, w = sun_disc_opacity
    fog_color: vec4f,    // rgb = linear fog, w = moon_disc_opacity
    sky_top: vec4f,      // rgb = linear sky top
    sky_mid: vec4f,      // rgb = linear sky mid
    sky_bot: vec4f,      // rgb = linear sky bot
    water_color: vec4f,  // rgb = linear water mid
    water_foam: vec4f,   // rgb = linear foam
    lamp_pos: vec4f,     // xyz = primary local lamp, w = lamp_intensity
    lamp_color: vec4f,   // rgb = local lamp color
    rim_color: vec4f,    // rgb = mood rim color
    local_lights: vec4f, // x = campfire, y = holo, z = cabin, w = env_intensity
    cam_right: vec4f,    // xyz = camera right vector
    cam_up: vec4f,       // xyz = camera up vector
}

struct IslandMat {
    color_emissive: vec4f, // rgb = linear albedo, w = emissive intensity
    params: vec4f,         // x = roughness, y = metallic, z = tex_layer, w = bump_scale
}

struct ActorUniforms {
    body: mat4x4f,
    tint_top: vec4f,
    tint_bottom: vec4f,
    sway: vec4f,   // xyz = sway, w = fur_width
    scale: vec4f,  // x = actor scale
}

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(0) @binding(1) var<uniform> mats: array<IslandMat, 20>;
@group(0) @binding(2) var shadow_tex: texture_depth_2d;
@group(0) @binding(3) var shadow_cmp: sampler_comparison;
@group(0) @binding(4) var albedo_arr: texture_2d_array<f32>;
@group(0) @binding(5) var normal_arr: texture_2d_array<f32>;
@group(0) @binding(6) var tex_sampler: sampler;
@group(0) @binding(7) var screen_tex: texture_2d<f32>;
@group(1) @binding(0) var<uniform> actor: ActorUniforms;

const PI: f32 = 3.14159265;

fn aces_tonemap(x: vec3f) -> vec3f {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

fn linear_to_srgb(c: vec3f) -> vec3f {
    let mapped = aces_tonemap(c * frame.sun_dir.w);
    let lo = mapped * 12.92;
    let hi = 1.055 * pow(max(mapped, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
    return select(hi, lo, mapped <= vec3f(0.0031308));
}

fn apply_fog(col: vec3f, world_pos: vec3f) -> vec3f {
    let dist = length(world_pos - frame.cam_pos.xyz);
    let d = max(0.0, dist - 8.0) * frame.sun_color.w;
    let f = clamp(1.0 - exp(-d * d * 0.45), 0.0, 0.85);
    return mix(col, frame.fog_color.rgb, f);
}

fn sample_shadow(world_pos: vec3f, normal: vec3f) -> f32 {
    let biased = world_pos + normal * 0.028;
    let lp = frame.light_vp * vec4f(biased, 1.0);
    if lp.w <= 0.0 {
        return 1.0;
    }
    let ndc = lp.xyz / lp.w;
    let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z < 0.0 || ndc.z > 1.0 {
        return 1.0;
    }
    let texel = 1.0 / 2048.0;
    let depth = ndc.z - 0.0008;
    var sum = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            sum += textureSampleCompareLevel(
                shadow_tex,
                shadow_cmp,
                uv + vec2f(f32(dx) * texel, f32(dy) * texel),
                depth,
            );
        }
    }
    return sum * (1.0 / 9.0);
}

fn point_light(pos: vec3f, normal: vec3f, lpos: vec3f, lcol: vec3f, intensity: f32) -> vec3f {
    let to_l = lpos - pos;
    let d2 = dot(to_l, to_l) + 0.4;
    let atten = intensity / (1.0 + d2 * 0.35);
    let ndl = max(dot(normal, normalize(to_l)), 0.14);
    return lcol * atten * ndl;
}

/// Analytical Studio RoomEnvironment approximation matching Three.js PMREM `RoomEnvironment`.
fn eval_studio_ibl(dir: vec3f, rough: f32) -> vec3f {
    let d = normalize(dir);
    let r2 = rough * rough;
    let sharp = mix(18.0, 2.2, r2);
    // Warm overhead softbox ceiling
    let top_box = pow(max(d.y, 0.0), mix(5.0, 1.3, rough)) * vec3f(1.22, 1.18, 1.12);
    // Right-front warm studio key card
    let key_dir = normalize(vec3f(0.62, 0.48, 0.62));
    let key_card = pow(max(dot(d, key_dir), 0.0), sharp) * vec3f(1.35, 1.25, 1.08) * mix(1.0, 0.48, rough);
    // Left cool fill card
    let fill_dir = normalize(vec3f(-0.72, 0.34, 0.44));
    let fill_card = pow(max(dot(d, fill_dir), 0.0), sharp * 0.65) * vec3f(0.72, 0.88, 1.12) * mix(0.95, 0.50, rough);
    // Horizon bounce & ground neutral floor
    let grad = mix(vec3f(0.32, 0.30, 0.28), vec3f(0.72, 0.80, 0.90), d.y * 0.5 + 0.5);
    let studio = grad * 0.72 + top_box * 0.58 + key_card * 0.78 + fill_card * 0.56;
    return studio * frame.local_lights.w;
}

fn fresnel_schlick(cos_t: f32, f0: vec3f) -> vec3f {
    return f0 + (vec3f(1.0) - f0) * pow(clamp(1.0 - cos_t, 0.0, 1.0), 5.0);
}

fn fresnel_schlick_rough(cos_t: f32, f0: vec3f, rough: f32) -> vec3f {
    return f0 + (max(vec3f(1.0 - rough), f0) - f0) * pow(clamp(1.0 - cos_t, 0.0, 1.0), 5.0);
}

fn eval_pbr_direct(
    n: vec3f,
    v: vec3f,
    l: vec3f,
    albedo: vec3f,
    rough: f32,
    metallic: f32,
) -> vec3f {
    let ndl = max(dot(n, l), 0.0);
    if ndl <= 0.0 {
        return vec3f(0.0);
    }
    let ndv = max(dot(n, v), 0.001);
    let h = normalize(l + v);
    let ndh = max(dot(n, h), 0.0);
    let hdv = max(dot(h, v), 0.0);
    let a = max(rough * rough, 0.045);
    let a2 = a * a;
    let denom = ndh * ndh * (a2 - 1.0) + 1.0;
    let d_ggx = a2 / max(PI * denom * denom, 0.0001);
    let k = (rough + 1.0) * (rough + 1.0) * 0.125;
    let g_v = ndv / (ndv * (1.0 - k) + k);
    let g_l = ndl / (ndl * (1.0 - k) + k);
    let f0 = mix(vec3f(0.04), albedo, metallic);
    let f = fresnel_schlick(hdv, f0);
    let spec = (d_ggx * g_v * g_l * f) / max(4.0 * ndv * ndl, 0.001);
    let kd = (vec3f(1.0) - f) * (1.0 - metallic);
    return (kd * albedo * (1.0 / PI) + spec) * ndl;
}

fn hash21(p: vec2f) -> f32 {
    let q = fract(p * vec2f(123.34, 456.21));
    let r = q + dot(q, q + 45.32);
    return fract(r.x * r.y);
}

// ── 1. Sky Dome ─────────────────────────────────────────────────────────────

struct SkyOut {
    @builtin(position) clip: vec4f,
    @location(0) ndc: vec2f,
}

@vertex fn vs_sky(@builtin(vertex_index) vid: u32) -> SkyOut {
    let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
    let y = f32(vid & 2u) * 2.0 - 1.0;
    var out: SkyOut;
    out.clip = vec4f(x, y, 0.9999, 1.0);
    out.ndc = vec2f(x, y);
    return out;
}

@fragment fn fs_sky(s: SkyOut) -> @location(0) vec4f {
    let far4 = frame.inv_vp * vec4f(s.ndc, 1.0, 1.0);
    let dir = normalize(far4.xyz / far4.w - frame.cam_pos.xyz);
    let h = clamp(dir.y * 1.15 + 0.08, 0.0, 1.0);
    var col = mix(frame.sky_bot.rgb, frame.sky_mid.rgb, smoothstep(0.0, 0.34, h));
    col = mix(col, frame.sky_top.rgb, smoothstep(0.28, 0.88, h));

    let sd = max(dot(dir, normalize(frame.sun_dir.xyz)), 0.0);
    let sun_disc = smoothstep(0.9965, 0.999, sd) * frame.hemi_ground.w;
    let sun_halo = pow(sd, 12.0) * 0.28 * frame.hemi_ground.w;
    let moon_disc = smoothstep(0.9972, 0.9992, sd) * frame.fog_color.w;
    let moon_halo = pow(sd, 18.0) * 0.22 * frame.fog_color.w;
    col += vec3f(1.0, 0.92, 0.72) * (sun_disc * 1.25 + sun_halo);
    col += vec3f(0.76, 0.87, 1.0) * (moon_disc * 1.05 + moon_halo);

    // Crisp circular sub-cell twinkling pinpoints (never square blocks)
    if frame.hemi_sky.w > 0.02 && dir.y > 0.06 {
        let grid = vec2f(atan2(dir.z, dir.x), dir.y) * vec2f(96.0, 128.0);
        let cell = floor(grid);
        let rnd = hash21(cell);
        if rnd > 0.955 {
            let jx = hash21(cell + vec2f(17.1, 3.7)) - 0.5;
            let jy = hash21(cell + vec2f(5.3, 41.9)) - 0.5;
            let local = fract(grid) - vec2f(0.5 + jx * 0.45, 0.5 + jy * 0.45);
            let star_r = mix(0.11, 0.21, fract(rnd * 37.0));
            let dot_mask = smoothstep(star_r, star_r * 0.16, length(local));
            let tw = 0.55 + 0.45 * sin(frame.cam_pos.w * 2.4 + rnd * 90.0);
            col += vec3f(0.92, 0.96, 1.0) * dot_mask * tw * frame.hemi_sky.w * smoothstep(0.06, 0.26, dir.y);
        }
    }
    return vec4f(linear_to_srgb(col), 1.0);
}

// ── 2. Shadow Pass ──────────────────────────────────────────────────────────

@vertex fn vs_shadow_island(@location(0) pos: vec3f) -> @builtin(position) vec4f {
    return frame.light_vp * vec4f(pos, 1.0);
}

@vertex fn vs_shadow_actor(@location(0) pos: vec3f) -> @builtin(position) vec4f {
    return frame.light_vp * vec4f(pos, 1.0);
}

@vertex fn vs_shadow_plush(@location(0) pos: vec3f) -> @builtin(position) vec4f {
    return frame.light_vp * (actor.body * vec4f(pos, 1.0));
}

// ── 3. Island PBR Mesh Pass (Texture2DArray + Bump + Studio IBL + Glass) ───

struct IslandIn {
    @location(0) pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) ao: vec3f,
    @location(4) mat_id: u32,
}

struct IslandOut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) ao: vec3f,
    @location(4) @interpolate(flat) mat_id: u32,
}

@vertex fn vs_island(v: IslandIn) -> IslandOut {
    var out: IslandOut;
    out.clip = frame.vp * vec4f(v.pos, 1.0);
    out.world = v.pos;
    out.normal = v.normal;
    out.uv = v.uv;
    out.ao = v.ao;
    out.mat_id = v.mat_id;
    return out;
}

@fragment fn fs_island(s: IslandOut) -> @location(0) vec4f {
    let m = mats[min(s.mat_id, 19u)];
    let layer = clamp(i32(round(m.params.z)), 0, 9);
    // Sample arrays & screen-space derivatives unconditionally in uniform control flow
    let tex_albedo = textureSample(albedo_arr, tex_sampler, s.uv, layer);
    let tex_norm = textureSample(normal_arr, tex_sampler, s.uv, layer);
    let dp1 = dpdx(s.world);
    let dp2 = dpdy(s.world);
    let duv1 = dpdx(s.uv);
    let duv2 = dpdy(s.uv);

    let rough = m.params.x;
    let metallic = m.params.y;
    let bump_scale = m.params.w;
    let albedo = m.color_emissive.rgb * tex_albedo.rgb;

    var n = normalize(s.normal);
    if bump_scale > 0.001 {
        let det = duv1.x * duv2.y - duv1.y * duv2.x;
        if abs(det) > 1e-6 {
            let inv_det = 1.0 / det;
            let raw_t = (dp1 * duv2.y - dp2 * duv1.y) * inv_det;
            let raw_b = (dp2 * duv1.x - dp1 * duv2.x) * inv_det;
            let t_len = length(raw_t);
            let b_len = length(raw_b);
            if t_len > 1e-5 && b_len > 1e-5 {
                let t = normalize(raw_t - n * dot(n, raw_t));
                let b = normalize(raw_b - n * dot(n, raw_b));
                let tn = (tex_norm.xyz * 2.0 - vec3f(1.0)) * vec3f(bump_scale * 2.4, bump_scale * 2.4, 1.0);
                n = normalize(t * tn.x + b * tn.y + n * max(tn.z, 0.25));
            }
        }
    }

    let v = normalize(frame.cam_pos.xyz - s.world);
    let ndv = max(dot(n, v), 0.001);
    let sun_dir = normalize(frame.sun_dir.xyz);
    let refl = reflect(-v, n);
    let sh = mix(0.46, 1.0, sample_shadow(s.world, n));

    let hemi_k = n.y * 0.5 + 0.5;
    let hemi = mix(frame.hemi_ground.rgb, frame.hemi_sky.rgb, hemi_k);
    let f0 = mix(vec3f(0.04), albedo, metallic);
    let f_ibl = fresnel_schlick_rough(ndv, f0, rough);
    let kd_ibl = (vec3f(1.0) - f_ibl) * (1.0 - metallic);

    let env_diff = eval_studio_ibl(n, 0.92);
    let env_spec = eval_studio_ibl(refl, rough);
    let ambient = kd_ibl * albedo * (hemi * 0.44 + env_diff * 0.34);
    let ibl_spec = env_spec * f_ibl * mix(1.0, 0.32, rough);

    let direct_sun = eval_pbr_direct(n, v, sun_dir, albedo, rough, metallic) * frame.sun_color.rgb * sh * 1.45;
    var lit = ambient + ibl_spec + direct_sun;

    // 3 real-time local atmosphere point lights
    lit += albedo * (1.0 - metallic * 0.5) * point_light(s.world, n, vec3f(-3.6, 0.9, 4.8), vec3f(1.0, 0.56, 0.22), frame.local_lights.x * 0.65);
    lit += albedo * (1.0 - metallic * 0.5) * point_light(s.world, n, vec3f(1.6, 1.85, -1.6), vec3f(0.22, 0.74, 0.97), frame.local_lights.y * 0.65);
    lit += albedo * (1.0 - metallic * 0.5) * point_light(s.world, n, vec3f(-4.6, 2.2, -3.5), vec3f(1.0, 0.81, 0.48), frame.local_lights.z * 0.65);

    let is_special = s.mat_id == 11u || s.mat_id == 16u || s.mat_id == 17u || s.mat_id == 18u;
    let ao_k = select(mix(0.54, 1.0, clamp(s.ao.r, 0.0, 1.0)), 1.0, is_special);

    if s.mat_id == 17u {
        // Glass / mirror Fresnel reflection matching Three.js clear glass
        let glass_f = 0.12 + 0.84 * pow(1.0 - ndv, 3.5);
        let sky_refl = mix(frame.sky_mid.rgb, frame.sky_top.rgb, clamp(refl.y * 0.8 + 0.2, 0.0, 1.0));
        let glass_col = mix(albedo * 0.65, eval_studio_ibl(refl, 0.06) + sky_refl * 0.35, glass_f);
        let alpha = clamp(0.32 + glass_f * 0.52, 0.32, 0.88);
        return vec4f(linear_to_srgb(apply_fog(glass_col, s.world)) * alpha, alpha);
    }

    let final_lin = apply_fog(lit * ao_k + albedo * m.color_emissive.w, s.world);
    return vec4f(linear_to_srgb(final_lin), 1.0);
}

// ── 4. Dynamic Screen Atlas Quad Pass (Monitors, Calendar, Arcade) ──────────

struct ScreenIn {
    @location(0) pos: vec3f,
    @location(1) uv: vec2f,
    @location(2) color: vec4f,
    @location(3) kind: f32,
}

struct ScreenOut {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) world: vec3f,
    @location(2) color: vec4f,
}

@vertex fn vs_screen(v: ScreenIn) -> ScreenOut {
    var out: ScreenOut;
    out.clip = frame.vp * vec4f(v.pos, 1.0);
    out.uv = v.uv;
    out.world = v.pos;
    out.color = v.color;
    return out;
}

@fragment fn fs_screen(s: ScreenOut) -> @location(0) vec4f {
    let tex = textureSample(screen_tex, tex_sampler, s.uv);
    let col = apply_fog(tex.rgb * s.color.rgb, s.world);
    return vec4f(linear_to_srgb(col), 1.0);
}

// ── 5. Ocean Water Pass ─────────────────────────────────────────────────────

struct WaterOut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) wave: f32,
}

@vertex fn vs_ocean(@location(0) pos: vec3f) -> WaterOut {
    let t = frame.cam_pos.w;
    let wave = sin(pos.x * 0.25 + t * 1.1) * cos(pos.z * 0.22 + t * 0.85) * 0.05;
    let wp = vec3f(pos.x, pos.y + wave, pos.z);
    var out: WaterOut;
    out.clip = frame.vp * vec4f(wp, 1.0);
    out.world = wp;
    out.wave = wave;
    return out;
}

@fragment fn fs_ocean(s: WaterOut) -> @location(0) vec4f {
    let t = frame.cam_pos.w;
    let r = length(s.world.xz);
    let shallow = mix(frame.water_color.rgb, vec3f(0.16, 0.78, 0.76), 0.36);
    let deep = frame.water_color.rgb * 0.52;
    let shore_k = smoothstep(10.8, 15.8, r);
    let deep_k = smoothstep(15.5, 38.0, r);
    var col = mix(shallow, frame.water_color.rgb, shore_k);
    col = mix(col, deep, deep_k);

    let caust_mask = 1.0 - smoothstep(11.4, 18.8, r);
    let cuv = s.world.xz * 0.62;
    let c1 = sin(cuv.x * 2.4 + t * 1.1 + sin(cuv.y * 1.9 - t * 0.7));
    let c2 = cos(cuv.y * 2.6 - t * 0.9 + cos(cuv.x * 2.1 + t * 0.6));
    let caustic = smoothstep(0.68, 1.0, (c1 * c2 + 1.0) * 0.5) * caust_mask * 0.34;
    col += frame.water_foam.rgb * caustic;

    let ang = atan2(s.world.z, s.world.x);
    let ring1 = smoothstep(0.20, 0.0, abs(r - 12.1 + sin(ang * 5.0 + t * 1.3) * 0.28));
    let ring2 = smoothstep(0.24, 0.0, abs(r - 13.05 - sin(t * 1.1 + r * 0.8) * 0.18)) * 0.45;
    let crest = smoothstep(0.036, 0.05, s.wave) * 0.16;
    col = mix(col, frame.water_foam.rgb, clamp(ring1 * 0.80 + ring2 + crest, 0.0, 0.86));

    let v = normalize(frame.cam_pos.xyz - s.world);
    let n = normalize(vec3f(cos(s.world.x * 0.4 + t) * 0.06, 1.0, sin(s.world.z * 0.4 + t * 0.8) * 0.06));
    let h = normalize(normalize(frame.sun_dir.xyz) + v);
    let spec = pow(max(dot(n, h), 0.0), 48.0) * 0.48;
    col += vec3f(1.0, 0.96, 0.88) * spec;

    let horizon_fade = smoothstep(24.0, 68.0, r);
    col = mix(col, frame.sky_bot.rgb, horizon_fade);
    let alpha = mix(0.78, 0.98, deep_k);
    return vec4f(linear_to_srgb(col) * alpha, alpha);
}

// ── 6. Dynamic Solid Actors & Props PBR Pass ────────────────────────────────

struct ActorIn {
    @location(0) pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec4f, // rgb = albedo, a = emissive
    @location(3) mat: vec4f,   // x = rough, y = metallic, z = clearcoat, w = flags (>0.5 backside shell)
}

struct ActorOut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec4f,
    @location(3) mat: vec4f,
}

@vertex fn vs_actor(v: ActorIn) -> ActorOut {
    var out: ActorOut;
    out.clip = frame.vp * vec4f(v.pos, 1.0);
    out.world = v.pos;
    out.normal = v.normal;
    out.color = v.color;
    out.mat = v.mat;
    return out;
}

@fragment fn fs_actor(s: ActorOut, @builtin(front_facing) front_facing: bool) -> @location(0) vec4f {
    let flags = s.mat.w;
    if flags > 0.5 {
        if front_facing {
            discard;
        }
        let col = apply_fog(s.color.rgb, s.world);
        return vec4f(linear_to_srgb(col), 1.0);
    }

    let rough = s.mat.x;
    let metallic = s.mat.y;
    let clearcoat = s.mat.z;
    let n = normalize(s.normal);
    let v = normalize(frame.cam_pos.xyz - s.world);
    let ndv = max(dot(n, v), 0.001);
    let refl = reflect(-v, n);
    let sun_dir = normalize(frame.sun_dir.xyz);
    let sh = mix(0.56, 1.0, sample_shadow(s.world, n));

    let hemi_k = n.y * 0.5 + 0.5;
    let hemi = mix(frame.hemi_ground.rgb, frame.hemi_sky.rgb, hemi_k);
    let f0 = mix(vec3f(0.04), s.color.rgb, metallic);
    let f_ibl = fresnel_schlick_rough(ndv, f0, rough);
    let kd_ibl = (vec3f(1.0) - f_ibl) * (1.0 - metallic);

    let env_diff = eval_studio_ibl(n, 0.9);
    let env_spec = eval_studio_ibl(refl, rough);
    var lit = kd_ibl * s.color.rgb * (hemi * 0.50 + env_diff * 0.42);
    lit += env_spec * f_ibl * mix(1.05, 0.30, rough);

    if flags < -0.5 {
        // Soft wrapped anime toon-PBR shading for porcelain skin, pastel fabrics, and silky hair
        let wrap_ndl = smoothstep(-0.35, 0.85, dot(n, sun_dir));
        let shadow_lift = mix(0.68, 1.12, wrap_ndl * mix(0.76, 1.0, sh));
        lit = s.color.rgb * (hemi * 0.44 + env_diff * 0.34 + frame.sun_color.rgb * shadow_lift * 0.52);
        // Soft warm peach rim glow around anime silhouette
        let anime_rim = pow(1.0 - ndv, 2.5);
        lit += vec3f(1.0, 0.84, 0.80) * anime_rim * 0.20;
        // Silky Angel Ring (天使光环) hair highlight band across upper crown
        if flags < -1.5 {
            let half_v = normalize(sun_dir + v);
            let halo_band = pow(clamp(1.0 - abs(dot(n, half_v) - 0.84) * 5.2, 0.0, 1.0), 2.4)
                * smoothstep(0.08, 0.55, n.y);
            lit += mix(s.color.rgb, vec3f(1.0, 0.96, 0.92), 0.65) * halo_band * 0.42;
        }
    } else {
        lit += eval_pbr_direct(n, v, sun_dir, s.color.rgb, rough, metallic) * frame.sun_color.rgb * sh * 1.35;
        // Optional porcelain / lacquer clearcoat sheen
        if clearcoat > 0.01 {
            let f_cc = 0.04 + 0.96 * pow(clamp(1.0 - ndv, 0.0, 1.0), 5.0);
            lit += eval_studio_ibl(refl, 0.12) * f_cc * clearcoat * 0.95;
        }
        let rim = pow(1.0 - ndv, 2.6);
        lit += frame.rim_color.rgb * rim * 0.14;
    }

    lit += s.color.rgb * s.color.a;
    lit = apply_fog(lit, s.world);
    return vec4f(linear_to_srgb(lit), 1.0);
}

// ── 7. Ombre Plush Puffball Core & Instanced Fur Ribbons (1:1 plush.ts) ─────

struct PlushOut {
    @builtin(position) clip: vec4f,
    @location(0) color: vec3f,
    @location(1) world: vec3f,
}

fn shade_plush(base: vec3f, n_obj: vec3f, t: f32, seed: f32, p_local: vec3f) -> PlushOut {
    let dir = normalize(base);
    let face = smoothstep(0.5, 0.88, dir.z) *
        (1.0 - smoothstep(0.64, 1.0, length(base.xy * vec2f(4.2, 5.4))));
    let socket = smoothstep(0.90, 1.0, dir.y);
    let world = (actor.body * vec4f(p_local, 1.0)).xyz;
    let nm = mat3x3f(actor.body[0].xyz, actor.body[1].xyz, actor.body[2].xyz);
    let n_world = normalize(nm * n_obj);
    let v_world = normalize(frame.cam_pos.xyz - world);
    let rim = pow(1.0 - clamp(dot(n_world, v_world), 0.0, 1.0), 2.3);
    let sun_dir = normalize(frame.sun_dir.xyz);
    let diffuse = smoothstep(-0.65, 1.0, dot(n_world, sun_dir));
    let cavity = 1.0 - 0.46 * socket;
    let fibre = mix((0.68 + 0.58 * t) * (0.82 + seed * 0.38), 0.84 + 0.10 * t, face * 0.85);

    // Exact multipliers from world-scene/plush.ts:145-156, 253-259
    let ambient = frame.hemi_sky.rgb * 0.72 * (0.76 + n_world.y * 0.34);
    let bounce = frame.hemi_ground.rgb * 0.52 * (0.58 - n_world.y * 0.50);
    let sunlight = frame.sun_color.rgb * 0.56 * diffuse * 0.95;
    let lamp = frame.lamp_pos.xyz - world;
    let dist2 = dot(lamp, lamp);
    let wrap = smoothstep(-0.55, 1.0, dot(n_world, normalize(lamp + vec3f(0.0001))));
    let local = frame.lamp_color.rgb * frame.lamp_pos.w * 0.45 * (1.0 - smoothstep(4.0, 22.0, dist2)) / (1.0 + dist2 * 0.55);
    let light = ambient + sunlight + bounce + local * (0.30 + 0.85 * wrap);

    let ombre = smoothstep(-0.72, 0.56, dir.y);
    let base_tint = mix(actor.tint_bottom.rgb, actor.tint_top.rgb, ombre);
    let sheen = mix(base_tint, vec3f(1.0), 0.38) + frame.rim_color.rgb * 0.25;
    let reflection = local * (0.04 + 0.72 * rim) * wrap * (0.65 + 0.35 * t);
    let sky_fresnel = rim * (0.28 + 0.22 * max(n_world.y, 0.0));
    let lum = dot(base_tint, vec3f(0.21, 0.72, 0.07));
    let coat = mix(base_tint, vec3f(lum), 0.08);
    let col = ((coat * fibre + sheen * (0.16 * rim + 0.06 * t * t + sky_fresnel * 0.45)) * light + reflection) * cavity;

    var out: PlushOut;
    out.clip = frame.vp * vec4f(world, 1.0);
    out.color = apply_fog(col, world);
    out.world = world;
    return out;
}

@vertex fn vs_plush_core(v: ActorIn) -> PlushOut {
    return shade_plush(v.pos, v.normal, 0.0, 0.48, v.pos);
}

struct FurIn {
    @location(0) ribbon: vec3f,
    @location(1) root: vec3f,
    @location(2) outward: vec3f,
    @location(3) comb: vec4f,
}

@vertex fn vs_plush_fur(v: FurIn) -> PlushOut {
    let base = v.root;
    let n = v.outward;
    let t = v.ribbon.y;
    let seed = v.comb.w;
    let dir = normalize(base);
    let face = smoothstep(0.5, 0.88, dir.z) *
        (1.0 - smoothstep(0.64, 1.0, length(base.xy * vec2f(4.2, 5.4))));
    let socket = smoothstep(0.90, 1.0, dir.y);
    let height = (0.044 + 0.046 * seed + 0.011 * v.comb.x) *
        (1.0 - 0.88 * face) * (1.0 - 0.89 * socket);
    var bend = v.comb.xyz + actor.sway.xyz - vec3f(0.0, face * 0.95, 0.0);
    bend -= n * dot(n, bend);
    let tangent = n + bend * (0.08 + 0.78 * t);
    let p_local = base + height * t * (n + bend * (0.08 + 0.36 * t));

    let world = (actor.body * vec4f(p_local, 1.0)).xyz;
    let nm = mat3x3f(actor.body[0].xyz, actor.body[1].xyz, actor.body[2].xyz);
    let tan_w = nm * tangent;
    let to_cam = normalize(frame.cam_pos.xyz - world);
    let side = normalize(cross(tan_w, to_cam) + vec3f(0.0001, 0.0, 0.0));
    let w_offset = side * actor.sway.w * (0.9 - 0.63 * t) * v.ribbon.x * actor.scale.x;

    var out = shade_plush(base, n, t, seed, p_local);
    out.clip = frame.vp * vec4f(world + w_offset, 1.0);
    return out;
}

@fragment fn fs_plush(s: PlushOut) -> @location(0) vec4f {
    return vec4f(linear_to_srgb(s.color), 1.0);
}

// ── 8. Soft FX Pass (Alpha + Additive Halos/Fireflies/Embers) ───────────────

struct FxIn {
    @location(0) pos: vec3f,
    @location(1) uv: vec2f,
    @location(2) color: vec4f,
    @location(3) kind: f32,
}

struct FxOut {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec4f,
    @location(2) kind: f32,
}

@vertex fn vs_fx(v: FxIn) -> FxOut {
    var out: FxOut;
    out.clip = frame.vp * vec4f(v.pos, 1.0);
    out.uv = v.uv;
    out.color = v.color;
    out.kind = v.kind;
    return out;
}

@fragment fn fs_fx(s: FxOut) -> @location(0) vec4f {
    let p = s.uv * 2.0 - vec2f(1.0);
    let r = length(p);
    var mask = 0.0;
    if s.kind < 0.5 {
        // Soft radial mote / petal
        mask = pow(max(1.0 - r, 0.0), 1.8);
    } else if s.kind < 1.5 {
        // Crisp ring ripple
        mask = smoothstep(0.18, 0.0, abs(r - 0.78));
    } else if s.kind < 2.5 {
        // Warm soft cheek blush oval matching getSoftBlushTexture()
        mask = pow(max(1.0 - r, 0.0), 1.9);
    } else if s.kind < 3.5 {
        // Soft ground contact shadow
        mask = smoothstep(1.0, 0.0, r) * 0.85;
    } else {
        // Lazy soft chimney smoke puff
        mask = smoothstep(1.0, 0.1, r);
    }
    let a = mask * s.color.a;
    if a < 0.005 {
        discard;
    }
    let rgb = select(s.color.rgb, linear_to_srgb(s.color.rgb), s.kind < 2.5 || s.kind >= 3.5);
    return vec4f(rgb * a, a);
}

@fragment fn fs_fx_add(s: FxOut) -> @location(0) vec4f {
    let p = s.uv * 2.0 - vec2f(1.0);
    let r = length(p);
    let mask = pow(max(1.0 - r, 0.0), 2.1);
    let a = mask * s.color.a;
    if a < 0.004 {
        discard;
    }
    return vec4f(linear_to_srgb(s.color.rgb), a);
}
