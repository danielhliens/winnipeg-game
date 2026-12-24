(()=>{
const $=id=>document.getElementById(id);
const cv=$('c');let g=cv.getContext('2d');const g0=g;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),ramp=(v,a,b)=>clamp((v-a)/(b-a),0,1);
let PXON=false,W=0,H=0,DPR=1,dirty=true,ready=false,minS=10,fitS=10,minS0=10,maxS=6000,ZL=null;/* ZL = game zoom limits {min,max} px/km, null = default */
function zlim(){maxS=6000;if(ZL){if(ZL.max>0)maxS=Math.min(6000,ZL.max);if(ZL.min>0)minS=Math.max(minS0,ZL.min)}else minS=minS0;maxS=Math.max(maxS,minS)}
let B=[-20,-20,20,20],CITYU='WINNIPEG';
let NB=[],DS=[],CAT=[],DN=[],PARK=[],WP=[],RIV=null,STR=null,CELLS={},ANCH=[],POI=[],HID=new Set(),TIER='';const PG=new Map();
let INS={t:0,b:0,l:0,r:0},VCX=0,VCY=0,FW=0,FH=0,FOCUS=null,STAGE=null,ST=null,TILEMP=12,TILEON=true,TRES=null,BDIM=.72,BDCOL=null,STVER=0,FLY=null,SITES=[],SITEV=null;const V={x:0,y:0,s:25},T={s:25},vel={x:0,y:0};let az=[0,0],selNB=-1,selPOI=-1;
const CS=2,ck=(ix,iy)=>(ix+200)*1000+(iy+200);
const dec=a=>{const n=a.length>>1,o=new Float32Array(n*2);let x=0,y=0;for(let i=0;i<n;i++){x+=a[2*i];y+=a[2*i+1];o[2*i]=x/1000;o[2*i+1]=y/1000}return o};
const despike=a=>{for(let pass=0;pass<4;pass++){const n=a.length>>1;if(n<5)return a;const o=[];let ch=false;
 for(let i=0;i<n;i++){const p=(i+n-1)%n,q=(i+1)%n,ux=a[2*i]-a[2*p],uy=a[2*i+1]-a[2*p+1],vx=a[2*q]-a[2*i],vy=a[2*q+1]-a[2*i+1],lu=Math.hypot(ux,uy),lv=Math.hypot(vx,vy);
  if(lu>1e-6&&lv>1e-6&&ux*vx+uy*vy<0&&Math.abs(ux*vy-uy*vx)/(lu*lv)<.2){ch=true;continue}o.push(a[2*i],a[2*i+1])}
 a=Float32Array.from(o);if(!ch)break}return a};
const sring=(p,a)=>{const n=a.length>>1;if(n<4){ring(p,a);return}p.moveTo((a[0]+a[2*n-2])/2,(a[1]+a[2*n-1])/2);for(let i=0;i<n;i++){const j=(i+1)%n;p.quadraticCurveTo(a[2*i],a[2*i+1],(a[2*i]+a[2*j])/2,(a[2*i+1]+a[2*j+1])/2)}p.closePath()};
const ring=(p,r)=>{p.moveTo(r[0],r[1]);for(let i=2;i<r.length;i+=2)p.lineTo(r[i],r[i+1]);p.closePath()};
const grow=(bb,r)=>{for(let i=0;i<r.length;i+=2){if(r[i]<bb[0])bb[0]=r[i];if(r[i]>bb[2])bb[2]=r[i];if(r[i+1]<bb[1])bb[1]=r[i+1];if(r[i+1]>bb[3])bb[3]=r[i+1]}};
const nbb=()=>[1e9,1e9,-1e9,-1e9];
const RC={r:{w:.008,mn:.7,mx:6,show:170},t:{w:.012,mn:.9,mx:8,show:85},s:{w:.016,mn:1.1,mx:10,show:38},a:{w:.021,mn:1.3,mx:12,show:12},h:{w:.028,mn:1.6,mx:14,show:5}};
const ORDER=['r','t','s','a','h'],LABTH={h:45,a:65,s:105,t:190,r:360},CHUNK={h:2,a:1.2,s:1,t:.8,r:.6};
// ---------- prairie surround ----------
const hsh=(i,j)=>{let h=Math.imul(i,374761393)^Math.imul(j,668265263);h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296};
const PRA={d:{f:['#212c25','#243229','#1e2923','#27362c','#202d26','#1c2720'],g:'140,175,150',ga:.12,ta:.24,glow:'#8fa8cc',ha:.7},
 l:{f:['#d6ddc8','#d1d9c0','#dbe1cd','#ccd5bb','#d4dcc3','#d8dec9'],g:'105,130,90',ga:.14,ta:.28,glow:'#8a97ab',ha:.5}};
const HWDEF=[['Trans-Canada Hwy',-15.2,-1.4,-.97,-.23,.0006],['Trans-Canada Hwy',11.5,-1,.99,.1,-.0008],['Hwy 59',5.5,10.5,.18,.98,.0005],['Hwy 75',-.1,-16.1,.4,-.91,-.0004],['Hwy 59',8.5,-13,.55,-.83,.0007],
 ['Hwy 6',-7,10.5,-.25,.97,-.0006],['Hwy 9',-1.5,10.5,-.04,1,.0005],['Hwy 15',7.85,-3.38,.998,.07,.0006],['Hwy 44',8,6,.97,.24,-.0005],['Hwy 2',-12,-13,-.8,-.6,.0006],['Hwy 3',-6,-17.5,-.45,-.89,-.0005]];
let HW=[];
function buildHW(){HW=HWDEF.map(([n,ax,ay,dx,dy,cv])=>{const L=Math.hypot(dx,dy);dx/=L;dy/=L;let tb=null;
  for(let t=-8;t<=10;t+=.15){if(nbAt(ax+dx*t,ay+dy*t)>=0)tb=t}
  if(tb===null)return null;const t0=tb-.5;let x=ax+dx*t0,y=ay+dy*t0,ang=Math.atan2(dy,dx);const pts=[x,y];
  for(let i=0;i<40;i++){ang+=cv*.5*(i+3);x+=Math.cos(ang)*2;y+=Math.sin(ang)*2;pts.push(x,y)}
  return{n,pts,ang:Math.atan2(pts[11]-pts[1],pts[10]-pts[0])}}).filter(Boolean)}
let ROADS=[],readyRes=null;const readyP=new Promise(r=>{readyRes=r});
function build(D){ROADS=D.roads;
 const all=nbb();
 NB=D.neighbourhoods.map(n=>{const bb=nbb(),path=new Path2D(),polys=n.g.map(rs=>{const rr=rs.map(dec),pb=nbb();rr.forEach(r=>{ring(path,r);grow(bb,r);grow(pb,r)});return{rings:rr,bb:pb}});grow(all,[bb[0],bb[1],bb[2],bb[3]]);return{n:n.n,d:n.d,lx:n.lx/1000,ly:n.ly/1000,a:n.a/1e6,polys,path,bb}});
 DN=D.districts.map(d=>d.n);
 DS=D.districts.map(d=>{const p=new Path2D();d.g.forEach(rs=>rs.forEach(r=>ring(p,dec(r))));return{n:d.n,lx:d.lx/1000,ly:d.ly/1000,path:p}});
 B=all;
 PARK=D.parks.map(k=>{const p=new Path2D(),bb=nbb();k.g.forEach(rs=>rs.forEach(r=>{const a=despike(dec(r));ring(p,a);grow(bb,a)}));return{path:p,bb}});
 WP=D.water.polys.map(rs=>{const p=new Path2D(),bb=nbb();rs.forEach(r=>{const a=despike(dec(r));sring(p,a);grow(bb,a)});return{path:p,bb}});
 RIV=new Path2D();STR=new Path2D();
 D.water.lines.forEach(l=>{const a=dec(l.p),p=l.w>=100?RIV:STR,n=a.length>>1;p.moveTo(a[0],a[1]);if(n<3){for(let i=2;i<a.length;i+=2)p.lineTo(a[i],a[i+1])}else{for(let i=1;i<n-1;i++)p.quadraticCurveTo(a[2*i],a[2*i+1],(a[2*i]+a[2*i+2])/2,(a[2*i+1]+a[2*i+3])/2);p.lineTo(a[2*n-2],a[2*n-1])}});
 ORDER.forEach(c=>CELLS[c]=new Map());
 const named=[];
 D.roads.forEach(r=>{const a=dec(r.p),m=CELLS[r.c];
  for(let i=0;i<a.length-2;i+=2){const x0=a[i],y0=a[i+1],x1=a[i+2],y1=a[i+3],k=ck(Math.floor((x0+x1)/2/CS),Math.floor((y0+y1)/2/CS));let p=m.get(k);if(!p){p=new Path2D();m.set(k,p)}p.moveTo(x0,y0);p.lineTo(x1,y1)}
  if(r.n&&a.length>=4)named.push({n:r.n,c:r.c,a})});
 const rank={h:0,a:1,s:2,t:3,r:4};
 named.forEach(o=>{const a=o.a,sz=CHUNK[o.c];let i0=0,acc=0;
  for(let i=2;i<a.length;i+=2){acc+=Math.hypot(a[i]-a[i-2],a[i+1]-a[i-1]);
   if(acc>=sz||i==a.length-2){if(acc>sz*.5||i0==0&&i==a.length-2){const i1=i,im=((i0+i1)>>2)<<1,ch=Math.hypot(a[i1]-a[i0],a[i1+1]-a[i0+1]);
     if(ch>.05&&ch/acc>.85)ANCH.push({n:o.n,c:o.c,r:rank[o.c],x:a[im],y:a[im+1],ang:Math.atan2(-(a[i1+1]-a[i0+1]),a[i1]-a[i0]),len:acc})}
    i0=i;acc=0}}});
 ANCH.sort((p,q)=>p.r-q.r||q.len-p.len);
 CAT=D.cats;
 HID=new Set(D.hidden||[]);/* excluded places stay in the data so pin ids never shift, but are never drawn or counted */
 TIER=D.tier||'';
 POI=D.pois.map((p,i)=>{const t=+(TIER[i]||1);return {x:p[0]/1000,y:p[1]/1000,c:p[2],n:p[3],t,pr:hsh(i,7)*[.15,1,1,1.7][t]}});
 POI.forEach((p,i)=>{if(HID.has(i))return;const k=ck(Math.floor(p.x),Math.floor(p.y));let l=PG.get(k);if(!l){l=[];PG.set(k,l)}l.push(i)});
 NB.forEach(n=>n.pc=0);POI.forEach((p,pi)=>{if(HID.has(pi))return;const i=nbAt(p.x,p.y);p.nb=i;if(i>=0)NB[i].pc++});
 NB.forEach(n=>n.dn=n.pc/Math.max(n.a,.05));{const o=NB.map((n,i)=>i).sort((a,b)=>NB[a].dn-NB[b].dn);o.forEach((i,r)=>NB[i].rk=r/(NB.length-1))}
 makeSprites();makeLegend();buildHW();
}
function nbAt(x,y){for(let i=0;i<NB.length;i++){const n=NB[i];if(x<n.bb[0]||x>n.bb[2]||y<n.bb[1]||y>n.bb[3])continue;if(n.polys.some(p=>inPoly(p,x,y)))return i}return -1}
const mix=(h,t)=>{const n=parseInt(h.slice(1),16),m=c=>Math.round(c+(255-c)*t);return`rgb(${m(n>>16)},${m(n>>8&255)},${m(n&255)})`};
function badge(q,x,y,w,h,r,tw,th){q.beginPath();q.moveTo(x+r,y);q.lineTo(x+w-r,y);q.quadraticCurveTo(x+w,y,x+w,y+r);q.lineTo(x+w,y+h-r);q.quadraticCurveTo(x+w,y+h,x+w-r,y+h);q.lineTo(x+w/2+tw/2,y+h);q.lineTo(x+w/2,y+h+th);q.lineTo(x+w/2-tw/2,y+h);q.lineTo(x+r,y+h);q.quadraticCurveTo(x,y+h,x,y+h-r);q.lineTo(x,y+r);q.quadraticCurveTo(x,y,x+r,y);q.closePath()}
function makeSprites(){
 SPR=CAT.map(c=>{const cv2=document.createElement('canvas');cv2.width=96;cv2.height=104;const q=cv2.getContext('2d');
  /* the pin IS the icon: glyph silhouette in the category colour with a light outline and a soft glow */
  const G=document.createElement('canvas');G.width=96;G.height=104;const g2=G.getContext('2d');
  g2.translate(48,40);g2.scale(2.7,2.7);g2.translate(-12,-12.5);g2.fillStyle=g2.strokeStyle=mix(c.color,.18);g2.lineWidth=2.8;g2.lineCap=g2.lineJoin='round';
  GL[c.k]?.(g2,'#161a21');
  const T2=document.createElement('canvas');T2.width=96;T2.height=104;const t2=T2.getContext('2d');for(let i=0;i<20;i++){const a=i*Math.PI/10;t2.drawImage(G,Math.cos(a)*5.2,Math.sin(a)*5.2)}t2.globalCompositeOperation='source-in';t2.fillStyle='rgba(22,26,34,.78)';t2.fillRect(0,0,96,104);q.drawImage(T2,0,0);
  const R=3.4;for(let i=0;i<16;i++){const a=i*Math.PI/8;q.drawImage(G,Math.cos(a)*R,Math.sin(a)*R)}
  q.globalCompositeOperation='source-in';q.fillStyle='#eef1f5';q.fillRect(0,0,96,104);q.globalCompositeOperation='source-over';
  q.drawImage(G,0,0);return cv2});
 SPRX=SPR.map(cv=>{const c2=document.createElement('canvas');c2.width=cv.width;c2.height=cv.height;const q=c2.getContext('2d');q.drawImage(cv,0,0);q.globalCompositeOperation='source-atop';q.fillStyle='rgba(24,26,32,.82)';q.fillRect(0,0,96,104);return c2})}
const GL={
 cafe:q=>{q.beginPath();q.moveTo(6,9);q.lineTo(16,9);q.lineTo(15,17);q.quadraticCurveTo(14.7,19,13,19);q.lineTo(9,19);q.quadraticCurveTo(7.3,19,7,17);q.closePath();q.fill();q.beginPath();q.arc(17,12.5,2.6,-1.3,1.3);q.stroke();q.beginPath();q.moveTo(9,4.5);q.quadraticCurveTo(10.5,6,9,7.5);q.moveTo(13,4.5);q.quadraticCurveTo(14.5,6,13,7.5);q.stroke()},
 food:q=>{q.beginPath();[6,8,10].forEach(x=>{q.moveTo(x,4);q.lineTo(x,9)});q.moveTo(6,9);q.quadraticCurveTo(8,12,10,9);q.moveTo(8,11);q.lineTo(8,20);q.moveTo(16,4);q.quadraticCurveTo(19.5,7,16,13);q.lineTo(16,20);q.stroke()},
 pub:q=>{q.fillRect(6,8,9,11);q.beginPath();q.arc(17,13.5,2.8,-1.4,1.4);q.stroke();[[8,6.5,2],[11,6,2.3],[14,6.5,2]].forEach(([x,y,r])=>{q.beginPath();q.arc(x,y,r,0,6.2832);q.fill()})},
 health:q=>{q.fillRect(10,5,4,14);q.fillRect(5,10,14,4)},
 fuel:q=>{q.beginPath();q.moveTo(12,4);q.bezierCurveTo(12,4,6,11,6,15);q.arc(12,15,6,Math.PI,0,true);q.bezierCurveTo(18,11,12,4,12,4);q.closePath();q.fill()},
 bank:q=>{q.beginPath();q.moveTo(12,4);q.lineTo(20,9);q.lineTo(4,9);q.closePath();q.fill();q.fillRect(6,11,2.5,6);q.fillRect(10.75,11,2.5,6);q.fillRect(15.5,11,2.5,6);q.fillRect(4,18,16,2)},
 grocer:q=>{q.beginPath();q.moveTo(5,10);q.lineTo(19,10);q.lineTo(17,19);q.lineTo(7,19);q.closePath();q.fill();q.beginPath();q.arc(12,10,4,Math.PI,0);q.stroke()},
 bakery:(q,c)=>{q.beginPath();q.ellipse(12,13,8,5.5,0,0,6.2832);q.fill();q.strokeStyle=c;q.lineWidth=1.6;q.beginPath();[8.5,12,15.5].forEach(x=>{q.moveTo(x-1,10);q.lineTo(x+1,15.5)});q.stroke()},
 beauty:q=>{q.beginPath();q.arc(8,17,2.5,0,6.2832);q.moveTo(21,17);q.arc(16,17,2.5,0,6.2832);q.stroke();q.beginPath();q.moveTo(9.5,15);q.lineTo(16,4);q.moveTo(14.5,15);q.lineTo(8,4);q.stroke()},
 books:(q,c)=>{q.beginPath();q.moveTo(12,7);q.quadraticCurveTo(8,5,3.5,6.5);q.lineTo(3.5,18);q.quadraticCurveTo(8,16.5,12,19);q.closePath();q.fill();q.beginPath();q.moveTo(12,7);q.quadraticCurveTo(16,5,20.5,6.5);q.lineTo(20.5,18);q.quadraticCurveTo(16,16.5,12,19);q.closePath();q.fill();q.strokeStyle=c;q.lineWidth=1.4;q.beginPath();q.moveTo(12,7);q.lineTo(12,19);q.stroke()},
 hardware:q=>{q.lineWidth=2.8;q.beginPath();q.moveTo(12,10);q.lineTo(12,20);q.stroke();q.fillRect(5,5,14,5)},
 fashion:q=>{q.beginPath();q.arc(12,6.2,1.8,0,6.2832);q.stroke();q.beginPath();q.moveTo(12,9);q.lineTo(21,17);q.lineTo(3,17);q.closePath();q.stroke()},
 culture:q=>{q.beginPath();for(let i=0;i<10;i++){const r=i%2?4.2:9,a=-Math.PI/2+i*Math.PI/5;q[i?'lineTo':'moveTo'](12+r*Math.cos(a),12.5+r*Math.sin(a))}q.closePath();q.fill()},
 carwash:q=>{q.beginPath();q.moveTo(4,15);q.lineTo(5.5,11);q.lineTo(8.5,8);q.lineTo(15.5,8);q.lineTo(18.5,11);q.lineTo(20,15);q.closePath();q.fill();q.beginPath();q.arc(8,16.5,2.3,0,6.2832);q.arc(16,16.5,2.3,0,6.2832);q.fill();[[7,4.5],[12,3.5],[17,4.5]].forEach(([x,y])=>{q.beginPath();q.arc(x,y,1.1,0,6.2832);q.fill()})},
 shop:(q,c)=>{q.beginPath();q.moveTo(4,12);q.lineTo(12,4);q.lineTo(20,4);q.lineTo(20,12);q.lineTo(12,20);q.closePath();q.fill();q.fillStyle=c;q.beginPath();q.arc(16,8,1.7,0,6.2832);q.fill()}};
function makeLegend(){
 const cnt=CAT.map(()=>0);POI.forEach((p,pi)=>{if(!HID.has(pi))cnt[p.c]++});CAT.forEach((c,i)=>CATON.add(i));
 const box=$('lgp');box.innerHTML='<h2>Store types</h2><div class="row"><button id="lga">All</button><button id="lgn">None</button></div>';
 const chips=CAT.map((c,i)=>{const b=document.createElement('button');b.className='chip';b.setAttribute('aria-pressed','true');b.innerHTML=`<i style="background:${c.color}"></i>${c.label}<em>${cnt[i]}</em>`;b.onclick=()=>{if(CATON.has(i))CATON.delete(i);else CATON.add(i);b.setAttribute('aria-pressed',CATON.has(i));dirty=true};box.appendChild(b);return b});
 const all=on=>{CAT.forEach((c,i)=>on?CATON.add(i):CATON.delete(i));chips.forEach(b=>b.setAttribute('aria-pressed',on));dirty=true};
 $('lga').onclick=()=>all(true);$('lgn').onclick=()=>all(false)}
let BX=[],bLoading=0;
/* building LOD: from BLOD0 px/km buildings draw as flat fills (no shadow pass) and fade in fully by BLOD1; shadows and outlines join at 480 / 1100 */
let BLOD0=250,BLOD1=330,BSHAD=480,BOUT=1100,MAXDPR=2;/* MAXDPR caps canvas resolution; BSHAD/BOUT = px/km where building shadows / outlines start */
async function loadBIndex(){try{const r=await fetch(((window.MAP_PATHS||{}).buildings||'buildings/')+'index.json');if(!r.ok)return;const j=await r.json();BX=j.tiles.map(t=>({f:t.f,bb:[t.bb[0]/1000,t.bb[1]/1000,t.bb[2]/1000,t.bb[3]/1000],st:0,paths:null,seen:0}));dirty=true}catch(e){}}
/* tile decoding is time-sliced: a 20k-building tile is ~90k path points, which blocks the main thread for 0.5-1.5 s on a phone if done in one go */
function decJob(t,j){return{t,j,i:0,sx:0,sy:0,P:[0,1,2,3,4,5,6].map(()=>new Path2D())}}
function decStep(o,ms){const j=o.j,B=j.b,n=B.length,ox=j.ox,oy=j.oy,P=o.P,t0=performance.now();let {i,sx,sy}=o;
 while(i<n){for(let e=Math.min(i+150,n);i<e;i++){const b=B[i],p=P[b[1]>=5?6:b[0]];sx+=b[2];sy+=b[3];let x=sx,y=sy;p.moveTo((ox+x/10)/1000,(oy+y/10)/1000);for(let q=4;q<b.length;q+=2){x+=b[q];y+=b[q+1];p.lineTo((ox+x/10)/1000,(oy+y/10)/1000)}p.closePath()}
  if(performance.now()-t0>=ms)break}
 o.i=i;o.sx=sx;o.sy=sy;return i>=n}
const TQ=[];
function pumpTiles(){if(!TQ.length)return;const t0=performance.now(),bud=t0-lastMv<250?2.5:6;
 while(TQ.length&&performance.now()-t0<bud){const o=TQ[0];if(decStep(o,Math.max(1,bud-(performance.now()-t0)))){TQ.shift();o.t.paths=o.P;o.t.st=2;bVer++;dirty=true}}}
function needTile(t){if(t.st!=0||bLoading>=3)return;t.st=1;bLoading++;
 fetch(t.f).then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{TQ.push(decJob(t,j))}).catch(()=>{t.st=3;bVer++;dirty=true}).finally(()=>{bLoading--})}
