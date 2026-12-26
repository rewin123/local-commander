// M17 has a 4x4 atlas. Its oval faces occupy a single padded tile. Work in
// that face's own normalised ellipse, even after the carrier turns or falls.
export const fittings=/* glsl */`
varying vec3 vForm;flat varying float vSeed;
float stripe(float d,float w,float aa){
 return 1.-smoothstep(w-aa,w+aa,abs(d));
}
void scutum(inout vec3 base,inout float metal,inout float rough,inout vec2 slopes,
            vec2 p,int tile,float aa,float nearWeight,float weather){
 float r=length(p);
 vec2 axis=p/max(.001,r);
 vec2 q=vec2(abs(p.x),p.y);
 float paint=tile==13?.3:1.;
 float age=fract(vSeed*9.15);
 float hand=fract(vSeed*33.21);
 // Two incised lines set inside the rolled lip. A narrow, dark recess
 // behind the boss anchors it to the painted hide.
 float outer=stripe(r-.924,.012,aa);
 float inner=stripe(r-.873,.005,aa);
 float foot=stripe(r-.341,.018,aa);
 float inset=stripe(r-.898,.016,aa)+stripe(r-.373,.005,aa);
 vec3 gold=mix(vec3(.79,.52,.163),vec3(.397,.164,.058),age);
 vec3 oxide=vec3(.108,.047,.016);
 vec3 ivory=mix(vec3(.92,.813,.553),vec3(.69,.48,.245),age);
 float rim=smoothstep(.945-aa,.963+aa,r);
 // The original chevron/fork remains the main recognition mark. Lay a
 // feathered pair of thunderbolts above it, fading with pixel coverage.
 float d=q.y+.596-.61*q.x;
 float stem=stripe(d,.017,aa)*smoothstep(.049,.118,q.x)*(1.-smoothstep(.58,.65,q.x));
 float vane=clamp((q.x-.13)/.103,0.,4.);
 float fin=stripe(d-.088-fract(vane)*.08,.042,aa)
          *smoothstep(.12,.17,q.x)*(1.-smoothstep(.44,.55,q.x));
 float spine=stripe(q.x,.014,aa)*(1.-smoothstep(-.43,-.35,q.y));
 float diamond=stripe(abs(q.y+.716)+q.x*.96-.093,.015,aa);
 // Different painters keep the same unit device, yet treat the spare
 // field above it differently: pinions, lozenges or a plain upper half.
 float point=abs(abs(q.y+.598)+q.x*.63-.129);
 float darts=stripe(point,.014,aa)+stripe(point-.05,.010,aa);
 float cap=stripe(d+.082,.012,aa)*smoothstep(.06,.12,q.x)*(1.-smoothstep(.44,.55,q.x));
 float device=hand<.19?0.:hand<.43?darts+spine:hand<.68?spine+stem+cap+diamond:stem+fin+spine+diamond;
 float wings=min(1.,device)*paint*step(.395,r)*(1.-smoothstep(.785,.84,r));
 // Metal studs on an ellipse, each with a small shadow and distinct normal.
 float a=atan(p.y,p.x)*3.8197186342;
 float u=(fract(a+.5)-.5)*.238;
 vec2 stud=vec2(r-.904,u);
 float rr=length(stud);
 float nail=stripe(rr,.015,aa);
 float nick=(fx&1)!=0?fleck(vec2(p.x*125.+p.y*37.,p.y*8.)+vSeed*73.):0.;
 float chips=smoothstep(.43-.29*age,.54-.17*age,nick+weather*.43)*nearWeight;
 float stain=clamp(.24*weather+.22*nick,-.21,.21);
 // Saturated ochre hide under the white recognition mark. Vary the
 // pigment per shield, keeping the blue and green armies distinct.
 vec3 color=base*(1.+stain);
 if(tile==10){
  float ochre=1.-smoothstep(.21,.55,base.b/max(.01,base.r));
  vec3 lacquer=mix(vec3(.86,.59,.49),vec3(1.16,.94,.75),fract(vSeed*6.37));
  color*=mix(vec3(1.),lacquer,ochre);
 }
 color*=mix(.67,1.,smoothstep(.27,.44,r))*(1.-.24*rim);
 color=mix(color,oxide,min(1.,inset*.84+stripe(rr-.018,.008,aa)*.68));
 color=mix(color,ivory,wings*(1.-chips)*.90);
 if((fx&1)!=0&&nearWeight>0.&&age>.55){
  // Paired oblique scuffs across the paint. Their recessed sides
  // catch dirt and the opposite lips show the pale wood beneath.
  float seed=vSeed;
  float side=seed>.5?1.:-1.;
  float cut=p.x*side+p.y*(.46+.33*seed)+.009*nick;
  float u=cut-.16-.43*fract(seed*15.3);
  float fade=(1.-smoothstep(.065,.34,abs(p.y+.4-.87*seed)))*(1.-smoothstep(.72,.93,r));
  fade*=smoothstep(-.4,.15,weather+nick);
  float score=stripe(u,.005,aa)+.68*stripe(u-.044,.004,aa);
  float gouge=stripe(u-.009,.005,aa)+.68*stripe(u-.052,.004,aa);
  color=mix(color,oxide,min(1.,score*fade)*.83);
  color=mix(color,ivory,min(1.,gouge*fade)*(.72+nick*.45));
 }
 float trim=min(1.,rim+outer+inner+foot+nail);
 color=mix(color,gold*(1.+stain),trim*(1.-.45*chips));
 color=mix(color,vec3(.39,.202,.084),chips*.61);
 float weight=(1.-smoothstep(.015,.045,aa))*nearWeight;
 base=mix(base,color,weight);
 metal=mix(metal,.82,trim*weight);
 if((fx&4)!=0)rough=mix(rough,.345+.11*weather,trim*weight);
 if((fx&2)!=0){
  vec2 bevel=axis*clamp((r-.924)*24.,-.3,.3)*outer;
  bevel+=mat2(axis,vec2(-axis.y,axis.x))*stud*34.*nail;
  slopes+=bevel*weight;
 }
}
vec3 bay(vec3 c,vec3 p,float seed,float detail){
 // In the bind pose, a line along the forehead to the muzzle. This gives
 // some animals a narrow blaze, others a star, others a plain bay coat.
 float variant=fract(seed*37.53);
 float noise=(fx&1)!=0?fleck(p.xy*72.+p.z*41.+seed*71.):0.;
 float width=.021+.032*smoothstep(1.34,1.58,p.y)+.015*noise;
 float face=(1.-smoothstep(width-.008,width+.004,abs(p.x+.009*sin(p.y*19.+seed*8.))))*
   smoothstep(1.12,1.26,p.z)*(1.-smoothstep(1.682,1.74,p.y))*smoothstep(1.24,1.34,p.y);
 float star=abs(p.x)*1.3+abs(p.y-1.554)*.87+noise*.047;
 float mark=variant>.85?face:variant>.63?face*(1.-smoothstep(.041,.062,star)):0.;
 float sock=step(.73,fract(seed*14.64+step(0.,p.x)*.71+step(0.,p.z)*.46))
   *(1.-smoothstep(.20,.234,p.y+noise*.086));
 return mix(c,vec3(.51,.419,.294)*(1.+noise*.54),max(sock,mark)*detail);
}
`

