// All GLSL for the simulation and the optics.
// Space: every dish is a unit square in uv, with the glass wall a circle of radius R around (.5,.5).
// Velocity is in dish-widths per second.
window.LL = window.LL || {};
LL.shaders = (() => {
  const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 vUv;
const float R = .485;
bool solid(vec2 uv){ vec2 d=uv-.5; return dot(d,d) > R*R; }
// The speaker's drum shapes (see common.wgsl): J_m from its series, still at the rim, peak 1.
float besselJ(float m,float x){ float h=.5*x,t=1.; for(int j=1;j<=3;j++){ if(float(j)>m) break; t*=h/float(j); } float s=t,h2=h*h; for(int k=1;k<18;k++){ float kk=float(k); t*=-h2/(kk*(kk+m)); s+=t; } return s; }
float drumMode(vec2 q,vec4 d,float psi){ float rho=length(q)/R; if(rho>=1.||d.z<.001) return 0.; float pk=d.x<.5?1.:d.x<1.5?.5819:d.x<2.5?.4865:.4344; return d.z*besselJ(d.x,d.y*rho)*cos(d.x*(atan(q.y,q.x)-psi))/pk; }
float cone(vec2 q,vec4 s0,vec4 s1,vec4 s2){ return drumMode(q,s1,s0.z)+drumMode(q,s2,s0.z); }
`;

  // Where the oil can only be kept as a half float: round it up or down at random, as often as its fraction asks, so
  // nothing is gained or lost over many frames. uDice: a new number each pass, or 0 where the oil is 32-bit.
  const DICE = `
uniform float uDice;
float fit(float v){
  if(uDice==0.) return v;
  vec3 q=fract(vec3(gl_FragCoord.xyx)*.1031+uDice*vec3(.71,.37,.93)); q+=dot(q,q.yzx+33.33);
  // On the bits, so the result is a half float exactly: some GPUs cut off what doesn't fit, always downward.
  return uintBitsToFloat((floatBitsToUint(v)+uint(8191.*fract((q.x+q.y)*q.z)))&0xffffe000u);
}
`;
  const NOISE = `
float hash1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
vec3 hash3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)*2.-1.; }
float noise3(vec3 p){
  vec3 i=floor(p), f=p-i, u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(hash3(i+o),f-o)
  return mix(mix(mix(G(vec3(0,0,0)),G(vec3(1,0,0)),u.x),mix(G(vec3(0,1,0)),G(vec3(1,1,0)),u.x),u.y),
             mix(mix(G(vec3(0,0,1)),G(vec3(1,0,1)),u.x),mix(G(vec3(0,1,1)),G(vec3(1,1,1)),u.x),u.y),u.z);
}
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise3(p); p=p*2.03+7.1; a*=.5; } return s; }
// The droplet covering p, if any: xy = its centre, z = its radius, w = coverage
vec4 droplet(vec2 p, float seed, float density){
  vec2 c=floor(p); vec4 best=vec4(0);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=c+vec2(x,y); vec2 h=hash2(g+seed*17.3); float k=hash1(g*1.7+seed*5.1);
    if(k<density){ float r=.16+.26*h.x*h.x*(k/density); vec2 o=g+.2+.6*h.yx; float m=1.-smoothstep(r*.85,r,length(p-o)); if(m>best.w) best=vec4(o,r,m); }
  } return best;
}
// Random droplets scattered on a jittered lattice; returns signed distance-ish coverage 0..1
float droplets(vec2 p, float seed, float density){
  vec2 c=floor(p); float m=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=c+vec2(x,y); vec2 h=hash2(g+seed*17.3); float k=hash1(g*1.7+seed*5.1);
    if(k<density){ float r=.2+.22*h.x*h.x*(k/density); m=max(m,1.-smoothstep(r*.8,r,length(p-g-.2-.6*h.yx))); }
  } return m;
}`;

  const CUBIC = `
// Smooth B-spline lookup (4 bilinear taps): hides the sim grid when magnified.
vec4 bspline(sampler2D t, vec2 uv){
  vec2 sz=vec2(textureSize(t,0)), x=uv*sz-.5, f=fract(x); x-=f;
  vec2 f2=f*f,f3=f2*f, w0=(1.-f)*(1.-f)*(1.-f)/6., w1=(4.-6.*f2+3.*f3)/6., w3=f3/6., w2=1.-w0-w1-w3;
  vec2 s0=w0+w1, s1=w2+w3, a=(x-.5+w1/s0+0.)/sz, b=(x+1.5+w3/s1)/sz;
  return (texture(t,a)*s0.x+texture(t,vec2(b.x,a.y))*s1.x)*s0.y
       + (texture(t,vec2(a.x,b.y))*s0.x+texture(t,b)*s1.x)*s1.y;
}
// Catmull-Rom, clamped to the local range: advects without smearing fine ink threads.
vec4 catrom(sampler2D t, vec2 uv){
  vec2 sz=vec2(textureSize(t,0)), p=uv*sz, c=floor(p-.5)+.5, f=p-c;
  vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f);
  vec2 w12=w1+w2, a=(c-1.)/sz, b=(c+w2/w12)/sz, d=(c+2.)/sz;
  // All nine taps: dropping the corners amplifies one-texel checkerboards a little on every step.
  vec4 r=(texture(t,a)*w0.x+texture(t,vec2(b.x,a.y))*w12.x+texture(t,vec2(d.x,a.y))*w3.x)*w0.y
        +(texture(t,vec2(a.x,b.y))*w0.x+texture(t,b)*w12.x+texture(t,vec2(d.x,b.y))*w3.x)*w12.y
        +(texture(t,vec2(a.x,d.y))*w0.x+texture(t,vec2(b.x,d.y))*w12.x+texture(t,d)*w3.x)*w3.y;
  vec2 q=(c)/sz, e=1./sz;
  vec4 A=texture(t,q),B=texture(t,q+vec2(e.x,0)),C=texture(t,q+vec2(0,e.y)),D=texture(t,q+e);
  return clamp(r,min(min(A,B),min(C,D)),max(max(A,B),max(C,D)));
}`;

  const S = {};

  S.vert = `#version 300 es