const dk=()=>{const t=document.documentElement.dataset.theme;return t?t=='dark':matchMedia('(prefers-color-scheme:dark)').matches};
function fit(){V.s=T.s=fitS;V.x=(B[0]+B[2])/2;V.y=(B[1]+B[3])/2;dirty=true}
function mkVG(){const r=Math.min(W,H)*.35,r2=Math.hypot(W,H)*.6;
 const rd=g.createRadialGradient(W/2,H/2,r,W/2,H/2,r2);rd.addColorStop(0,'rgba(26,30,36,0)');rd.addColorStop(1,'rgba(26,30,36,.5)');
 const rl=g.createRadialGradient(W/2,H/2,r,W/2,H/2,r2);rl.addColorStop(0,'rgba(90,100,110,0)');rl.addColorStop(1,'rgba(90,100,110,.14)');
 const tg=g.createLinearGradient(0,0,0,220);tg.addColorStop(0,'rgba(140,160,200,.10)');tg.addColorStop(1,'rgba(140,160,200,0)');
 VG=[[rl],[rd,tg]]}
function insets(){FW=Math.max(W-INS.l-INS.r,120);FH=Math.max(H-INS.t-INS.b,120);VCX=INS.l+FW/2;VCY=INS.t+FH/2}
function rs(){cmpVer++;{const dv=devicePixelRatio||1;DPR=PXON?dv/Math.ceil(dv/MAXDPR-1e-6):Math.min(dv,MAXDPR)}W=innerWidth;H=innerHeight;cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR);insets();fitS=Math.min(FW/((B[2]-B[0])*1.08),FH/((B[3]-B[1])*1.08));minS=window.GameBounds?Math.min(FW/((GameBounds[2]-GameBounds[0])*1.1),FH/((GameBounds[3]-GameBounds[1])*1.1)):fitS*.24;minS0=minS;zlim();V.s=T.s=clamp(V.s,minS,maxS);mkVG();dirty=true}
function zoomNow(px,py,f){const wx=V.x+(px-VCX)/V.s,wy=V.y-(py-VCY)/V.s,ns=clamp(V.s*f,minS,maxS);V.s=T.s=ns;V.x=wx-(px-VCX)/ns;V.y=wy+(py-VCY)/ns;dirty=true}
function zoomAt(px,py,f){T.s=clamp(T.s*f,minS,maxS);az=[px,py]}
// ---------- drawing ----------
const MXF=.25;/* snapshot margin: 25% of the screen on every side */
/* live text/pins pass: LIVE = layout recorded at the last sharp build (world coordinates); drawn every frame at the exact camera. LIVEL=false bakes it into the snapshot instead (cheaper while moving, but text stretches) */
const PSC=new WeakMap();let LIVE=null,LIVEL=true,LBv=null,LBc=null,SA=1,XF=1,XFOLD=null,CVA=null,CVB=null,lastDT=0,TSP=new Map(),TSv=-1;
let SCv=null,SCc=null,CMPID=0,PROG=0,RT='',cmpVer=0,CVER=0,CMPv=null,CMP=null;
let used=[],fps=0,lt=0,CL=[],VM=[],SPR=[],SPRX=[],CLOSED=new Set(),selT=0,VG=[[],[]];
const FONT='"Archivo Narrow","Arial Narrow","Roboto Condensed",system-ui,sans-serif';const CATON=new Set();
const free=(x,y,w,h)=>{x-=w/2;y-=h/2;for(const u of used)if(x<u[0]+u[2]&&x+w>u[0]&&y<u[1]+u[3]&&y+h>u[1])return false;used.push([x,y,w,h]);return true};
const LAYERS={dens:{label:'Stores per km²',col:[255,190,70],lcol:[225,120,20],get:n=>n.rk},
 ratio:{label:'Stores per home',col:[255,190,70],lcol:[225,120,20],get:n=>n.rk2},
 presence:{label:'Presence',col:[109,182,242],lcol:[30,110,200],get:n=>n.lv&&n.lv.presence,custom:1},
 rival:{label:'Rival',col:[176,107,214],lcol:[130,60,170],get:n=>n.lv&&n.lv.rival,custom:1},
 heat:{label:'Heat',col:[255,138,61],lcol:[220,80,20],get:n=>n.lv&&n.lv.heat,custom:1},
 harm:{label:'Harm',col:[235,64,100],lcol:[190,30,70],get:n=>n.lv&&n.lv.harm,custom:1}};
