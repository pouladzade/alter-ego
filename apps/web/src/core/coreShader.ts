import type { CoreMood } from '../components/cortexState';

/** Fragment shader of the fluid sphere: layered noise, ribbons that follow the voice level, a rim. */
export const FRAGMENT_SHADER = `
precision highp float;
uniform vec2 res; uniform float ph, level, energy, swirl, light;
uniform vec3 cA, cB, cField;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
void main(){
 vec2 p=(gl_FragCoord.xy*2.-res)/res.y;
 float r=length(p), ang=atan(p.y,p.x);
 float wob=(noise(vec3(cos(ang)*1.6,sin(ang)*1.6,ph*.7))-.5)*(.02+level*.16);
 float R=.60*(1.+.018*sin(ph*.9)+level*.05)+wob;
 float px=2./res.y;
 float inside=smoothstep(R+px*1.5,R-px*1.5,r);
 vec2 u=p/R; float z=sqrt(max(0.,1.-dot(u,u)));
 vec3 n=vec3(u,z);
 float s=ph*.25+swirl*(1.-r/R)*2.4; float cs=cos(s),sn=sin(s);
 vec3 q=vec3(cs*n.x+sn*n.z,n.y,-sn*n.x+cs*n.z);
 float f=fbm(q*1.7+vec3(0.,ph*.22,0.));
 float g=fbm(q*2.3+vec3(f*2.6,-ph*.17,f*1.9));
 float cloud=smoothstep(.34,.78,g);
 float taper=pow(max(0.,1.-u.x*u.x),1.6);
 float ribA=0.,ribB=0.;
 for(int i=0;i<5;i++){
  float k=float(i);
  float amp=(.05+level*.62)*(1.-k*.15);
  float y=u.y-amp*taper*sin(u.x*(2.4+k*.75)+ph*(1.15+k*.27)+k*1.9)-(.5-f)*.22;
  float w=.012+.010*k+level*.012;
  float b=w/(abs(y)+w); b*=b*taper;
  if(mod(k,2.)<.5) ribA+=b; else ribB+=b;
 }
 float rim=pow(1.-z,2.6);
 float e=.35+energy*.75;
 vec3 mixAB=mix(cA,cB,clamp(g*1.5-.35+u.y*.25,0.,1.));
 vec3 col; float a;
 if(light<.5){
  col=cField*.55+mixAB*cloud*.62*e+cA*ribA*.85*e+cB*ribB*.95*e+mix(cA,cB,.5+.5*u.y)*rim*.75*e;
  col+=vec3(1.)*(ribA*ribB)*.22*e;
  col+=vec3(1.)*pow(max(0.,dot(n,normalize(vec3(-.45,.62,.65)))),26.)*.20;
  a=inside*.97;
 }else{
  vec3 base=mix(vec3(1.),cField,.55);
  float k1=clamp(cloud*.42*e+rim*.55,0.,.85);
  col=mix(base,mix(mixAB,vec3(1.),.22),k1);
  col=mix(col,cA,clamp(ribA*.75*e,0.,.95)); col=mix(col,cB,clamp(ribB*.75*e,0.,.95));
  col=mix(col,vec3(1.),pow(max(0.,dot(n,normalize(vec3(-.45,.62,.65)))),22.)*.75);
  a=inside*.98;
 }
 float d=max(0.,r-R);
 float flare=.72+.55*noise(vec3(cos(ang)*2.,sin(ang)*2.,ph*.5+4.));
 float halo=exp(-d*(7.5-level*2.5))*(.10+.34*energy+level*.40)*flare*(1.-inside)*smoothstep(1.,.78,r);
 vec3 hc=mix(cA,cB,.5+.5*sin(ang*2.+ph*.6));
 halo*=light>.5?.55:1.;
 vec3 outc=col*a+hc*halo*(1.-a); float outa=a+halo*(1.-a);
 gl_FragColor=vec4(min(outc,vec3(outa)),outa);
}`;

export const VERTEX_SHADER = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

/** How one state moves and which token colours it uses. */
export interface Mood {
  energy: number;
  speed: number;
  amp: number;
  mesh: number;
  swirl: number;
  /** Colour tokens of the two ribbon families. */
  a: string;
  b: string;
  /** The waves follow the voice level. */
  voice: boolean;
}

export const MOODS: Readonly<Record<CoreMood, Mood>> = {
  ready: {
    energy: 0.22,
    speed: 0.45,
    amp: 0.02,
    mesh: 0.34,
    swirl: 0,
    a: '--core-trace',
    b: '--core-light',
    voice: false,
  },
  listening: {
    energy: 0.75,
    speed: 1.1,
    amp: 0.1,
    mesh: 0.22,
    swirl: 0,
    a: '--core-light',
    b: '--core-trace',
    voice: true,
  },
  thinking: {
    energy: 0.8,
    speed: 2.6,
    amp: 0.05,
    mesh: 0.95,
    swirl: 1,
    a: '--core-trace',
    b: '--core-light',
    voice: false,
  },
  working: {
    energy: 0.62,
    speed: 1.3,
    amp: 0.09,
    mesh: 0.65,
    swirl: 0.3,
    a: '--core-trace',
    b: '--core-light',
    voice: false,
  },
  speaking: {
    energy: 0.85,
    speed: 1.2,
    amp: 0.08,
    mesh: 0.22,
    swirl: 0,
    a: '--core-trace',
    b: '--core-light',
    voice: true,
  },
  needs: {
    energy: 0.5,
    speed: 0.55,
    amp: 0.03,
    mesh: 0.34,
    swirl: 0,
    a: '--warning',
    b: '--core-trace',
    voice: false,
  },
  problem: {
    energy: 0.45,
    speed: 0.35,
    amp: 0.03,
    mesh: 0.4,
    swirl: 0,
    a: '--danger',
    b: '--core-trace',
    voice: false,
  },
  offline: {
    energy: 0.05,
    speed: 0,
    amp: 0,
    mesh: 0.3,
    swirl: 0,
    a: '--text-muted',
    b: '--text-muted',
    voice: false,
  },
};