out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0,1); }`;

  S.copy = HEAD + `uniform sampler2D uT; out vec4 o; void main(){ o=texture(uT,vUv); }`;

  // Fill a dish: marbled dye in both liquids, oil blobs and a scatter of droplets.
  S.seed = HEAD + NOISE + `
uniform float uSeed,uScale,uOil; uniform vec4 uW[3],uO[3];   // w: glow
layout(location=0) out vec4 oS; layout(location=1) out vec4 oW; layout(location=2) out vec4 oO;
vec4 pick(vec4 c[3],float t){ t=clamp(t,0.,1.)*2.; return t<1.?mix(c[0],c[1],smoothstep(.25,.75,t)):mix(c[1],c[2],smoothstep(1.25,1.75,t)); }
void main(){
  vec3 p=vec3((vUv-.5)*uScale,uSeed*9.7);
  vec2 w=vec2(fbm(p+3.1),fbm(p+vec3(8.2,1.3,4.)));
  float a=fbm(p*.9+vec3(w*2.6,0.)), b=fbm(p*1.3+vec3(w.yx*1.8,5.));
  float ph=smoothstep(-.012,.012,b+(uOil-.5)*.42);
  float area=smoothstep(-.1,.25,noise3(p*1.7+40.));  // droplets gather in colonies
  ph=max(ph,droplets(vUv*uScale*5.+w*2.,uSeed,.5)); ph=max(ph,area*droplets(vUv*uScale*11.+w*3.,uSeed+1.,.7));
  ph=min(ph,1.-droplets(vUv*uScale*6.+w*1.5,uSeed+3.,.4)); ph=min(ph,1.-area*droplets(vUv*uScale*13.+w*2.,uSeed+5.,.7));
  if(solid(vUv)||uOil<=0.) ph=0.;  // no oil at all: a blank plate, without the stray droplets
  oS=vec4(ph,0.,1.,0.);
  oW=pick(uW,.5+a*1.5)*clamp(.95+3.2*w.x,.2,2.2);
  oO=pick(uO,.5+noise3(p*1.1+20.)*1.5)*clamp(1.+2.4*w.y,.35,2.);
}`;

  // Phase, alcohol and film thickness brought down to the velocity grid and smoothed.
  // The speaker's drum shape on this dish, once a frame on a small grid: the solver and the optics sample it.
  S.cone = HEAD + `uniform vec4 uSpk[3]; out vec4 o; void main(){ o=vec4(cone(vUv-.5,uSpk[0],uSpk[1],uSpk[2]),0,0,1); }`;
  S.coarse = HEAD + `
uniform sampler2D uS; uniform float uN; out vec4 o;
void main(){ vec4 s=vec4(0); float e=1.3/uN;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float w=float((2-abs(x))*(2-abs(y))); s+=w*texture(uS,vUv+vec2(x,y)*e); }
  o=s/16.; }`;

  // Self-advection + every body force acting on the liquid.
  S.velocity = HEAD + NOISE + `