let LAYER=null,LVER=0,HAVE_RATIO=false,lastLayer='presence';
const DEBUG=/[?&#]debug/.test(location.href);/* stores-per-km² and stores-per-home are dev-only; players only see gameplay layers */
const layerOn=k=>(DEBUG&&(k==='dens'||(k==='ratio'&&HAVE_RATIO)))||(LAYERS[k].custom&&LAYERS[k].on);
function layerUI(){const box=$('dkl');box.innerHTML='';Object.keys(LAYERS).filter(layerOn).forEach(k=>{const b=document.createElement('button');b.textContent=LAYERS[k].label;b.setAttribute('aria-pressed',k===LAYER);b.onclick=()=>setLayer(k);box.appendChild(b)});
 if(LAYER){const c=LAYERS[LAYER].col;$('dk').querySelector('i').style.background=`linear-gradient(90deg,rgba(${c},.12),rgba(${c},.95))`}
 $('dn').hidden=!Object.keys(LAYERS).some(layerOn);$('dn').setAttribute('aria-pressed',!!LAYER);$('dk').hidden=!LAYER}
function setLayer(k){LAYER=k&&layerOn(k)?k:null;if(LAYER)lastLayer=LAYER;LVER++;layerUI();dirty=true}

/* ---------- focus mode, sites, insets (public API in CityMap) ---------- */
const SITE_STYLE={house:['#e9eef5','#1d2430',0],apartment:['#e9eef5','#1d2430',0],industrial:['#f2b441','#2b2108',1],corner:['#6fb8f2','#0c2236',2],intersection:['#6fb8f2','#0c2236',2]};
function drawSites(g,s,X,Y,vx0,vx1,vy0,vy1,d){
 const V2=SITEV,r=clamp(s/160,3,6.5);let n=0;g.globalAlpha=V2.alpha;g.lineWidth=1.4;
 for(const t of SITES){if(t.x<vx0||t.x>vx1||t.y<vy0||t.y>vy1)continue;if(V2.kinds&&!V2.kinds.has(t.kind))continue;if(V2.ids&&!V2.ids.has(t.id))continue;
  const st=SITE_STYLE[t.kind];if(!st)continue;if(++n>V2.max)break;const x=X(t.x),y=Y(t.y);
  g.fillStyle=st[0];g.strokeStyle=st[1];g.beginPath();
  if(st[2]===1)g.rect(x-r,y-r,r*2,r*2);else if(st[2]===2){g.moveTo(x,y-r*1.25);g.lineTo(x+r*1.25,y);g.lineTo(x,y+r*1.25);g.lineTo(x-r*1.25,y)}else g.arc(x,y,r,0,6.2832);
  g.closePath();g.fill();g.stroke()}
 g.globalAlpha=1}
function focusBox(ids){let b=[1e9,1e9,-1e9,-1e9];ids.forEach(i=>{const q=NB[i]?.bb;if(q)b=[Math.min(b[0],q[0]),Math.min(b[1],q[1]),Math.max(b[2],q[2]),Math.max(b[3],q[3])]});return b}
function flyBox(b,pad=1.12,instant){const w=Math.max(b[2]-b[0],.05)*pad,h=Math.max(b[3]-b[1],.05)*pad,ns=clamp(Math.min(FW/w,FH/h),minS,maxS);
 FLY={x:(b[0]+b[2])/2,y:(b[1]+b[3])/2};T.s=ns;az=[VCX,VCY];if(instant){V.s=ns;V.x=FLY.x;V.y=FLY.y;FLY=null}dirty=true}
/* ---------- stage: the playable area is drawn in full detail; everything else is a dimmed still backdrop ---------- */
function ensureBD(P,d){const S=STAGE;if(!S||(S.bd&&S.bdD===d))return;
 const b=S.bb,ex=Math.max(b[2]-b[0],b[3]-b[1]),m=ex*.75+.8,x0=b[0]-m,x1=b[2]+m,y0=b[1]-m,y1=b[3]+m,pk=Math.min(150,1536/Math.max(x1-x0,y1-y0));
 const cvb=S.bd?S.bd.cv:document.createElement('canvas');cvb.width=Math.ceil((x1-x0)*pk);cvb.height=Math.ceil((y1-y0)*pk);
 const c=cvb.getContext('2d'),hit=q=>q[2]>=x0&&q[0]<=x1&&q[3]>=y0&&q[1]<=y1;c.setTransform(pk,0,0,-pk,-x0*pk,y1*pk);
 c.fillStyle=P.land;c.fillRect(x0,y0,x1-x0,y1-y0);c.fillStyle=P.city;NB.forEach(n=>{if(hit(n.bb))c.fill(n.path,'evenodd')});
 c.fillStyle=P.park;PARK.forEach(k=>{if(hit(k.bb))c.fill(k.path,'evenodd')});c.fillStyle=P.water;WP.forEach(k=>{if(hit(k.bb))c.fill(k.path,'evenodd')});
 c.strokeStyle=P.water;c.lineWidth=.12;c.lineJoin=c.lineCap='round';c.stroke(RIV);S.bd={cv:cvb,x0,x1,y0,y1};S.bdD=d}
function stageDrop(){if(ST){ST.lv.forEach(l=>l.tiles.forEach(freeCv));ST=null}BX.forEach(t=>{t.pin=false});window.__stageReady=null}
let OWN=false;/* game stage (clamped): pictures come only from the playable district and the city, never from a neighbour */
function setStageFn(ids,o={}){
 OWN=false;if(!ids||!ids.length){stageDrop();FOCUS=null;STAGE=null;window.GameBounds=null;window.GameFit=null;STVER++;rs();return}
 stageDrop();FOCUS=new Set(ids);const path=new Path2D();ids.forEach(i=>NB[i]&&path.addPath(NB[i].path));
 const b=focusBox(ids),m=o.margin??.4;STAGE={path,bb:b,bd:null,bdD:null};STVER++;
 TILEON=o.tiles!==false;if(o.tileMP>0)TILEMP=+o.tileMP;if(o.dim!=null)BDIM=clamp(+o.dim,0,1);if(o.color!==undefined)BDCOL=o.color;
 if(o.clamp!==false)window.GameBounds=[b[0]-m,b[1]-m,b[2]+m,b[3]+m];
 window.GameFit=()=>flyBox(b,o.pad??1.12);OWN=o.clamp!==false;PX.cx=null;if(OWN&&ST&&ST.pixel&&PX.man){const DK=PX.man.dk||'downtown';ST.lv.forEach(l=>{if(l.lazy&&l.dk!==DK&&l.done){l.tiles.forEach(t=>{freeCv(t);if(t.nb){t.nb.close&&t.nb.close();t.nb=null}t.nbd=null;t.tf=null;t.ok=false});l.done=false;l.ld=0}})}rs();flyBox(b,o.pad??1.12,o.instant!==false)}
/* roads for the game: decoded, optionally limited to the stage and to major classes. class c: h highway/bridge, a arterial, s secondary, t tertiary, r residential */
const MAJORC={h:1,a:1};let RLC=null;
function stageHas(x,y){if(!STAGE)return true;const b=STAGE.bb;if(x<b[0]||x>b[2]||y<b[1]||y>b[3])return false;for(const i of FOCUS){const n=NB[i];if(n&&x>=n.bb[0]&&x<=n.bb[2]&&y>=n.bb[1]&&y<=n.bb[3]&&n.polys.some(p=>inPoly(p,x,y)))return true}return false}
function roadList(o={}){const stage=o.stage!==false&&!!STAGE,key=[stage,o.major===true,o.classes?o.classes.join(''):'',STVER].join('|');
 if(RLC&&RLC.key===key)return RLC.v;
 const cl=o.classes?new Set(o.classes):null,out=[];
 ROADS.forEach(r=>{if(cl&&!cl.has(r.c))return;const m=!!MAJORC[r.c];if(o.major===true&&!m)return;const a=dec(r.p);
  if(stage){let hit=false;for(let i=0;i<a.length&&!hit;i+=2)if(stageHas(a[i],a[i+1]))hit=true;if(!hit)return}
  out.push({n:r.n||'',c:r.c,major:m,pts:a})});
 RLC={key,v:out};return out}
/* points along the roads every spacingM metres, with the road direction (radians) */
function roadPts(spacingM=60,o={}){const sp=Math.max(5,+spacingM||60)/1000,stage=o.stage!==false&&!!STAGE,out=[];
 roadList(o).forEach(r=>{const a=r.pts;let carry=sp/2;
  for(let i=0;i<a.length-2;i+=2){const x0=a[i],y0=a[i+1],dx=a[i+2]-x0,dy=a[i+3]-y0,L=Math.hypot(dx,dy);if(L<1e-6)continue;const ang=Math.atan2(dy,dx);
   let t=carry;for(;t<=L;t+=sp){const x=x0+dx*t/L,y=y0+dy*t/L;if(!stage||stageHas(x,y))out.push({x,y,a:ang,c:r.c,major:r.major,n:r.n})}carry=t-L}});
 return out}
window.CityMap={redraw(){dirty=true},
 /* game-layer-only repaint: blits the cached map (no map work) and calls GameWorld / GameScreen. Same cost as redraw() now, kept as a stable name */
 redrawOverlay(){dirty=true},
 /* optional: tell the map the game is driving the camera, so it keeps sliding the cached frame until endCameraMove() (then repaints crisp after ~160 ms) */
 beginCameraMove(){PROG++;dirty=true},
 endCameraMove(){PROG=Math.max(0,PROG-1);if(!PROG){lastMv=performance.now();setTimeout(()=>{dirty=true},180);dirty=true}},
 /* call if something the map draws changed behind its back (rare; the public setters already do this) */
 invalidate(){cmpVer++;dirty=true},
 /* buildings start fading in at 'start' px/km and are fully in at 'full'; tiles begin loading at 80% of start */
 /* quality: setQuality({maxDPR:1.5, tileLOD:'low'|'auto'|'high'|{start,full,shadow,outline}}). 'low' = flat buildings from 330 px/km, no shadows, no outlines.
    maxDPR: number, or 'device' for no cap. One snapshot rebuild per change. */
 setQuality(o={}){let ch=0;
  if(o.maxDPR!=null){const m=o.maxDPR==='device'?8:clamp(+o.maxDPR||2,1,8);if(m!==MAXDPR){MAXDPR=m;ch=1}}
  if(o.liveLabels!=null&&!!o.liveLabels!==LIVEL){LIVEL=!!o.liveLabels;cmpVer++;ch=1}
  if(o.tileMP>0&&+o.tileMP!==TILEMP){TILEMP=+o.tileMP;ch=1}
  if(o.tileLOD!=null){const L=o.tileLOD,T={low:{start:330,full:420,shadow:1e9,outline:1e9},auto:{start:250,full:330,shadow:480,outline:1100},high:{start:250,full:330,shadow:480,outline:1100}},q=typeof L=='string'?T[L]:L;
   if(q){BLOD0=+q.start>0?+q.start:BLOD0;BLOD1=Math.max(BLOD0+1,+q.full||BLOD1);if(q.shadow!=null)BSHAD=+q.shadow;if(q.outline!=null)BOUT=+q.outline;bVer++;ch=1}}
  if(ch){rs();dirty=true}return{maxDPR:MAXDPR,dpr:DPR,start:BLOD0,full:BLOD1}},
 /* stage tiles: status for the loading screen, and a promise that resolves when the whole stage is drawn */
 stageStatus(){if(!STAGE||!ST)return{on:false,ready:false};const px=ST.lv.reduce((a,l)=>a+l.tiles.filter(t=>t.cv).length,0)*TPX*TPX;return{on:true,ready:ST.ready,built:ST.built,total:ST.total,progress:ST.total?ST.built/ST.total:1,mb:Math.round(px*4/1048576),ms:Math.round(ST.ms),pxPerKm:Math.round(ST.cfg.TS*ST.cfg.dprt),levels:ST.lv.map(l=>({scale:l.sc,tiles:l.tiles.filter(t=>!t.skip).length,done:l.done}))}},
 setStageSource(mode,o){o=o||{};if((mode==='pixel')!==PXON){PXON=mode==='pixel';rs()}if(mode==='pixel'){const nn=!!(o.name&&o.name!==PX.name);PX.name=o.name||PX.name;PX.pal=o.palette==='night'?'night':'day';if(o.season){PX.want=o.season;if(o.season!==PX.season){if(nn||!PX.man){PX.season=o.season;PX.man=null;PX.p=null}else{const q=o.season,n=PX.name;fetch(pixPath('manifest.json',q)).then(r=>{if(!r.ok)throw 0;return r.json()}).then(m=>{if(PX.want===q&&PX.name===n){PX.season=q;PX.man=m;dirty=true}}).catch(()=>{})}}}if(nn){PX.man=null;PX.p=null}PX.bad=false;dirty=true}if(mode!=='live'&&mode!=='baked'&&mode!=='auto'&&mode!=='pixel')return BK.src;const ch=mode!==BK.src||(o.name&&o.name!==BK.name);if(o.name&&o.name!==BK.name){BK.name=o.name;BK.man=null;BK.p=null;BK.bad=false}BK.src=mode;if(mode!=='live')BK.bad=BK.bad&&!ch?BK.bad:false;if(ch){if(ST&&STAGE){ST.lv.forEach(l=>l.tiles.forEach(freeCv));ST=null}STVER++;dirty=true}return BK.src},
 setTurf(m){PX.turf=m||null;PX.tv++;dirty=true;return PX.tv},setTurfCity(m){PX.turfC=m||null;PX.tv++;dirty=true;return PX.tv},setPixelSelected(o){o=o||{};PX.selD=o.district!=null?o.district:null;PX.selC=o.city!=null?o.city:null;PX.tv++;dirty=true},getTurf(){return PX.turf},pixelInfo(){const T=ST,M=PX.man;if(!T||!M)return null;const cx=pixCtx();return{season:T.key?.split('|')[2],ready:!!T.ready&&!PX.nx,level:PX.cur>=0?M.levels[PX.cur].f:null,district:cx.dl>=0?T.lv[cx.dl].dk:null,detail:cx.dOK}},setPixelSnap(on){PX.on=!!on;PX.arm=!!on;return PX.on},snapS(s,mode){return snapS(s,mode)},zoomSteps(){return pixSteps()},
 getStageSource(){return{source:BK.src,name:BK.name,active:BK.active&&!!ST&&!!ST.baked,fellBack:BK.bad,bytes:BK.bytes,loadMs:Math.round(BK.load)}},
 whenStageReady(){return new Promise(res=>{if(!STAGE||(ST&&ST.ready)||!TILEON)return res();(window.__stageReady=window.__stageReady||[]).push(res)})},
 /* setZoomLimits(minPxPerKm, maxPxPerKm): caps pinch, wheel, buttons, double-tap, flyTo and writes to __map.V.s. Either can be null/0 to keep the default; setZoomLimits(null) clears. The minimum never goes below the stage fit. */
 setZoomLimits(a,b){ZL=(a>0||b>0)?{min:+a||0,max:+b||0}:null;minS=minS0;zlim();T.s=clamp(T.s,minS,maxS);V.s=clamp(V.s,minS,maxS);dirty=true;return CityMap.getZoomLimits()},
 getZoomLimits(){return{min:Math.round(minS),max:Math.round(maxS),custom:!!ZL}},
 setMaxDPR(n){return CityMap.setQuality({maxDPR:n})},
 getQuality(){return{maxDPR:MAXDPR,dpr:DPR,start:BLOD0,full:BLOD1,shadow:BSHAD,outline:BOUT,liveLabels:LIVEL}},
 setBuildingLOD(start,full){BLOD0=+start>0?+start:BLOD0;BLOD1=Math.max(BLOD0+1,+full||BLOD1);bVer++;dirty=true},
 /* the parsed road array (read-only, same objects the map uses: {c,n,p} with p delta-encoded in metres from The Forks) */
 /* roads(): raw list as before. roads({stage:true, major:true, classes:['h','a']}) returns [{n,c,major,pts:Float32Array[x,y,...] km}] */
 roads:o=>o?roadList(o):ROADS,
 /* roadPoints(spacingM=60, {stage:true, major:false, classes}) -> [{x,y,a,c,major,n}] points along roads (km, a = direction in radians) for placing streetlights */
 roadPoints:roadPts,

 whenReady:()=>readyP,
lock(b,f){window.GameBounds=b;window.GameFit=f;rs()},
 /* the stage = the playable neighbourhoods (ids from CityMap.neighbourhoods()). Full detail only inside; outside is a dimmed still backdrop, no roads, buildings, labels or pins.
    opts: {dim:0-1 backdrop darkness, color:'#hex' backdrop tint, margin:km camera slack, clamp:false to leave the camera free, pad, instant}. null clears it */
 setStage:setStageFn,
 setFocus:setStageFn,/* old name, kept */
 /* 0 = backdrop fully visible, 1 = solid tint. Cheap: no cache is rebuilt, safe to call every frame (fade to night). color is optional ('#070b16') */
 setBackdropDim(v,color){BDIM=clamp(+v,0,1);if(color!==undefined)BDCOL=color;dirty=true},
 /* space covered by your own UI (px). The camera centres and fits inside what is left, so a bottom sheet never hides the area you tap */
 setInsets(i){INS={t:i.top||0,b:i.bottom||0,l:i.left||0,r:i.right||0};rs()},
 flyTo(o){const b=o.nb!=null?(Array.isArray(o.nb)?focusBox(o.nb):focusBox([o.nb])):o.bbox;if(b)flyBox(b,o.pad??1.3)},
 /* site markers. sites: [{id,x,y,kind}] x,y in metres (package units). kind: house|apartment|industrial|intersection|corner (stores already have pins) */
 setSites(a){SITES=(a||[]).map(t=>({id:t.id,kind:t.kind,x:t.x/1000,y:t.y/1000}));dirty=true},
 showSites(o){SITEV=o?{kinds:o.kinds?new Set(o.kinds):null,ids:o.ids?new Set(o.ids):null,alpha:o.alpha??.8,minS:o.minS??260,max:o.max??500}:null;dirty=true},
neighbourhoods:()=>NB.map((n,i)=>({id:i,name:n.n})),layers:()=>Object.keys(LAYERS).filter(layerOn),showLayer:setLayer,
 setLayer(key,vals,label){const L=LAYERS[key]||(LAYERS[key]={label:label||key,col:[255,190,70],lcol:[225,120,20],get:n=>n.lv&&n.lv[key],custom:1});if(label)L.label=label;L.custom=1;L.on=true;
  NB.forEach((n,i)=>{n.lv=n.lv||{};const v=Array.isArray(vals)?vals[i]:vals[n.n];n.lv[key]=v==null?0:Math.max(0,Math.min(100,+v))/100});LVER++;layerUI();dirty=true},
 setStoreClosed(ids,closed=true){(Array.isArray(ids)?ids:[ids]).forEach(i=>closed?CLOSED.add(i):CLOSED.delete(i));CVER++;dirty=true},
 closedStores:()=>[...CLOSED],
 clearLayer(key){const L=LAYERS[key];if(L&&L.custom){L.on=false;NB.forEach(n=>{if(n.lv)delete n.lv[key]})}if(LAYER===key)LAYER=null;LVER++;layerUI();dirty=true}};
let bVer=0,lastSig='',lastMv=0,rtm=0,lastBase=0;
function base(G,W,H,DPR,cx,cy,s,P,d){const go=g;g=G;
 const vx0=cx-W/2/s,vx1=cx+(W-W/2)/s,vy0=cy-(H-H/2)/s,vy1=cy+H/2/s;
 const hit=b=>b[2]>=vx0&&b[0]<=vx1&&b[3]>=vy0&&b[1]<=vy1;
 const st=()=>g.setTransform(DPR,0,0,DPR,0,0),wt=()=>g.setTransform(DPR*s,0,0,-DPR*s,DPR*(W/2-cx*s),DPR*(H/2+cy*s));
 const X=x=>(x-cx)*s+W/2,Y=y=>(cy-y)*s+H/2,px=1/s;
 st();g.fillStyle=P.land;g.fillRect(0,0,W,H);
 g.lineJoin=g.lineCap='round';
 wt();
 const fa=P.fa*(1-.82*ramp(s,60,420)),ba=.07+.22*ramp(s,35,120);
 const col=(di,a)=>`hsla(${185+(di*53)%160},${P.sat}%,${P.lit}%,${a})`;
{const pr=PRA[d?'d':'l'],M=1.609,cxm=(B[0]+B[2])/2,cym=(B[1]+B[3])/2;
  if(s<150){const a0=1-ramp(s,70,150),i0=Math.floor(vx0/M),i1=Math.floor(vx1/M),j0=Math.floor(vy0/M),j1=Math.floor(vy1/M);
   {let K=1;while(((i1-i0)/K+1)*((j1-j0)/K+1)>1800)K*=2;const MK=M*K;
    for(let i=Math.floor(i0/K);i<=Math.floor(i1/K);i++)for(let j=Math.floor(j0/K);j<=Math.floor(j1/K);j++){const x=i*MK,y=j*MK,f=1-ramp(Math.hypot(x+MK/2-cxm,y+MK/2-cym),28,78);if(f<=0)continue;g.globalAlpha=f*a0;g.fillStyle=pr.f[(hsh(i,j+K*1000)*pr.f.length)|0];g.fillRect(x,y,MK+.01,MK+.01)}
    const la=ramp(s*M,6,16)*a0;
    if(la>0){const rg=ctx2=>{const q=g.createRadialGradient(cxm,cym,26,cxm,cym,74);q.addColorStop(0,`rgba(${pr.g},${ctx2})`);q.addColorStop(1,`rgba(${pr.g},0)`);return q};
     const ex=80;g.globalAlpha=la;g.lineWidth=px*(s*M>10?1:.7);g.strokeStyle=rg(pr.ga);g.beginPath();
     for(let i=Math.max(i0,Math.floor((cxm-ex)/M));i<=Math.min(i1,Math.ceil((cxm+ex)/M));i++)if(i%6){g.moveTo(i*M,vy0);g.lineTo(i*M,vy1)}
     for(let j=Math.max(j0,Math.floor((cym-ex)/M));j<=Math.min(j1,Math.ceil((cym+ex)/M));j++)if(j%6){g.moveTo(vx0,j*M);g.lineTo(vx1,j*M)}
     g.stroke();g.lineWidth=px*1.3;g.strokeStyle=rg(pr.ta);g.beginPath();
     for(let i=Math.floor(vx0/M/6)*6;i<=i1;i+=6)g.moveTo(i*M,vy0),g.lineTo(i*M,vy1);
     for(let j=Math.floor(vy0/M/6)*6;j<=j1;j+=6)g.moveTo(vx0,j*M),g.lineTo(vx1,j*M);
     g.stroke()}}}
  g.globalAlpha=1;
  const hg=1-ramp(s,300,600);
  if(hg>0){g.lineJoin='round';[[34,.05],[18,.07],[8,.1],[3,.18]].forEach(([w,al])=>{g.globalAlpha=al*pr.ha*hg;g.lineWidth=w*px;g.strokeStyle=pr.glow;DS.forEach(k=>g.stroke(k.path))});g.globalAlpha=1}
  g.lineCap='butt';
  HW.forEach(h=>{const p=h.pts,n=p.length/2-1;for(let pass=0;pass<2;pass++){for(let i=0;i<n;i++){const f=Math.pow(1-i/n,1.3);if(f<.02)break;
    g.globalAlpha=f*(pass?.62:.8);g.lineWidth=(pass?2:3.8)*px*Math.max(1,Math.min(1.8,25/s));g.strokeStyle=pass?P.road.h:P.cas;
    g.beginPath();g.moveTo(p[2*i],p[2*i+1]);g.lineTo(p[2*i+2],p[2*i+3]);g.stroke()}}});
  g.globalAlpha=1;g.lineCap='round'}
 NB.forEach(n=>{if(!hit(n.bb))return;g.fillStyle=P.city;g.fill(n.path,'evenodd');g.strokeStyle=P.city;g.lineWidth=px;g.stroke(n.path)});
 g.lineWidth=px;g.strokeStyle=P.nb+ba+')';NB.forEach(n=>{if(hit(n.bb))g.stroke(n.path)});
 const da2=1-ramp(s,120,260);
 if(da2>0){g.globalAlpha=da2;g.strokeStyle=P.dbr;g.lineWidth=2.4*px;DS.forEach(k=>g.stroke(k.path));g.globalAlpha=1}
 g.fillStyle=P.park;PARK.forEach(k=>{if(hit(k.bb)&&(k.bb[2]-k.bb[0])*s>2)g.fill(k.path,'evenodd')});
 g.fillStyle=P.water;WP.forEach(k=>{if(hit(k.bb)&&(k.bb[2]-k.bb[0]+k.bb[3]-k.bb[1])*s>3)g.fill(k.path,'evenodd')});
 g.strokeStyle=P.wg;WP.forEach(k=>{if(hit(k.bb)&&(k.bb[2]-k.bb[0]+k.bb[3]-k.bb[1])*s>30){g.globalAlpha=d?.16:.5;g.lineWidth=7*px;g.stroke(k.path);g.globalAlpha=d?.7:.9;g.lineWidth=1.4*px;g.stroke(k.path)}});g.globalAlpha=1;
 g.strokeStyle=P.water;g.lineWidth=Math.max(.12,2.2*px);g.stroke(RIV);
 if(s>70){g.lineWidth=Math.max(.012,1.2*px);g.stroke(STR)}
 if(BX.length&&s>=BLOD0*.8){const ba2=ramp(s,BLOD0,BLOD1),vis=BX.filter(t=>hit(t.bb)&&(!STAGE||(t.bb[2]>=STAGE.bb[0]&&t.bb[0]<=STAGE.bb[2]&&t.bb[3]>=STAGE.bb[1]&&t.bb[1]<=STAGE.bb[3]))),nowT=performance.now();
  vis.forEach(t=>{t.seen=nowT;needTile(t)});
  BX.forEach(t=>{if(t.paths&&!t.pin&&!hit(t.bb)&&nowT-t.seen>30000){t.paths=null;t.st=0}});
  const rdy=vis.filter(t=>t.paths);
  if(rdy.length&&ba2>0){g.globalAlpha=ba2;const k=(1+2*ramp(s,900,3000))*px;
   if(s>=BSHAD){g.save();g.translate(k,-k);g.fillStyle=P.bsh;rdy.forEach(t=>t.paths.forEach(p=>g.fill(p)));g.restore()}
   for(let i=0;i<7;i++){g.fillStyle=P.bld[i];rdy.forEach(t=>g.fill(t.paths[i]))}
   if(s>=BOUT){g.lineWidth=.8*px;g.strokeStyle=P.bln;rdy.forEach(t=>t.paths.forEach(p=>g.stroke(p)))}
   g.globalAlpha=1}}
 const ix0=Math.floor(vx0/CS)-1,ix1=Math.floor(vx1/CS)+1,iy0=Math.floor(vy0/CS)-1,iy1=Math.floor(vy1/CS)+1;
 for(const cas of[true,false])for(const c of ORDER){const R=RC[c],a=ramp(s,R.show,R.show*1.5);if(a<=0)continue;
  const lw=clamp(R.w*s,R.mn,R.mx);g.globalAlpha=a;g.lineWidth=(cas?lw+(c=='r'?1:1.7):lw)*px;g.strokeStyle=cas?P.cas:P.road[c];
  const m=CELLS[c];for(let i=ix0;i<=ix1;i++)for(let j=iy0;j<=iy1;j++){const p=m.get(ck(i,j));if(p)g.stroke(p)}}
 g.globalAlpha=1;
 g=go}
/* ---------- stage tiles: the whole stage is drawn once (time-sliced) into a few fixed-scale bitmaps, in 3 detail levels.
   Pans and zooms then only move these bitmaps; the live base redraw is used only when zoomed far past the top level or before they are ready. ---------- */
const TPX=768;
function tileCfg(d){const S=STAGE,b=S.bb,A=Math.max((b[2]-b[0])*(b[3]-b[1]),.5),TS=Math.max(400,BLOD1+15),dprt=Math.min(DPR,2,Math.sqrt(TILEMP*1e6/A)/TS);return{TS,dprt,key:[d?1:0,TS,dprt.toFixed(3),STVER,bVer0,TILEMP].join('|')}}
let bVer0=0,PAL=null;
function stageStart(d,P){const S=STAGE,c=tileCfg(d),b=S.bb;
 if(ST)ST.lv.forEach(l=>l.tiles.forEach(freeCv));
 const lv=[],queue=[];
 for(let l=0;l<3;l++){const sc=c.TS/(1<<l),D=sc*c.dprt,tw=TPX/D,cols=Math.ceil((b[2]-b[0])/tw),rows=Math.ceil((b[3]-b[1])/tw),tiles=[];
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){const x0=b[0]+i*tw,y0=b[1]+j*tw,x1=x0+tw,y1=y0+tw;
   let any=false;for(const id of FOCUS){const q=NB[id]&&NB[id].bb;if(q&&q[2]>=x0&&q[0]<=x1&&q[3]>=y0&&q[1]<=y1){any=true;break}}
   tiles.push({x0,y0,x1,y1,cv:null,ok:!any,skip:!any})}
  lv.push({sc,D,tw,cols,rows,tiles,done:false});}
 for(let l=2;l>=0;l--)lv[l].tiles.forEach(t=>{if(!t.skip)queue.push([l,t])});
 const need=BX.filter(t=>t.bb[2]>=b[0]&&t.bb[0]<=b[2]&&t.bb[3]>=b[1]&&t.bb[1]<=b[3]);need.forEach(t=>t.pin=true);
 ST={key:c.key,d,P,cfg:c,lv,queue,need,t0:performance.now(),ms:0,built:0,total:queue.length,ready:false,res:[]}}
