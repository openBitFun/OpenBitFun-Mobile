// The mesh data is in object space for Bifang and world space for the room.
// A joint changes the eyes and another bends the antenna independently.
struct Frame {
    camera: mat4x4f,
    light: mat4x4f,
    body: mat4x4f,
    eye: vec4f,      // w = night
    pose: vec4f,     // eyelids, smile, antenna, hair width
    tint: vec4f,     // linear coat color, w = manual gamma
    orb: vec4f,      // mood color and bounce
    contact: vec4f,  // stroke direction in object space and pressure
    stage: vec4f,    // aspect, center, zoom, morning / evening
    prop: mat4x4f,
    leaf: mat4x4f,
    foot: vec4f,     // shadow origin and prop size
    paper: vec4f,
    paws: array<mat4x4f, 4>,  // left sleeve, left mitten, right sleeve, right mitten
    tide: vec4f, // camera x, crossing intensity, signed turn, time
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(1) @binding(0) var albedo: texture_2d<f32>;
@group(1) @binding(1) var tile: sampler;
@group(1) @binding(2) var shadow: texture_depth_2d;
@group(1) @binding(3) var soft: sampler_comparison;

struct Point {
    @location(0) p: vec4f,
    @location(1) n: vec4f,
    @location(2) color: vec4f,
}
struct Surface {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec4f,
    @location(3) uv: vec2f,
    @location(4) @interpolate(flat) mode: u32,
}

fn place(point: vec3f, mode: u32) -> vec3f {
    if mode == 30u { return point; }
    // Agent NPC vertices are emitted directly in room/world coordinates. They
    // intentionally bypass Bifang's facial/body pose matrix while sharing the
    // same camera, shadow map, depth buffer and material pipeline.
    if mode == 22u || mode == 24u || mode == 25u { return point; }
    if mode < 4u || mode == 10u { return point; }
    if mode >= 17u && mode <= 20u { return (f.paws[mode-17u] * vec4f(point,1)).xyz; }
    if mode == 16u { return point + f.foot.xyz; }
    if mode == 12u { return (f.leaf * vec4f(point,1)).xyz; }
    if mode >= 11u && mode <= 15u { return (f.prop * vec4f(point,1)).xyz; }
    var p = point;
    if mode == 5u {
        let c = vec2f(sign(p.x)*0.092, 0.032);
        let local = p.xy - c;
        let closed = max(f.pose.x, abs(f.pose.y));
        p = vec3f(c + local * vec2f(1+0.51*closed, 1-0.87*closed), p.z);
        p.y += f.pose.y * (0.0096-0.0218*pow(abs(local.x)/0.032, 2.0));
    }
    if mode == 8u {
        p.y += 0.006 * f.pose.y;
        p.x *= 1. + 0.13 * f.pose.y;
    }
    if mode == 6u {
        let a = f.pose.z;
        let base = vec2f(0, 0.244);
        let r = mat2x2f(vec2f(cos(a),sin(a)), vec2f(-sin(a),cos(a)));
        p = vec3f(base + r*(p.xy-base), p.z);
    }
    return (f.body * vec4f(p,1)).xyz;
}

@vertex fn depth(v: Point, @location(3) material: vec4f) -> @builtin(position) vec4f {
    return f.light * vec4f(place(v.p.xyz, u32(material.x)), 1);
}
struct ShadowUv {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
}
@vertex fn depth_sprite(v: Point, @location(3) material: vec4f) -> ShadowUv {
    let p = place(v.p.xyz, u32(material.x));
    return ShadowUv(f.light * vec4f(p, 1.), vec2f(v.p.w, v.n.w));
}
@fragment fn depth_cutout(s: ShadowUv) {
    if textureSample(albedo, tile, s.uv).a < 0.35 { discard; }
}
@vertex fn solid(v: Point, @location(3) material: vec4f) -> Surface {
    let mode = u32(material.x);
    let p = place(v.p.xyz, mode);
    let uv = vec2f(v.p.w,v.n.w);
    if mode == 30u {
        var q = p;
        q.y += .015*sin((p.x+p.z)*2.1+f.tide.w)*cos(p.z*1.7-f.tide.w*.6);
        return Surface(f.camera*vec4f(q,1),q,v.n.xyz,v.color,uv,mode);
    }
    if mode == 10u {
        let atlas = (material.yz + clamp(uv,vec2f(.035),vec2f(.965))) / vec2f(16,14);
        return Surface(f.camera*vec4f(p,1), p, v.n.xyz, v.color, atlas, 1u);
    }
    if mode >= 17u && mode <= 20u {
        let joint = f.paws[mode-17u];
        // The sleeve stretches along Z. Transform normals by inverse scale.
        let normal = normalize(joint[0].xyz * v.n.x / max(1e-9,dot(joint[0].xyz,joint[0].xyz))
            + joint[1].xyz * v.n.y / max(1e-9,dot(joint[1].xyz,joint[1].xyz))
            + joint[2].xyz * v.n.z / max(1e-9,dot(joint[2].xyz,joint[2].xyz)));
        let coat = f.tint.rgb * v.color.rgb;
        return Surface(f.camera*vec4f(p,1),p,normal,vec4f(coat,1),uv,4u);
    }
    if mode == 16u {
        let height = max(0.,f.body[3].y - f.foot.y - 0.68);
        return Surface(f.camera*vec4f(p,1),p,v.n.xyz,v.color*vec4f(1,1,1,exp(-2.8*height)),uv,1u);
    }
    if mode == 21u {
        return Surface(f.camera*vec4f(p,1), p, normalize((f.body*vec4f(v.n.xyz,0)).xyz),
            vec4f(f.tint.rgb,1), uv, 21u);
    }
    if mode == 22u {
        // Native 3D chibi vertices carry world-space normals and linear colors.
        return Surface(f.camera*vec4f(p,1), p, v.n.xyz, v.color, uv, mode);
    }
    if mode == 24u {
        // Translucent NPC contact shadows, status rings, pills and encounter arcs.
        return Surface(f.camera*vec4f(p,1), p, v.n.xyz, v.color, uv, mode);
    }
    if mode == 25u {
        // HD-2D chibi sprite billboards carry world-space positions and atlas UVs.
        return Surface(f.camera*vec4f(p,1), p, v.n.xyz, v.color, uv, mode);
    }
    if mode >= 11u {
        var n = (f.prop * vec4f(v.n.xyz,0)).xyz;
        if mode == 12u { n = (f.leaf * vec4f(v.n.xyz,0)).xyz; }
        let tint = select(vec3f(1),f.paper.xyz,mode==15u && material.y==0.);
        return Surface(f.camera*vec4f(p,1),p,n,v.color*vec4f(tint,1),uv,0u);
    }
    let n = select(v.n.xyz, normalize((f.body * vec4f(v.n.xyz,0)).xyz), mode>=4u);
    let c = select(v.color*vec4f(material.yzw,1), vec4f(f.tint.rgb,1), mode==4u);
    return Surface(f.camera*vec4f(p,1), p, n, c, uv, mode);
}

// A tapered strip at each follicle. Shorten over the face, comb near the
// cheek, and let the tips follow the inertia of the antenna.
@vertex fn strand(a: Point, @builtin(vertex_index) i: u32) -> Surface {
    let p = a.p.xyz;
    let n = a.n.xyz;
    let d = normalize(p);
    let t = vec4f(0,0.48,0.8,1)[i/2u];
    let face = smoothstep(0.50,0.88,d.z)*(1-smoothstep(0.64,1.0,length(p.xy*vec2f(4.2,5.4))));
    // Neighbouring roots share a wave but each fibre has its own length.
    // Comb out from the crown and down over the temples; a few long guard
    // hairs catch the light along the silhouette.
    let curl = sin(20*d.x-6*d.z+2*sin(14*d.y+4*d.x));
    let lock = cos(25*d.y+4*d.z+1.6*curl);
    // Separate dense down, directional cover and long sparse guard hairs.
    let layer = a.color.w;
    let guard = smoothstep(0.90,0.985,layer);
    let cover = smoothstep(0.55,0.76,layer)*(1.-guard);
    let down = 1.-smoothstep(0.48,0.66,layer);
    let press = smoothstep(.72,.995,dot(d,f.contact.xyz))*f.contact.w;
    let flyaway = sin(7.*d.x+13.*d.y+5.*d.z+f.orb.w*1.7);
    let flyaway_weight = guard*(0.010+0.007*flyaway);
    let len = (1.-.66*press)*(0.028+0.012*down+0.020*cover+2.*flyaway_weight+0.004*lock)*(1-0.91*face)*(1-0.81*smoothstep(0.91,1.0,d.y));
    let sleepy_mess = smoothstep(.18,.72,max(-f.pose.y,0.))*(1.-smoothstep(.82,1.1,max(-f.pose.y,0.)));
    let sweep = vec3f(.32*curl+.35*d.x+.25*f.pose.z+flyaway*guard*0.38,
        -.27+.23*lock-.83*face-.19*f.orb.w+sleepy_mess*(.12*sin(17.*d.x+6.*d.z)+.08*curl),
        -.20*curl+guard*flyaway*.25);
    let comb = a.color.xyz+sweep+press*(1.9*(d-f.contact.xyz)-vec3f(0,.81,0))
        +f.orb.w*guard*flyaway*vec3f(.11,.06,.09);
    let bend = comb-n*dot(n,comb);
    let pos = p+len*t*(n*(1.-.18*t)+bend*(0.13+0.59*t));
    let tangent = (f.body*vec4f(n*(1.-.36*t)+bend*(0.13+1.18*t),0)).xyz;
    let root = (f.body*vec4f(pos,1)).xyz;
    let side = cross(tangent,f.eye.xyz-root);
    let sign_x = select(select(-1.,1.,i%2u==1u),0.,i==6u);
    let world = root+side*inverseSqrt(1e-7+dot(side,side))*sign_x*(1.02-0.76*t)*f.pose.w*1.78;
    let variety = mix((0.58+0.58*t)*(0.83+layer*0.20+.08*lock),0.79+0.16*t,face)*(1.-.16*down);
    let normal = normalize((f.body*vec4f(n,0)).xyz);
    let fibre = normalize(tangent);
    let h = normalize(normalize(f.eye.xyz-root)+vec3f(.61,.68,-.4));
    let sheen = pow(saturate(1.-abs(dot(fibre,h)-.28)),4.) * t * (0.38+0.62*guard);
    // Keep the silhouette fluffy while giving the crown and cheek plane a
    // readable value gradient. This stops the coat collapsing into one blue
    // noise mass in the wide shot.
    let crown = smoothstep(-.72,.78,d.y);
    let cheek = smoothstep(.34,.92,d.z) * (1.-smoothstep(.68,1.,abs(d.x)));
    let coatLight = 0.90 + 0.10*crown + 0.045*cheek;
    return Surface(f.camera*vec4f(world,1),world,normal,
        vec4f(f.tint.rgb*variety*coatLight,1),vec2f(t,sheen),9u);
}

fn film(input: vec3f) -> vec3f {
    var x = mat3x3f(vec3f(.59719,.076,.0284),vec3f(.35458,.90834,.13383),vec3f(.04823,.01566,.83777))*input*1.75;
    x = (x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081);
    return saturate(mat3x3f(vec3f(1.60475,-.10208,-.00327),vec3f(-.53108,1.10813,-.07276),vec3f(-.07367,-.00605,1.07602))*x);
}

fn visibility(p: vec3f) -> f32 {
    let q = (f.light*vec4f(p,1)).xyz;
    let uv = q.xy*vec2f(.5,-.5)+.5;
    var sum = 0.;
    for(var y=-1;y<=1;y++) {
        for(var x=-1;x<=1;x++) {
            sum += textureSampleCompareLevel(shadow,soft,uv+vec2f(f32(x),f32(y))*.0018,q.z-.0016);
        }
    }
    return sum/9;
}

fn panes(p: vec3f) -> f32 {
    let uv = p.xy+(p.z+3.11)*vec2f(.33,.53)-vec2f(0.25,1.45);
    let edge = vec2f(.87,.61)-abs(uv);
    return smoothstep(-.085,.105,min(edge.x,edge.y))*
        mix(.22,1.0,smoothstep(.0,.085,min(abs(uv.x),abs(uv.y-.14))))*smoothstep(-2.98,-2.48,p.z);
}

fn display(rgb: vec3f, alpha: f32) -> vec4f {
    let srgb = select(1.055*pow(rgb,vec3f(1./2.4))-.055,12.92*rgb,rgb<vec3f(.0031308));
    return vec4f(select(rgb,srgb,f.tint.w>0.),alpha);
}

struct SkyPoint {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
}
@vertex fn backdrop(@builtin(vertex_index) id: u32) -> SkyPoint {
    let p = array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3))[id];
    return SkyPoint(vec4f(p,1,1),p*vec2f(.5,-.5)+.5);
}
@fragment fn sky(s: SkyPoint) -> @location(0) vec4f {
    let night = f.eye.w;
    let dusk = saturate(f.stage.w);
    let dawn = saturate(-f.stage.w);
    // Keep a readable horizon at night. The previous near-black gradient
    // isolated every room as a floating card even when the shared passage was
    // visible underneath it.
    let top = mix(mix(vec3f(.55,.74,.90),vec3f(.018,.032,.072),night),vec3f(.068,.067,.166),dusk);
    let bottom = mix(mix(vec3f(.42,.56,.61),vec3f(.10,.17,.22),night),vec3f(.54,.28,.232),dusk);
    let at = vec2f(s.uv.x-.5,(s.uv.y-f.stage.y)/f.stage.x);
    let haze = 1.-smoothstep(.05,.93,length(at));
    let shade = at-vec2f(0,.32);
    let shadow = .36*exp(-dot(shade*vec2f(7,29),shade))*(1.-f.stage.z);
    let light = vec3f(.16,.092,.036)*(1.+1.1*dusk);
    // Soft painterly cloud wisps in daylight.
    let cloud_wave = sin(s.uv.x * 8.5 + 0.6) * 0.5 + cos(s.uv.x * 15.2 - 1.1) * 0.5;
    let band1 = exp(-pow((s.uv.y - (0.28 + 0.03 * cloud_wave)) * 18.0, 2.0)) * smoothstep(-0.3, 0.55, sin(s.uv.x * 6.0 + 0.4));
    let band2 = exp(-pow((s.uv.y - (0.44 - 0.025 * cloud_wave)) * 22.0, 2.0)) * smoothstep(-0.2, 0.65, cos(s.uv.x * 9.0 - 0.8));
    let clouds = saturate(band1 + band2 * 0.75) * (1. - night) * (1. - dusk * 0.45);
    // Twinkling aspect-corrected pinpoint stars in the upper night sky.
    let star_uv = vec2f(s.uv.x, s.uv.y / max(f.stage.x, 0.1)) * 28.0;
    let star_grid = floor(star_uv);
    let star_hash = fract(sin(dot(star_grid, vec2f(127.1, 311.7))) * 43758.5453);
    let star_off = vec2f(
        fract(sin(dot(star_grid, vec2f(269.5, 183.3))) * 43758.5453),
        fract(sin(dot(star_grid, vec2f(419.2, 371.9))) * 43758.5453),
    ) * 0.56 + vec2f(0.22);
    let star_dist = length(fract(star_uv) - star_off);
    let star_on = step(0.958, star_hash) * (1. - smoothstep(0.018, 0.085, star_dist));
    let twinkle = 0.52 + 0.48 * sin(f.tide.w * 1.4 + star_hash * 31.4);
    let stars = star_on * twinkle * night * (1. - smoothstep(0.26, 0.44, s.uv.y));
    // A sliver of light, widest over the gap between two islands.
    let slit = at.x + .04*f.tide.z - .065*at.y;
    let beam = exp(-slit*slit*64.)*.15 + exp(-slit*slit*1600.)*.24;
    let tide = mix(vec3f(.9,.82,.53),vec3f(.22,.66,.64),night)*beam*
        f.tide.y*(1.-smoothstep(.08,.55,abs(at.y)));
    var rgb = mix(top,bottom,smoothstep(.02,.94,s.uv.y)) + light*haze*(.72+.28*dawn)+tide;
    rgb = mix(rgb, vec3f(.98,.96,.92), clouds * 0.22);
    rgb += vec3f(.94,.96,1.) * stars * 0.48;
    return display(rgb*(1.-shadow),1.);
}

