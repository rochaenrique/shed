import { BONES, MAT, N, PAINT } from "./mesh";
import { DOOR } from "./room";

// ---- drawing it. First the solid things in flat marker tones, with what the pen needs to know kept beside the colour (which thing it is, which way it faces, how far);
// then the pen goes round every shape on the paper; then the lamp's light, the missing parts and the lines that were drawn by hand.
const NOISE = `
float h1(float n){return fract(sin(n*127.1)*43758.5453);} float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}`;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
`;
export const SOLID_VS =
  HEAD +
  `
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 mi; layout(location=3) in vec3 b; uniform mat4 VP, B[${BONES}]; out vec3 P, N, R; flat out float M, I; invariant gl_Position;
void main(){ mat4 m=B[int(b.x)]*(1.-b.z)+B[int(b.y)]*b.z; vec4 w=m*vec4(p,1); if(int(b.x)==${N.door}) w.y=min(w.y,${DOOR[1]}.); P=w.xyz; R=p; N=mat3(m)*n; M=mi.x; I=mi.y; gl_Position=VP*w; }`;
export const SHADOW_FS = HEAD + `in vec3 P,N,R; flat in float M,I; void main(){}`;
export const SOLID_FS =
  HEAD +
  NOISE +
  `
in vec3 P, N, R; flat in float M, I; layout(location=0) out vec4 c0; layout(location=1) out vec4 c1;
uniform vec4 C[${PAINT.length}], livery; uniform vec3 eye, lamp, aim; uniform mat4 V, LP; uniform sampler2DShadow sh; uniform float power, coat, tail, head, amb, open; uniform vec4 car, arc; uniform vec2 rise, man;
const vec3 INK=vec3(.045,.06,.08), WARM=vec3(1.,.9,.7), PAPER=vec3(.125,.153,.18);
float lit(vec3 n){ vec3 L=normalize(lamp-P); float sl=clamp(1.-dot(n,L),0.,1.); vec4 q=LP*vec4(P+n*(1.2+2.4*sl),1); vec3 s=q.xyz/q.w*.5+.5; if(any(lessThan(s,vec3(0)))||any(greaterThan(s,vec3(1)))) return 1.; float a=0., t=1./2048.; for(int i=0;i<4;i++) a+=texture(sh,vec3(s.xy+t*vec2(float(i&1)*1.6-.8,float(i>>1)*1.6-.8),s.z-.0006)); return a*.25; }
float edge(float a,float v){ float w=max(fwidth(v),.004); return smoothstep(a-w,a+w,v); }
/** 1 where v is between a and b */
float within(float a,float b,float v){ return edge(a,v)*(1.-edge(b,v)); }
/** the stripes of the livery (LIVERIES, by number) on the car's own colour; q: a place on the car */
vec3 dressed(vec3 c,vec3 q,float rough){ int k=int(livery.w+.5); float z=abs(q.z)+rough*1.6, y=q.y+rough*2., on=0.;
  if(k==1) on=within(7.,25.,z);
  else if(k==2) on=max(within(12.,44.,q.z+rough*1.6),within(50.,54.,q.z+rough*1.6));
  else if(k==3) on=1.-edge(70.+q.x*.012,y);
  else if(k==4) on=edge(127.,y)*within(138.,420.,q.x);
  else if(k==5) on=max(within(82.,93.,y),within(97.,100.,y));
  else if(k==6){ float r=length(q.xy-vec2(326.,86.))+rough*2.; on=max(1.-edge(23.,r),within(26.5,29.,r))*step(70.,abs(q.z)); }
  return mix(c,livery.rgb,on); }