/* one slice of work; called every frame from loop(). Returns after ~12 ms (one tile at least). */
/* ---- BAKED TILES: optional pre-rendered stage tiles (dark theme). Source is 'live' (default), 'baked' or 'auto'. Falls back to live drawing on any problem. ---- */
const BK={src:'live',name:'downtown',man:null,bad:false,p:null,key:null,bytes:0,fail:0,load:0,active:false};
function freeCv(t){if(t.cv){if(t.cv.close)t.cv.close();else{t.cv.width=t.cv.height=0}t.cv=null}}
function bakedUsable(d){if(BK.src==='pixel')return pixUsable();if(BK.src==='live'||BK.bad||!d||!STAGE||!FOCUS)return false;
 if(!BK.man){if(!BK.p)BK.p=fetch('baked/'+BK.name+'/dark/manifest.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(m=>{BK.man=m}).catch(()=>{BK.bad=true});return null}
 const ids=BK.man.ids||[];if(ids.length!==FOCUS.size||!ids.every(i=>FOCUS.has(i)))return false;return true}
const TINY=[46,48,144,12];/* Tissot, Dufresne, Holden, Kensington: picture id minus 1 = neighbourhood index */
const PXF=sz=>`400 ${sz}px Silkscreen,"Archivo Narrow",sans-serif`;
function pxl(){return PXON&&!!ST&&!!ST.pixel&&BK.active}
/* hard-edged label: dark outline one font pixel thick on all eight sides, then the cream fill (palette 1 and 66) */
function pxText(g2,t,x,y,sz,fc){const k=Math.max(1,Math.round(sz/8));g2.fillStyle='#0b090d';for(let dx=-k;dx<=k;dx+=k)for(let dy=-k;dy<=k;dy+=k)if(dx||dy)g2.fillText(t,x+dx,y+dy);g2.fillStyle=fc||"#ffffff";g2.fillText(t,x,y)}
/* ---- PIXEL-ART STAGE (spike): one small indexed image per art-pixel level, drawn with nearest-neighbour at whole device pixels ---- */
const PX={man:null,p:null,bad:false,pal:'day',on:false,arm:false,name:'pixel',season:'summer',want:'summer',cur:-1,fade:1,old:-1,last:-1,det:null,turf:null,turfC:null,selD:null,selC:null,tv:0};
const pixPath=(f,q=PX.season)=>{const MP=window.MAP_PATHS||{};if(f==='manifest.json'&&MP.manifest)return MP.manifest.replace('{district}',PX.name).replace('{season}',q||'summer');const F=PX.man&&PX.man.files;return F&&F[f]?F[f]:pixPath0(f,q)};
const pixPath0=(f,q)=>f.endsWith('_nb.png')||q!=='winter'?'pixel/'+PX.name+'/'+f:/^[VD]/.test(f)?'pixel/winter/both/'+f:'pixel/winter/'+PX.name+'/'+f;/* tap areas never change; district and city pictures are shared */
function pixUsable(){if(PX.bad||!STAGE||!FOCUS)return false;
 if(!PX.man){if(!PX.p)PX.p=fetch(pixPath('manifest.json')).then(r=>{if(!r.ok)throw 0;return r.json()}).then(m=>{PX.man=m}).catch(()=>{PX.bad=true});return null}
 const ids=PX.man.ids||[];return ids.length<=FOCUS.size&&ids.every(i=>FOCUS.has(i))}
function pixPump(d,P){const M=PX.man,key='p|'+PX.name+'|'+PX.season+'|'+PX.pal+'|'+STVER;
 if(!ST||ST.key!==key){if(PX.nx&&PX.nx.key===key)return;
  /* a palette change builds the new set beside the old one and swaps when it is complete, so the map never goes blank or shows a half-built set */
  const hold=!!(ST&&ST.pixel&&ST.ready);if(PX.nx){PX.nx.lv.forEach(l=>l.tiles.forEach(freeCv));PX.nx=null}
  if(ST&&!hold)ST.lv.forEach(l=>l.tiles.forEach(freeCv));
  const lv=M.levels.map(l=>({mpp:l.mpp,g:l.g||'d',sc:1e9,D:1,tw:0,under:!!l.under,bias:l.bias||0,kind:l.kind,idoff:l.idoff||0,c:l.c,edge:l.edge,lazy:!!l.lazy,num:l.num,dk:l.dk,ld:0,tiles:[{x0:l.x0!=null?l.x0:M.x0,y0:l.y0!=null?l.y0:M.y0,x1:l.x1!=null?l.x1:M.x1,y1:l.y1!=null?l.y1:M.y1,cv:null,cv2:null,nb:null,tf:null,ok:false,skip:false}],done:false,n:0}));
  let left=lv.filter(l=>!l.lazy).length,bad=0;const T={key,pal:PX.pal,d,P,cfg:{TS:1e9,dprt:1},lv,queue:[],need:[],t0:performance.now(),ms:0,built:0,total:left,ready:false,res:[],baked:true,pixel:true};if(hold)PX.nx=T;else ST=T;
  const alive=()=>ST===T||PX.nx===T;
  const fin=()=>{if(!alive())return;if(--left>0)return;if(bad){PX.bad=true;T.lv.forEach(l=>l.tiles.forEach(freeCv));if(ST===T)ST=null;if(PX.nx===T)PX.nx=null;STVER++;dirty=true;return}
   if(PX.nx===T){const o=ST;ST=T;PX.nx=null;if(o)o.lv.forEach(l=>l.tiles.forEach(freeCv))}
   T.ready=true;T.ms=performance.now()-T.t0;BK.load=T.ms;window.__stageReady&&window.__stageReady.forEach(f=>f());window.__stageReady=null;dirty=true};
  const get=(f,o)=>fetch(pixPath(f)).then(r=>{if(!r.ok)throw 0;return r.blob()}).then(b=>{BK.bytes+=b.size;return createImageBitmap(b,o)});
  const ld=(l,onbad,cb)=>{const L=lv[l],lm=M.levels[l],t=L.tiles[0];L.ld=1;
   const jobs=lm.views?[get(lm.f+'_'+T.pal+'.png'),get(lm.f+'_nb.png',{colorSpaceConversion:'none',premultiplyAlpha:'none'})]:[get(lm.f+'_'+T.pal+'.png')];
   Promise.all(jobs).then(r=>{if(!alive()){r.forEach(b=>b.close());return}t.cv=r[0];if(r[1]){t.nb=r[1];t.nbd=null}t.ok=true;L.done=true;if(!lm.lazy)T.built++;dirty=true}).catch(()=>{L.ld=0;onbad()}).finally(cb)};
  for(let l=lv.length-1;l>=0;l--)if(!lv[l].lazy)ld(l,()=>{bad++},fin);
  /* district pictures load when the camera first reaches them, and the rest trickle in afterwards */
  T.load=l=>{if(l>=0&&!lv[l].done&&!lv[l].ld)ld(l,()=>{},()=>{})};
  const rest=lv.map((L,i)=>L.lazy?i:-1).filter(i=>i>=0);let ri=0;const trickle=()=>{if(!alive())return;if(!T.ready||OWN){setTimeout(trickle,500);return}if(ri<rest.length){T.load(rest[ri++]);setTimeout(trickle,350)}};setTimeout(trickle,1500)}
 BK.active=true;cv.style.imageRendering='pixelated'}
function pixNbd(t){if(!t.nb)return null;if(!t.nbd){const w=t.nb.width,h=t.nb.height,c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(t.nb,0,0);t.nbd=x.getImageData(0,0,w,h).data}return t.nbd}
/* which district picture the camera centre is over (read from the city id picture), and whether the street-level art covers the centre */
function pixCtx(){const M=PX.man,T=ST;if(!M)return{dl:-1,dOK:true};if(!T)return{dl:M.levels.findIndex(l=>l.dk===(M.dk||'downtown')),dOK:true};
 const key=V.x+','+V.y+','+T.built+','+OWN;if(PX.cx&&PX.cx.key===key)return PX.cx;
 const DK=M.dk||'downtown';let dl=PX.dl!=null?PX.dl:T.lv.findIndex(l=>l.dk===DK);
 const ci=T.lv.findIndex(l=>l.kind==='city');
 if(OWN){const o=T.lv.findIndex(l=>l.dk===DK);if(o>=0)dl=o}
 else if(ci>=0&&T.lv[ci].done){const t=T.lv[ci].tiles[0],D=pixNbd(t);if(D){const mp=T.lv[ci].mpp/1000,x=Math.floor((V.x-t.x0)/mp),y=Math.floor((t.y1-V.y)/mp);
  if(x>=0&&y>=0&&x<t.nb.width&&y<t.nb.height){const id=D[(y*t.nb.width+x)*4];if(id){const j=T.lv.findIndex(l=>l.num===id);if(j>=0)dl=j}}}}
 PX.dl=dl;if(dl>=0)T.load&&T.load(dl);
 const dt=T.lv[dl]&&T.lv[dl].dk===DK,dOK=!!dt&&V.x>=M.x0&&V.x<=M.x1&&V.y>=M.y0&&V.y<=M.y1;
 return PX.cx={key,dl,dOK}}
/* turf and tap outline for the district and city pictures. The id image gives the area of each pixel; the flag image says which pixels may be coloured. */
function pixTurf(L,t){if(!t.nb||!L.kind)return null;const M=PX.man,tf=(M.turf||{})[(ST&&ST.pal)||PX.pal];if(!tf)return null;
 if(t.tf!==undefined&&t.tfv===PX.tv)return t.tf;
 const w=t.nb.width,h=t.nb.height;
 const D=pixNbd(t),own=(L.kind==='city'?PX.turfC:PX.turf)||{},sel=L.kind==='city'?PX.selC:PX.selD,off=L.idoff,out=new ImageData(w,h),od=out.data;let any=false;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,id=D[i*4];if(!id)continue;const o=own[id+off];if(!o)continue;const f=D[i*4+1];if(!(f&3))continue;
  const sl=Array.isArray(o)?o[((x+y)/3|0)%2]:o,col=(f&4)?tf[sl-1][1]:((f&1)?tf[sl-1][2]:null);if(!col)continue;od[i*4]=col[0];od[i*4+1]=col[1];od[i*4+2]=col[2];od[i*4+3]=255;any=true}
 if(sel!=null){const tid=sel-off,inn=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&D[(y*w+x)*4]===tid;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(inn(x,y))continue;let d=3;
   for(let r=1;r<=2&&d===3;r++)for(let k=0;k<=r;k++)if(inn(x+k,y+r-k)||inn(x-k,y+r-k)||inn(x+k,y-r+k)||inn(x-k,y-r+k)){d=r;break}
   if(d<3){const i=(y*w+x)*4;if(d===1){od[i]=243;od[i+1]=191;od[i+2]=78}else{od[i]=11;od[i+1]=9;od[i+2]=13}od[i+3]=255;any=true}}}
 if(!any){t.tf=null;t.tfv=PX.tv;return null}
 const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').putImageData(out,0,0);t.tf=c;t.tfv=PX.tv;return c}
/* level for a zoom: the one whose art pixel is 1.4 to 2.8 CSS px; nearest loaded level if that one is not in yet */
function pixLevel(s){const T=ST,n=T.lv.length,cx=pixCtx(),sc=l=>Math.abs(Math.log(s*T.lv[l].mpp/1000/2));
 if(OWN&&!PX.det){const DK0=(PX.man&&PX.man.dk)||'downtown',o=T.lv.findIndex(l=>l.dk===DK0&&l.g==='o'&&l.done);if(o>=0){const L=T.lv[o],c=L.c||[1.3,2.7],q=s*L.mpp/1000;if(q>=c[0]-.02&&q<=c[1]+.02){PX.cur=o;return o}}}
 /* detailed art from 180 px/km up (Downtown only, where it exists), overview below 150; between the two, stay on whichever we were on */
 const dIn=PX.man.detIn||180,dOut=PX.man.detOut||150;if(s>=dIn&&cx.dOK)PX.det=true;else if(s<=dOut||!cx.dOK)PX.det=false;else if(PX.det==null)PX.det=s>=(dIn+dOut)/2;
 const grp=PX.det?'d':'o',ok=l=>T.lv[l].done&&T.lv[l].g===grp&&(grp==='d'||T.lv[l].kind==='city'||l===cx.dl),
  whole=l=>{const k=s*T.lv[l].mpp/1000*DPR;return k>=1.9&&Math.abs(k-Math.round(k))<.03};
 let best=-1,bs=9,any=false;
 for(let l=0;l<n;l++)if(ok(l)&&whole(l))any=true;
 for(let l=0;l<n;l++)if(ok(l)&&(!any||whole(l))&&sc(l)<bs){bs=sc(l);best=l}
 if(best<0)for(let l=0;l<n;l++)if(T.lv[l].done&&sc(l)<bs){bs=sc(l);best=l}
 const c=PX.cur;if(c>=0&&c<n&&ok(c)&&(!any||whole(c))&&sc(c)<bs+.15)best=c;
 PX.cur=best;return best}
/* whole-device-pixel zoom steps (px/km) for this canvas resolution */
function pixSteps(){const M=PX.man,out=[];
 const cx=pixCtx();if(M)M.levels.forEach((l,li)=>{if(l.g==='d'?!cx.dOK:(l.kind!=='city'&&li!==cx.dl))return;const c=l.c||[1.4,2.8];for(let k=1;k<=64;k++){const q=k/DPR;if(q>=c[0]-1e-6&&q<=c[1]+1e-6)out.push(k*1000/(DPR*l.mpp))}});
 out.sort((a,b)=>a-b);return out.filter((v,i)=>i===0||v-out[i-1]>.5)}
function snapS(s,mode){const a=pixSteps();let r=a[0];
 if(mode==='up'){r=a[a.length-1];for(const v of a)if(v>=s-.01){r=v;break}}
 else if(mode==='nearest'){let b=1e9;for(const v of a){const d=Math.abs(Math.log(v/s));if(d<b){b=d;r=v}}}
 else{for(const v of a){if(v<=s+.01)r=v;else break}}return r}
function bakedPump(d,P){const M=BK.man,key='b|'+BK.name+'|'+STVER;
 if(!ST||ST.key!==key){if(ST)ST.lv.forEach(l=>l.tiles.forEach(freeCv));
  let tot=0;const lv=M.levels.map(l=>({sc:l.sc,D:l.D,tw:l.tw,tiles:l.tiles.map(t=>{tot++;return{x0:t.x0,y0:t.y0,x1:t.x1,y1:t.y1,f:t.f,cv:null,ok:false,skip:false}}),done:false,n:0}));
  BK.bytes=0;BK.fail=0;BK.load=0;
  const T=ST={key,d,P,cfg:{TS:M.TS,dprt:M.dprt},lv,queue:[],need:[],t0:performance.now(),ms:0,built:0,total:tot,ready:false,res:[],baked:true};let left=tot;
  const fin=()=>{if(ST!==T)return;if(--left>0)return;
   if(BK.fail>0){/* any missing tile: drop the baked set and draw live instead */BK.bad=true;T.lv.forEach(l=>l.tiles.forEach(freeCv));ST=null;STVER++;dirty=true;return}
   T.ready=true;T.ms=performance.now()-T.t0;BK.load=T.ms;T.lv.forEach(L=>L.done=true);window.__stageReady&&window.__stageReady.forEach(f=>f());window.__stageReady=null;dirty=true};
  for(let l=2;l>=0;l--)T.lv[l].tiles.forEach(t=>{fetch('baked/'+BK.name+'/dark/'+t.f).then(r=>{if(!r.ok)throw 0;return r.blob()}).then(b=>{BK.bytes+=b.size;return createImageBitmap(b)}).then(bm=>{if(ST!==T){bm.close();return}t.cv=bm;t.ok=true;T.built++;const L=T.lv[l];if(++L.n===L.tiles.length)L.done=true;dirty=true}).catch(()=>{BK.fail++}).finally(fin)})}
 BK.active=true}
function stagePump(d,P){const S=STAGE;if(!S||!TILEON){if(ST&&!S)ST=null;return}
 const bu=bakedUsable(d);if(bu===null)return;if(bu)return BK.src==='pixel'?pixPump(d,P):bakedPump(d,P);BK.active=false;cv.style.imageRendering='';if(ST&&ST.baked){ST.lv.forEach(l=>l.tiles.forEach(freeCv));ST=null}
 const c=tileCfg(d);if(!ST||ST.key!==c.key)stageStart(d,P);
 const T=ST;if(T.ready||PROG)return;
 const t0=performance.now();
 const bld=()=>{/* the top level needs the building tiles: request them and wait */
  let ok=true;T.need=T.need.filter(t=>t.st!=3);T.need.forEach(t=>{t.seen=t0;if(!t.paths){ok=false;needTile(t)}});return ok};
 while(T.queue.length&&performance.now()-t0<12){
  if(T.queue[0][0]===0&&!bld())break;
  const[l,t]=T.queue.shift(),L=T.lv[l],cx=(t.x0+t.x1)/2,cy=(t.y0+t.y1)/2,Wc=TPX/T.cfg.dprt,dp=T.cfg.dprt,sS=L.sc;
  const cvt=document.createElement('canvas');cvt.width=cvt.height=TPX;const g2=cvt.getContext('2d');
  g2.save();g2.setTransform(dp*sS,0,0,-dp*sS,dp*(Wc/2-cx*sS),dp*(Wc/2+cy*sS));g2.clip(S.path);
  base(g2,Wc,Wc,dp,cx,cy,sS,T.P,T.d);g2.restore();
  t.cv=cvt;t.ok=true;T.built++;
  if(!T.queue.length||T.queue[0][0]!==l)L.done=true}
 T.ms=performance.now()-T.t0;
 if(!T.queue.length){T.ready=true;T.lv.forEach(l=>l.done=true);window.__stageReady&&window.__stageReady.forEach(f=>f());window.__stageReady=null}}
/* which level and whether tiles can be used for view scale s */
function stageLevel(s){const T=ST;if(T&&T.pixel)return pixLevel(s);if(!T||!T.lv[0].done&&!T.ready)return -1;
 if(s>T.cfg.TS*1.5)return -1;
 for(let l=2;l>=0;l--)if(T.lv[l].sc>=s*.85)return T.lv[l].done?l:-1;return T.lv[0].done?0:-1}
function draw(){
 if(!ready)return;
 const now=performance.now();if(lt&&now-lt<200)fps=fps*.8+200/(now-lt);lt=now;
 if(ZL&&(V.s>maxS||V.s<minS))V.s=T.s=clamp(V.s,minS,maxS);/* game writes to __map.V.s respect the limits only once they are set */
 const d=dk(),s=V.s;
 const P=d?{land:'#1c231f',city:'#262b34',water:'#25699f',wg:'#6db6f2',park:'#27623f',cas:'#1b2028',road:{r:'#3a404b',t:'#454c59',s:'#565d6c',a:'#838a99',h:'#cfd4dd'},txt:'#e4e8ef',dtx:'#eceff4',halo:'#1d2129',nb:'rgba(215,222,235,',dbr:'rgba(215,222,235,.65)',acc:'#ff3d9a',chip:'#2a303c',bld:['#2e3441','#313746','#363c4b','#353a48','#2d3340','#2b303d','#394050'],bsh:'rgba(20,24,30,.45)',bln:'rgba(235,240,248,.08)',sat:0,lit:55,fa:0}
  :{land:'#dde3d0',city:'#e6e8ea',water:'#8fc0ea',wg:'#4f93d3',park:'#b7dcab',cas:'#bfc3ca',road:{r:'#f3f4f6',t:'#f3f4f6',s:'#f3f4f6',a:'#f0f1f3',h:'#f6f7f8'},txt:'#2c3341',dtx:'#232a38',halo:'#eceef0',nb:'rgba(60,70,88,',dbr:'rgba(60,70,88,.5)',acc:'#ff2d87',chip:'#f1f2f4',bld:['#e0e1e4','#dddee2','#e5e3df','#dadbdf','#dde2e7','#e3e3e3','#d6d7db'],bsh:'rgba(40,50,60,.16)',bln:'rgba(40,50,60,.15)',sat:0,lit:68,fa:0};
 PAL=P;
 if(window.GameBounds){const b=GameBounds;V.x=clamp(V.x,b[0],b[2]);V.y=clamp(V.y,b[1],b[3])}else{const mg=3+26*clamp((fitS-s)/(fitS-minS),0,1);V.x=clamp(V.x,B[0]-mg,B[2]+mg);V.y=clamp(V.y,B[1]-mg,B[3]+mg)}
 const cx=V.x,cy=V.y;let vx0,vx1,vy0,vy1;
 const calc=()=>{vx0=cx-VCX/s;vx1=cx+(W-VCX)/s;vy0=cy-(H-VCY)/s;vy1=cy+VCY/s};calc();
 const hit=b=>b[2]>=vx0&&b[0]<=vx1&&b[3]>=vy0&&b[1]<=vy1;
 const st=()=>g.setTransform(DPR,0,0,DPR,0,0),wt=()=>g.setTransform(DPR*s,0,0,-DPR*s,DPR*(VCX-cx*s),DPR*(VCY+cy*s));
 const X=x=>(x-cx)*s+VCX,Y=y=>(cy-y)*s+VCY,px=1/s;
 const camSig=cx+','+cy+','+s;
 if(camSig!==lastSig){lastSig=camSig;lastMv=now}
 const mx=Math.round(W*MXF),my=Math.round(H*MXF);
 if(STAGE)ensureBD(P,d);
 const tl=STAGE?stageLevel(s):-1,tm=tl>=0&&ST&&ST.d===d;
 const still=!PROG&&now-lastMv>=160,catsig=[...CATON].join(),ckey=bVer+'|'+LVER+'|'+CVER+'|'+cmpVer+'|'+STVER+'|'+(d?1:0)+'|'+W+'x'+H+'|'+DPR+'|'+VCX+','+VCY+'|'+LAYER+'|'+catsig+'|'+(tm?1:0)+'|'+PX.tv+'|'+(ST&&ST.key);

 /* paints base layers, GameUnder, layer fills, pins and labels into the current g, on an oversized frame (screen + margin) */
 const paintMap=()=>{
 if(!tm){const bcx=cx+(W/2-VCX)/s,bcy=cy-(H/2-VCY)/s;
  if(STAGE){g.save();wt();g.clip(STAGE.path)}
  base(g,W,H,DPR,bcx,bcy,s,P,d);
  if(STAGE)g.restore()}
 wt();
 if(LAYER){/* overlay: drawn per frame, not part of the cached terrain snapshot, so live values never force a full redraw */const L=LAYERS[LAYER],c=d?L.col:L.lcol;NB.forEach((n,ni)=>{if(!hit(n.bb)||(FOCUS&&!FOCUS.has(ni)))return;const v=L.get(n);if(!(v>0))return;g.fillStyle=`rgba(${c[0]},${c[1]},${c[2]},${(d?.07+.5*v:.09+.44*v).toFixed(3)})`;g.fill(n.path,'evenodd')})}
 if(window.GameUnder)try{window.GameUnder(g,{s,px,NB,P,d})}catch(e){console.error(e)}
 if(window.GameNight)try{window.GameNight(g,{s,px,NB,P,d,stage:STAGE?STAGE.bb:null})}catch(e){console.error(e)}/* same world transform as GameUnder; drawn into the saved snapshot, so redo it with CityMap.invalidate() */
 g.lineCap='round';
 st();
 if(!tm){const sw=W-2*mx,sh=H-2*my,vr=Math.min(sw,sh)*.35,vr2=Math.hypot(sw,sh)*.6,gr=(c0,c1)=>{const q=g.createRadialGradient(W/2,H/2,vr,W/2,H/2,vr2);q.addColorStop(0,c0);q.addColorStop(1,c1);return q};
  st();if(STAGE&&!tm)g.globalCompositeOperation='source-atop';
  g.fillStyle=d?gr('rgba(26,30,36,0)','rgba(26,30,36,.5)'):gr('rgba(90,100,110,0)','rgba(90,100,110,.14)');g.fillRect(0,0,W,H);
  if(d){const tg=g.createLinearGradient(0,my,0,my+220);tg.addColorStop(0,'rgba(140,160,200,.10)');tg.addColorStop(1,'rgba(140,160,200,0)');g.fillStyle=tg;g.fillRect(0,my,W,220)}
  g.globalCompositeOperation='source-over'}
 used=[];g.textAlign='center';g.textBaseline='middle';
 let storeLab=()=>{};
 CL=[];VM=[];const LV={pins:[],far:[],ds:[],nb:[],hw:[],st:[]},Wx=x=>cx+(x-VCX)/s,Wy=y=>cy-(y-VCY)/s;LIVE=LV;
 if(s>=(pxl()?180:110)){/* prime-tier (cash-heavy) pins appear one step earlier, thinned more, then everything else joins at 200 */
  const early=s<200,dia=clamp(s/42,14,30),cs=s>=3000?0:early?104:clamp(84-(s-200)*.03,34,84),la=ramp(s,900,1300),items=[],singles=[];
  for(let i=Math.floor(vx0)-1;i<=Math.floor(vx1)+1;i++)for(let j=Math.floor(vy0)-1;j<=Math.floor(vy1)+1;j++){const l=PG.get(ck(i,j));if(l)for(const k of l){const p=POI[k];if(!CATON.has(p.c)||(early&&p.t!==0)||(FOCUS&&!FOCUS.has(p.nb)))continue;const x=X(p.x),y=Y(p.y);if(x>-30&&x<W+30&&y>-30&&y<H+30)items.push([p,x,y,k])}}
  if(cs>0){const gr=new Map();for(const it of items){const p=it[0],key=Math.floor(p.x*s/cs)*100003+Math.floor(p.y*s/cs),o=gr.get(key);if(!o||p.pr<o[0].pr)gr.set(key,it)}
   for(const it of gr.values())singles.push(it)}
  else items.forEach(it=>singles.push(it));
  g.globalAlpha=ramp(s,200,260);
  CL.forEach(c=>{g.beginPath();g.arc(c.x,c.y,c.r,0,6.3);g.fillStyle=P.chip;g.fill();g.strokeStyle=P.acc;g.save();g.globalAlpha*=.28;g.lineWidth=7;g.stroke();g.restore();g.lineWidth=2.2;g.stroke();g.font=`700 ${c.r>16?14:12}px ${FONT}`;g.fillStyle=P.txt;g.fillText(c.n>999?'999+':c.n,c.x,c.y+.5)});
  singles.sort((a,b)=>a[2]-b[2]);const sc=dia/60;
  singles.forEach(([p,x,y,k])=>{LV.pins.push({k,c:p.c,wx:p.x,wy:p.y,e:early})});
  g.globalAlpha=1;
  storeLab=()=>{if(la<=0)return;singles.forEach(([,x,y])=>used.push([x-30*sc,y-84*sc,60*sc,84*sc]));CL.forEach(c=>used.push([c.x-c.r,c.y-c.r,c.r*2,c.r*2]));singles.forEach(([p,x,y])=>lab(p.n,x,y+10,12,la,0,500,0,P.txt,()=>LV.st.push({t:p.n,wx:Wx(x),wy:Wy(y)})))}}
 const lab=(t,x,y,sz,a,rot=0,wt2=600,ls=0,fc=P.txt,rec=null)=>{const PL=pxl();if(PL){sz=sz>=14?16:8;ls=0}g.letterSpacing=ls+'px';g.font=PL?PXF(sz):`${wt2} ${sz}px ${FONT}`;const w=g.measureText(t).width,c=Math.abs(Math.cos(rot)),sn=Math.abs(Math.sin(rot)),ok=free(x,y,w*c+sz*sn+6,w*sn+sz*c+4);if(ok){if(rec)rec(x,y);else{g.save();g.translate(x,y);g.rotate(rot);g.lineJoin='round';g.globalAlpha=a;if(PL)pxText(g,t,0,0,sz,null);else{g.lineWidth=3.5;g.strokeStyle=P.halo;g.strokeText(t,0,0);g.fillStyle=fc;g.fillText(t,0,0)}g.restore()}}g.letterSpacing='0px';return ok};
 const PL0=pxl(),far=PL0?0:1-ramp(s,fitS*.68,fitS*.98),da=PL0?1-ramp(s,30,42):(1-ramp(s,75,140))*(1-far);
 if(far>.02){const sz=clamp(s*2.8,26,54);lab(CITYU,X((B[0]+B[2])/2),Y((B[1]+B[3])/2),sz,far,0,'700',sz*.3,P.dtx,(x2,y2)=>LV.far.push({t:CITYU,wx:Wx(x2),wy:Wy(y2)}))}
 if(da>.02&&(!FOCUS||PL0)&&!window.GameNames)DS.forEach(k=>{const x=X(k.lx),y=Y(k.ly);if(x>-90&&x<W+90&&y>-20&&y<H+20)lab(k.n.toUpperCase(),x,y,W<600?11:15,da,0,'700',3.5,P.dtx,(x2,y2)=>LV.ds.push({t:k.n.toUpperCase(),wx:Wx(x2),wy:Wy(y2),sz:PL0?8:W<600?11:15}))});
 const na=PL0?(s>=40?1:0)*(1-ramp(s,800,1500)):ramp(s,50,95)*(1-ramp(s,800,1500));
 if(na>0&&!window.GameNames){const ord=NB.map((n,i)=>i).sort((p,q)=>NB[q].a-NB[p].a);ord.forEach(i=>{const n=NB[i],x=X(n.lx),y=Y(n.ly);if(FOCUS&&!FOCUS.has(i))return;if(n.n===DN[n.d]&&s<140)return;
  let nsz=clamp(Math.sqrt(n.a)*s*.15,12,17);if(PL0){const sel=i===PX.selD;if(!sel&&s<90)return;nsz=sel?16:8;if(!sel){g.font=PXF(8);if(g.measureText(n.n).width>(n.bb[2]-n.bb[0])*s*.9)return}}/* pixel labels: only the selected name until 90 px/km, and never one wider than its block */
  if(x>-90&&x<W+90&&y>-20&&y<H+20)lab(n.n,x,y,nsz,na,0,600,0,P.txt,(x2,y2)=>LV.nb.push({t:n.n,wx:Wx(x2),wy:Wy(y2),a:n.a,i}))})}
 const cnt=new Map(),gs0=g;g=LBc;st();g.textAlign='center';g.textBaseline='middle';/* street names go to their own canvas so they can fade */
 for(const o of ANCH){const th=LABTH[o.c];if(s<th||(window.GameNames&&s<250))continue;const x=X(o.x),y=Y(o.y);if(x<-40||x>W+40||y<-40||y>H+40)continue;if(o.len*s<70)continue;if(STAGE&&(o.x<STAGE.bb[0]||o.x>STAGE.bb[2]||o.y<STAGE.bb[1]||o.y>STAGE.bb[3]||!FOCUS.has(nbAt(o.x,o.y))))continue;
  const pl=cnt.get(o.n)||[];if(pl.length>=3||pl.some(q=>Math.hypot(q[0]-x,q[1]-y)<300))continue;let ang=o.ang;if(ang>1.5708)ang-=Math.PI;if(ang<-1.5708)ang+=Math.PI;
  if(lab(o.n,x,y,12,ramp(s,th,th*1.4),ang,600)){pl.push([x,y]);cnt.set(o.n,pl)}}
 g=gs0;st();
 if(s<70&&s>fitS*.8){HW.forEach(h=>{const k=9,x=X(h.pts[2*k]),y=Y(h.pts[2*k+1]);if(x<20||x>W-20||y<20||y>H-20)return;let a=-h.ang;if(Math.cos(a)<0)a+=Math.PI;lab(h.n.toUpperCase(),x,y,11,.85*(1-ramp(s,45,70)),a,600,1.5,P.road.h,(x2,y2)=>LV.hw.push({t:h.n.toUpperCase(),wx:Wx(x2),wy:Wy(y2),rot:a}))})}
 storeLab();
 st();
 };
/* text sprite: label with halo, rendered once per (text, size, weight, spacing, colour, theme, DPR) */
 const tspr=(t,sz,wt2,ls,fc)=>{if(TSv!==cmpVer){TSP.clear();TSv=cmpVer}const PL=pxl(),key=t+'|'+sz+'|'+wt2+'|'+ls+'|'+fc+'|'+(d?1:0)+'|'+DPR+'|'+(PL?1:0);let o=TSP.get(key);if(o)return o;
  if(TSP.size>500)TSP.clear();const c=document.createElement('canvas'),x=c.getContext('2d');x.letterSpacing=ls+'px';x.font=PL?PXF(sz):`${wt2} ${sz}px ${FONT}`;const w=Math.ceil(x.measureText(t).width)+10,hh=Math.ceil(sz*1.5)+8;
  c.width=Math.ceil(w*DPR);c.height=Math.ceil(hh*DPR);x.scale(DPR,DPR);x.letterSpacing=ls+'px';x.font=PL?PXF(sz):`${wt2} ${sz}px ${FONT}`;x.textAlign='center';x.textBaseline='middle';x.lineJoin='round';if(PL)pxText(x,t,w/2,hh/2,sz,null);else{x.lineWidth=3.5;x.strokeStyle=P.halo;x.strokeText(t,w/2,hh/2);x.fillStyle=fc;x.fillText(t,w/2,hh/2)}
  o={c,w,h:hh};TSP.set(key,o);return o};
 /* live pass: map pins and neighbourhood/highway/store names at the exact camera, so they glide and never stretch while the camera moves */
 /* pin sprites pre-scaled to the current pin size, so the per-frame draw is a 1:1 copy */
 const pinS=(sp,sc)=>{let m=PSC.get(sp);if(!m||m.dpr!==DPR){m={dpr:DPR,z:new Map()};PSC.set(sp,m)}const k=Math.round(sc*400);let o=m.z.get(k);if(o)return o;
  const w=Math.max(1,Math.ceil(96*sc*DPR)),hh=Math.max(1,Math.ceil(104*sc*DPR)),c=document.createElement('canvas');c.width=w;c.height=hh;const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(sp,0,0,w,hh);o={c};m.z.set(k,o);if(m.z.size>12)m.z.delete(m.z.keys().next().value);return o};
 const lp=()=>{const Lv=LIVE;if(!Lv)return;st();VM=[];
  if(Lv.pins.length){const dia=clamp(s/42,14,30),sc=dia/60,ea=pxl()?1:ramp(s,110,170);
   for(const q of Lv.pins){const x=X(q.wx),y=Y(q.wy);if(x<-60||x>W+60||y<-70||y>H+110)continue;g.globalAlpha=q.e?ea:1;{const ps=pinS((CLOSED.has(q.k)?SPRX:SPR)[q.c],sc);g.drawImage(ps.c,x-48*sc,y-84*sc,96*sc,104*sc)}VM.push({x,y:y-44*sc,k:q.k,r:30*sc})}
   g.globalAlpha=1}
  const txt=(q,sz,a,wt2,ls,fc,dy=0)=>{if(a<=.02)return;let x=X(q.wx),y=Y(q.wy)+dy;if(x<-120||x>W+120||y<-40||y>H+40)return;const o=tspr(q.t,sz,wt2,ls,fc);g.globalAlpha=a;if(pxl()&&!q.rot){x=Math.round(x*DPR)/DPR;y=Math.round(y*DPR)/DPR}
   if(q.rot){g.save();g.translate(x,y);g.rotate(q.rot);g.drawImage(o.c,-o.w/2,-o.h/2,o.w,o.h);g.restore()}else g.drawImage(o.c,x-o.w/2,y-o.h/2,o.w,o.h)};
  const PL1=pxl(),far=PL1?0:1-ramp(s,fitS*.68,fitS*.98);
  if(far>.02)for(const q of Lv.far){const sz=Math.round(clamp(s*2.8,26,54));txt(q,sz,far,'700',+(sz*.3).toFixed(1),P.dtx)}
  const da=PL1?1-ramp(s,30,42):(1-ramp(s,75,140))*(1-far);if(da>.02)for(const q of Lv.ds)txt(q,q.sz,da,'700',PL1?0:3.5,P.dtx);
  const na=PL1?(s>=40?1:0)*(1-ramp(s,800,1500)):ramp(s,50,95)*(1-ramp(s,800,1500));if(na>0)for(const q of Lv.nb)txt(q,PL1?(q.i===PX.selD?16:8):Math.round(clamp(Math.sqrt(q.a)*s*.15,12,17)),na,600,0,P.txt);
  if(LIVEL&&SA>.01&&LBv&&M0){g.globalAlpha=SA;if(M0.sig===camSig&&M0.dpr===DPR)g.drawImage(LBv,M0.mx*DPR,M0.my*DPR,W*DPR,H*DPR,0,0,W,H);else{const q=place(M0);g.drawImage(LBv,q.L,q.T2,q.w,q.hh)}}
  const hw=.85*(1-ramp(s,45,70));if(hw>.02)for(const q of Lv.hw)txt(q,PL1?8:11,hw,600,PL1?0:1.5,P.road.h);
  const la=ramp(s,900,1300);if(la>0)for(const q of Lv.st)txt(q,PL1?8:12,la,500,0,P.txt,10);
  g.globalAlpha=1};
 let M0=null;
 const build=cd=>{
  const Wo=W+2*mx,Ho=H+2*my,sv=[W,H,VCX,VCY,DPR],xf=LIVEL&&cd===DPR&&CMP&&CMPv&&CMP.W===W&&CMP.H===H&&CMP.st===STVER;
  if(xf){/* sharp snapshot replacing an older one: keep the old one and fade between them */XFOLD={cv:CMPv,meta:CMP};if(CMPv===CVA){if(!CVB)CVB=document.createElement('canvas');CMPv=CVB}else CMPv=CVA;XF=0}
  else{XF=1;XFOLD=null;if(!CMPv)CMPv=CVA=document.createElement('canvas')}
  const pw=Math.round(Wo*cd),ph=Math.round(Ho*cd);if(CMPv.width!==pw||CMPv.height!==ph){CMPv.width=pw;CMPv.height=ph}
  if(!LBv)LBv=document.createElement('canvas');if(LBv.width!==pw||LBv.height!==ph){LBv.width=pw;LBv.height=ph}
  LBc=LBv.getContext('2d');LBc.setTransform(1,0,0,1,0,0);LBc.globalAlpha=1;LBc.clearRect(0,0,pw,ph);
  const go=g,c2=CMPv.getContext('2d');c2.setTransform(1,0,0,1,0,0);c2.globalAlpha=1;c2.globalCompositeOperation='source-over';c2.clearRect(0,0,pw,ph);
  W=Wo;H=Ho;VCX+=mx;VCY+=my;DPR=cd;calc();g=c2;
  try{paintMap();if(!LIVEL){/* baked mode: pins and text go into the snapshot, as before */M0=null;lp();st();g.drawImage(LBv,0,0,W,H);LIVE=null}}finally{g=go;W=sv[0];H=sv[1];VCX=sv[2];VCY=sv[3];DPR=sv[4];calc()}
  if(!LIVEL){VM.forEach(m=>{m.x-=mx;m.y-=my})}
  CMP={id:++CMPID,key:ckey,sig:camSig,cx,cy,s,W,H,mx,my,dpr:cd,d,tm,vc:VCX+','+VCY,st:STVER};lastBase=now};
 /* where the last snapshot lands on screen for the current camera */
 const place=M=>{const k=s/M.s,L=VCX*(1-k)+(M.cx-cx)*s-M.mx*k,T2=VCY*(1-k)-(M.cy-cy)*s-M.my*k,w=(W+2*M.mx)*k,hh=(H+2*M.my)*k;return{k,L,T2,w,hh,cov:L<=0&&T2<=0&&L+w>=W&&T2+hh>=H}};
 {let M=CMP;const compat=M&&M.W===W&&M.H===H&&M.d===d&&M.tm===tm&&M.st===STVER&&M.vc===VCX+','+VCY;
  if(still){if(!compat||M.key!==ckey||M.sig!==camSig||M.dpr!==DPR)build(DPR)}
  else{/* camera moving (drag, pinch, wheel, glide, or the game writing V/T): slide and scale the last snapshot, labels and pins included; crisp again ~160 ms after it stops */
   const pl=compat?place(M):null;if(XF<1){XF=1;XFOLD=null}
   if(!compat||pl.k<=.5||pl.k>=2||(!pl.cov&&now-lastBase>380))build(1);
   if(!rtm)rtm=setTimeout(()=>{rtm=0;dirty=true},180)}}
 const M=CMP,pl=place(M);M0=M;st();
 const dtm=Math.min(lastDT?now-lastDT:16,100);lastDT=now;
 if(tm&&ST.pixel){if(tl!==PX.last){PX.old=PX.last;PX.last=tl;PX.fade=PX.old>=0?0:1}if(PX.fade<1){PX.fade=Math.min(1,PX.fade+dtm/250);dirty=true}}
 const tgtSA=(LIVEL&&still&&M.sig===camSig&&M.dpr===DPR)?1:0;SA=clamp(SA+(tgtSA?dtm/150:-dtm/100),0,1);if(XF<1)XF=Math.min(1,XF+dtm/120);if(SA!==tgtSA||XF<1)dirty=true;

 if(STAGE){const bd=STAGE.bd;g.globalAlpha=1;g.fillStyle=BDCOL||(d?'#070b16':'#e9edf2');g.fillRect(0,0,W,H);
  if(BDIM<1){g.globalAlpha=1-BDIM;g.drawImage(bd.cv,X(bd.x0),Y(bd.y1),(bd.x1-bd.x0)*s,(bd.y1-bd.y0)*s);g.globalAlpha=1}}
 else if(!pl.cov&&!tm){g.fillStyle=P.land;g.fillRect(0,0,W,H)}
 const fg=()=>{
 if(tm){/* stage tiles: exact transform every frame, so panning and zooming never rebuilds the base */
  const L=ST.lv[tl];g.imageSmoothingQuality='low';
  if(ST.pixel){const pxD=(g2,Lv,a)=>{if(Lv.edge&&Lv.under!==true&&s*(ST.lv.find(u=>u.under)||{mpp:1e9}).mpp/1000>2.5){const e=Lv.edge[(ST&&ST.pal)||PX.pal];g2.globalAlpha=a;g2.fillStyle='rgb('+e.join(',')+')';g2.fillRect(0,0,W,H);g2.globalAlpha=1}const k=s*Lv.mpp/1000*DPR,cr=Math.abs(k-Math.round(k))<.03;g2.imageSmoothingEnabled=!cr;g2.globalAlpha=a;
    for(const t of Lv.tiles){if(!t.cv)continue;const lay=[t.cv];const tfc=pixTurf(Lv,t);if(tfc)lay.push(tfc);
     const ps=s*Lv.mpp/1000,ox=X(t.x0),oy=Y(t.y1),w0=t.cv.width,h0=t.cv.height,sx0=Math.max(0,Math.floor(-ox/ps)-1),sx1=Math.min(w0,Math.ceil((W-ox)/ps)+1),sy0=Math.max(0,Math.floor(-oy/ps)-1),sy1=Math.min(h0,Math.ceil((H-oy)/ps)+1);
     if(sx1<=sx0||sy1<=sy0)continue;/* only the part that is on screen: a big picture at a small scale would otherwise be rasterised in full */
     for(const im of lay){if(cr)g2.drawImage(im,sx0,sy0,sx1-sx0,sy1-sy0,Math.round((ox+sx0*ps)*DPR)/DPR,Math.round((oy+sy0*ps)*DPR)/DPR,Math.round((sx1-sx0)*ps*DPR)/DPR,Math.round((sy1-sy0)*ps*DPR)/DPR);else g2.drawImage(im,sx0,sy0,sx1-sx0,sy1-sy0,ox+sx0*ps,oy+sy0*ps,(sx1-sx0)*ps,(sy1-sy0)*ps)}}g2.globalAlpha=1};
   /* crisp whole-pixel drawing at rest; between steps, smooth drawing so pixels do not shimmer */
   for(const u of ST.lv)if(u.under&&u!==L&&u.done&&!(PX.fade<1&&ST.lv[PX.old]===u)&&s*u.mpp/1000<=2.5)pxD(g,u,1);
   if(PX.fade<1&&PX.old>=0&&ST.lv[PX.old]&&ST.lv[PX.old].done){
    pxD(g,ST.lv[PX.old],1);
    /* dithered dissolve: the new level shows through a 4x4 Bayer pattern fixed to the world, so pixels stay hard-edged */
    const q=Math.round(PX.fade*16),oc=PX.oc||(PX.oc=document.createElement('canvas'));if(oc.width!==cv.width||oc.height!==cv.height){oc.width=cv.width;oc.height=cv.height}
    const g3=oc.getContext('2d');g3.setTransform(1,0,0,1,0,0);g3.globalCompositeOperation='source-over';g3.clearRect(0,0,oc.width,oc.height);g3.setTransform(DPR,0,0,DPR,0,0);pxD(g3,L,1);
    const pc=PX.pc||(PX.pc={});let pt=pc[q];if(!pt){const c=document.createElement('canvas');c.width=c.height=4;const x=c.getContext('2d'),B=[[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]];for(let yy=0;yy<4;yy++)for(let xx=0;xx<4;xx++)if(B[yy][xx]<q){x.fillStyle='#000';x.fillRect(xx,yy,1,1)}pt=pc[q]=c}
    const f=s*Math.min(L.mpp,ST.lv[PX.old].mpp)/1000,pat=g3.createPattern(pt,'repeat'),ox=(X(ST.lv[PX.old].tiles[0].x0)%(4*f)+4*f)%(4*f),oy=(Y(ST.lv[PX.old].tiles[0].y1)%(4*f)+4*f)%(4*f);
    pat.setTransform(new DOMMatrix([f*DPR,0,0,f*DPR,ox*DPR,oy*DPR]));g3.setTransform(1,0,0,1,0,0);g3.imageSmoothingEnabled=false;g3.globalCompositeOperation='destination-in';g3.fillStyle=pat;g3.fillRect(0,0,oc.width,oc.height);g3.globalCompositeOperation='source-over';
    g.imageSmoothingEnabled=false;g.drawImage(oc,0,0,oc.width,oc.height,0,0,W,H)}
   else pxD(g,L,1);g.imageSmoothingEnabled=true}
  else for(const t of L.tiles){if(!t.cv)continue;if(t.x1<vx0||t.x0>vx1||t.y1<vy0||t.y0>vy1)continue;g.drawImage(t.cv,X(t.x0),Y(t.y1),(t.x1-t.x0)*s+.6,(t.y1-t.y0)*s+.6)}}
 if(XF<1&&XFOLD&&XFOLD.meta.W===W&&XFOLD.meta.H===H){const o=place(XFOLD.meta);g.drawImage(XFOLD.cv,o.L,o.T2,o.w,o.hh);g.globalAlpha=XF}
 if(M.sig===camSig&&M.dpr===DPR)g.drawImage(CMPv,M.mx*DPR,M.my*DPR,W*DPR,H*DPR,0,0,W,H);
 else g.drawImage(CMPv,pl.L,pl.T2,pl.w,pl.hh);
 if(tm&&d){const k=Math.min(W,H),q=g.createRadialGradient(W/2,H/2,k*.35,W/2,H/2,Math.hypot(W,H)*.6),t=g.createLinearGradient(0,0,0,220);q.addColorStop(0,'rgba(26,30,36,0)');q.addColorStop(1,'rgba(26,30,36,.5)');t.addColorStop(0,'rgba(140,160,200,.10)');t.addColorStop(1,'rgba(140,160,200,0)');g.globalAlpha=1;g.fillStyle=q;g.fillRect(0,0,W,H);g.fillStyle=t;g.fillRect(0,0,W,220)}
 g.globalAlpha=1;if(LIVEL)lp()};
 if(tm&&still&&!window.__nosc&&XF>=1&&(SA>=.999||!LIVEL)&&M.sig===camSig&&M.dpr===DPR){/* camera at rest: tiles + vignette + overlay flattened into one bitmap, so a still frame is one blit (backdrop fade and game layers stay live on top) */
  const k2=ckey+'|'+camSig+'|'+tl+'|'+M.id;
  if(!SCc||SCc.k!==k2){if(!SCv)SCv=document.createElement('canvas');const pw=Math.round(W*DPR),ph=Math.round(H*DPR);if(SCv.width!==pw||SCv.height!==ph){SCv.width=pw;SCv.height=ph}
   const go2=g,c3=SCv.getContext('2d');c3.setTransform(1,0,0,1,0,0);c3.clearRect(0,0,pw,ph);g=c3;st();try{fg()}finally{g=go2}SCc={k:k2}}
  st();g.drawImage(SCv,0,0,W,H)}
 else fg();
 /* game / selection layers: cheap, drawn every frame on top of the cached map */
 wt();
 if(window.GameWorld)try{window.GameWorld(g,{s,px,NB,P,d})}catch(e){console.error(e)}
 if(selNB>=0){const n=NB[selNB],pu=clamp((performance.now()-selT)/1600,0,1);
  g.fillStyle=P.acc+(pu<1?'30':'1c');g.fill(n.path,'evenodd');g.strokeStyle=P.acc;
  g.globalAlpha=.2;g.lineWidth=9*px;g.stroke(n.path);g.globalAlpha=1;g.lineWidth=2.6*px;g.stroke(n.path);
  if(pu<1){g.globalAlpha=.6*(1-pu);g.lineWidth=(3+18*pu)*px;g.stroke(n.path);g.globalAlpha=1}}
 g.lineCap='round';st();
  if(selPOI>=0){const m=VM.find(v=>v.k==selPOI);if(m){const pu=clamp((performance.now()-selT)/1600,0,1);g.strokeStyle=P.acc;g.globalAlpha=.25;g.lineWidth=8;g.beginPath();g.arc(m.x,m.y,m.r+5,0,6.3);g.stroke();g.globalAlpha=1;g.lineWidth=2.5;g.stroke();if(pu<1){g.globalAlpha=.7*(1-pu);g.lineWidth=3;g.beginPath();g.arc(m.x,m.y,m.r+6+26*pu,0,6.3);g.stroke();g.globalAlpha=1}}}
 if(SITEV&&s>=SITEV.minS)drawSites(g,s,X,Y,vx0,vx1,vy0,vy1,d);
 if(window.GameScreen)try{window.GameScreen(g,{X,Y,s,W,H,P,d})}catch(e){console.error(e)}
 const lv=s<70?'Districts':s<250?'Neighbourhoods':s<550?'Streets':'Stores';
 const rt=`${lv} · ${Math.round(s)} px/km · ${Math.round(fps)} fps${bLoading?' · loading buildings':''}`;if(rt!==RT){RT=rt;$('rd').textContent=rt}}
// ---------- input ----------
const P2=new Map();let pin=null,mv=0,t0=0,tl=0,tp=[0,0],lm=0;
const pm=()=>{const a=[...P2.values()];return{d:Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1])||1,x:(a[0][0]+a[1][0])/2,y:(a[0][1]+a[1][1])/2}};
function inPoly(p,x,y){if(x<p.bb[0]||x>p.bb[2]||y<p.bb[1]||y>p.bb[3])return false;let c=false;for(const r of p.rings){const n=r.length;for(let a=0,b=n-2;a<n;b=a,a+=2){const x0=r[a],y0=r[a+1],x1=r[b],y1=r[b+1];if((y0>y)!=(y1>y)&&x<(x1-x0)*(y-y0)/(y1-y0)+x0)c=!c}}return c}
function tap(px,py){{const gx=V.x+(px-VCX)/V.s,gy=V.y-(py-VCY)/V.s;const nb0=nbAt(gx,gy);if(window.GameTap&&window.GameTap(gx,gy,px,py,FOCUS&&!FOCUS.has(nb0)?-1:nb0)){dirty=true;return}if(FOCUS&&!FOCUS.has(nb0))return}const t=performance.now();if(t-tl<320&&Math.hypot(px-tp[0],py-tp[1])<30){zoomAt(px,py,2.2);tl=0;return}tl=t;tp=[px,py];
 const x=V.x+(px-VCX)/V.s,y=V.y-(py-VCY)/V.s;selNB=-1;selPOI=-1;
 for(const c of CL)if(Math.hypot(c.x-px,c.y-py)<=c.r+4){zoomAt(c.x,c.y,2.6);return}
 let best=1e9;for(const m of VM){const dd=Math.hypot(m.x-px,m.y-py);if(dd<=m.r+6&&dd<best){best=dd;selPOI=m.k}}
 selNB=nbAt(x,y);
 if(pxl()&&V.s<200){let bd=18,bi=-1;for(const i of TINY){const n=NB[i];if(!n||(FOCUS&&!FOCUS.has(i)))continue;const dd=Math.hypot(VCX+(n.lx-V.x)*V.s-px,VCY-(n.ly-V.y)*V.s-py);if(dd<bd){bd=dd;bi=i}}if(bi>=0)selNB=bi}/* Tissot, Dufresne, Holden and Kensington are about 10 art pixels wide: a near miss snaps to the closest */
 const el=$('sel');
 if(selPOI>=0){const p=POI[selPOI];selNB=nbAt(p.x,p.y);el.textContent=`${p.n} · ${CAT[p.c].label} (fictional)${selNB>=0?' · '+NB[selNB].n:''}`}
 else if(selNB>=0){const n=NB[selNB];el.textContent=`${n.n} · ${DN[n.d]} · ${n.pc} stores · ${n.dn.toFixed(0)}/km²${n.hm!=null?` · ${n.hm.toLocaleString()} homes`:''}`}
 else el.textContent='Tap an area to select it';selT=performance.now();if(window.PixTapHook)try{window.PixTapHook(selNB)}catch(e){}
 dirty=true}
cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);P2.set(e.pointerId,[e.clientX,e.clientY]);vel.x=vel.y=0;T.s=V.s;if(P2.size==1){mv=0;t0=performance.now()}else{mv=99;pin=pm()}};
cv.onpointermove=e=>{const o=P2.get(e.pointerId);if(!o)return;const nx=e.clientX,ny=e.clientY;
 if(P2.size==1){const dx=nx-o[0],dy=ny-o[1];mv+=Math.abs(dx)+Math.abs(dy);V.x-=dx/V.s;V.y+=dy/V.s;vel.x=dx*.5+vel.x*.5;vel.y=dy*.5+vel.y*.5;lm=performance.now();P2.set(e.pointerId,[nx,ny])}
 else{P2.set(e.pointerId,[nx,ny]);const q=pm();vel.x=vel.y=0;zoomNow(q.x,q.y,q.d/pin.d);V.x-=(q.x-pin.x)/V.s;V.y+=(q.y-pin.y)/V.s;pin=q}dirty=true};
cv.onpointerup=cv.onpointercancel=e=>{if(!P2.delete(e.pointerId))return;if(P2.size==1)pin=null;
 if(!P2.size&&e.type=='pointerup'){if(mv<8&&performance.now()-t0<450)tap(e.clientX,e.clientY);else if(performance.now()-lm>80)vel.x=vel.y=0}};