#define DRIFT 120.
uniform sampler2D uVel,uC; uniform float uN,uDt,uTime,uDrag,uVisc,uSigma,uHeat,uSpin,uSpinAcc,uSwirl,uOilVisc; uniform vec2 uTilt,uRun; uniform vec4 uGlass,uGlassA,uSpk[3]; uniform sampler2D uCone,uW;   // uRun: which way dye runs on a tipped dish
uniform int uStirs; uniform vec4 uStir[8]; uniform vec2 uStirR[8]; out vec4 o;
float psi(vec2 p){ return noise3(vec3(p*5.,uTime*.11))+.45*noise3(vec3(p*12.+9.,uTime*.17)); }
// Oil-water tension left where alcohol is, as a fraction: dissolved alcohol counts a little more, being in the water itself.
float slack(vec4 c){ return 1.-.9*min(1.,c.g+1.2*c.a); }
float curl(vec2 q,float e){ return texture(uVel,q+vec2(e,0)).y-texture(uVel,q-vec2(e,0)).y-texture(uVel,q+vec2(0,e)).x+texture(uVel,q-vec2(0,e)).x; }
void main(){
  if(solid(vUv)){ o=vec4(0); return; }
  float e=1./uN;
  vec2 v=texture(uVel,vUv).xy, b=vUv-uDt*texture(uVel,vUv-.5*uDt*v).xy;
  vec2 u=texture(uVel,b).xy;
  vec2 lap=texture(uVel,b+vec2(e,0)).xy+texture(uVel,b-vec2(e,0)).xy+texture(uVel,b+vec2(0,e)).xy+texture(uVel,b-vec2(0,e)).xy-4.*u;

  #define C(x,y) texture(uC,vUv+vec2(x,y)*e)
  // Tension reads the phase through a 1-2-1 blur (four bilinear taps around each stencil point). The blur removes the
  // finest wiggle the grid holds, a cell each way, which explicit tension would otherwise push until still edges grew
  // a comb; it treats every direction alike, so drops stay round.
  vec4 c=C(0,0); float T[16], B[9];
  for(int y=0;y<4;y++) for(int x=0;x<4;x++) T[y*4+x]=texture(uC,vUv+(vec2(x,y)-1.5)*e).r;
  for(int y=0;y<3;y++) for(int x=0;x<3;x++){ int j=y*4+x; B[y*3+x]=.25*(T[j]+T[j+1]+T[j+4]+T[j+5]); }
  vec4 l=vec4(B[3]),r=vec4(B[5]),d=vec4(B[1]),t=vec4(B[7]),ld=vec4(B[0]),rd=vec4(B[2]),lt=vec4(B[6]),rt=vec4(B[8]); float pb=B[4];
  float ph=c.r, al=clamp(c.g,0.,1.);
  // Alcohol slackens the oil-water boundary where it is: fresh on the surface (g) or dissolved in the water (a).
  vec4 x0=C(-1.5,0), x1=C(1.5,0), y0=C(0,-1.5), y1=C(0,1.5);
  u+=lap*min(.22,uVisc*(1.+3.*ph)*uDt*uN*uN);

  // Interfacial tension: force = sigma * curvature * grad(phase), written so it stays bounded.
  vec2 g=vec2((r.r-l.r)*2.+rd.r-ld.r+rt.r-lt.r,(t.r-d.r)*2.+lt.r-ld.r+rt.r-rd.r)*uN/8.;
  float xx=(r.r+l.r-2.*pb)*uN*uN, yy=(t.r+d.r-2.*pb)*uN*uN, xy=(rt.r+ld.r-lt.r-rd.r)*uN*uN*.25;
  float g2=dot(g,g);
  float kap=-(xx+yy-(g.x*g.x*xx+2.*g.x*g.y*xy+g.y*g.y*yy)/(g2+4.));
  float n=sqrt(g2+4.);
  vec2 f=uSigma*slack(c)*kap*g/n;
  f/=1.+pow(kap/(n*uN*.26),2.);                     // drops only a cell or two wide are already round: leave them be
  f*=min(1.,9./(length(f)+1e-5));
  // Where the tension differs along an edge, the edge is pulled along itself toward the side with more: oil peels away
  // from alcohol. Only the part along the edge: a plain push would be undone by the pressure, as liquid can't pile up.
  vec2 gs=uSigma*vec2(slack(x1)-slack(x0),slack(y1)-slack(y0))/(3.*e); float gl=sqrt(g2)+1e-3;
  vec2 fm=2.5*(gs*gl-g*dot(g,gs)/gl); fm*=min(1.,6./(length(fm)+1e-5)); f+=fm;

  vec2 q=vUv-.5;
  f+=(ph-.4)*(uTilt-q*uSpin*uSpin*.35);            // buoyancy on a tilted plate, centrifuge on a spinning one
  if(dot(uRun,uRun)>1e-6){ float w=dot(texture(uW,vUv).rgb,vec3(1./3.)); f+=(1.-ph)*w/(w+.8)*uRun; }   // dye is heavier than water: it runs downhill
  // Oil doesn't wet the glass: a thin gap squeezes it, and it slides to where there is more room (see forces.wgsl).
  float gp=max(.08,uGlass.x+uGlass.z*dot(q,q)+dot(uGlassA.xy,q)+uSpk[0].x*texture(uCone,vUv).r), gr=(1.+uGlass.z*.12)/gp;
  f+=ph*uSigma*slack(c)*DRIFT*(2.*uGlass.z*q+uGlassA.xy)/(1.+uGlass.z*.12)*min(gr*gr,12.)*(1.-smoothstep(.24,.4,length(q)));
  f+=-uSpinAcc*vec2(-q.y,q.x);                     // Euler force: liquid lags when the platter speeds up
  float h=.004, p0=psi(q);                         // lamp heat: slow convection cells
  f+=uHeat*vec2(psi(q+vec2(0,h))-p0,-(psi(q+vec2(h,0))-p0))/h*(1.-.45*ph);
  // Alcohol breaks the surface film unevenly, which is what makes it finger out.
  if(al>.004){ vec2 k=vUv*70.; f+=al*(1.-al)*2.4*vec2(noise3(vec3(k,uTime*1.3)),noise3(vec3(k+31.,uTime*1.3))); }
  float w0=curl(vUv,e); vec2 gw=vec2(abs(curl(vUv+vec2(e,0),e))-abs(curl(vUv-vec2(e,0),e)),abs(curl(vUv+vec2(0,e),e))-abs(curl(vUv-vec2(0,e),e)));
  f+=uSwirl*w0*uN*.5*vec2(gw.y,-gw.x)/(length(gw)+1e-4)*.05;

  u+=uDt*f;
  u*=exp(-uDt*uDrag*(1.+(uOilVisc-1.)*ph)*min(gr*gr,40.));   // glass on both sides drags the film, harder where the gap is thin
  for(int i=0;i<uStirs;i++){
    vec2 z=vUv-uStir[i].xy; float m=exp(-dot(z,z)/(uStirR[i].x*uStirR[i].x));
    u=mix(u,uStir[i].zw,m*uStirR[i].y);
  }
  float wall=smoothstep(R,R-.02,length(q));
  o=vec4(clamp(u,-3.,3.)*wall,0,0);
}`;

  // r: divergence still to remove.  g: the divergence we want (squeezed glass, poured volume, alcohol).
  S.divergence = HEAD + `
