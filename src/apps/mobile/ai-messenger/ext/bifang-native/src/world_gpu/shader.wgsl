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
    scene: vec4f,        // x = in cabin, y = editing avatar, zw = target size in pixels
    subject: vec4f,      // xyz = follow target, w = unobstructed radius, zero disables
    companion: vec4f,    // separate clearance in wide shots
    visibility: array<vec4f, 6>, // per tree, lamppost and string span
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
@group(0) @binding(1) var<uniform> mats: array<IslandMat, 26>;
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
    let mapped = aces_tonemap(c * select(frame.sun_dir.w, 1.0, frame.scene.y > 0.5));
    let lo = mapped * 12.92;
    let hi = 1.055 * pow(max(mapped, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
    return select(hi, lo, mapped <= vec3f(0.0031308));
}

fn apply_fog(col: vec3f, world_pos: vec3f) -> vec3f {
    let dist = length(world_pos - frame.cam_pos.xyz);
    // Lifting the camera for the map should not bleach the island with distance fog.
    let d = max(0.0, dist - max(8.0, frame.cam_pos.y * 0.95)) * frame.sun_color.w;
    let f = clamp(1.0 - exp(-d * d * 0.45), 0.0, 0.85);
    return mix(col, frame.fog_color.rgb, f);
}

fn sample_shadow(world_pos: vec3f, normal: vec3f) -> f32 {
    // Receiver bias follows the scale of one shadow texel. A large constant
    // offset used to detach the shadow from chair legs and shoes.
    let slope = 1.0 - saturate(dot(normal, frame.sun_dir.xyz));
    let biased = world_pos + normal * mix(0.009, 0.025, slope);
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
    let depth = ndc.z - 0.00029;
    var sum = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            sum += textureSampleCompareLevel(
                shadow_tex,
                shadow_cmp,
                uv + vec2f(f32(dx) * texel, f32(dy) * texel) * 1.32,
                depth,
            );
        }
    }
    return sum * (1.0 / 9.0);
}

fn point_light(pos: vec3f, normal: vec3f, lpos: vec3f, lcol: vec3f, intensity: f32) -> vec3f {
    let to_l = lpos - pos;
    let d2 = dot(to_l, to_l) + 0.4;
    let atten = intensity * (1.0 - smoothstep(3.0, 25.0, d2)) / (1.0 + d2 * 0.56);
    let ndl = max(dot(normal, normalize(to_l)), 0.14);
    return lcol * atten * ndl;
}

fn fixture(p: vec3f, n: vec3f, at: vec3f) -> f32 {
    let d = at - p;
    let d2 = dot(d, d);
    let diffuse = max(0.10, dot(n, d) * inverseSqrt(d2 + 0.02));
    return diffuse * (1.0 - smoothstep(3.0, 9.0, d2)) / (1.0 + 2.0 * d2);
}

// Broad moonlight through the open sash. Project the actual clear
// panes and soften the mullions as the light travels across the room.
fn window_light(p: vec3f) -> f32 {
    let reach = p.z + 2.725;
    let pane = p.xy + vec2f(-0.30, 0.53) * reach;
    let blur = 0.052 + 0.023 * max(reach, 0.0);
    let edge = min(1.60 - abs(pane.x), 1.04 - abs(pane.y - 1.53));
    let bars = min(abs(abs(pane.x) - 0.55), abs(pane.y - 1.98));
    return smoothstep(-blur, blur, edge) * mix(0.30, 1.0, smoothstep(0.0, blur, bars));
}

// Both scenery and characters see the same falloff and flicker. The
// fitting room does not sample the lights in the underlying scene.
fn scene_irradiance(p: vec3f, n: vec3f, metallic: f32) -> vec3f {
    if frame.scene.x > 0.5 {
        // Match the three actual light fixtures, leaving the view outside in moonlight.
        let lamplight = frame.lamp_color.rgb * frame.lamp_pos.w;
        let lamps = fixture(p, n, frame.lamp_pos.xyz)
            + fixture(p, n, vec3f(-2.72, 1.98, 1.88)) * 0.75
            + fixture(p, n, vec3f(1.84, 1.13, -2.01)) * 0.58;
        // The timber walls return a little light beyond each shade's pool.
        let timber = vec3f(0.031, 0.033, 0.039) * (0.77 + 0.23 * n.y);
        // A broad, cool return through the actual window behind the sofa.
        let pane = max(dot(n, vec3f(0.0, 0.66, -0.75)), 0.0)
            * (1.0 - smoothstep(1.0, 3.2, abs(p.x))) * (1.0 - smoothstep(-1.9, 1.2, p.z));
        let skylight = mix(vec3f(0.22, 0.31, 0.35), vec3f(0.033, 0.077, 0.15), frame.hemi_sky.w);
        // Diffuse spill from the reading lamp across the rug, with a
        // broader return from the boards onto the lower half of the actors.
        let night = smoothstep(0.24, 0.92, frame.hemi_sky.w);
        let rug = (p.xz - vec2f(-0.24, 0.55)) * vec2f(0.40, 0.44);
        let pool = 1.0 - smoothstep(0.03, 1.12, dot(rug, rug));
        let soft = 0.52 + 0.48 * saturate(dot(n, vec3f(-0.48, 0.84, 0.24)));
        let floor_light = pool * (1.0 - smoothstep(1.1, 2.3, p.y)) * soft;
        let reflected = (1.0 - smoothstep(0.0, 2.4, p.y)) * (0.50 - 0.45 * n.y);
        let spill = vec3f(1.0, 0.64, 0.40) * (0.34 * floor_light + 0.15 * reflected);
        return lamplight * (vec3f(lamps * 1.10) + timber) + pane * skylight + night * spill;
    }
    var local = vec3f(0.0);
    // Warm pools under the lamps bordering the plaza. Attenuate before reaching the shore.
    if frame.lamp_pos.w > 0.26 && abs(p.x) < 6.0 && abs(p.z - 2.0) < 7.0 {
        let pools = fixture(p, n, vec3f(-1.08, 1.56, -1.86))
            + fixture(p, n, vec3f(2.84, 1.56, -0.8))
            + fixture(p, n, vec3f(-2.56, 1.56, 2.2))
            + fixture(p, n, vec3f(3.04, 1.56, 2.6))
            + fixture(p, n, vec3f(-1.16, 1.56, 6.2))
            + fixture(p, n, vec3f(2.44, 1.56, 5.4));
        // Amber light gathers at the foot of each post and falls into
        // the blue from the sky in the open parts of the square.
        let falloff = pools * (0.47 + 0.53 * smoothstep(0.014, 0.15, pools));
        local += vec3f(1.0, 0.405, 0.095) * falloff * frame.lamp_pos.w * 2.08;
        local += vec3f(1.0, 0.38, 0.13) * fixture(p, n, vec3f(0.40, 1.17, 5.2))
            * frame.lamp_pos.w * 0.75;
    }
    var accents = vec3f(0.0);
    // Cabin, campfire and holographic workbench
    accents += point_light(p, n, vec3f(-3.6, 0.9, 4.8), vec3f(1.0, 0.56, 0.22), frame.local_lights.x * 0.65);
    accents += point_light(p, n, vec3f(1.6, 1.85, -1.6), vec3f(0.22, 0.74, 0.97), frame.local_lights.y * 0.65);
    accents += point_light(p, n, vec3f(-4.6, 2.2, -3.5), vec3f(1.0, 0.81, 0.48), frame.local_lights.z * 0.65);
    return local + (1.0 - metallic * 0.5) * accents;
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
    let ndv = clamp(dot(n, v), 0.001, 1.0);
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
    if frame.scene.y > 0.5 {
        // A seamless mint cyclorama keeps clothing and hair legible during a full turn.
        let q = s.ndc - vec2f(-0.12, 0.37);
        let light = exp(-dot(q, q) * 2.1);
        let floor = 1.0 - smoothstep(0.04, 0.22, s.ndc.y);
        let backdrop = mix(vec3f(0.38, 0.69, 0.72), vec3f(0.93, 0.94, 0.83), light);
        return vec4f(mix(backdrop, vec3f(0.67, 0.85, 0.81), floor), 1.0);
    }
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
    @location(5) occluder: u32,
}