/** strokes inside a shadow, laid on the thing itself */
float hatch(vec3 q,float gap,float thick){ float s=dot(q,normalize(vec3(.62,.7,.34)))/gap+n3(q*.03)*1.2, k=floor(s), f=abs(fract(s)-.5), w=fwidth(s); if(w>.7) return .25*thick; float along=dot(q,normalize(vec3(.7,-.62,.35)))/(gap*9.)+h1(k)*7.; float gone=step(.24,fract(along+h1(floor(along)+k)*.2)); return (1.-smoothstep(thick*.5-w*.7,thick*.5+w*.7,f))*gone; }
void main(){
  vec4 mat=C[int(M+.5)]; int kind=int(mat.w+.5); vec3 n=normalize(N)*(gl_FrontFacing?1.:-1.), v=normalize(eye-P), col=mat.rgb, L=lamp-P; float dl=length(L); L/=dl;
  float rough=(n3(R*.075)*.8+n3(R*.34)*.2-.5)*(kind==7?.55:1.), cone=smoothstep(.80,.835,dot(-L,normalize(lamp-aim)*-1.)+rough*.02), s=lit(n), key=max(dot(n,L),0.)*cone*s*power, pen=1.;
  vec2 cq=P.xz-car.xy; cq=vec2(cq.x*car.z+cq.y*car.w,-cq.x*car.w+cq.y*car.z); // the same place, seen from the car
  float blue=arc.w*(.35+.65*max(dot(n,normalize(arc.xyz-P)),0.))*smoothstep(420.,30.,length(arc.xyz-P)+rough*40.);
  if(kind==5||kind==6||kind==8||kind==10){ // paper: wall, floor, ground and sky fade out where the marker stopped
    pen=0.; float streak;
    if(kind==6){ bool side=abs(N.x)>.5; float a=side?P.z:P.x, lo=side?-262.:-330., hi=side?440.:952., k=a/26.+n2(vec2(a,P.y)*.02)*.35; streak=h1(floor(k)); float lap=1.-smoothstep(0.,.09,fract(k)); float in_=smoothstep(0.,5.,min(min(a-lo-12.+P.y*.10+n2(vec2(P.y*.15,3.))*16.,hi-12.-P.y*.06-a+n2(vec2(P.y*.12,9.))*16.),min(P.y-1.,412.+n2(vec2(floor(k)*3.7,1.))*26.-P.y))); col=mix(PAPER,col*(.92+.2*streak-.08*lap),in_); vec2 q=side?vec2(1e4):P.xy-vec2(lamp.x-30.,150.); float pool=smoothstep(330.,60.,length(q*vec2(.8,1.))+rough*30.); col+=vec3(.06,.05,.028)*floor(pool*3.+.5)/3.*in_*power; }
    else if(kind==10){ vec3 d=normalize(P-eye); float az=atan(d.z,d.x), k=(az*9.+d.y*7.)*3.+n2(vec2(az*40.,d.y*60.))*.6; streak=h1(floor(k)); float e=d.y+(streak-.5)*.016+(n2(vec2(az*30.,d.y*160.))-.5)*.012;
      col=PAPER; col=mix(vec3(.165,.19,.235),col,smoothstep(.40,.41,e)); col=mix(vec3(.215,.215,.265),col,smoothstep(.255,.262,e)); col=mix(vec3(.31,.255,.285),col,smoothstep(.165,.172,e)); col=mix(vec3(.45,.30,.27),col,smoothstep(.105,.110,e)); col=mix(vec3(.62,.375,.265),col,smoothstep(.062,.066,e)); col=mix(vec3(.80,.50,.31),col,smoothstep(.026,.029,e)); col*=.95+.09*streak;
      float cl=smoothstep(.60,.64,n2(vec2(az*7.,d.y*75.))+rough*.05)*smoothstep(.05,.09,d.y)*smoothstep(.30,.2,d.y); col=mix(col,vec3(.20,.20,.25),cl*.75); float sun=length(vec2(az+.122,d.y-.050)); col=mix(col,vec3(.93,.62,.36),smoothstep(.074,.071,sun+rough*.006)*.55); col=mix(col,vec3(.99,.90,.70),smoothstep(.040,.0385,sun+rough*.002)); }
    else { float raise=rise.x, under, pool=edge(.5,cone+rough*.1), dark; vec2 e=(cq-vec2(326.,0.))/vec2(345.,150.); under=edge(.5,1.-smoothstep(.55,1.08,pow(pow(abs(e.x),4.)+pow(abs(e.y),4.),.25)+rough*.07))*smoothstep(260.,20.,raise); vec2 g=(P.xz-man)/vec2(34.,26.); float w=smoothstep(690.,1500.,cq.x)*150.+66.; float glow=head*rise.y*(smoothstep(690.,760.,cq.x)*smoothstep(1500.,900.,cq.x+rough*90.)*smoothstep(1.,.93,abs(cq.y)/w+rough*.1));
      if(kind==5){ float k=(P.x*.94+P.z*.34)/30.; streak=h1(floor(k)); vec2 r=min(P.xz-vec2(-322.,-262.),vec2(972.,432.)-P.xz); r.x=P.x>900.?50.:r.x; float in_=smoothstep(0.,14.,min(r.x,r.y)-rough*20.-streak*16.); col=mix(PAPER,col*1.09+vec3(.012,.016,.018)*streak,in_);
        vec3 warm=vec3(.235,.225,.19)*mix(vec3(1),mat.rgb/PAPER,.45)*(.95+.1*streak); col=mix(col,warm,pool*power); col=mix(col,vec3(.34,.24,.19),edge(.5,smoothstep(1.,.9,abs(P.z)/(205.+(952.-P.x)*.16)+rough*.12)*smoothstep(560.,700.,P.x))*open*.5); dark=max(edge(.5,pool*(1.-s)),under*.92); dark=max(dark,edge(.5,1.-smoothstep(.7,1.1,length(g)+rough*.1))*.85); }
      else { float t=max(0.,(P.x-2300.)/1000.), d=P.z-760.*(1.-cos(t*.5)), far_=length(P.xz-eye.xz), h=mix(215.,350.,smoothstep(1020.,1900.,P.x)), fw=fwidth(d)+.6; float k=(P.z*.9+P.x*.3)/64.+n2(P.xz*.006)*1.4; streak=h1(floor(k)); vec3 land=mix(vec3(.175,.185,.165),vec3(.225,.215,.175),streak)+rough*.03; col=land; float road=1.-smoothstep(h-fw,h+fw,abs(d)+rough*7.); float rs=h1(floor(d/46.+n2(P.xz*.004)*1.2)); col=mix(col,vec3(.165,.18,.20)*(.95+.14*rs),road);
        float ln=(1.-smoothstep(4.,4.+fw,abs(abs(d)-h+20.)))*smoothstep(1500.,1800.,P.x)*step(.08,h1(floor(P.x/90.)+3.)), mid=(1.-smoothstep(5.,5.+fw,abs(d)))*step(fract(P.x/300.),.46)*smoothstep(1900.,2200.,P.x); col=mix(col,vec3(.80,.79,.74),ln*.75); col=mix(col,vec3(.83,.60,.36),mid*.85);
        float shore=d+mix(3000.,470.,smoothstep(1000.,2900.,P.x))+rough*70.; if(shore<0.){ float v=(P.x-eye.x)/max(60.,far_), wx=dot(P.xz-eye.xz,vec2(cos(.122),-sin(.122))), wz=dot(P.xz-eye.xz,vec2(sin(.122),cos(.122))), ld=log(max(wx,40.)); float wave=n2(vec2(wz/max(200.,wx)*16.,ld*34.)); col=mix(vec3(.115,.165,.20),vec3(.30,.245,.25),smoothstep(6.6,9.4,ld)); col*=.9+.24*step(.56,wave); float gl=smoothstep(.085,.0,abs(wz)/max(300.,wx)+rough*.01)*step(.50,n2(vec2(wz/max(200.,wx)*30.,ld*46.+5.))); col=mix(col,vec3(.96,.74,.48),gl*.85); }
        col=mix(col,vec3(.40,.30,.21),edge(.5,smoothstep(1.,.92,abs(P.z)/(205.+(P.x-972.)*.20)+rough*.12)*smoothstep(1560.,1250.,P.x+rough*120.))*open*.62); col=mix(col,vec3(.42,.31,.29),smoothstep(3000.,9500.,far_)*.45); dark=under*.92; }
      col=mix(col,vec3(.063,.082,.102),dark*.92); col=mix(col,vec3(.19,.225,.25),hatch(P.xzy*vec3(.35,1.,1.),7.,.13)*dark*.35); col=mix(col,vec3(.60,.53,.38),edge(.5,glow)*.55); }
    col+=vec3(.10,.19,.27)*floor(blue*3.+.4)/3.; if(kind==5||kind==6) col=mix(PAPER*.62,col,amb); c0=vec4(col,0.); c1=vec4(.5,.5,I/255.,0.); return; }
  if(kind==4){ c0=vec4(mix(col*.55,col,power)*(.95+.1*rough),.6); c1=vec4(.5,.5,I/255.,.6); return; }
  float fill=max(dot(n,normalize(vec3(.46,.50,.74))),0.), rim=max(dot(n,normalize(vec3(-.75,.35,-.55))),0.), t=.20+.13*max(dot(n,v),0.)+(kind==7?.10:0.)+.40*fill+.13*(n.y*.5+.5)+.12*rim+key*(kind==7?.72:.62); t*=mix(.88,1.,smoothstep(2.,46.,P.y)); t+=rough*(kind<=2&&kind>0?.02:kind==0?.045:.075); float o_=smoothstep(960.,1000.,P.x), sun=max(dot(n,normalize(vec3(.96,.22,-.12))),0.)*o_; t+=.42*sun;
  float raw=kind==1?1.-edge(coat,R.x+rough*46.):0.; if(kind==1){ float a=n3(R*.016+3.), b=n3(R*.034+9.); col=dressed(col,R,rough); vec3 old=mix(vec3(dot(col,vec3(.3,.59,.11))),col,.68)*.74; old=mix(old,vec3(.335,.365,.385),edge(.60,a+rough*.05)); old=mix(old,vec3(.365,.285,.235),edge(.74,b+rough*.12+.24*smoothstep(56.,26.,R.y)-.16*smoothstep(70.,110.,R.y))*.8); col=mix(col,old,raw); }
  float shade=1.-edge(.34,t), mid=edge(.53,t), hi=edge(.93,t); vec3 base=col; col=base*mix(mix(mix(.80,kind==7?.56:.50,shade),1.,mid),1.3,hi); col=mix(col,col*WARM*1.14,clamp(cone*s*key,0.,1.)*.7);
  if(kind==1||kind==2){ // what the surface mirrors, cut into flat shapes the way a car designer does
    vec3 r=reflect(-v,n); float e=r.y+(n3(R*vec3(.012,.03,.02))-.5)*.07+rough*.012; float metal=float(kind==2);
    float sky=edge(.62,e), strip=edge(.30,e)*(1.-edge(mix(.43,.52,metal),e)), dark=edge(mix(-.20,.07,metal),e)*(1.-edge(mix(.045,.25,metal),e)), low=1.-edge(mix(-.52,-.40,metal),e);
    vec3 m=base*1.0; m=mix(m,base*1.24,sky); m=mix(m,base*mix(.50,.34,metal),dark); m=mix(m,base*.72,low); float fr=pow(1.-max(dot(n,v),0.),4.); m=mix(m,base*1.35,edge(.42,fr)*.6); m*=mix(.62,1.,edge(.26,t+.10)); col=mix(m,m*WARM*1.12,clamp(key*cone,0.,1.)*.6); col=mix(col,vec3(.93,.93,.90),strip*mix(.94,.85,metal)*mix(.5,1.,edge(.26,t+.12))*mix(1.,.30,raw)); col=mix(col,base*mix(mix(.52,1.,mid),1.25,hi),raw*.55); shade=max(dark*.7,1.-edge(.26,t+.10)); }
  if(kind==1&&!gl_FrontFacing){ col=vec3(.085,.105,.125)*mix(.8,1.5,mid); shade=0.; }
  col=mix(col,col*vec3(1.28,1.05,.86),edge(.45,sun)*.55);
  if(kind==9){ bool red=mat.r>mat.b; float on=red?tail:head; col=mix(col*mix(.8,1.35,edge(.5,n.y*.5+.5+rough*.2)),red?vec3(1.,.40,.24):vec3(1.,.95,.80),on*(.86+.14*rough)); shade*=1.-on; }
  if(kind==3){ col=base*mix(.62,1.25,mid); shade=0.; }
  // the marker: strokes side by side, darker where they lap
  float w=kind==1?21.:kind==7?8.:12.; vec3 dir=normalize(kind==1?vec3(.80,.52,.10):vec3(.72,.40,.52)); float k=dot(R,dir)/w+n3(R*.018)*.5+M*3.7, f=fwidth(k); float quiet=1.-smoothstep(.25,.7,f); col*=1.+((h1(floor(k)+M*13.)-.5)*.17-.07*(1.-smoothstep(0.,.10+f,fract(k))))*quiet;
  col=mix(col,INK,hatch(R,kind==1?7.:kind==7?3.8:4.8,.15)*shade*(kind==7?.22:.45));
  col=mix(col,col*1.25+vec3(.16,.30,.42),floor(blue*3.+.35)/3.*.9); col*=mix(.55,1.,max(amb,o_));
  vec3 q=normalize(mat3(V)*n); c0=vec4(col,pen); c1=vec4(q.xy*.5+.5,I/255.,1.);
}`;
export const SCREEN_VS =
  HEAD + `out vec2 uv; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); uv=p*.5+.5; gl_Position=vec4(p,0,1); }`;
const DEPTH = `uniform sampler2D dep; uniform vec2 nf; float far(vec2 u){ float z=texture(dep,u).r*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x-z*(nf.y-nf.x)); }`;
export const EDGE_FS =
  HEAD +
  DEPTH +
  `