uniform sampler2D uVel,uC,uCone; uniform float uN,uMarangoni; uniform vec4 uGlass,uGlassA,uSpk[3];
uniform int uPresses; uniform vec4 uPress[12]; out vec4 o;
void main(){
  if(solid(vUv)){ o=vec4(0); return; } float e=1./uN;
  float d=(texture(uVel,vUv+vec2(e,0)).x-texture(uVel,vUv-vec2(e,0)).x+texture(uVel,vUv+vec2(0,e)).y-texture(uVel,vUv-vec2(0,e)).y)*.5*uN;
  vec2 q=vUv-.5; float cn=texture(uCone,vUv).r;
  float s=-(uGlass.y+dot(uGlassA.zw,q)+uSpk[0].y*cn)/max(.08,uGlass.x+uGlass.z*dot(q,q)+dot(uGlassA.xy,q)+uSpk[0].x*cn);   // a closing gap squeezes liquid out
  for(int i=0;i<uPresses;i++){ vec2 z=vUv-uPress[i].xy; s+=uPress[i].w*exp(-dot(z,z)/(uPress[i].z*uPress[i].z)); }
  float a=texture(uC,vUv).g; vec2 k=vec2(1.5*e,0);
  float la=(texture(uC,vUv+k).g+texture(uC,vUv-k).g+texture(uC,vUv+k.yx).g+texture(uC,vUv-k.yx).g-4.*a)*uN*uN/2.25;
  s+=clamp(-uMarangoni*la,-14.,14.);
  s*=smoothstep(R,R-.03,length(vUv-.5));
  o=vec4(d-s,s,0,0);
}`;

  // Pressure: screened Poisson, where the small leak term lets squeezed liquid escape under the rim. Solved by multigrid
  // V-cycles (see step() in engine.js). A wall cell passes nothing: it reads as the cell asking.
  const CELL = `
uniform sampler2D uP,uD; uniform int uN;
float p(ivec2 i,float c){ if(i.x<0||i.y<0||i.x>=uN||i.y>=uN) return c; return solid((vec2(i)+.5)/float(uN))?c:texelFetch(uP,i,0).r; }
float around(ivec2 i,float c){ return p(i+ivec2(1,0),c)+p(i-ivec2(1,0),c)+p(i+ivec2(0,1),c)+p(i-ivec2(0,1),c); }
`;
  // One pass toward the solution, over- or undershooting by uOm.
  S.jacobi = HEAD + CELL + `
uniform float uOm; out vec4 o;
void main(){ ivec2 i=ivec2(gl_FragCoord.xy); if(solid(vUv)){ o=vec4(0); return; }
  float c=texelFetch(uP,i,0).r, h2=1./float(uN*uN);
  o=vec4(mix(c,(around(i,c)-h2*texelFetch(uD,i,0).r)/(4.+4.*h2),uOm)); }`;

  // What is still wrong on the finer grid (uN), averaged onto this one.
  S.residual = HEAD + CELL + `
out vec4 o;
void main(){ ivec2 b=2*ivec2(gl_FragCoord.xy); float s=0.;
  for(int k=0;k<4;k++){ ivec2 i=b+ivec2(k&1,k>>1); if(solid((vec2(i)+.5)/float(uN))) continue;
    float c=texelFetch(uP,i,0).r; s+=texelFetch(uD,i,0).r-(around(i,c)-4.*c)*float(uN*uN)+4.*c; }
  o=vec4(.25*s); }`;

  // The coarser grid's correction (uE), added on. Its wall cells hold nothing, so they don't count.
  S.prolong = HEAD + `
uniform sampler2D uP,uE; out vec4 o;
void main(){ if(solid(vUv)){ o=vec4(0); return; }
  ivec2 n=textureSize(uE,0); vec2 x=vUv*vec2(n)-.5, f=fract(x); ivec2 i=ivec2(floor(x)); float s=0.,w=0.;
  for(int k=0;k<4;k++){ ivec2 d=ivec2(k&1,k>>1), j=i+d; if(solid((vec2(j)+.5)/vec2(n))) continue;
    float a=(d.x==1?f.x:1.-f.x)*(d.y==1?f.y:1.-f.y); s+=a*texelFetch(uE,j,0).r; w+=a; }
  o=vec4(texelFetch(uP,ivec2(gl_FragCoord.xy),0).r+(w>.01?s/w:0.)); }`;

  S.project = HEAD + `
uniform sampler2D uP,uVel; uniform int uN; out vec4 o;
float p(ivec2 i,float c){ return solid((vec2(i)+.5)/float(uN))?c:texelFetch(uP,clamp(i,ivec2(0),ivec2(uN-1)),0).r; }
void main(){ if(solid(vUv)){ o=vec4(0); return; } ivec2 i=ivec2(gl_FragCoord.xy); float c=texelFetch(uP,i,0).r;
  vec2 g=vec2(p(i+ivec2(1,0),c)-p(i-ivec2(1,0),c),p(i+ivec2(0,1),c)-p(i-ivec2(0,1),c))*.5*float(uN);
  #define V(x,y) texelFetch(uVel,clamp(i+ivec2(x,y),ivec2(0),ivec2(uN-1)),0).xy
  // Each part of the velocity is averaged along its own direction, as if taken from the cell's faces. That hides the
  // grid-scale ripple this solve cannot see; smoothing it any other way puts back a little inflow, and still oil shrinks.
  vec2 u=vec2(.5*V(0,0).x+.25*(V(1,0).x+V(-1,0).x),.5*V(0,0).y+.25*(V(0,1).y+V(0,-1).y))-g;
  vec2 q=vUv-.5; float r=length(q); vec2 n=q/max(r,1e-4);
  u-=n*max(dot(u,n),0.)*smoothstep(R-.02,R,r);
  o=vec4(u,0,0); }`;

  // Carry everything on the flow, then apply whatever is being poured right now.
  S.transport = HEAD + NOISE + CUBIC + DICE + `
