#include <metal_stdlib>
using namespace metal;

// Keep the 16-byte fields in sync with Frame and Point in the Swift loader.
struct Frame {
    float4x4 camera, light, body;
    float4 eye;        // w is night
    float4 gesture;    // blink, smile, antenna roll, ribbon half-width
};
struct Point { float4 p, n, color; };
struct Surface {
    float4 clip [[position]];
    float3 world, normal;
    float4 color;
    float2 uv;
};

float4 project(float4x4 matrix, float3 p) {
    float4 h = matrix * float4(p,1);
    h.z = (h.z+h.w)*0.5;
    return h;
}

float3 place(float3 p, constant Frame& f, int mode) {
    if (mode < 4) return p;
    if (mode==5) {
        float2 c=float2(sign(p.x)*0.092,0.032);
        float2 local=p.xy-c;
        float closed=max(f.gesture.x,f.gesture.y);
        p.xy=c+local*float2(1+0.51*closed,1-0.8*closed);
        p.y+=f.gesture.y*(0.0096-0.0218*powr(abs(local.x)/0.032,2.0));
    }
    if (mode==6) {
        float a=f.gesture.z;
        float2 anchor=float2(0,0.244);
        p.xy=anchor+float2x2(float2(cos(a),sin(a)),float2(-sin(a),cos(a)))*(p.xy-anchor);
    }
    return (f.body*float4(p,1)).xyz;
}

vertex float4 depthOnly(uint i [[vertex_id]],device const Point* vertices [[buffer(0)]],
                       constant Frame& f [[buffer(1)]],constant int& mode [[buffer(2)]]) {
    return project(f.light,place(vertices[i].p.xyz,f,mode));
}
vertex Surface solid(uint i [[vertex_id]],device const Point* vertices [[buffer(0)]],
                     constant Frame& f [[buffer(1)]],constant int& mode [[buffer(2)]]) {
    Point v=vertices[i];
    float3 p=place(v.p.xyz,f,mode);
    float3 n=mode<4?v.n.xyz:normalize((f.body*float4(v.n.xyz,0)).xyz);
    return {project(f.camera,p),p,n,v.color,float2(v.p.w,v.n.w)};
}

// Seven vertices per strand, in triangle-strip order. The tangent bends with
// the antenna's inertia. Build a camera-facing cross section at each knot.
vertex Surface strand(uint i [[vertex_id]],uint j [[instance_id]],
                      device const Point* roots [[buffer(0)]],constant Frame& f [[buffer(1)]]) {
    Point a=roots[j];
    float3 p=a.p.xyz, n=a.n.xyz, d=normalize(p);
    float4 tValues=float4(0,0.48,0.8,1);
    float t=tValues[i/2];
    float face=smoothstep(0.50,0.88,d.z)*(1-smoothstep(0.64,1.0,length(p.xy*float2(4.2,5.4))));
    float len=(0.034+0.035*a.color.w+0.009*a.color.x)*(1-0.88*face)*(1-0.89*smoothstep(0.90,1.0,d.y));
    float3 bend=a.color.xyz+float3(f.gesture.z*0.72,-0.95*face,0);
    bend-=n*dot(n,bend);
    p+=len*t*(n+bend*(0.12+0.49*t));
    float3 world=(f.body*float4(p,1)).xyz;
    float3 tangent=(f.body*float4(n+bend*(0.12+0.98*t),0)).xyz;
    float3 side=cross(tangent,f.eye.xyz-world);
    float signX=i==6?0.0:(i%2==0?-1.0:1.0);
    world+=side*rsqrt(1e-7+dot(side,side))*signX*(0.90-0.63*t)*f.gesture.w*1.78;
    float variety=mix((0.66+0.60*t)*(0.8+a.color.w*0.4),0.82+0.10*t,face*0.85);
    float3 color=float3(0.028,0.262,0.238)*variety;
    return {project(f.camera,world),world,normalize((f.body*float4(n,0)).xyz),float4(color,1),float2(t,0)};
}

float3 film(float3 x) {
    // ACES fitted response with the same exposure as the web scene.
    x=float3x3(float3(.59719,.076,.0284),float3(.35458,.90834,.13383),float3(.04823,.01566,.83777))*x*1.75;
    x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081);
    return saturate(float3x3(float3(1.60475,-.10208,-.00327),float3(-.53108,1.10813,-.07276),float3(-.07367,-.00605,1.07602))*x);
}