in vec2 uv; out vec4 o; uniform sampler2D a0,a1; uniform vec2 size; uniform float px;
void main(){ vec2 t=vec2(max(.5,px*.36))/size; vec4 m=texture(a1,uv); float d=far(uv), outer=0., fold=0., soft=m.a, who=m.b, dn=d; vec2 D[2]=vec2[2](vec2(1,.25),vec2(-.25,1));
  for(int i=0;i<2;i++){ vec2 k=D[i]*t; vec4 p=texture(a1,uv+k), q=texture(a1,uv-k); float dp=far(uv+k), dq=far(uv-k); soft=max(soft,max(p.a,q.a)); float bend=abs(dp+dq-2.*d)/d, other=max(step(.0025,abs(p.b-m.b)),step(.0025,abs(q.b-m.b)));
    outer=max(outer,max(smoothstep(.006,.014,bend),other*.52)); fold=max(fold,smoothstep(.30,.60,length(p.xy-q.xy))*step(.7,m.a)); if(dp<dn){ dn=dp; who=p.b; } if(dq<dn){ dn=dq; who=q.b; } }
  o=vec4(outer*soft,fold*soft*(1.-outer),step(199.5/255.,who),1); }`;
export const PAPER_FS =
  HEAD +
  NOISE +
  DEPTH +
  `