uniform sampler2D uS,uW,uO,uVel,uDiv; uniform float uDt,uEvap,uLinger,uFade; uniform bool uFine; uniform vec3 uBase;
uniform int uPours; uniform vec4 uPourP[12],uPourQ[12]; uniform vec4 uPourC[12];   // a dye: absorbance, and in w how much glows
// Drops of dye spreading. A: centre xy, last front, this front   B: final radius, core and ring dye, seed
// C: ink, lobes   D: bead radius on the first frame (else 0), glow
uniform int uBlooms; uniform vec4 uBA[24],uBB[24],uBC[24],uBD[24];
layout(location=0) out vec4 oS; layout(location=1) out vec4 oW; layout(location=2) out vec4 oO;
// The one-texel checkerboard, which interpolation never damps in still liquid. The stencil must be
// symmetric: its response lies in [0,1] for every wave, so subtracting part of it can never amplify.
vec4 checker(sampler2D t,vec2 uv){
  vec2 sz=vec2(textureSize(t,0)), p=uv*sz-.5, n=floor(p+.5), d=p-n; ivec2 i=ivec2(n), m=ivec2(sz)-1;
  #define K(x,y) texelFetch(t,clamp(i+ivec2(x,y),ivec2(0),m),0)
  return .5*cos(3.14159*d.x)*cos(3.14159*d.y)*(4.*K(0,0)-2.*(K(1,0)+K(-1,0)+K(0,1)+K(0,-1))+K(1,1)+K(-1,1)+K(1,-1)+K(-1,-1))/16.;
}
float seg(vec2 p,vec2 a,vec2 b){ vec2 d=b-a; return length(p-a-d*clamp(dot(p-a,d)/(dot(d,d)+1e-9),0.,1.)); }
void main(){
  vec2 v=texture(uVel,vUv).xy; v=bspline(uVel,vUv-.5*uDt*v).xy; vec2 b=vUv-uDt*v;
  vec4 S,W,O;
  if(uFine){ S=catrom(uS,b); W=catrom(uW,b); O=catrom(uO,b); } else { S=texture(uS,b); W=texture(uW,b); O=texture(uO,b); }
  if(uFine){ W-=checker(uW,b); O-=checker(uO,b); }
  // Each dye lives in one liquid. Carry its colour a little way past the edge, so an edge that moves uncovers its own dye.
  { vec2 e=2./vec2(textureSize(uS,0)); vec4 o=vec4(0), w=vec4(0); float on=0., wn=0.;
    for(int i=0;i<4;i++){ vec2 q=b+(i<2?vec2(float(i*2-1),0):vec2(0,float(i*2-5)))*e; float p=texture(uS,q).r;
      o+=texture(uO,q)*p*p; on+=p*p; w+=texture(uW,q)*(1.-p)*(1.-p); wn+=(1.-p)*(1.-p); }
    float p=clamp(S.r,0.,1.);
    // Dye diffuses, slowly, through the water and never into the oil: about three texels in ten seconds at the top detail.
    { vec4 lap=vec4(0); for(int i=0;i<4;i++){ vec2 q=b+(i<2?vec2(float(i*2-1),0):vec2(0,float(i*2-5)))*e; lap+=(texture(uW,q)-W)*clamp((1.-texture(uS,q).r)*(1.-p),0.,1.); }
      float N=float(textureSize(uS,0).x); W+=lap*min(.2,2e-6*uDt*N*N/4.); }
    if(on>.02) O=mix(O,o/on,.7*(1.-p)); if(wn>.02) W=mix(W,w/wn,.7*p); }
  W=clamp(W,vec4(0),vec4(64)); O=clamp(O,vec4(0),vec4(14));
  float s=texture(uDiv,vUv).g;
  S.b=clamp(S.b*exp(-s*uDt*.8),.12,2.6); S.b+=(1.-S.b)*(1.-exp(-uDt*.55));
  // Alcohol on the surface spreads and is gone within a second or so. Most of it dissolves into the water underneath
  // (very little into oil) and stays there, slack and local, for tens of seconds: S.a. Lamp heat drives it off sooner.
  { float gone=S.g*(1.-exp(-uDt*uEvap)); S.g-=gone; S.a=min(1.5,S.a*exp(-uDt*uLinger)+2.6*gone*(1.-.7*clamp(S.r,0.,1.))); }
  W=mix(vec4(uBase,0),W,exp(-uDt*uFade));
  for(int i=0;i<uPours;i++){
    vec4 P=uPourP[i],Q=uPourQ[i]; float r=Q.x; int ty=int(Q.y+.5);
    float d=seg(vUv,P.xy,P.zw); if(d>r*2.2) continue;
    vec2 k=(vUv-P.zw)/r; float nz=noise3(vec3(vUv/r*1.3,Q.w))+.5*noise3(vec3(vUv/r*3.1,Q.w+4.));
    float edge=d/r+nz*.38;
    if(ty==0){ float m=Q.z*(1.-smoothstep(.25,1.15,edge)); W=mix(W,uPourC[i],m); O=mix(O,uPourC[i],m*.6); }
    else if(ty==1){ float m=1.-smoothstep(.86,1.,edge); S.r=mix(S.r,1.,m); O=mix(O,uPourC[i],m*Q.z); }
    else if(ty==2){ float m=Q.z*(1.-smoothstep(.2,1.1,edge)); S.g=max(S.g,m*(.75+nz)); }
    else if(ty==3){ float m=1.-smoothstep(.86,1.,edge); S.r=mix(S.r,0.,m); W=mix(W,uPourC[i],m*Q.z); S.a*=1.-.6*m; }   // water pushes oil aside cleanly
    else if(ty==5){   // mist: clear water drops, denser toward the middle. On oil each sinks in as a bead; on water it lands as
      // a spot of clear water that the dye then closes over
      float N=float(textureSize(uS,0).x), sc=1./max(r/3.,48./N); vec4 D=droplet(vUv*sc,Q.w,.45); vec2 c=D.xy/sc;
      if(D.w>0.&&length(c-P.zw)<r*(.35+.65*hash1(c*311.+Q.w))){
        if(texture(uS,c).r>.6){ S.r=min(S.r,1.-D.w); W=mix(W,vec4(0),D.w); } else { W=mix(W,vec4(0),.8*D.w); S.a*=1.-.3*D.w; }
      }
    }
    else {   // each droplet decides once: oil in open water, a water bubble deep inside oil, nothing near an edge
      float sc=3.4/r; vec4 D=droplet(vUv*sc,Q.w,.6); vec2 c=D.xy/sc; float w=D.z/sc*1.7;
      if(D.w>0.&&seg(c,P.xy,P.zw)<r){
        float a=texture(uS,c).r, lo=a, hi=a;
        for(int j=0;j<8;j++){ float t=float(j)*.7854, v=texture(uS,c+w*vec2(cos(t),sin(t))).r; lo=min(lo,v); hi=max(hi,v); }
        if(hi<.2){ S.r=max(S.r,D.w); O=mix(O,uPourC[i],smoothstep(0.,.2,D.w)); } else if(lo>.8) S.r=min(S.r,1.-D.w);
      } }
  }
  // Drops of dye: each bloom adds what its front passed over since the last frame (see LL.DROP in show.js).
  float N=float(textureSize(uS,0).x);
  for(int k=0;k<uBlooms;k++){
    vec4 A=uBA[k],B=uBB[k],C=uBC[k], ink=vec4(C.rgb,uBD[k].y); vec2 c=A.xy, z=vUv-c; float r=length(z), Rm=B.x;
    if(r>max(A.w,Rm)*1.6+4./N) continue;
    if(uBD[k].x>0.){   // landing on oil, the drop sinks into it: a round pool of dyed water, dark all through
      // Never smaller than the edge sharpener keeps (it melts anything curved tighter than ~5 texels), or a small drop
      // and all its dye would melt away. Near an edge the pool simply joins the water beside it.
      float bead=max(uBD[k].x,8./N);
      if(texture(uS,c).r>.5){ float m=1.-smoothstep(.86,1.,r/bead); S.r=mix(S.r,0.,m); W=mix(W,ink*B.y,m); }
    }
    vec2 dir=z/max(r,1e-6); float rho0=r/Rm;
    float re=r/(1.+C.w*(noise3(vec3(dir*2.5,B.w))+.5*noise3(vec3(dir*6.,B.w+3.)))*1.4*smoothstep(0.,.35,rho0)), w=max(2./N,.1*Rm);
    float s1=1.-smoothstep(A.w-w,A.w,re), s0=A.z>0.?1.-smoothstep(A.z-w,A.z,re):0., ds=s1-s0; if(ds<=0.) continue;
    float block=S.r; for(int j=1;j<5;j++) block=max(block,texture(uS,mix(c,vUv,float(j)*.2)).r);   // not across oil
    float rho=re/Rm, D=B.y*(1.-smoothstep(.3,.5,rho))+B.z*(1.+.8*exp(-pow((rho-.93)/.06,2.)));
    D*=(1.-smoothstep(.97,1.03,rho))*(.85+.3*noise3(vec3(vUv/Rm*5.,B.w+7.)));
    W+=ink*D*ds*(1.-smoothstep(.45,.7,block));
  }
  W=clamp(W,vec4(0),vec4(64));
  if(solid(vUv)) S=vec4(0,0,1,0);
  oS=vec4(fit(max(S.r,0.)),S.gba); oW=W; oO=O;
}`;

  // Conservative Allen-Cahn: keeps the oil edge about four texels wide and nearly conserves oil volume.
  // The .02 stops faint noise inside a pool from being sharpened into grit.
  S.sharpen = HEAD + DICE + `