struct IslandOut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) ao: vec3f,
    @location(4) @interpolate(flat) mat_id: u32,
    @location(5) @interpolate(flat) visibility: f32,
}

@vertex fn vs_island(v: IslandIn) -> IslandOut {
    var out: IslandOut;
    out.clip = frame.vp * vec4f(v.pos, 1.0);
    out.world = v.pos;
    out.normal = v.normal;
    out.uv = v.uv;
    out.ao = v.ao;
    out.mat_id = v.mat_id;
    out.visibility = frame.visibility[v.occluder / 4u][v.occluder % 4u];
    return out;
}

// Use a stable screen-space threshold for the entire group, including
// overlapping leaves. The shadow pass still sees the complete tree.
fn faded(visibility: f32, pixel: vec2f) -> bool {
    return visibility < 1.0 && visibility <= fract(52.982 * fract(dot(floor(pixel), vec2f(0.06711056, 0.00583715))));
}

// Cut back intervening scenery, leaving the ground and shadow pass intact.
fn blocks_target(subject: vec4f, ray: vec3f, inv_len_sq: f32, pixel: vec2f) -> bool {
    let radius = subject.w;
    let target_vec = subject.xyz - frame.cam_pos.xyz;
    let t = dot(ray, target_vec) * inv_len_sq;
    if t <= 1.02 {
        return false;
    }
    let gap = length(target_vec - ray * t);
    return gap < radius * 1.06 && smoothstep(radius, radius * 1.06, gap) <= hash21(floor(pixel));
}

fn obscures_subject(world: vec3f, pixel: vec2f) -> bool {
    if frame.subject.w <= 0.0 || world.y <= 0.42 {
        return false;
    }
    let ray = world - frame.cam_pos.xyz;
    let inv_len_sq = 1.0 / max(dot(ray, ray), 0.001);
    return blocks_target(frame.subject, ray, inv_len_sq, pixel)
        || (frame.companion.w > 0.0 && blocks_target(frame.companion, ray, inv_len_sq, pixel));
}