in vec2 uv; out vec4 o; uniform sampler2D a0,a1,ed; uniform vec2 size; uniform float px, beat;
vec2 ring(vec2 u,float r){ vec2 t=r/size; return (texture(ed,u).rg*2.+texture(ed,u+t).rg+texture(ed,u-t).rg+texture(ed,u+vec2(t.x,-t.y)).rg+texture(ed,u+vec2(-t.x,t.y)).rg)/6.; }
void main(){
  vec2 P=uv*size/px; float live=texture(ed,uv).b>.5||texture(a1,uv).b>199.5/255.?beat:0.;
  // the hand is never quite where the shape is
  vec2 w1=vec2(n2(P*.021+live*17.3),n2(P*.021+40.+live*9.1))-.5, w2=vec2(n2(P*.030+80.+live*5.7),n2(P*.030+130.+live*3.3))-.5; 
  vec2 a=ring(uv+w1*3.*px/size,.55*px), b=ring(uv+w2*7.*px/size,.5*px); float press=n2(P*.016+7.+live), th=mix(.42,.16,press); float A=smoothstep(th,th+.30,a.x)*(.80+.2*press), f=smoothstep(.25,.6,a.y)*.32*(.5+press), B=smoothstep(.34,.6,b.x)*smoothstep(.45,.66,n2(P*.012+31.+live*2.1));
  vec3 col=texture(a0,uv+vec2(.9,-.7)*px/size).rgb;
  // dark where things meet
  float d=far(uv), occ=0.; if(texture(a1,uv).a>.7){ for(int i=0;i<7;i++){ float q0=float(i)*1.7, r=(5.+float(i)*3.2)*px*clamp(900./d,.5,2.6); vec2 k=vec2(cos(q0),sin(q0))*r/size; float g=d-.5*(far(uv+k)+far(uv-k)), g2=d-min(far(uv+k),far(uv-k)); occ+=smoothstep(1.2,4.,g)*(1.-smoothstep(30.,70.,g2)); } occ/=7.; col*=mix(1.,.6,smoothstep(.26,.36,occ+(n2(P*.09)-.5)*.08)); }
  vec3 cream=vec3(.925,.918,.886); float fade=mix(1.,.55,smoothstep(1100.,2400.,d)); col=mix(col,cream,max(A,f)*fade*.94); col=mix(col,cream,B*.34*fade); o=vec4(col,1); }`;
export const GRAIN_FS =
  HEAD +
  NOISE +
  `in vec2 uv; out vec4 o; uniform vec2 size; uniform float px; void main(){ vec2 p=floor(uv*size/max(1.,px*.75)); float g=h2(p+.5), f=n2(uv*size/px*.55); float k=(g-.5)*.045+(f-.5)*.035; vec2 q=uv-.5; float v=smoothstep(.36,.86,length(q*vec2(1.,.92))); o=k<0.?vec4(vec3(.09,.11,.135),-k*2.2+v*.55):vec4(mix(vec3(.62,.66,.68),vec3(.09,.11,.135),clamp(v*3.,0.,1.)),k*.5+v*.55); }`;
export const PEN_VS =
  HEAD +
  `
