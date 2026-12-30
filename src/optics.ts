// Feed is linear light in EO/NVG and simulated radiance in IR.
// A 1px ping-pong buffer keeps metering on the GPU with no frame readback.
export const screenVertex = `
varying vec2 v;
void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}
`;

export const meter = `
uniform sampler2D feed, history;
uniform float dt, lod;
void main(){
  float mean=0.;
  for(int j=0;j<3;j++)for(int i=0;i<3;i++){
    vec2 p=vec2(.21)+vec2(float(i),float(j))*.29;
    mean+=dot(textureLod(feed,p,lod).rgb,vec3(.27,.58,.15))/9.;
  }
  // Store the fractional part separately so sub-frame metering changes
  // survive repeated passes on an 8-bit target.
  vec2 prev=texture2D(history,vec2(.5)).rg;
  float old=prev.x+prev.y/255.;
  float rate=mean>old?5.8:1.75;
  float value=mix(old,mean,1.-exp(-dt*rate))*255.;
  gl_FragColor=vec4(floor(value)/255.,fract(value),0.,1.);
}`;

export const optics = `
uniform sampler2D feed, history;
uniform vec2 pixel;
uniform float time,flash,muzzle;
uniform int mode;
uniform bool classic;
varying vec2 v;
float hash(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float lum(vec3 c){return dot(c,vec3(.27,.58,.15));}
vec3 film(vec3 x){
  x=max(x,vec3(0.));
  return pow(clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.),vec3(.455));
}
void main(){
  vec2 q=v-.5;
  float r=dot(q,q);
  float row=gl_FragCoord.y;
  float noise=hash(gl_FragCoord.xy+fract(time)*997.)-.5;
  float band=hash(vec2(floor(row/3.),floor(time*19.)))-.5;
  vec2 uv=v+pixel*vec2(.12*band+.16*sin(47.*time),.14*cos(73.*time));
  vec3 src=texture2D(feed,uv).rgb;
  vec3 nearBlur=textureLod(feed,uv,1.18).rgb;
  vec3 medium=textureLod(feed,uv,2.52).rgb;
  vec3 wide=textureLod(feed,uv,4.24).rgb;
  vec2 meter=texture2D(history,vec2(.5)).rg;
  float measured=meter.x+meter.y/255.;
  float flare=muzzle*pow(max(0.,1.-length(v*vec2(1.,1.22))),4.);
  vec3 col;
  if(mode==3){
    float gain=clamp(.24/(measured+.065),.56,1.55);
    vec3 daylight=mix(src,nearBlur,.07);
    daylight+=max(medium-.58,0.)*.29+max(wide-.5,0.)*.19;
    col=film(daylight*gain*.91+vec3(1.,.51,.19)*(flare+flash*.075));
    col=mix(col,vec3(lum(col)),.15);
    col+=vec3(-.018,.012,.045)*(1.-smoothstep(.0,.54,lum(col)));
    col+=noise*.016;
  }else{
    float local=lum(wide);
    float y=lum(mix(src,nearBlur,classic?.27:.16));
    float glow=max(0.,lum(nearBlur)-.54)*.59+max(0.,lum(medium)-.39)*.58+max(0.,local-.34)*.51;
    if(mode==2){
      float g=clamp(.27/(measured+.046),.7,2.1);
      float a=pow(max(0.,y*g+glow*.84),.61);
      a+=noise*.133+band*.025+flash*.24+flare;
      col=vec3(.015,.052,.033)+vec3(.51,1.16,.71)*a+vec3(.47,.1,.23)*smoothstep(.68,1.,a);
      col*=1.-.74*r;
    }else{
      float gain=clamp(.27/(measured+.092),.64,1.48);
      float contrast=(y-local)*.12+(y-lum(medium))*.105;
      float a=max(0.,(y+contrast-.026)*gain);
      // The shoulder rolls off on hot engines while preserving flame contours.
      float halo=glow*.37+max(0.,local-.23)*.085;
      float s=1.-exp(-a*2.19);
      s+=(halo+flash*.18+flare)*(1.-s);
      s+=.065*smoothstep(.57,1.,y);
      float fixedGrain = hash(floor(gl_FragCoord.xy*.55))-.5;
      s+=.028*fixedGrain+.006*sin(row*.087+time*4.);
      if(mode==1)s=1.-s;
      col=mix(vec3(.032,.039,.045),vec3(.97,.989,1.),clamp(s,0.,1.));
      col+=noise*(classic?.078:.052)+band*.018+sin(row*2.73)*.011;
    }
  }
  gl_FragColor=vec4(col*(1.-.54*r),1.);
}`;