@fragment fn shade(s: Surface) -> @location(0) vec4f {
    let mode = s.mode;
    let c = s.color * textureSample(albedo,tile,s.uv);
    if mode == 30u {
        let p = s.world.xz;
        let t = f.tide.w;
        let night = f.eye.w;
        let warm = saturate(f.stage.w);
        let a = sin((p.x-p.y)*2.1+t*.52+sin((p.x+p.y)*3.8-t*.68));
        let b = sin((p.x+p.y)*5.2+t*.75+sin((p.x-p.y)*1.7-t*.55)+a*.45);
        let c1 = sin(p.x*4.5+p.y*9.2-t*.62);
        let ripple = .42*a+.38*b+.2*c1;
        let box_d = abs(p) - vec2f(3.38);
        let island = length(max(box_d, vec2f(0.))) + min(max(box_d.x, box_d.y), 0.);
        let foam = island + .08*ripple;
        let fade = 1. - smoothstep(4.2, 13.5, length(p));
        let shore = 1. - smoothstep(0.0, 0.92, foam);
        let glint = smoothstep(.56,.90,ripple);
        let ring = (1. - smoothstep(.01,.075,abs(foam - 0.36 - .08*sin(t*1.2)))) * shore;
        var water = mix(vec3f(.28,.65,.68),vec3f(.028,.14,.19),night);
        water = mix(water,vec3f(.44,.38,.46),warm);
        water *= 1.+.09*ripple-.36*shore;
        let ray = mix(vec3f(1.,.86,.52),vec3f(.24,.67,.77),night);
        water += ray * shore * (.10 + .08*ripple);
        water += vec3f(.7,.94,.93)*(glint*.34+.22*ring)*(.96-.55*night);
        // Shimmering warm lantern reflections on the water surface.
        let ref_l = exp(-dot(p - vec2f(-3.56, 2.15), p - vec2f(-3.56, 2.15)) * 0.85);
        let ref_r = exp(-dot(p - vec2f(3.56, 2.15), p - vec2f(3.56, 2.15)) * 0.85);
        let ref_g = exp(-dot(p - vec2f(2.82, 1.45), p - vec2f(2.82, 1.45)) * 0.55);
        let shimmer = 0.72 + 0.28 * ripple;
        water += vec3f(1., .72, .36) * (ref_l + ref_r + ref_g * 0.55) * shimmer * mix(0.10, 0.58, max(night, warm * 0.75));
        return display(water, fade*(.62 + .24*shore));
    }
    if mode == 24u {
        return display(film(c.rgb), c.a);
    }
    if mode == 25u {
        if c.a < 0.02 { discard; }
        let p = s.world;
        let n = normalize(s.normal);
        let v = normalize(f.eye.xyz - p);
        let night = f.eye.w;
        let sun = normalize(vec3f(6.5, 8.2, -0.65));
        let key = mix(mix(vec3f(1., .86, .68), vec3f(.38, .54, 1.), night), vec3f(1., .58, .38), saturate(f.stage.w));
        let sky = mix(vec3f(.72, .72, .70), vec3f(.22, .26, .42), night);
        let lamp1 = vec3f(-1.15, .74, -2.70) - p;
        let r1 = dot(lamp1, lamp1);
        let g1 = vec3f(1., .68, .38) * mix(.52, 2.75, night) * (1. - smoothstep(5., 16., r1));
        let lamp2 = vec3f(2.70, 1.28, -2.25) - p;
        let r2 = dot(lamp2, lamp2);
        let g2 = vec3f(1., .70, .40) * mix(.46, 2.40, night) * (1. - smoothstep(5., 15., r2));
        let g_lamp = vec3f(2.82, .52, 1.45) - p;
        let rg = dot(g_lamp, g_lamp);
        let gg = vec3f(1., .66, .30) * mix(.28, 2.55, night) * (1. - smoothstep(3.2, 11.5, rg));
        let dock_l = vec3f(-3.56, .55, 2.15) - p;
        let rdl = dot(dock_l, dock_l);
        let gdl = vec3f(1., .72, .38) * mix(.18, 1.75, night) * (1. - smoothstep(2.5, 9.5, rdl));
        let dock_r = vec3f(3.56, .55, 2.15) - p;
        let rdr = dot(dock_r, dock_r);
        let gdr = vec3f(1., .72, .38) * mix(.18, 1.75, night) * (1. - smoothstep(2.5, 9.5, rdr));
        let mon_l = vec3f(2.18, 1.23, -2.28) - p;
        let rmon = dot(mon_l, mon_l);
        let gmon = vec3f(.36, .86, .96) * mix(.12, .78, night) * (1. - smoothstep(.6, 4.2, rmon));
        let strand_l = vec3f(-2.75, 2.02, -0.85) - p;
        let rstr = dot(strand_l, strand_l);
        let gstr = vec3f(1., .74, .42) * mix(.14, .92, night) * (1. - smoothstep(2.0, 8.5, rstr));
        // Sample alpha neighborhood in non-uniform flow via explicit lod=0 to sculpt 2.5D silhouette rim
        let eps = vec2f(1.8) / vec2f(textureDimensions(albedo, 0));
        let a_l = textureSampleLevel(albedo, tile, s.uv + vec2f(-eps.x, 0.), 0.).a;
        let a_r = textureSampleLevel(albedo, tile, s.uv + vec2f(eps.x, 0.), 0.).a;
        let a_u = textureSampleLevel(albedo, tile, s.uv + vec2f(0., -eps.y), 0.).a;
        let a_d = textureSampleLevel(albedo, tile, s.uv + vec2f(0., eps.y), 0.).a;
        let edge_grad = vec2f(a_l - a_r, a_d - a_u);
        let contour = saturate(length(edge_grad) * 1.45) * smoothstep(0.18, 0.85, c.a);
        let edge_dir = normalize(edge_grad + vec2f(1e-4, 1e-4));
        let sun_edge = saturate(dot(edge_dir, normalize(vec2f(0.72, 0.69))));
        let fresnel = pow(saturate(1. - dot(v, n)), 2.4);
        let fill = mix(sky * .76 + vec3f(.10, .095, .09), sky * .72 + vec3f(.035, .052, .10), night);
        let ndotl = smoothstep(-0.35, 0.95, dot(n, sun));
        let vis = 0.72 + 0.28 * visibility(p);
        let direct = key * mix(.42, .20, night) * ndotl * vis;
        let warm = (g1 * (0.45 + 0.55 * max(dot(n, normalize(lamp1)), 0.)) / (1.5 + r1)
            + g2 * (0.45 + 0.55 * max(dot(n, normalize(lamp2)), 0.)) / (1.5 + r2)
            + gg * (0.45 + 0.55 * max(dot(n, normalize(g_lamp)), 0.)) / (1.2 + rg)
            + gdl * (0.45 + 0.55 * max(dot(n, normalize(dock_l)), 0.)) / (1.4 + rdl)
            + gdr * (0.45 + 0.55 * max(dot(n, normalize(dock_r)), 0.)) / (1.4 + rdr)
            + gmon * (0.45 + 0.55 * max(dot(n, normalize(mon_l)), 0.)) / (1.0 + rmon)
            + gstr * (0.45 + 0.55 * max(dot(n, normalize(strand_l)), 0.)) / (1.6 + rstr)) * 0.52;
        let window_glow = key * panes(p) * .22 * (1. - night);
        let floor_bounce = vec3f(0.18, 0.10, 0.04) * (1. - smoothstep(0.0, 0.45, p.y - 0.03)) * mix(0.65, 0.26, night);
        let vert = mix(0.95, 1.04, saturate(p.y * 0.90));
        let rim_sun = mix(c.rgb, key, 0.62) * (contour * (0.14 + 0.24 * sun_edge) + fresnel * 0.12) * mix(0.92, 0.50, night);
        let rim_warm = (g1 / (2.0 + r1) + g2 / (2.0 + r2) + gg / (1.8 + rg) + gdl / (2.0 + rdl) + gdr / (2.0 + rdr)) * (contour * 0.20 + fresnel * 0.14);
        let rgb = c.rgb * (fill + direct + warm + window_glow + floor_bounce) * vert + rim_sun + rim_warm;
        return display(film(rgb), c.a);
    }
    if mode == 22u {
        let n = normalize(s.normal);
        let p = s.world;
        let v = normalize(f.eye.xyz - p);
        let night = f.eye.w;
        let sun = normalize(vec3f(6.5, 8.2, -0.65));
        let key = mix(mix(vec3f(1., .84, .65), vec3f(.35, .51, 1.), night), vec3f(1., .56, .36), saturate(f.stage.w));
        let sky = mix(vec3f(.72, .72, .70), vec3f(.22, .26, .40), night);
        let lamp1 = vec3f(-1.15, .74, -2.70) - p;
        let r1 = dot(lamp1, lamp1);
        let g1 = vec3f(1., .66, .36) * mix(.65, 3.2, night) * (1. - smoothstep(6., 18., r1));
        let lamp2 = vec3f(2.70, 1.28, -2.25) - p;
        let r2 = dot(lamp2, lamp2);
        let g2 = vec3f(1., .68, .38) * mix(.55, 2.8, night) * (1. - smoothstep(6., 16., r2));
        let rim = pow(saturate(1. - dot(v, n)), 2.5);
        let direct = key * mix(.76, .28, night) * smoothstep(-.25, 1., dot(n, sun)) * (.35 + .65 * visibility(p));
        let fill = sky * (.74 + .26 * n.y) + vec3f(.24, .12, .05) * (.5 - .5 * n.y) * mix(1., .42, night);
        let warm = g1 * (.28 + .85 * max(dot(n, normalize(lamp1)), 0.)) / (0.9 + r1)
            + g2 * (.28 + .85 * max(dot(n, normalize(lamp2)), 0.)) / (0.9 + r2);
        let window_glow = key * panes(p) * .55 * (1. - night);
        let rgb = c.rgb * (fill + direct + warm + window_glow) + mix(c.rgb, vec3f(1.), .45) * rim * mix(.18, .26, night);
        return display(film(rgb), c.a);
    }
    if mode==2u || mode==7u { return display(c.rgb,c.a); }
    if mode==1u { return display(film(c.rgb),c.a); }
    let n = normalize(s.normal);
    let p = s.world;
    let v = normalize(f.eye.xyz-p);
    let night = f.eye.w;
    let sun = normalize(vec3f(6.5,8.2,-.65));
    let key = mix(mix(vec3f(1,.83,.63),vec3f(.33,.49,1),night),vec3f(1,.54,.34),saturate(f.stage.w));
    let sky = mix(vec3f(.69,.68,.66),vec3f(.19,.23,.36),night);
    let lamp = vec3f(-1.15,.74,-2.70)-p;
    let r2 = dot(lamp,lamp);
    let gold = vec3f(1,.645,.338)*mix(.66,3.41,night)*(1-smoothstep(6.0,17.64,r2));
    let studio_lamp = vec3f(2.70,1.28,-2.25)-p;
    let sr2 = dot(studio_lamp,studio_lamp);
    let studio_gold = vec3f(1,.66,.36)*mix(.50,2.75,night)*(1-smoothstep(6.0,16.5,sr2));
    let garden_lamp = vec3f(2.82,.52,1.45)-p;
    let gr2 = dot(garden_lamp,garden_lamp);
    let garden_gold = vec3f(1,.66,.30)*mix(.28,2.55,night)*(1-smoothstep(3.2,11.5,gr2));
    let dock_l = vec3f(-3.56,.55,2.15)-p;
    let dlr2 = dot(dock_l,dock_l);
    let dock_l_gold = vec3f(1,.72,.38)*mix(.18,1.75,night)*(1-smoothstep(2.5,9.5,dlr2));
    let dock_r = vec3f(3.56,.55,2.15)-p;
    let drr2 = dot(dock_r,dock_r);
    let dock_r_gold = vec3f(1,.72,.38)*mix(.18,1.75,night)*(1-smoothstep(2.5,9.5,drr2));
    let mon_light = vec3f(2.18,1.23,-2.28)-p;
    let mr2 = dot(mon_light,mon_light);
    let mon_cyan = vec3f(.36,.86,.96)*mix(.12,.78,night)*(1-smoothstep(.6,4.2,mr2));
    let strand_light = vec3f(-2.75,2.02,-0.85)-p;
    let str2 = dot(strand_light,strand_light);
    let strand_gold = vec3f(1,.74,.42)*mix(.14,.92,night)*(1-smoothstep(2.0,8.5,str2));
    let nl = dot(n,normalize(lamp));
    let snl = dot(n,normalize(studio_lamp));
    let gnl = dot(n,normalize(garden_lamp));
    let dlnl = dot(n,normalize(dock_l));
    let drnl = dot(n,normalize(dock_r));
    let mnl = dot(n,normalize(mon_light));
    let strnl = dot(n,normalize(strand_light));
    let rim = pow(saturate(1-dot(v,n)),2.4);
    let window_light = key*panes(p)*.74*(1-night);
    var rgb: vec3f;
    if mode==4u || mode==9u || mode==21u {
        let wrap = smoothstep(-.58,1.0,nl);
        let warm = gold/(1.1+r2) + studio_gold/(1.2+sr2) + garden_gold/(1.2+gr2);
        let floor_bounce = vec3f(.35,.16,.060)*(.68-.65*n.y)*mix(1.,.40,night);
        let fill = sky*(.75+.36*n.y)+floor_bounce;
        let light = fill+key*mix(1.07,.39,night)*smoothstep(-.7,1.,dot(n,sun))
            +warm*(.33+1.1*wrap)+window_light*(.26+.56*max(-n.z,0.));
        let tip = select(0.,s.uv.x,mode==9u);
        let coat = mix(c.rgb,vec3f(dot(c.rgb,vec3f(.21,.72,.07))),.11);
        rgb = (coat+mix(c.rgb,vec3f(1),.36)*(.14*rim+.05*tip*tip))*light
            +warm*(.044+.86*rim)*wrap*(.65+.35*tip);
        let sheen = select(0.,s.uv.y,mode==9u);
        let backlit = smoothstep(-.22,.65,-n.z+.40*n.y);
        let window = mix(vec3f(1.,.85,.58),vec3f(.39,.59,1.),night);
        rgb += window * (sheen*.094 + backlit*rim*(.11+.28*tip)) + floor_bounce * .062*tip;
        rgb *= .47+.53*smoothstep(.03,.65,p.y);
    } else {
        let direct = key*mix(.71,.22,night)*max(dot(sun,n),0.0)*visibility(p);
        let local = gold*(.105+.30*max(0.,nl))/(.10+r2)
            + studio_gold*(.095+.28*max(0.,snl))/(.14+sr2)
            + garden_gold*(.10+.28*max(0.,gnl))/(.14+gr2)
            + dock_l_gold*(.08+.24*max(0.,dlnl))/(.20+dlr2)
            + dock_r_gold*(.08+.24*max(0.,drnl))/(.20+drr2)
            + mon_cyan*(.09+.24*max(0.,mnl))/(.12+mr2)
            + strand_gold*(.08+.22*max(0.,strnl))/(.28+str2);
        let fill = sky*(.69+.22*n.y);
        let edge = smoothstep(vec2f(0),vec2f(.58),p.xz+3.14);
        let indoor = select(1., (.72+.28*max(edge.x,edge.y))*(.64+.36*max(min(edge.x,edge.y),smoothstep(.0,.36,p.y))), p.z < 1.24);
        rgb = c.rgb*(fill+direct+local)*(1+window_light)*indoor;
        if mode==3u { rgb += vec3f(1,.47,.13)*mix(.68,1.87,night); }
        if mode>=5u {
            let spec = pow(max(dot(n,normalize(v+vec3f(.4,1,.7))),0.),85.);
            rgb += vec3f(spec*.82+rim*.16);
            if mode==5u || mode==8u { rgb += vec3f(.17); }
            if mode==6u {
                if c.b > c.r+.04 {
                    rgb = rgb*.28+.55*pow(abs(n.y),.6)+.06;
                } else {
                    // Pearl enamel, reflecting the window and bedside lamp.
                    let gleam = pow(saturate(dot(n,normalize(v+vec3f(.55,.78,-.23)))),70.);
                    let reflection = reflect(-v,n);
                    let pane = smoothstep(.80,.95,dot(reflection,normalize(vec3f(.75,.76,-.35))));
                    let pearl = f.orb.rgb * (.42+.44*n.y+.19*nl+.34*f.orb.w);
                    rgb = pearl*(.58+.51*sky) + vec3f(.16,.078,.04)*saturate(-n.y)
                        + vec3f(.98,.89,.68)*(.32*rim+gleam*1.62)
                        + pane*key*.37 + gold*.34*rim;
                }
            }
        }
    }
    return display(film(rgb),c.a);
}