uniform sampler2D uS,uC; uniform float uBias; out vec4 o;
void main(){
  if(solid(vUv)){ o=vec4(0,0,1,0); return; }
  ivec2 i=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(uS,i,0);
  #define F(x,y) texelFetch(uS,i+ivec2(x,y),0)
  vec4 L=F(-1,0),Rr=F(1,0),D=F(0,-1),U=F(0,1); float ld=F(-1,-1).r,rd=F(1,-1).r,lu=F(-1,1).r,ru=F(1,1).r;
  const float E=1.05;
  // s: the same difference one row either side, so the edge direction is not biased to the grid and small drops stay round
  #define FL(a,b,t,s) { float d=(b)-(a); vec2 g=vec2(.5*d+.25*(s),(t)*.25); float m=.5*((a)+(b)); fl=E*d-m*(1.-m)*g.x/(length(g)+.008); }
  float fl,sum=0.;
  FL(c.r,Rr.r,U.r+ru-D.r-rd,ru-U.r+rd-D.r) sum+=fl;  FL(c.r,L.r,U.r+lu-D.r-ld,lu-U.r+ld-D.r) sum+=fl;
  FL(c.r,U.r,Rr.r+ru-L.r-lu,ru-Rr.r+lu-L.r) sum+=fl;  FL(c.r,D.r,Rr.r+rd-L.r-ld,rd-Rr.r+ld-L.r) sum+=fl;
  // .14 here and .09 below are a pair: on a one-texel checkerboard they must remove less than 100% together, or it flips forever.
  float bias=uBias<-.1?uBias:uBias*smoothstep(.3,.8,texture(uC,vUv).r);   // the level correction moves big pools only: droplets would vanish under it
  // No double-well: with this flux it becomes plain Allen-Cahn, which dissolves small drops. The flux alone conserves oil.
  float ph=c.r+.14*sum; ph+=ph*(1.-ph)*bias;   // pure oil and pure water are the stable states
  // Curvature flow, only where the edge bends tighter than a few texels: melts the beads left by a pinched film.
  vec2 g=vec2(2.*(Rr.r-L.r)+rd+ru-ld-lu,2.*(U.r-D.r)+lu+ru-ld-rd)*.125; float g2=dot(g,g)+2e-4;
  float xx=Rr.r+L.r-2.*c.r, yy=U.r+D.r-2.*c.r, xy=(ru+ld-lu-rd)*.25;
  float tang=xx+yy-(g.x*g.x*xx+2.*g.x*g.y*xy+g.y*g.y*yy)/g2, kap=abs(tang)/sqrt(g2);
  ph+=.09*tang*smoothstep(.18,.34,kap)*smoothstep(.12,.2,c.r*(1.-c.r));   // edge band only: inside a drop every level set is a tiny circle
  vec4 lap=L+Rr+D+U-4.*c;
  o=vec4(fit(clamp(ph,0.,1.)),max(0.,c.g+.2*lap.g),c.b+.12*lap.b,max(0.,c.a+.05*lap.a));   // a: dissolved alcohol, spreading slowly
}`;

  S.blur = HEAD + `