layout(location=0) in vec3 p; layout(location=1) in vec3 t; layout(location=2) in vec4 a; layout(location=3) in vec4 b; layout(location=4) in float wob; uniform mat4 VP,B[${BONES}]; uniform vec2 size; uniform float px, beat, zoom, seen_; out float e, A, W, S; flat out int K; out float Z, F;
void main(){ int bo=int(b.w); mat4 m=B[bo]; float live=bo>=${N.pelvis}?beat:0.; vec4 q=m*vec4(p,1), r=m*vec4(p+t,1); if(bo==${N.door}){ q.y=min(q.y,${DOOR[1]}.); r.y=min(r.y,${DOOR[1]}.); } q=VP*q; r=VP*r; vec2 d=(r.xy/r.w-q.xy/q.w)*size; float l=length(d); d=l>1e-5?d/l:vec2(1,0); vec2 n=vec2(-d.y,d.x); float s=a.y,L=a.z,sd=a.w+live*7.13, near=clamp(zoom/q.w,.45,2.4);
  float cap=min(L*.32,20.), pr=(.74+.34*sin(s*.05+sd*6.))*mix(.12,1.,smoothstep(0.,1.,min(s,L-s)/cap)); float am=min(1.,L/60.)*wob; float o=(sin(s*.085+sd*5.)*.75+sin(s*.031+sd*3.)*1.2)*am*px*near;
  float half_=max(b.x*pr*px*1.05*near*.5,.32*px); W=half_; e=a.x*(half_+1.); vec2 off=n*(e+o)*2./size; gl_Position=q+vec4(off*q.w,0,0); A=seen_*b.y*min(1.,b.x*pr*near*1.6+.25); K=int(b.z); Z=q.w; S=s+sd*31.; F=near; }`;
export const PEN_FS =
  HEAD +
  NOISE +
  DEPTH +
  `