// Bind-space projections of the M17 front tiles, fitted from the LOD0 UV
// loops. Decimated versions kept the face pigment but lost the design UVs.
// Restore this loop, leaving the hand and rear surface intact. The small
// bronze boss has another palette entry and needs only a material ID.
const faces:Record<string,number[]> = {
 L:[2.64,1.62,.333,-3.0645,.6744,-.8026,-1.4417,.8692],
 K:[2.5362,3.197,-.5934,-4.3775,.8647,-1.0292,-1.8487,1.1146],
 G:[3.5163,2.1578,.4436,-4.0818,.6744,-.8026,-1.4417,.8692],
 J:[2.8015,1.7191,.3534,-3.2519,1.2507,-1.4884,-2.6737,1.612]
}
export function bakedGear(mesh:string,source:Float32Array){
 if(!/^[LPKGJ][123]$/.test(mesh))return source
 const v=source.slice()
 const k=mesh[0],t=faces[k]??faces.L
 const u=k==='P'?3:k==='G'?1:2,w=k==='G'?3:2
 for(let i=0;i<v.length;i+=20){
  if(v[i+19]!==-1)continue
  const r=v[i+6],g=v[i+7],b=v[i+8]
  // Tag the two bronze swatches on the head joint. Hair, crests and
  // exposed skin sit on the same joint and must remain matte.
  if(v[i+9]===44&&(Math.abs(r-.195)<.001||Math.abs(r-.468)<.001)){
   v[i+19]=-4;continue
  }
  if(v[i+9]!==8||v[i+13]<.999)continue
  if(Math.abs(r-.283)<.001&&Math.abs(g-.127)<.001){v[i+19]=-3;continue}
  if(!(r>.42&&g<.21&&b<.05||b>r*1.5||r<.022&&g>.04))continue
  // The simplified face was triangulated in reverse in some tiers.
  // In bind space the front always points along positive Z.
  if(v[i+5]<0)for(let k=3;k<6;k++)v[i+k]*=-1
  if(mesh[1]==='3')continue
  const x=v[i],y=v[i+1],z=v[i+2]
  v[i+17]=.25*(u+.5+.451*(x*t[0]+y*t[1]+z*t[2]+t[3]))
  v[i+18]=.25*(w+.5+.451*(x*t[4]+y*t[5]+z*t[6]+t[7]))
  v[i+19]=-2
 }
 return v
}