uniform sampler2D uT; uniform vec2 uDir; out vec4 o;
void main(){ vec4 s=texture(uT,vUv)*.1964; 
  s+=(texture(uT,vUv+uDir*1.411)+texture(uT,vUv-uDir*1.411))*.2969;
  s+=(texture(uT,vUv+uDir*3.294)+texture(uT,vUv-uDir*3.294))*.0945;
  s+=(texture(uT,vUv+uDir*5.176)+texture(uT,vUv-uDir*5.176))*.0104; o=s; }`;

  // Turn the oil map into a lens: xy = surface slope, z = curvature, w = height of the dome.
  S.optics = HEAD + CUBIC + `
uniform sampler2D uS,uB1,uB2,uB3; uniform float uN; out vec4 o;
float H(vec2 p){ vec4 s=texture(uS,p), a=bspline(uB1,p), b=bspline(uB2,p); return smoothstep(.15,.85,s.r)*.16+a.r*.42+b.r*.42+(a.b-1.)*.28; }
void main(){ float e=1.5/uN; float c=H(vUv),l=H(vUv-vec2(e,0)),r=H(vUv+vec2(e,0)),d=H(vUv-vec2(0,e)),u=H(vUv+vec2(0,e));
  // Stored scaled down (slope /100, curvature /10000), as on WebGPU: curvature runs to tens of thousands, where a half
  // float's steps are 32 wide, and that rounding showed as a woven texture on still oil.
  o=vec4(vec2(r-l,u-d)/(2.*e)*.01,(l+r+d+u-4.*c)/(e*e)*.0001,bspline(uB3,vUv).r*.75+c*.25); }`;

  // One dish at a time, walked back from the lens (see composite.wgsl): the lower dish lit by the lamp, the middle one
  // over that picture, the upper one over that. Each bends its lookup into the picture of the layer below.
  S.composite = HEAD + CUBIC + `