in float e,A,W,S,Z,F; flat in int K; out vec4 o; uniform vec2 size; uniform float time, px, power; const vec3 INKS[8]=vec3[8](vec3(.925,.918,.886),vec3(.435,.902,.969),vec3(.45,.53,.585),vec3(.07,.075,.09),vec3(1),vec3(1.,.85,.6),vec3(.70,.88,1.),vec3(.81,.35,.18));
void main(){ float a=A*(1.-smoothstep(W-.5,W+.6,abs(e))), d=far(gl_FragCoord.xy/size); bool cyan=K==1||K==6; float seen=1.-smoothstep(1.4,3.2,(Z-d)*(cyan?.7:1.)); if(cyan) seen=max(seen,.16); if(K==2) seen=max(seen,.10); a*=seen; a*=.8+.28*n2(vec2(S*.35,e)); if(cyan) a*=(.86+.14*sin(time*7.)*sin(time*2.3)); if(a<.004) discard; o=vec4(INKS[K]*a,cyan?a*.55:a); }`;
export const GHOST_FS =
  HEAD +
  NOISE +
  DEPTH +
  `in vec3 P,N,R; flat in float M,I; out vec4 o; uniform vec3 eye; uniform vec2 size; uniform float time, seen_; void main(){ float d=far(gl_FragCoord.xy/size), z=1./gl_FragCoord.w; int m_=int(M+.5);
  if(m_==${MAT.glass}){ if(z>d+2.) discard; float f=pow(1.-abs(dot(normalize(N),normalize(eye-P))),2.5), q=(R.x*.9+R.y*.75-abs(R.z)*.35)/88.+n3(R*.03)*.12, k=fract(q), s=smoothstep(.0,.02,k)*smoothstep(.34,.32,k)+smoothstep(.40,.42,k)*smoothstep(.50,.48,k); s=s*.17+.20*smoothstep(.3,.5,f); o=vec4(vec3(.90,.93,.92)*s+vec3(.05,.08,.10)*.30,.30+s*.7)*seen_; return; }
  if(m_==${MAT.beam}){ float t=clamp((R.x-622.)/640.,0.,1.), a=.17*pow(1.-t,1.6)*smoothstep(-4.,40.,d-z)*seen_*mix(1.,.10,smoothstep(.25,.85,dot(normalize(eye-P),vec3(1.,0.,0.)))); o=vec4(vec3(1.,.90,.68)*a,a*.3); return; }
  float f=pow(1.-abs(dot(normalize(N),normalize(eye-P))),2.6); float k=(P.x*.8+P.y*.5)/18., lap=h1(floor(k)); float sweep=smoothstep(26.,0.,abs(P.x-mix(-60.,1100.,fract(time*.085)))); float a=(.030+.02*lap+.26*smoothstep(.15,.75,f)+.09*sweep)*(z<d+1.5?1.:.18)*seen_; o=vec4(vec3(.435,.902,.969)*a,a*.25); }`;
export const CONE_VS =
  HEAD +
  `layout(location=0) in vec3 p; uniform mat4 VP,B[${BONES}]; out vec3 P; void main(){ vec4 w=B[${N.lamp}]*vec4(p,1); P=p; gl_Position=VP*w; }`;
export const CONE_FS =
  HEAD +
  NOISE +
  DEPTH +
  `in vec3 P; out vec4 o; uniform vec2 size; uniform float power; void main(){ float d=far(gl_FragCoord.xy/size), z=1./gl_FragCoord.w; float h=clamp(P.y/338.,0.,1.); float a=.155*mix(.12,1.,h*h)*smoothstep(-6.,30.,d-z)*power; o=vec4(vec3(1.,.87,.62)*a,a*.35); }`;