cv.addEventListener('wheel',e=>{e.preventDefault();const k=e.deltaMode?16:1;zoomAt(e.clientX,e.clientY,Math.exp(-e.deltaY*k*(e.ctrlKey?.012:.0016)))},{passive:false});
$('zi').onclick=()=>zoomAt(VCX,VCY,1.8);$('zo').onclick=()=>zoomAt(VCX,VCY,1/1.8);$('hm').onclick=()=>window.GameFit?GameFit():fit();
$('lg').onclick=()=>{const p=$('lgp');p.hidden=!p.hidden;$('lg').setAttribute('aria-expanded',!p.hidden)};
$('dn').onclick=()=>setLayer(LAYER?null:(layerOn(lastLayer)?lastLayer:Object.keys(LAYERS).find(layerOn)));
$('th').onclick=()=>{document.documentElement.dataset.theme=dk()?'light':'dark';dirty=true};
addEventListener('resize',rs);
function loop(){pumpTiles();if(STAGE&&ready)stagePump(dk(),PAL);if(FLY){const k=.2;V.x+=(FLY.x-V.x)*k;V.y+=(FLY.y-V.y)*k;if(Math.hypot(FLY.x-V.x,FLY.y-V.y)*V.s<.6)FLY=null;dirty=true}
 if(PX.on&&ST&&ST.pixel){const nw=performance.now();if(nw-lastMv<260||PROG)PX.arm=true;else if(PX.arm){PX.arm=false;let t=snapS(T.s,'nearest');for(const q of window.GameZooms||[])if(q&&Math.abs(Math.log(q/T.s))<Math.abs(Math.log(t/T.s)))t=q;if(Math.abs(t-T.s)>T.s*.004){T.s=t;az=[VCX,VCY];dirty=true}}}
 if(Math.abs(T.s-V.s)>V.s*.002){const wx=V.x+(az[0]-VCX)/V.s,wy=V.y-(az[1]-VCY)/V.s;V.s+=(T.s-V.s)*.22;V.x=wx-(az[0]-VCX)/V.s;V.y=wy+(az[1]-VCY)/V.s;dirty=true}
 if(Math.hypot(vel.x,vel.y)>.15&&!P2.size){V.x-=vel.x/V.s;V.y+=vel.y/V.s;vel.x*=.93;vel.y*=.93;dirty=true}
 if((selNB>=0||selPOI>=0)&&performance.now()-selT<1800)dirty=true;
 if(dirty){dirty=false;draw()}requestAnimationFrame(loop)}