@fragment fn fs_island(s: IslandOut) -> @location(0) vec4f {
    let m = mats[min(s.mat_id, 25u)];
    let layer = clamp(i32(round(m.params.z)), 0, i32(textureNumLayers(albedo_arr)) - 1);
    // Sample arrays & screen-space derivatives unconditionally in uniform control flow
    let tex_albedo = textureSample(albedo_arr, tex_sampler, s.uv, layer);
    let tex_norm = textureSample(normal_arr, tex_sampler, s.uv, layer);
    let dp1 = dpdx(s.world);
    let dp2 = dpdy(s.world);
    let duv1 = dpdx(s.uv);
    let duv2 = dpdy(s.uv);

    if faded(s.visibility, s.clip.xy) || obscures_subject(s.world, s.clip.xy) {
        discard;
    }

    let rough = m.params.x;
    let metallic = m.params.y;
    let bump_scale = m.params.w;
    var albedo = m.color_emissive.rgb * tex_albedo.rgb;
    if s.mat_id == 10u {
        // A darker splash line and islands of lichen on the upward planes.
        let stone = dot(tex_albedo.rgb, vec3f(0.30, 0.58, 0.12));
        let moss = smoothstep(0.77, 0.88, stone) * smoothstep(0.63, 0.96, s.normal.y);
        albedo = mix(albedo, albedo * vec3f(0.65, 1.03, 0.53), moss);
        albedo *= 0.65 + 0.35 * smoothstep(0.015, 0.29, s.world.y);
    }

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
    let ndv = clamp(dot(n, v), 0.001, 1.0);
    let sun_dir = normalize(frame.sun_dir.xyz);
    let refl = reflect(-v, n);
    let visibility = sample_shadow(s.world, normalize(s.normal));
    let sh = mix(0.12, 1.0, visibility);
    let night = smoothstep(0.20, 0.94, frame.hemi_sky.w);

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
    let shade_color = mix(vec3f(0.63, 0.73, 0.84), vec3f(0.52, 0.61, 0.90), night);
    let sky_tint = mix(vec3f(1.0), vec3f(0.70, 0.79, 1.10), night);
    var lit = ambient * mix(shade_color, vec3f(1.0), sh) * sky_tint + ibl_spec + direct_sun;
    if layer == 9 {
        // Thin leaf edges pick up diffuse sky even on the unlit side.
        lit += albedo * mix(vec3f(0.048, 0.062, 0.038), vec3f(0.045, 0.078, 0.135), night)
            * (0.74 + 0.26 * n.y);
    } else if layer == 8 {
        // Grazing highlights from the nap of woven seat covers and linen curtains.
        let nap = pow(1.0 - ndv, 2.3) * (0.17 + 0.14 * sh);
        lit += (albedo + vec3f(0.14)) * (hemi + env_diff) * nap;
        lit += albedo * frame.sun_color.rgb * 0.064 * sh * (1.0 - abs(dot(n, sun_dir)));
    } else if s.mat_id == 22u || s.mat_id == 19u || s.mat_id == 23u {
        let ceramic = s.mat_id == 22u;
        let varnish = select(0.24, 0.62, ceramic);
        let sky_band = smoothstep(0.20, 0.39, refl.y) * (1.0 - smoothstep(0.39, 0.68, refl.y));
        lit += env_spec * varnish * (0.042 + 0.38 * pow(1.0 - ndv, 4.0)
            + sky_band * select(0.065, 0.28, ceramic));
    }

    let local = scene_irradiance(s.world, n, metallic);
    if frame.scene.x > 0.5 && night > 0.0 && s.world.z > -2.60 {
        let window = window_light(s.world) * night * saturate(n.y)
            * (0.52 + 0.48 * visibility);
        lit += (albedo + vec3f(0.04) * (1.0 - rough)) * vec3f(0.072, 0.15, 0.235) * window;
    }
    lit += albedo * local * (1.0 - 0.24 * metallic);
    lit += local * (0.055 + 0.095 * metallic) * (1.0 - rough);
    if frame.scene.x > 0.5 && s.mat_id == 11u {
        // Keep amber in the lampshades at high exposure.
        return vec4f(linear_to_srgb(mix(vec3f(1.1, 0.77, 0.35), vec3f(2.8, 1.28, 0.30),
            saturate(frame.lamp_pos.w * 0.33))), 1.0);
    }

    let is_special = s.mat_id == 11u || s.mat_id == 16u || s.mat_id == 17u || s.mat_id == 18u;
    let ao_k = select(mix(0.16, 1.0, pow(saturate(s.ao.r), 1.44)), 1.0, is_special);

    if s.mat_id == 17u {
        if frame.scene.x > 0.5 {
            let glint = dot(s.world, vec3f(-0.24, 1.0, 0.31)) + v.x * 0.35;
            let streak = 1.0 - smoothstep(0.0, 0.10, abs(glint - 2.22));
            let sky = mix(frame.sky_mid.rgb, frame.sky_bot.rgb, 0.49);
            let silver = mix(vec3f(0.16, 0.28, 0.33), sky, saturate(s.world.y * 0.39));
            return vec4f(linear_to_srgb(silver + streak * 0.31) * 0.94, 0.94);
        }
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

// Broad swells and narrow, broken lines of reflected sky. Fade subpixel ripples
// before they reach the horizon so the water stays calm while orbiting.
fn harbor_water(world: vec3f, t: f32) -> vec3f {
    let p = world.xz;
    let r = length(p);
    let day = frame.hemi_ground.w;
    let tide = sin(p.x * 1.75 + p.y * 2.3 - t * 0.8) + 0.55 * sin(p.x * 3.1 - p.y + t * 0.7);
    let near = 1.0 - smoothstep(4.0, 19.0, r + tide * 0.55);
    let sea = frame.water_color.rgb;
    let shallows = sea * vec3f(1.1, 1.56, 1.20) + vec3f(0.065, 0.095, 0.005) * day;
    var col = mix(sea * 0.56, shallows, near);
    col *= 1.0 + tide * 0.047;
    let shore = length(vec2f((abs(p.x + 0.46) - 5.17) * 0.71, p.y + 15.08));
    let foam = 1.0 - smoothstep(0.02, 0.14, abs(shore + tide * 0.105 - 2.02));
    let swell = p.y * 8.7 + tide * 1.1 - t * 1.3;
    let crest = smoothstep(0.89, 0.997, cos(swell));
    let broken = smoothstep(0.60, 1.89, sin(p.x * 5.1 + t + tide) + sin(p.y * 3.7 + p.x * 2.6 - t));
    let sparkle = crest * broken * (1.0 - smoothstep(13.0, 30.0, r));
    col += frame.water_foam.rgb * (0.44 * foam + 0.49 * sparkle) * (0.26 + day * 0.74);
    let edge = abs(p - vec2f(-0.10, 0.15)) - vec2f(3.25, 2.90);
    let shade = 1.0 - smoothstep(0.0, 0.9, length(max(edge, vec2f(0.0))) + tide * 0.033);
    col *= 1.0 - 0.44 * shade;
    let beacon = smoothstep(-14.0, -12.8, p.y) * (1.0 - smoothstep(-12.8, -6.0, p.y));
    let reflection = 1.0 - smoothstep(0.03, 0.62, abs(p.x + 5.65 - 0.22 * tide));
    col += vec3f(1.0, 0.53, 0.14) * reflection * beacon * crest * frame.hemi_sky.w;
    return mix(col, frame.sky_bot.rgb, smoothstep(25.0, 73.0, r));
}

@fragment fn fs_ocean(s: WaterOut) -> @location(0) vec4f {
    let t = frame.cam_pos.w;
    if frame.scene.x > 0.5 {
        return vec4f(linear_to_srgb(harbor_water(s.world, t)), 1.0);
    }
    let r = length(s.world.xz);
    let shallow = mix(frame.water_color.rgb, vec3f(0.16, 0.78, 0.76), 0.08 + 0.28 * frame.hemi_ground.w);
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
    let coast = r + 0.35 * sin(ang * 3.0 + 0.6) + 0.22 * cos(ang * 5.0 - 0.8);
    let wash = sin(ang * 13.0 + t * 1.3) * 0.16 + c2 * 0.15;
    let ring1 = 1.0 - smoothstep(0.0, 0.21, abs(coast + wash - 12.62));
    let ring2 = (1.0 - smoothstep(0.0, 0.15, abs(coast - 13.19 - wash))) * smoothstep(-0.30, 1.0, c1) * 0.45;
    let crest = smoothstep(0.036, 0.05, s.wave) * 0.035;
    col = mix(col, frame.water_foam.rgb, clamp(ring1 * 0.80 + ring2 + crest, 0.0, 0.86));

    let v = normalize(frame.cam_pos.xyz - s.world);
    let n = normalize(vec3f(cos(s.world.x * 0.4 + t) * 0.06, 1.0, sin(s.world.z * 0.4 + t * 0.8) * 0.06));
    let h = normalize(normalize(frame.sun_dir.xyz) + v);
    let spec = pow(max(dot(n, h), 0.0), 48.0) * 0.48;
    col += vec3f(1.0, 0.96, 0.88) * spec;

    // Ocean ripples have world-locked, irregular spacing and fade toward the horizon.
    let tide = sin(s.world.x * 1.1 + s.world.z * 2.0 + t) + c1 * 0.7;
    let chop = sin(s.world.x * 4.1 + t + tide) + sin(s.world.z * 3.7 + s.world.x * 2.6 - t);
    let glint = smoothstep(0.85, 0.999, cos(s.world.z * 11.0 + tide * 1.4 - t * 1.25));
    let sparkle = smoothstep(1.15, 2.00, chop + c1 * c2 * 0.45) * glint * (1.0 - smoothstep(17.0, 33.0, r));
    col += frame.water_foam.rgb * sparkle * (0.10 + frame.hemi_ground.w * 0.30);
    let horizon_fade = smoothstep(24.0, 68.0, r);
    col = mix(col, frame.sky_bot.rgb, horizon_fade);
    let alpha = mix(0.93, 0.99, deep_k);
    return vec4f(linear_to_srgb(col) * alpha, alpha);
}

// ── 6. Dynamic Solid Actors & Props PBR Pass ────────────────────────────────

struct ActorIn {
    @location(0) pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec4f, // rgb = albedo, a = emissive or signed fabric relief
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

struct InkOut {
    @builtin(position) clip: vec4f,
    @location(0) color: vec4f,
}

@vertex fn vs_ink(v: ActorIn) -> InkOut {
    var out: InkOut;
    let flag = v.mat.w;
    // Skip eye surfaces, face decals, hardware and the phone.
    if flag > -0.5 || flag < -9.5 || (flag < -3.5 && flag > -6.5) {
        out.clip = vec4f(0.0, 0.0, -1.0, 1.0);
        out.color = vec4f(0.0);
        return out;
    }

    let skin = flag < -2.5 && flag > -3.5;
    let hair = flag < -1.5 && flag > -2.5;
    let n = v.normal;
    let light = select(frame.sun_dir.xyz, vec3f(-0.42, 0.65, 0.68), frame.scene.y > 0.5);
    let shade = 1.0 - smoothstep(-0.7, 0.65, dot(n, light));
    // The nib is broader on the shadow side. Modulate pressure in bind
    // space so the strokes stay attached through turns, waves and steps.
    let p = v.mat.yz;
    let stroke = 1.0 + 0.19 * sin(dot(p, vec2f(63.0, 32.0))) + 0.10 * sin(p.y * 144.0 - p.x * 87.0);
    // Keep the small relief of the nose and the brows readable without
    // wrapping them in a second dark line.
    let nose = skin && v.mat.x > 0.14 && abs(p.x) < 0.02 && abs(p.y - 0.122) < 0.018;
    let brow = hair && v.mat.x < 0.5 && abs(p.x) < 0.14 && abs(p.y - 0.226) < 0.031;
    let hair_weight = 0.53 + 0.34 * smoothstep(0.03, 0.33, p.y);
    let weight = select(select(0.80, hair_weight, hair), 0.12, nose || brow);
    let pressure = weight * stroke * (0.67 + 0.57 * shade);
    let size = frame.scene.zw;
    let view = normalize(frame.cam_pos.xyz - v.pos);
    let clip = frame.vp * vec4f(v.pos - view * 0.002, 1.0);
    let px = abs((frame.vp * vec4f(frame.cam_up.xyz, 0.0)).y) * size.y * 0.5 / max(0.01, clip.w);
    let line = clamp(px * 0.0035, 0.63, max(0.63, size.y * 0.00165)) * pressure;
    let dir = vec2f(dot(n, frame.cam_right.xyz), dot(n, frame.cam_up.xyz));
    let delta = dir * (2.0 * line * clip.w) / size;
    out.clip = vec4f(clip.xy + delta, clip.zw);
    // Warm umber for skin, walnut for hair, a darker version of the
    // garment dye for cloth. Subpixel lines recede in the island view.
    var pigment = vec3f(0.044, 0.023, 0.029) + 0.14 * v.color.rgb;
    if hair { pigment = vec3f(0.059, 0.032, 0.037) + 0.16 * v.color.rgb; }
    if skin { pigment = vec3f(0.066, 0.022, 0.017) + 0.18 * v.color.rgb; }
    let opacity = (0.65 + 0.27 * shade) * smoothstep(24.0, 155.0, px);
    if frame.scene.y < 0.5 {
        // Borrow the ambient hue on silhouettes, including the cool side
        // of a character under moonlight. Preserve the fitting-room swatches.
        let ambient = frame.hemi_sky.rgb * 0.52 + frame.rim_color.rgb * 0.48;
        pigment *= vec3f(0.46) + ambient * 0.61;
    }
    out.color = vec4f(linear_to_srgb(apply_fog(pigment, v.pos)) * opacity, opacity);
    return out;
}

@fragment fn fs_ink(i: InkOut) -> @location(0) vec4f {
    if i.color.a < 0.015 { discard; }
    return i.color;
}

// Paint the iris in the lid opening. Coordinates are in head space, so
// blinking clips the iris and glints instead of squashing them with the lid.
fn open_eye(dye: vec3f, offset: vec2f, pixel: f32, star: bool, blink: f32, n: vec3f) -> vec3f {
    let radius = select(vec2f(0.037, 0.040), vec2f(0.041, 0.044), star);
    let uv = offset / radius;
    let aa = clamp(0.45 * pixel / radius.x, 0.014, 0.44);
    let r = length(uv);
    // Paint from the lash shadow down, keeping the chosen iris dye in
    // both the darks and the reflected color at the foot of the iris.
    let ink = vec3f(0.036, 0.017, 0.026);
    let fine = 1.0 - smoothstep(0.060, 0.26, aa);
    // Temper saturated blues with the paper tone. Preserve the hue
    // of warm brown and green irises and the contrast of the pupil.
    let blue = smoothstep(0.02, 0.32, dye.b - max(dye.r, dye.g));
    let value = dot(dye, vec3f(0.26, 0.64, 0.10));
    let tint = mix(dye, vec3f(value), 0.24 * blue);
    let cool = smoothstep(-0.08, 0.22, dye.b - dye.r);
    let reflected = mix(vec3f(0.35, 0.16, 0.049), vec3f(0.063, 0.205, 0.20), cool);
    let deep = ink * 0.63 + tint * vec3f(0.15, 0.13, 0.16);
    let wash = uv.y - 0.12 * uv.x + 0.08 * uv.x * uv.x;
    let lower = 1.0 - smoothstep(-0.82, 0.23, wash);
    let pool = tint * vec3f(0.52, 0.64, 0.74) + reflected * 0.13;
    var color = mix(deep, pool, lower);
    // Offset two irregular arcs to leave a sliver of pigment at the
    // edge. Break the return stroke into short, tapered brush marks.
    let arch = wash - 0.26 * uv.x * uv.x + 0.024 * sin(12.0 * uv.x) * fine;
    let band = 1.0 - smoothstep(-0.72 - aa, -0.38 + aa, arch);
    let arc = length(uv - vec2f(0.038, 0.024));
    let brush = smoothstep(0.51 - aa, 0.74 + aa, arc) * (1.0 - smoothstep(0.77 - aa, 0.97 + aa, arc));
    let breaks = smoothstep(-0.38, 0.92, sin(21.0 * uv.x + 5.0 * wash) + 0.53 * sin(32.0 * uv.x));
    color += reflected * band * (0.45 + fine * brush * (0.15 + 0.67 * breaks));
    // A warm translucent stroke crosses the wash, tapering at either end.
    let sweep = (uv - vec2f(-0.27, -0.64)) * vec2f(2.45, 7.5);
    let curve = sweep.y + 0.85 * sweep.x - 0.52 * sweep.x * sweep.x;
    let fleck = 1.0 - smoothstep(0.29 - aa, 1.20 + aa, length(vec2f(sweep.x, curve)));
    color += (reflected * 0.59 + vec3f(0.091, 0.074, 0.063)) * fleck * fine;
    let pupil = length((uv - vec2f(-0.024, 0.075)) * vec2f(1.06, 0.86));
    color = mix(color, ink * 0.36 + tint * 0.078, 1.0 - smoothstep(0.37 - aa, 0.45 + aa, pupil));
    let border = r + 0.024 * fine * sin(8.0 * uv.x - 5.0 * uv.y);
    color = mix(color, deep * 0.62, smoothstep(0.87 - aa, 0.98 + aa, border) * 0.94);
    // Only the highlights travel across the painted layers as the head turns.
    let tilt = vec2f(dot(n, frame.cam_right.xyz), dot(n, frame.cam_up.xyz));
    let glass = uv + tilt * vec2f(0.16, 0.12);
    let sky = (glass - vec2f(-0.27, 0.38)) / vec2f(0.68, 0.28);
    color += (vec3f(0.017, 0.018, 0.039) + tint * 0.042) * (1.0 - smoothstep(0.62, 1.0, length(sky)));
    let d = glass - vec2f(-0.41, 0.34);
    let delta = abs(vec2f(d.x + 0.21 * d.y, 0.84 * d.y));
    let glint = select(length(delta), max(delta.x, delta.y) * 0.68 + min(delta.x, delta.y) * 1.08, star);
    let sparkle = 1.0 - smoothstep(0.116 - aa, 0.143 + aa, glint);
    let point = 1.0 - smoothstep(0.047 - aa, 0.068 + aa, length(glass - vec2f(-0.18, 0.51)));
    let dab = glass - vec2f(0.52, -0.45);
    let flick = length(vec2f(0.52 * dab.x, dab.y - 0.73 * dab.x));
    let glimmer = 1.0 - smoothstep(0.037 - aa, 0.064 + aa, flick);
    color = mix(color, vec3f(1.0, 0.99, 0.94), max(max(sparkle, point * 0.85), glimmer * 0.76) * fine);
    let sclera = mix(vec3f(0.48, 0.42, 0.53), vec3f(1.0, 0.963, 0.94), 0.45 + 0.55 * lower);
    let eye = mix(color, sclera, smoothstep(1.0 - aa, 1.0 + aa, r));
    return mix(eye, ink, smoothstep(0.46, 0.91, blink));
}

@fragment fn fs_actor(s: ActorOut, @builtin(front_facing) front_facing: bool) -> @location(0) vec4f {
    let flags = s.mat.w;
    let fabric = abs(flags + 1.0) < 0.5 || abs(flags + 8.0) < 0.5;
    // Fade fine details on tiny community residents before they become subpixel.
    let pixel = length(fwidth(s.mat.yz));
    let detail = 1.0 - smoothstep(0.002, 0.008, pixel);
    let comb_detail = 1.0 - smoothstep(0.034, 0.15, fwidth(s.mat.x));
    // 0.25 marks dynamic scenery only. Never clip the pair or their props.
    if flags > 0.1 && flags < 0.5 && obscures_subject(s.world, s.clip.xy) {
        discard;
    }
    if flags > 0.5 {
        if front_facing {
            discard;
        }
        let col = apply_fog(s.color.rgb, s.world);
        return vec4f(linear_to_srgb(col), 1.0);
    }

    let rough = select(s.mat.x, 0.65, flags < -0.5);
    let metallic = s.mat.y;
    let clearcoat = s.mat.z;
    let n = normalize(s.normal);
    let v = normalize(frame.cam_pos.xyz - s.world);
    let ndv = clamp(dot(n, v), 0.001, 1.0);
    let refl = reflect(-v, n);
    let sun_dir = normalize(frame.sun_dir.xyz);
    let visibility = sample_shadow(s.world, n);
    let sh = mix(0.56, 1.0, visibility);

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
        // Keep the fitting room color-neutral, including after dark.
        let studio = frame.scene.y > 0.5;
        let key = select(sun_dir, normalize(vec3f(-0.42, 0.65, 0.68)), studio);
        let wrap = smoothstep(-0.48, 0.94, dot(n, key));
        var fill = vec3f(0.42, 0.38, 0.41);
        var light = vec3f(1.05, 1.02, 0.96);
        var local = vec3f(0.0);
        if !studio {
            let incoming = scene_irradiance(s.world, n, 0.0);
            // Roll off the nearest lanterns on the painted materials. Keep a
            // cooler skylight on upward faces and floor bounce under the chin.
            local = incoming / (1.0 + 0.68 * incoming);
            let reflected = mix(frame.hemi_ground.rgb, frame.hemi_sky.rgb, 0.64);
            let night = smoothstep(0.20, 0.94, frame.hemi_sky.w);
            let twilight = 4.0 * night * (1.0 - night);
            let diffuse = mix(vec3f(0.090, 0.103, 0.14), vec3f(0.074, 0.143, 0.23), hemi_k);
            fill = hemi * 0.39 + env_diff * 0.29 + reflected * 0.13 + 0.94 * local;
            // Cool skylight balances the direct amber sun at low angles.
            fill += diffuse * (1.24 * night) + vec3f(0.006, 0.058, 0.108) * twilight;
            // A little sky bounce keeps the face and clothes legible
            // between plaza lamps without washing out the ground.
            if frame.scene.x < 0.5 {
                fill += vec3f(0.057, 0.052, 0.048) * night * (0.68 + 0.32 * hemi_k);
            }
            light = frame.sun_color.rgb * (0.50 - 0.085 * twilight) * mix(0.41, 1.0, visibility);
        }
        let shade = mix(0.34, 1.0, wrap);
        let rim = pow(1.0 - ndv, 3.0);
        lit = s.color.rgb * (fill + light * shade);
        if flags < -9.5 {
            lit = open_eye(s.color.rgb, s.mat.yz, pixel, flags < -10.5, s.mat.x, n);
            lit *= select(clamp(fill + 0.58 * light, vec3f(0.29), vec3f(1.0)), vec3f(1.0), studio);
        } else if flags < -7.5 {
            // Satin trim has a narrow moving sheen. Matte woven panels use
            // cross threads and diffuse folds with only a little grazing fuzz.
            let along = s.mat.y + 0.44 * s.mat.x;
            let warp = cos(615.0 * along);
            let weft = sin(715.0 * s.mat.z + 0.9 * warp);
            let half_light = saturate(dot(n, normalize(key + v)));
            let selvedge = smoothstep(0.02, 0.54, ndv);
            let fold = smoothstep(-0.16, 0.55, dot(n, key));
            if flags < -8.5 {
                let luster = pow(half_light, 22.0);
                lit *= (0.61 + 0.39 * fold) * (0.84 + 0.16 * selvedge);
                lit += (vec3f(0.12, 0.095, 0.079) + s.color.rgb * 0.49) * light * (luster + rim * 0.40);
            } else {
                let weave = 1.0 + detail * (0.047 * warp + 0.044 * weft + 0.035 * warp * weft);
                // A woven check on the overskirt. Wrap it around the
                // folds in bind space and filter it out at island scale.
                let angle = atan2(s.mat.y, s.mat.x + 0.00001);
                let checks = cos(vec2f(angle * 24.0, s.mat.z * 126.0));
                let threads = smoothstep(vec2f(0.64), vec2f(0.96), checks);
                let panel = smoothstep(0.28, 0.32, s.mat.z) * (1.0 - smoothstep(0.46, 0.49, s.mat.z));
                let pattern = panel * (1.0 - smoothstep(0.006, 0.021, pixel));
                let waist = smoothstep(0.41, 0.48, s.mat.z);
                lit *= mix(vec3f(0.43, 0.34, 0.32), vec3f(0.93, 0.89, 0.85), fold);
                lit *= weave * (0.71 + 0.29 * selvedge) * (1.0 - 0.26 * waist);
                lit *= 1.0 - pattern * (threads.x + threads.y) * vec3f(0.085, 0.134, 0.16);
                lit += (s.color.rgb + 0.09) * light * (0.16 * rim + 0.09 * pow(half_light, 4.0));
                // A bias crease fans out from the side knot. Follow the
                // relief around the front without crossing the rolled hem.
                let x = s.mat.y - 0.084;
                let arc = s.mat.z - 0.383 + 0.16 * x - 1.88 * x * x + 0.004 * s.color.a;
                let taper = smoothstep(-0.182, -0.052, x) * (1.0 - smoothstep(-0.003, 0.054, x));
                let front = smoothstep(0.054, 0.118, s.mat.x);
                let wash = 1.0 - smoothstep(0.002, 0.024, abs(arc - 0.006));
                let crease = 1.0 - smoothstep(0.001, 0.003 + 0.004 * taper, abs(arc));
                let brush = (0.44 * wash + 0.42 * crease * pattern) * taper * front;
                lit *= 1.0 - vec3f(0.52, 0.72, 0.80) * brush;
                lit *= 1.0 - smoothstep(0.446, 0.478, s.mat.z) * panel * vec3f(0.30, 0.40, 0.48);
            }
        } else if flags < -6.5 {
            // Soft leather grain stays on the shoe and bag as they move.
            let grain = sin(s.mat.y * 540.0 + sin(s.mat.x * 315.0)) * cos(s.mat.z * 612.0);
            let gloss = pow(saturate(dot(n, normalize(key + v))), 24.0);
            lit *= 0.90 + 0.063 * detail * grain;
            lit += vec3f(0.16, 0.105, 0.078) * (gloss + 0.50 * rim);
        } else if flags < -5.5 {
            // An inset coral tongue only reaches the open part of a smile.
            let tongue = (s.mat.yz - vec2f(0.0, 0.074)) / vec2f(0.020, 0.0065);
            lit = mix(s.color.rgb, vec3f(0.85, 0.19, 0.16), 1.0 - smoothstep(0.82, 1.04, length(tongue)));
        } else if flags < -4.5 {
            // The catchlights are already modeled. Avoid specular hotspots over the pupil.
            lit = s.color.rgb * (0.87 + 0.12 * wrap);
        } else if flags < -3.5 {
            // The upper lid shadows the iris. The pupil fades into a colored
            // lower crescent so even dark eye colors read at island scale.
            let iris = vec2f((abs(s.mat.y) - 0.082) / 0.034, (s.mat.z - 0.160) / 0.036);
            let lower = 1.0 - smoothstep(-0.84, 0.86, iris.y);
            let border = smoothstep(0.80, 1.04, length(iris));
            let pupil = 1.0 - smoothstep(0.36, 0.47, length(iris - vec2f(0.0, 0.04)));
            let color = s.color.rgb * mix(0.13, 0.77, lower);
            let crescent = 1.0 - smoothstep(0.0, 0.16, abs(length(iris) - 0.77));
            let tint = mix(vec3f(0.19, 0.082, 0.027), vec3f(0.020, 0.122, 0.10),
                smoothstep(-0.08, 0.16, s.color.b - s.color.r));
            let sky = (s.color.rgb * 0.32 + tint) * lower * lower * (1.0 + 0.75 * crescent);
            lit = mix(s.color.rgb, (color + sky) * (1.0 - 0.52 * border) * (1.0 - 0.58 * pupil), s.mat.x);
        } else if flags < -2.5 {
            // Short-range occlusion from the selected hairstyle is baked into
            // the skin color. Broader, warm half-tones follow the live light.
            let front = smoothstep(0.090, 0.158, s.mat.x);
            let x = abs(s.mat.y);
            let y = s.mat.z;
            let cheek = vec2f(x - 0.113, y - 0.101 - 0.19 * (x - 0.113)) / vec2f(0.066, 0.032);
            let warmth = front * exp(-dot(cheek, cheek));
            let under_eye = (vec2f(x, y) - vec2f(0.085, 0.141)) / vec2f(0.068, 0.026);
            let socket = front * exp(-dot(under_eye, under_eye));
            let pale = smoothstep(0.12, 0.71, s.color.r);
            let jaw = smoothstep(0.048, 0.119, s.mat.x) * (1.0 - smoothstep(0.018, 0.084, y));
            let turn = smoothstep(0.111, 0.205, x) * smoothstep(0.031, 0.107, s.mat.x);
            let nl = dot(n, key);
            let soft = smoothstep(-0.38, 0.69, nl);
            let tint = mix(vec3f(1.0, 0.74, 0.72), vec3f(1.0, 0.97, 0.96), soft);
            // A broad bounce from the ground keeps the lower face luminous.
            let halfshade = 0.76 + 0.24 * smoothstep(-0.42, 0.56, nl);
            lit += s.color.rgb * fill * vec3f(0.83, 0.65, 0.58) * max(0.0, -n.y);
            lit *= tint * halfshade * mix(vec3f(0.80, 1.0, 1.14), vec3f(1.0), pale);
            let plane = 1.0 - smoothstep(0.03, 0.75, nl);
            let temple = front * smoothstep(0.17, 0.235, y);
            // Keep the warm scattering at the outline, with a cooler
            // return from the sky in the half-tones under the fringe.
            lit *= 1.0 - (0.32 * jaw + 0.22 * turn + 0.15 * socket + 0.16 * temple)
                * vec3f(0.68, 0.98, 0.87);
            let skin = sqrt(s.color.rgb);
            let veil = front * (0.19 + 0.35 * plane + 0.18 * socket);
            lit += skin * fill * vec3f(0.15, 0.23, 0.48) * veil;
            lit *= 1.0 - front * plane * vec3f(0.035, 0.086, 0.038);
            let blush = warmth * mix(0.36, 0.71, pale);
            lit *= 1.0 - blush * vec3f(0.0, 0.46, 0.45);
            // Wrap the highlight over the bridge. Tuck a soft cast shadow
            // just under the nose so it reads even against the lit cheek.
            let bridge_pos = vec2f(x, y - 0.137) / vec2f(0.020, 0.039);
            let nose_pos = vec2f(x, y - 0.113) / vec2f(0.013, 0.006);
            let bridge = front * exp(-dot(bridge_pos, bridge_pos));
            let nose = front * exp(-dot(nose_pos, nose_pos));
            // Diffuse the cheek reflection through the blush. Keep the
            // stronger compact highlight on the bridge of the nose.
            let apple = vec2f(x - 0.114, y - 0.110 - 0.17 * (x - 0.114)) / vec2f(0.032, 0.012);
            let bounce = exp(-dot(apple, apple)) * front * (0.48 + 0.52 * soft);
            lit += skin * light * (0.094 * bridge + vec3f(0.158, 0.123, 0.107) * bounce);
            lit *= 1.0 - nose * vec3f(0.14, 0.28, 0.34);
            // Warm light through the ear rims and a soft highlight on the
            // cheekbones, both attenuated outdoors when the sun goes down.
            let shine = pow(saturate(dot(n, normalize(key + v))), 21.0);
            let glow = vec3f(0.29, 0.088, 0.042) * rim + vec3f(0.17, 0.13, 0.095) * shine;
            lit += (glow + vec3f(0.23, 0.035, 0.017) * blush) * sqrt(s.color.r) * light;
            // Warm, narrow silhouette to separate the chin from the neck.
            let edge = (1.0 - smoothstep(0.04, 0.28, ndv)) * (1.0 - smoothstep(0.10, 0.19, y));
            lit *= 1.0 - vec3f(0.30, 0.46, 0.47) * edge;
            // The neck is a separate module. Shade its top under the jaw,
            // with a soft transition into the bounce from the collar.
            let neck = smoothstep(0.263, 0.334, y) * (1.0 - smoothstep(0.055, 0.075, length(s.mat.xy)));
            lit *= 1.0 - neck * vec3f(0.36, 0.54, 0.57);
        } else if flags < -1.5 {
            // _COMB is a cross-section coordinate, shared by the successive
            // rings of a lock. The strokes run to its tip even as it curls.
            let x = s.mat.y;
            let y = s.mat.z;
            let comb = select((x + 0.04) * (19.0 + 28.0 * (y - 0.30)), s.mat.x, s.mat.x > 0.5);
            // One arch of light spans the fringe, temples and crown. Bias
            // the terminator with each lock's normal so it turns with the head.
            let nl = dot(n, key);
            let arch = y + 1.12 * x * x - 0.038 * x;
            let crown = smoothstep(0.04, 0.41, y);
            let mass = 0.49 * crown + 0.51 * nl - 0.24 * x;
            let daylight = smoothstep(0.29, 0.46, mass);
            let shade_edge = smoothstep(0.084, 0.18, mass);
            let edge = 1.0 - smoothstep(0.065, 0.48, ndv);
            let base = s.color.rgb;
            let amber = vec3f(1.03, 0.93, 0.86);
            let shadow = vec3f(0.68, 0.55, 0.62);
            let wash = mix(shadow, vec3f(0.76, 0.67, 0.71), shade_edge);
            let pigment = mix(wash, amber, daylight);
            lit = base * (fill + light * (0.55 + 0.38 * shade)) * pigment;
            lit += sqrt(base) * light * vec3f(0.043, 0.033, 0.040);
            // Broken strokes within a broad matte highlight. A second,
            // thinner rim picks up reflected light just above the dark tips.
            let phase = 9.7 * comb + 1.92 * sin(4.1 * comb);
            let streak = sin(phase) + 0.42 * cos(phase * 2.41);
            let stroke = sin(comb * 4.8 + y * 7.0);
            let height = arch + 0.009 * stroke + 0.003 * streak * comb_detail;
            let band = smoothstep(0.199, 0.36, height) * (1.0 - smoothstep(0.391, 0.477, height));
            let shine = smoothstep(0.20, 0.93, dot(n, normalize(key + v)));
            let glaze = band * (0.12 + 0.41 * shine) * (0.58 + 0.42 * daylight);
            let tip = (1.0 - smoothstep(0.20, 0.28, y)) * smoothstep(0.09, 0.17, y);
            let fleck = 1.0 - smoothstep(0.002, 0.015, abs(height - 0.346));
            let brush = smoothstep(0.16, 1.14, streak + 0.36 * stroke);
            let paint = comb_detail * brush * (0.092 * band + 0.29 * fleck) * shine;
            // Warm bounce at the free ends and a strip of skylight on the
            // crown. Tint both with the dye, even on the darkest styles.
            let tip_edge = y + 0.045 * nl + 0.018 * stroke;
            let turn = 1.0 - smoothstep(0.168, 0.232, tip_edge);
            let root = smoothstep(0.399, 0.454, arch + 0.007 * stroke);
            let seam = (1.0 - smoothstep(0.22, 0.61, ndv)) * (0.53 + 0.47 * brush);
            lit *= 1.0 - vec3f(0.12, 0.16, 0.15) * (turn + 0.94 * root);
            lit *= (1.0 - edge * 0.38 - 0.12 * seam) * (1.0 + 0.028 * streak * comb_detail);
            let ends = 1.0 - smoothstep(0.04, 0.16, tip_edge);
            let silk = vec3f(0.37, 0.24, 0.18) * ends * (0.46 + edge)
                + vec3f(0.33, 0.36, 0.42) * edge * crown * wrap;
            lit += sqrt(base) * (fill + 0.30 * light) * silk;
            // A broken, sun-facing edge catches on the crest of each fold.
            let crest = (1.0 - smoothstep(0.02, 0.33, ndv)) * smoothstep(0.22, 0.74, nl);
            lit += (sqrt(base) + vec3f(0.24, 0.18, 0.12)) * light * crest
                * (0.30 + 0.23 * brush * comb_detail);
            // Combed locks meet on odd coordinates. Vary the pressure
            // with height and fade the narrow ink lines at island scale.
            let groove = abs(fract(comb * 0.5) - 0.5);
            let taper = 1.0 - smoothstep(0.04, 0.23, y + 0.04 * stroke);
            let line = 1.0 - smoothstep(0.004, 0.012 + 0.034 * taper, groove);
            lit *= 1.0 - 0.34 * line * taper * comb_detail * step(0.5, s.mat.x);
            lit += (base + vec3f(0.127, 0.088, 0.062)) * light *
                (glaze + paint + tip * 0.13 * ndv + 0.11 * rim * wrap);
        } else {
            // Paired stitches of a rib knit and soft self-shadow under the collar.
            let course = sin(438.0 * s.mat.z);
            let wale = (s.mat.y + 0.32 * s.mat.x) * 527.0;
            let stitch = cos(wale + 1.45 * course * sin(wale * 0.5));
            let collar = smoothstep(0.53, 0.65, s.mat.z) * (1.0 - smoothstep(0.64, 0.72, s.mat.z));
            let fold = smoothstep(-0.12, 0.51, dot(n, key));
            lit *= (1.0 - 0.44 * collar) * (0.85 + 0.061 * stitch * detail);
            lit *= (0.71 + 0.29 * smoothstep(0.0, 0.53, ndv)) * (0.54 + 0.46 * fold);
            lit += (s.color.rgb + vec3f(0.14, 0.11, 0.085)) * (0.23 * rim) * light;
        }
        let surface = flags > -3.5 || (flags < -6.5 && flags > -9.5);
        if !studio {
            // Let the light-facing silhouette catch the sun or moon. Avoid
            // drawing a halo around the eyes, mouth and painted freckles.
            if surface {
                let grazing = (1.0 - ndv) * (1.0 - ndv);
                let horizon = smoothstep(-0.16, 0.56, dot(n, key)) * visibility;
                let rim_light = frame.rim_color.rgb * (0.044 + 0.36 * horizon) + local * 0.47;
                lit += (sqrt(s.color.rgb) + 0.15) * rim_light * grazing;
            } else if flags > -9.5 {
                lit *= clamp(fill + light * 0.57, vec3f(0.32), vec3f(1.0));
            }
        }
        if fabric {
            // Paint the long wash and a thinner contact line on one side
            // of each valley. Both follow the signed fold in bind space.
            let grain = sin(s.mat.z * 72.0 + s.mat.y * 24.0);
            let close = 1.0 - smoothstep(0.004, 0.017, pixel);
            let fold = s.color.a - 0.074 * grain * close;
            let valley = smoothstep(0.12, 0.75, -fold);
            let cut = smoothstep(0.57, 0.72, -fold + 0.09 * grain) * close;
            let ridge = smoothstep(0.42, 0.81, fold);
            lit *= 1.0 - vec3f(0.28, 0.46, 0.53) * valley - vec3f(0.21, 0.19, 0.16) * cut;
            lit += s.color.rgb * vec3f(0.14, 0.093, 0.054) * ridge * light * (0.32 + 0.68 * ndv);
        }
        // Keep the face markings sharp. Soften the dyed surfaces in perceptual
        // space, adding bounced light only where the ambient light reaches.
        if surface {
            let hair = flags < -1.5 && flags > -2.5;
            let skin = flags < -2.5 && flags > -3.5;
            let value = dot(lit, vec3f(0.26, 0.64, 0.10));
            let bounce = 1.0 - smoothstep(0.04, 0.54, value);
            let tint = select(vec3f(0.044, 0.027, 0.033), vec3f(0.078, 0.048, 0.044), hair);
            let pastel = sqrt(max(lit + tint * fill * bounce, vec3f(0.0)));
            let neutral = dot(pastel, vec3f(0.30, 0.59, 0.11));
            let desaturate = select(0.12, 0.21, hair);
            let softened = mix(pastel, vec3f(neutral), select(desaturate, 0.045, skin));
            lit = softened * softened;
            // Roll bright fabric and skin highlights into warm ivory.
            let shoulder = max(lit - vec3f(0.74, 0.68, 0.64), vec3f(0.0));
            lit += shoulder / (1.0 + 3.1 * shoulder) - shoulder;
        }
    } else {
        lit += eval_pbr_direct(n, v, sun_dir, s.color.rgb, rough, metallic) * frame.sun_color.rgb * sh * 1.35;
        // Dynamic planters, blossoms and tea accessories share the nearby fixtures.
        if flags > 0.1 && flags < 0.5 {
            lit += s.color.rgb * scene_irradiance(s.world, n, metallic) * 0.75;
        }
        // Optional porcelain / lacquer clearcoat sheen
        if clearcoat > 0.01 {
            let f_cc = 0.04 + 0.96 * pow(clamp(1.0 - ndv, 0.0, 1.0), 5.0);
            lit += eval_studio_ibl(refl, 0.12) * f_cc * clearcoat * 0.95;
        }
        let rim = pow(1.0 - ndv, 2.6);
        lit += frame.rim_color.rgb * rim * 0.14;
    }

    if frame.scene.y > 0.5 && flags >= -0.5 {
        let key = normalize(vec3f(-0.42, 0.65, 0.68));
        let diff = smoothstep(-0.48, 0.94, dot(n, key));
        let spec = pow(saturate(dot(n, normalize(key + v))), 32.0);
        lit = s.color.rgb * (0.46 + 0.94 * diff) + vec3f(0.36, 0.28, 0.18) * spec * (metallic + 0.86 * clearcoat);
    }
    if !fabric {
        lit += s.color.rgb * s.color.a;
    }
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
    let cavity = (1.0 - 0.46 * socket) * (0.70 + 0.30 * smoothstep(-1.0, -0.39, dir.y));
    let fibre = mix((0.68 + 0.58 * t) * (0.82 + seed * 0.38), 0.84 + 0.10 * t, face * 0.85);

    // Sky, ground bounce and the nearest lamp share the same coat.
    let ambient = frame.hemi_sky.rgb * 0.72 * (0.76 + n_world.y * 0.34);
    let bounce = frame.hemi_ground.rgb * 0.52 * (0.58 - n_world.y * 0.50);
    let sunlight = frame.sun_color.rgb * 0.56 * diffuse * 0.95;
    let lamp = frame.lamp_pos.xyz - world;
    let dist2 = dot(lamp, lamp);
    let wrap = smoothstep(-0.55, 1.0, dot(n_world, normalize(lamp + vec3f(0.0001))));
    let local = frame.lamp_color.rgb * frame.lamp_pos.w * 0.45 * (1.0 - smoothstep(4.0, 22.0, dist2)) / (1.0 + dist2 * 0.55);
    // At night, diffuse light scatters inside the pile. Reduce the blue
    // cast before tinting the fibres, leaving moonlight on the outer rim.
    let night = smoothstep(0.33, 0.93, frame.hemi_sky.w);
    let sky = ambient + sunlight + bounce;
    let neutral = vec3f(dot(sky, vec3f(0.21, 0.72, 0.07)));
    let diffuse_sky = mix(sky, neutral, night * (0.84 - 0.35 * rim));
    let soft = 0.67 + 0.29 * n_world.y + 0.16 * wrap;
    let fill = vec3f(0.31, 0.29, 0.23) * soft + vec3f(0.102, 0.099, 0.088) * face;
    let hearth = select(vec3f(0.0), vec3f(0.135, 0.080, 0.035) * wrap, frame.scene.x > 0.5);
    let silver = rim * vec3f(0.045, 0.11, 0.20) * (0.74 + 0.26 * n_world.y);
    let light = diffuse_sky + local * (0.30 + 0.85 * wrap) + night * (fill + hearth + silver);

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
        mask = 0.94 * (1.0 - smoothstep(0.04, 1.0, r));
    } else if s.kind < 4.5 {
        // Lazy soft chimney smoke puff
        mask = smoothstep(1.0, 0.1, r);
    } else {
        // Four curved points with a porcelain center.
        let d = abs(p.x) + abs(p.y) + abs(p.x * p.y) * 3.5;
        let edge = max(fwidth(d), 0.06);
        mask = 1.0 - smoothstep(0.94 - edge, 0.94 + edge, d);
        let color = mix(vec3f(1.0, 1.0, 0.92), s.color.rgb, smoothstep(0.12, 0.76, d));
        let alpha = mask * s.color.a;
        return vec4f(linear_to_srgb(color) * alpha, alpha);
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

// First-person geometry uses camera space. Reserve a shallow depth slice
// for fingers and glass so a nearby tree cannot enter the handset.
@vertex fn vs_phone(v: ActorIn) -> ActorOut {
    var out: ActorOut;
    let depth = -v.pos.z;
    out.clip = vec4f(v.pos.xy * vec2f(frame.scene.w / frame.scene.z, 1.0) * 2.10,
                     (depth - 0.20) * 0.015, depth);
    out.world = v.pos;
    out.normal = v.normal;
    out.color = v.color;
    out.mat = v.mat;
    return out;
}

fn phone_disc(q: vec2f, r: f32) -> f32 {
    return 1.0 - smoothstep(r - 0.002, r + 0.002, length(q));
}

// A tiny BiFang on the wake screen. The screen light blooms out from its centre.
fn wake_screen(uv: vec2f, p: f32) -> vec3f {
    let q = uv - vec2f(0.0, 0.028 + 0.015 * sin(20.0 * p));
    let a = vec2f(abs(q.x), q.y);
    let sky = mix(vec3f(0.99, 0.91, 0.73), vec3f(0.26, 0.74, 0.78), smoothstep(-0.85, 0.86, uv.y));
    var col = sky + vec3f(0.11, 0.13, 0.11) * exp(-3.0 * dot(uv, uv));
    let teal = vec3f(0.08, 0.29, 0.33);
    let stem = (1.0 - smoothstep(0.003, 0.007, abs(q.x + 0.014 * sin(q.y * 21.0)))) * step(0.0, q.y) * step(q.y, 0.213);
    col = mix(col, teal, stem);
    col = mix(col, vec3f(1.0, 0.78, 0.34), phone_disc(q - vec2f(0.014, 0.213), 0.028));
    let puff = max(phone_disc(q * vec2f(0.94, 1.04), 0.13), phone_disc(a - vec2f(0.133, -0.028), 0.031));
    col = mix(col, vec3f(0.90, 1.0, 0.96) + q.y * vec3f(0.64, 0.0, 0.32), puff);
    col = mix(col, teal, phone_disc((a - vec2f(0.039, 0.003)) * vec2f(1.0, 0.74), 0.009));
    col = mix(col, vec3f(1.0, 0.59, 0.52), phone_disc((a - vec2f(0.069, -0.022)) * vec2f(0.80, 1.42), 0.014));
    col = mix(col, vec3f(0.97, 0.61, 0.22), phone_disc((q + vec2f(0.0, 0.019)) * vec2f(0.76, 1.18), 0.011));
    let star = abs(a - vec2f(0.205, 0.122 + q.x * 0.21));
    col += vec3f(0.38) * (1.0 - smoothstep(0.024, 0.030, star.x * 1.5 + star.y));
    let shine = 0.12 * (1.0 - smoothstep(0.0, 0.32, abs(uv.y - 0.38 * uv.x - 6.0 * (p - 0.63))));
    let glass = mix(vec3f(0.06, 0.15, 0.19), col, smoothstep(0.42, 0.71, p)) + shine;
    let d = abs(uv) - vec2f(0.392, 0.892);
    let edge = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
    let speaker = phone_disc(vec2f(max(abs(uv.x) - 0.048, 0.0), uv.y - 0.89), 0.016);
    return mix(glass, vec3f(0.046, 0.127, 0.16), max(speaker, smoothstep(0.050, 0.055, edge)));
}

@fragment fn fs_phone(s: ActorOut) -> @location(0) vec4f {
    let p = s.color.a;
    let n = normalize(s.normal);
    let light = max(0.0, dot(n, normalize(vec3f(-0.54, 0.72, 0.65))));
    let rim = pow(1.0 - abs(dot(n, normalize(-s.world))), 3.0);
    let fill = smoothstep(0.45, 0.78, p) * max(0.0, -sign(s.world.x) * n.x);
    let lit = s.color.rgb * (vec3f(0.42, 0.30, 0.26) + 0.64 * light) + vec3f(0.05, 0.18, 0.18) * fill + 0.025 * rim;
    var col = linear_to_srgb(lit);
    if s.mat.w > 0.5 {
        col = wake_screen(s.mat.xy, p);
    }
    let radial = length(s.clip.xy / frame.scene.zw - 0.5);
    let flash = smoothstep(0.865 + radial * 0.086, 0.997, p);
    return vec4f(mix(col, vec3f(1.0), flash), 1.0);
}
