import * as T from 'three'

// One texture supplies both the geometry shader inputs and the distant
// surface response. It repeats after 64 m. Rotated samples break up the tile.
export const meadowUniforms={
 lcPressureFrom:{value:null as T.DataTexture|null},lcPressureBlend:{value:1},
 lcWear:{value:null as T.DataTexture|null},lcMeadow:{value:null as T.DataTexture|null},lcDry:{value:0},lcBreeze:{value:0},lcGrassOn:{value:0}
}
export function meadowNoise(){
 const n=256, data=new Uint8Array(n*n*4)
 let seed=36578
 const sample=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
 for(let c=0;c<4;c++){
  const accum=new Float32Array(n*n)
  // Large grass colonies, patches, turbulent gusts, and fine flutter.
  const scale=[6,25,11,57][c]
  for(let k=scale,amp=.74;k<=n;k*=2,amp*=.52){
   const grid=Float32Array.from({length:k*k},()=>sample()-.5)
   for(let j=0;j<n;j++){
    const y=j*k/n,y0=y|0,a=k*y0,b=k*((y0+1)%k)
    const v=y-y0,fy=v*v*(3-2*v)
    for(let i=0;i<n;i++){
     const x=i*k/n,x0=x|0,x1=(x0+1)%k,u=x-x0,fx=u*u*(3-2*u)
     accum[j*n+i]+=amp*((grid[a+x0]*(1-fx)+grid[a+x1]*fx)*(1-fy)+(grid[b+x0]*(1-fx)+grid[b+x1]*fx)*fy)
    }
   }
  }
  for(let i=0;i<n*n;i++)data[4*i+c]=Math.max(0,Math.min(255,Math.round((.5+accum[i])*255)))
 }
 const t=new T.DataTexture(data,n,n)
 t.name='Meadow · vegetation and gusts'
 t.wrapS=t.wrapT=T.RepeatWrapping;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter
 t.generateMipmaps=true;t.needsUpdate=true
 return t
}

export const meadowGLSL=/* glsl */`
uniform sampler2D lcMeadow,lcWear,lcPressureFrom;
uniform float lcPressureBlend;
float pressureAt(vec2 uv){
 float current=textureLod(lcWear,uv,0.).r;
 if(lcPressureBlend>=1.)return current;
 return mix(textureLod(lcPressureFrom,uv,0.).r,current,lcPressureBlend);
}
float grassWear(vec2 p){
 // Small deviations along the edge of a strip of laid grass. Never move
 // the underlying metre grid or give an untouched region a false track.
 vec2 burr=textureLod(lcMeadow,mat2(.103,-.057,.057,.103)*p,0.).ga-.5;
 vec2 uv=1./vec2(textureSize(lcWear,0));
 float raw=pressureAt(p*uv);
 float margin=pressureAt((p+.71*burr)*uv);
 return clamp(mix(raw,margin,.82)+raw*(1.-raw)*burr.x*.68,0.,1.);
}
uniform float lcBreeze, lcDry, lcGrassOn;
// Map coordinates (east,north). The wind carries a wide front followed by
// faster small eddies. All distances sample the same phase of the front.
vec4 pasture(vec2 p,float mip){
 vec4 bed=textureLod(lcMeadow,p/64.,mip);
 vec2 breeze=p-vec2(2.17,.92)*lcBreeze+1.17*(bed.rg-.5);
 vec4 fluff=textureLod(lcMeadow,mat2(.78,-.51,.51,.78)*breeze/64.,mip);
 vec2 drift=textureLod(lcMeadow,mat2(.39,.46,-.46,.39)*p/64.,mip).rg;
 float meadow=dot(vec3(bed.rg,drift.r),vec3(.39,.35,.26));
 float vigour=smoothstep(.18,.67,meadow+.048-.052*lcDry);
 float dry=clamp(.135+.54*lcDry+1.18*(drift.g-.46)+.41*(.55-bed.r)-.24*(meadow-.5),0.,1.);
 // Secondary ripples travel across the main gusts at a lower velocity.
 vec2 across=p-vec2(1.05,.82)*lcBreeze;
 vec2 eddy=textureLod(lcMeadow,mat2(1.42,.23,-.52,.8)*across/64.,mip).ba;
 float gust=smoothstep(.20,.80,fluff.b*.72+fluff.g*.13+eddy.x*.15);
 return vec4(vigour,dry,gust,mix(fluff.a,eddy.y,.45));
}
`
// This modifies the actual terrain material, including the subdivided tiles.
// Roads have a separate material. Preserve the exposed soil on the riverbed.
export const meadowFloor=/* glsl */`
 if(lcGrassOn>.0){
   vec2 grassPos=vec2(lcWorld.x,-lcWorld.z);
   float grDist=length(lcWorld-cameraPosition);
   float mip=clamp(log2(1.+grDist*.003),0.,4.);
   vec4 m=pasture(grassPos,mip);
   float green=m.x;
   float keep=lcGrassOn*smoothstep(-1.61,-1.09,lcWorld.y);
   if(lcDry<.5)keep*=smoothstep(3.,10.,abs(grassPos.y-901.));
   float patchy=green*(.8+.28*m.z);
   vec3 tint=mix(vec3(.57,.84,.36),vec3(1.38,1.08,.52),m.y);
   vec3 turf=mix(diffuseColor.rgb,dot(diffuseColor.rgb,vec3(.27,.58,.15))*tint,.72);
   float transition=smoothstep(3.,38.,grDist);
   float glint=mix(.82,1.31,m.z)*mix(.93,1.08,m.w);
   vec2 fleck=textureLod(lcMeadow,grassPos*.152,clamp(log2(1.+grDist*.042),0.,6.)).ga;
   float tufts=dot(fleck-.5,vec2(.48,.69));
   float strong=transition*(glint+tufts)+(1.-transition)*.64;
   float track=smoothstep(.02,.94,grassWear(grassPos));
   // Bruised stems still tint the exposed surface even in a dense wake.
   float straw=smoothstep(.26,.86,.61*fleck.y+.39*fleck.x);
   vec3 clay=mix(diffuseColor.rgb*vec3(.76,.64,.55),turf*vec3(1.37,1.06,.77),straw*.78);
   clay*=.8+.41*fleck.x;
   vec3 fresh=mix(diffuseColor.rgb,turf*strong,keep*(.22+.78*patchy));
   diffuseColor.rgb=mix(fresh,clay,track*keep);
   if(lcDry>.5&&lcWorld.y<-.3){
     float level=lcWorld.y+.26*(fleck.x-.5)+.095*(fleck.y-.5);
     float silt=(1.-smoothstep(-1.61,-.77,level))*smoothstep(-1.77,-1.59,level);
     float sedge=smoothstep(.24,.71,.29*green+.71*textureLod(lcMeadow,grassPos*.052,mip).g);
     vec3 wet=vec3(.57,.53,.49)*mix(vec3(1.),vec3(.55,.74,.5),sedge);
     diffuseColor.rgb*=mix(vec3(1.),wet,silt);
   }
 }
`