async function load(){
 const r=await fetch((window.MAP_PATHS||{}).mapData||'winnipeg_map_data.json');if(!r.ok)throw new Error('HTTP '+r.status);
 const tot=+r.headers.get('content-length')||1015700,rd=r.body.getReader(),ch=[];let got=0;
 for(;;){const{done,value}=await rd.read();if(done)break;ch.push(value);got+=value.length;$('ldb').style.width=Math.min(100,got/tot*100)+'%';$('ldt').textContent=`Loading the map · ${(got/1e6).toFixed(1)} MB`}
 return JSON.parse(await new Blob(ch).text())}
rs();loop();
try{Promise.all(['700 18px','700 14px','600 12px','500 12px'].map(f=>document.fonts.load(f+' "Archivo Narrow"'))).then(()=>{cmpVer++;dirty=true}).catch(()=>{})}catch(e){}
load().then(D=>{$('ldt').textContent='Drawing the city';const MC=D.meta&&D.meta.city;if(MC&&MC.toLowerCase()!=='winnipeg'){CITYU=MC.toUpperCase();const at=$('at');if(at&&D.meta.attribution)at.innerHTML='© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). Shop names are fictional.'}build(D);ready=true;readyRes();rs();fit();$('ld').hidden=true;window.__map={V,T,NB:()=>NB,DN:()=>DN};loadBIndex();layerUI();fetch('neighbourhoods.json').then(r=>r.ok?r.json():null).then(p=>{if(!p)return;let ok=0;p.neighbourhoods.forEach(o=>{const n=NB[o.id];if(n&&n.n===o.name){n.hm=o.stats.homes.value;const rp=o.stats.stores_per_1000_homes.pct;n.rk2=rp==null?undefined:rp/100;ok++}});HAVE_RATIO=ok>100;layerUI()}).catch(()=>{})}).catch(e=>{$('ldt').textContent='The map data could not be loaded. Reload the page to try again.';$('ldb').style.width='0';console.error(e)});
})();