float lightVisibility(float3 p,constant Frame& f,depth2d<float> shadow) {
    constexpr sampler soft(coord::normalized, filter::linear, address::clamp_to_edge, compare_func::less_equal);
    float3 q=project(f.light,p).xyz;
    float2 uv=q.xy*float2(.5,-.5)+.5;
    float vis=0;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++)
        vis+=shadow.sample_compare(soft,uv+float2(x,y)*.0018,q.z-.0016);
    return vis/9;
}
float panes(float3 p) {
    float2 uv=p.xy+(p.z+2.28)*float2(.33,.53)-float2(1.05,1.42);
    float2 edge=float2(.87,.61)-abs(uv);
    return smoothstep(-.085,.105,min(edge.x,edge.y))*
        mix(.22,1.0,smoothstep(.0,.085,min(abs(uv.x),abs(uv.y-.14))))*smoothstep(-2.19,-1.74,p.z);
}

fragment float4 shade(Surface in [[stage_in]],constant Frame& f [[buffer(1)]],
                      constant int2& material [[buffer(2)]],
                      texture2d<float> albedo [[texture(0)]],depth2d<float> shadow [[texture(1)]]) {
    constexpr sampler tile(address::repeat,filter::linear,mip_filter::linear);
    int mode=material.x;
    float4 c=in.color;
    if(material.y!=0) c*=albedo.sample(tile,in.uv);
    if(mode==2 || mode==7) return c;
    if(mode==1) return float4(film(c.rgb),c.a);
    float3 n=normalize(in.normal), p=in.world, v=normalize(f.eye.xyz-p);
    float night=f.eye.w;
    float3 sun=normalize(float3(6.5,6.7,-.65));
    float3 key=mix(float3(1,.83,.63),float3(.33,.49,1),night);
    float3 sky=mix(float3(.69,.68,.66),float3(.19,.23,.36),night);
    float3 lamp=float3(-.35,.71,-1.90)-p;
    float r2=dot(lamp,lamp);
    float3 gold=float3(1,.645,.338)*mix(.66,3.41,night)*(1-smoothstep(6.0,17.64,r2));
    float nl=dot(n,normalize(lamp));
    float rim=powr(saturate(1-dot(v,n)),2.4);
    float3 window=key*panes(p)*.74*(1-night);
    float3 rgb;
    if(mode==4 || mode==9) {
        float wrap=smoothstep(-.58,1.0,nl);
        float3 warm=gold/(1.1+r2);
        float3 fill=sky*(.84+.32*n.y)+float3(.22,.13,.075)*(.62-.56*n.y);
        float3 light=fill+key*mix(1.07,.39,night)*smoothstep(-.7,1.,dot(n,sun))
            +warm*(.33+1.1*wrap)+window*(.26+.56*max(-n.z,0.));
        float tip=mode==4?0.:in.uv.x;
        float3 coat=mix(c.rgb,float3(dot(c.rgb,float3(.21,.72,.07))),.11);
        rgb=(coat+mix(c.rgb,float3(1),.36)*(.14*rim+.05*tip*tip))*light
            +warm*(.044+.86*rim)*wrap*(.65+.35*tip);
        rgb*=.59+.41*smoothstep(0.,.53,p.y);
    } else {
        float visibility=lightVisibility(p,f,shadow);
        float3 direct=key*mix(.71,.26,night)*max(dot(sun,n),0.0)*visibility;
        float3 local=gold*(.105+.30*max(0.,nl))/(.08+r2);
        float3 fill=sky*(.69+.22*n.y);
        float2 edge=smoothstep(float2(0),float2(.55),p.xz+2.32);
        float ao=(.72+.28*max(edge.x,edge.y))*(.64+.36*max(min(edge.x,edge.y),smoothstep(.0,.36,p.y)));
        rgb=c.rgb*(fill+direct+local)*(1+window)*ao;
        if(mode==3) rgb+=float3(1,.47,.13)*mix(.68,1.87,night);
        if(mode>=5) {
            float spec=powr(max(dot(n,normalize(v+float3(.4,1,.7))),0.),85.);
            rgb+=spec*.82+rim*.16;
            if(mode==5 || mode==8)rgb+=.17;
            if(mode==6){
                if(c.b>c.r+.04)rgb=rgb*.28+.55*powr(abs(n.y),.6)+.06;
                else rgb+=.19+rim*.5;
            }
        }
    }
    return float4(film(rgb),c.a);
}