uniform sampler2D uS,uW,uO,uL,uB1,uCone,uBelow,uPrev; uniform float uBlack;   // uBlack: the blacklight; uRip.w: Newton's rings
uniform vec2 uView,uPan; uniform float uLens,uDensity,uTime,uFeed,uGain; uniform vec3 uLamp[3]; uniform float uTablet; uniform vec4 uRip;
uniform sampler2D uPic; uniform vec4 uPicS; uniform vec4 uLook;   // a picture on the lamp: half size xy, on
// uA: angle, scale, out-of-focus mix, edge   uGap: gap, curvature, slope xy   uK: cone, dye, gather, refraction
// uM: highlight, lit by the lamp, camera pass, wall style
uniform vec4 uA,uGap,uK,uM; out vec4 o;
float gapAt(vec4 g,vec2 q,float cn){ return max(.08,g.x+g.y*dot(q,q)+dot(g.zw,q)+cn); }
// Newton's rings and fluorescent dye: see composite.wgsl.
vec3 newton(float gap){ return 1.+.5*uRip.w*(1.-smoothstep(.2,.75,gap))*cos(6.28319*(gap-.1)/(.075*vec3(1.2,1.,.84))); }
vec3 glow(vec4 D){ return exp(-2.2*D.rgb/max(max(D.r,max(D.g,D.b)),1e-4))*(1.-exp(-.9*D.w))*(.1+1.5*uBlack); }
vec3 ripple(vec2 q){ if(uRip.x<.001) return vec3(0); vec3 s=vec3(0); for(int i=0;i<3;i++){ float a=float(i)*2.0944+.3; vec2 d=vec2(cos(a),sin(a)); float p=uRip.y*dot(d,q); s+=vec3(-d*sin(p),cos(p)); } return s*cos(uRip.z)*uRip.x/3.; }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
vec4 density(vec4 S,vec4 W,vec4 O,float H,float e,float gs){
  float ph=smoothstep(.5-e,.5+e,S.r);
  float deep=H*H;                                    // pools are deepest in the middle, for oil and water alike
  return gs*mix(W*S.b*(.45+1.25*(1.-H)*(1.-H)),O*(.36+1.2*deep)*mix(1.,S.b,.6),ph);
}
// How much light still makes it into the lens after a surface of slope g bends it, and where it focuses.
float gather(vec4 L,float k){ float s=dot(L.xy,L.xy)*k*k; return 1./(1.+s*2.2)*clamp(1.-L.z*k*.0042,.35,2.6); }
// A picture on the lamp, under the dishes: what its paper and ink let through (baked in paper.js).
vec3 sheet(vec2 q){
  if(uPicS.z<.5) return vec3(1);
  vec2 u=vec2(.5+q.x/(2.*uPicS.x),.5-q.y/(2.*uPicS.y));   // the image's top row at the top
  float e=min(min(u.x,1.-u.x)*uPicS.x,min(u.y,1.-u.y)*uPicS.y);
  return mix(vec3(1),pow(texture(uPic,clamp(u,0.,1.)).rgb,vec3(2.2)),smoothstep(0.,.0018,e));
}
vec3 lamp(vec2 q){
  float r=dot(q,q); vec3 bulb=uLamp[0]*(1.12-.9*r);
  float a=uTime*.07; vec2 d=vec2(cos(a),sin(a));
  float t=.5+.5*sin(dot(q,d)*4.+uTime*.13), s=.5+.5*sin(dot(q,d.yx*vec2(1,-1))*3.3-uTime*.09);
  return mix(bulb,mix(mix(uLamp[0],uLamp[1],t),uLamp[2],s*.6)*1.1,uTablet)*sheet(q);
}
vec3 under(vec2 q){ return texture(uBelow,(q-uPan)/uView+.5).rgb; }
void main(){
  vec2 q=(vUv-.5)*uView+uPan; mat2 fr=rot(uA.x); vec2 uv=rot(-uA.x)*(q-uLook.xy)/uA.y+.5; float r=length(uv-.5);   // uLook.xy: where the moving glass has carried the dish
  bool lit=uM.y>.5; float in1=1.-smoothstep(R-.0015,R+.0015,r);
  vec4 L=vec4(0); vec3 rp=vec3(0); if(in1>0.){ L=texture(uL,uv)*vec4(100,100,10000,1)*in1; rp=ripple(uv-.5)*in1; }
  vec2 bend=fr*(L.xy*uLens*uK.w+rp.xy*(lit?.004:.003));
  float w=(r-R)/.011; float ring=exp(-w*w); vec2 rn=(q-uLook.xy)/max(length(q-uLook.xy),1e-4);
  if(uM.w<.5) bend+=rn*ring*w*.05;                    // a dish's wall is a thin lens of its own
  bend+=fr*(uv-.5)*uGap.y*.0055*in1;                  // curved glass: the liquid thickens to the rim, a weak diverging lens
  bend+=uLook.zw*in1;                                    // tipped glass: the liquid under it is a wedge, a prism
  vec3 c;
  if(lit) c=r<=R?lamp(q+bend):vec3(0);
  else c=vec3(under(q+bend*.93).r,under(q+bend).g,under(q+bend*1.09).b);
  if(in1>0.){
    vec4 S=mix(bspline(uS,uv),texture(uB1,uv),uA.z); vec2 uv2=uv+L.xy*uLens*uK.w*.2*(1.-uA.z);
    float gap=gapAt(uGap,uv-.5,uK.x*texture(uCone,uv).r);
    vec4 D=density(S,texture(uW,uv2),texture(uO,uv2),L.w,uA.w,pow(gap/(1.+uGap.y*.12),.7))*uDensity*uK.y;
    float g=gather(L,uLens*uK.z); if(lit) g=mix(1.,g,.8);
    vec3 t=exp(-D.rgb)*newton(gap)*g*(1.+(lit?.3:.25)*rp.z);
    vec3 n=normalize(vec3(-(fr*L.xy)*.05,1.)); float sp=pow(max(dot(n,normalize(vec3(.32,.5,1.))),0.),90.);
    c=mix(c,c*t+glow(D)+sp*uM.x*uLens*(1.-.9*uBlack),in1);
  }
  if(uM.w<.5){ c*=1.-.55*ring*(.5+.5*sin(w*5.)); c+=ring*.035*max(0.,dot(rn,vec2(.5,.8))); }
  else { float wb=(length(q)/uA.y-R)/.009; c*=1.-.6*exp(-wb*wb); c+=.03*exp(-(wb+.8)*(wb+.8)*3.); }
  if(uM.z>.5){ c*=uGain; if(uFeed>.001){ vec2 f=rot(.012)*((vUv-.5)*uView)/uView*.985+.5; vec3 p=texture(uPrev,f).rgb; c=mix(c,max(c,p*.985),uFeed); } }
  o=vec4(min(c,vec3(8.)),1.);
}`;

  S.bright = HEAD + `uniform sampler2D uT; uniform vec2 uPx; out vec4 o;
void main(){ vec3 s=vec3(0); for(int y=0;y<2;y++)for(int x=0;x<2;x++) s+=texture(uT,vUv+(vec2(x,y)*2.-1.)*uPx).rgb; s*=.25; o=vec4(s*s/(s+.6),1); }`;

  S.finish = HEAD + `
uniform sampler2D uT,uG1,uG2; uniform float uExp,uTime,uGrain,uBloom; uniform vec2 uRes; out vec4 o;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 q=vUv-.5, ab=q*dot(q,q)*.0045;              // lateral colour error of a cheap projector lens
  vec3 c=vec3(texture(uT,vUv-ab).r,texture(uT,vUv).g,texture(uT,vUv+ab).b);
  c+=(texture(uG1,vUv).rgb*.55+texture(uG2,vUv).rgb*.75)*uBloom;
  c*=uExp*(1.-.55*dot(q,q));
  vec3 a=max(c-.62,0.); c=min(c,.62)+.38*(1.-exp(-a/.38*.8));   // straight until the shoulder, so dyes stay saturated
  c=pow(max(c,0.),vec3(1./2.2));
  float n=h(gl_FragCoord.xy+fract(uTime)*vec2(917.,613.))-.5; c+=n*uGrain*(.35+.65*(1.-c));
  o=vec4(c,1);
}`;

  return { ...S };
})();
