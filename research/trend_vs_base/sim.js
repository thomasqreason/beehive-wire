// node sim.js <part> <parts>: every signal day of every stock, by the desk's own rules, and what the trade did next
const fs=require('fs'),vm=require('vm');
let A=fs.readFileSync('../bw-bars/templates/markets_analyze.js','utf8').replace('root.BWA = {','root.BWA = { PAT: PAT,');vm.runInThisContext(A);const PAT=globalThis.BWA.PAT;
const D={min_dv:20e6,rs:70,under200:3,offhigh:35,past:10,span:20,drop:5};
// trendlines.py find_line(), limited to the case that matters here: a line not yet broken at bar e
function swings(H){const n=H.length,s=new Uint8Array(n);for(let j=2;j<n-2;j++)s[j]=(H[j]>=H[j-2]&&H[j]>=H[j-1]&&H[j]>=H[j+1]&&H[j]>=H[j+2])?1:0;return s}
function tangent(H,sw,a,lo,hi){let m=-Infinity,k=-1;for(let j=lo;j<=hi;j++)if(sw[j]){const s=(H[j]-H[a])/(j-a);if(s>m){m=s;k=j}}return k<0?null:[m,k]}
function findLine(H,C,sw,e){let best=null;const seen=[];
  for(const lb of[250,120,60]){const lo=Math.max(0,e-lb),hi=e-15;if(hi-lo<10)continue;let a=lo;for(let i=lo;i<=hi;i++)if(H[i]>H[a])a=i;if(seen.includes(a))continue;seen.push(a);
    let f=null;for(let b=Math.max(a+10,e-9);b<=e;b++){const t=tangent(H,sw,a,a+5,b-3);if(!t||t[0]>=0)continue;const L=i=>H[a]+t[0]*(i-a);if(C[b-1]<=L(b-1)&&C[b]>L(b)&&C[e]>L(e))f={a,touch:t[1],slope:t[0],broke:e+1-b}}
    const t=tangent(H,sw,a,a+5,e-2);if(t&&t[0]<0&&C[e]<=H[a]+t[0]*(e-a))f={a,touch:t[1],slope:t[0],broke:0};
    if(!f)continue;const span=e+1-f.a,lt=H[a]+f.slope*(e+1-a);if(span<D.span||f.touch-a<8||(H[a]-lt)/H[a]*100<D.drop||lt<=0)continue;f.span=span;
    if(!best||(f.broke>0)>(best.broke>0)||((f.broke>0)===(best.broke>0)&&span>best.span))best=f}
  return best}
// the trade: 8% stop, 20% target, 60 sessions; a day that touches both counts as the stop
function trade(B,i,p,first){const{o,h,l,c}=B,n=c.length,S=p*.92,T=p*1.2;for(let k=first;k<=i+60;k++){if(k>=n)return null;if(k===i){if(c[k]<=S)return[-8,'stop',0];continue}
    if(l[k]<=S)return[(Math.min(o[k],S)/p-1)*100,'stop',k-i];if(h[k]>=T)return[(Math.max(o[k],T)/p-1)*100,'target',k-i]}return[(c[i+60]/p-1)*100,'time',60]}
// second selling rule: 8% stop, then ride it until a close under the 50-day line (250 sessions at most)
function ride(B,s50,i,p){const{o,l,c}=B,S=p*.92;let up=false;for(let k=i+1;k<=i+250;k++){if(k>=c.length)return'';if(l[k]<=S)return((Math.min(o[k],S)/p-1)*100).toFixed(2);if(c[k]>s50[k])up=true;else if(up)return((c[k]/p-1)*100).toFixed(2)}return((c[i+250]/p-1)*100).toFixed(2)}
module.exports={findLine,swings,PAT,trade};
if(require.main===module){
const[part,parts]=process.argv.slice(2).map(Number),idx=JSON.parse(fs.readFileSync('idx.json')),fd=fs.openSync('all.bin','r');
function load(s){const[off,n]=idx[s],b=Buffer.alloc(n*7*8);fs.readSync(fd,b,0,b.length,off*8);const f=new Float64Array(b.buffer,b.byteOffset,n*7),g=k=>Array.from(f.subarray(k*n,(k+1)*n));return{d:g(0),o:g(1),h:g(2),l:g(3),c:g(4),v:g(5),rs:g(6)}}
const spy=load('SPY'),sp=new Map(spy.d.map((d,i)=>[d,i])),out=fs.createWriteStream(`ev${part}.csv`),syms=Object.keys(idx).filter(s=>s!=='SPY').filter((_,i)=>i%parts===part);
let seed=part+1;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
const sma=(x,n)=>{const r=new Float64Array(x.length).fill(NaN);let s=0;for(let i=0;i<x.length;i++){s+=x[i];if(i>=n)s-=x[i-n];if(i>=n-1)r[i]=s/n}return r};
const s50s=sma(spy.c,50),s200s=sma(spy.c,200);
for(const sym of syms){const B=load(sym),{d,h:H,l:L,c:C,v:V,rs}=B,n=C.length;if(n<300)continue;const sw=swings(H),s200=sma(C,200),s50=sma(C,50),dv=sma(C.map((x,i)=>x*V[i]),50);
  const vol=t=>{let z=0;for(let k=t-20;k<t;k++)z+=(H[k]-L[k])/C[k];return(z*5).toFixed(2)};let bad=-999;const busy={};
  for(let t=253;t<n;t++){const e=t-1;if(C[t]/C[e]>2.5||C[t]/C[e]<.35)bad=t;if(t-bad<260)continue;
    if(!(dv[e]>=D.min_dv)||rs[e]<D.rs)continue;let hi=0;for(let k=e-251;k<=e;k++)if(H[k]>hi)hi=H[k];
    const emit=(kind,p,mode,x)=>{const key=kind+mode;if((busy[key]||0)>t)return;const r=trade(B,t,p,mode==='close'?t+1:t);if(!r){return}busy[key]=t+Math.max(1,r[2]);const j=sp.get(d[t]);if(j==null)return;
      const f=k=>t+k<n&&j+k<spy.c.length?((C[t+k]/p-1)*100).toFixed(2)+','+((C[t+k]/p-spy.c[j+k]/spy.c[j])*100).toFixed(2):',';
      out.write([sym,d[t],kind,mode,p.toFixed(4),r[0].toFixed(2),r[1],r[2],f(20),f(60),rs[e],((p/hi-1)*100).toFixed(1),((p/s50[e]-1)*100).toFixed(1),spy.c[j]>s50s[j]?1:0,spy.c[j]>s200s[j]?1:0,...x,ride(B,s50,t,p),vol(t),((C[e]/C[e-63]-1)*100).toFixed(1)].join(',')+'\n')};
    const okT=p=>p>=s200[e]*(1-D.under200/100)&&(1-p/hi)*100<=D.offhigh;
    if(okT(C[t])&&rnd()<.03)emit('any','' ||C[t],'close',['','','','']);
    let base=null,near=false;for(let k=e-1;k>=Math.max(0,e-320);k--)if(H[k]>=C[e]&&H[k]<H[t]){near=true;break}
    let pivot=null;
    if(near){base=PAT.best(H,L,C,e);if(base&&base.breakout==null&&C[e]>=base.pivot*.85)pivot=base.pivot}
    if(pivot){const x=[base.kind,base.quality,base.depth,e-base.rim];
      if(C[t]>pivot&&C[t]<=pivot*1.05)emit('base',C[t],'close',x);
      if(H[t]>pivot*1.001&&B.o[t]<=pivot*1.05)emit('base',Math.max(B.o[t],pivot*1.001),'touch',x)}
    const ln=findLine(H,C,sw,e);if(ln&&ln.broke===0){const lt=H[ln.a]+ln.slope*(t-ln.a);
      if(H[t]>lt){let b2=near?base:PAT.best(H,L,C,e);const x=['line',b2&&b2.breakout==null?((b2.pivot/lt-1)*100).toFixed(1):'',ln.span,b2&&b2.breakout==null?b2.kind:'none'];
        if(C[t]>lt&&C[t]<=lt*1.05&&okT(C[t]))emit('line',C[t],'close',x);
        const p=Math.max(B.o[t],lt*1.001);if(H[t]>=p&&p<=lt*1.05&&okT(p))emit('line',p,'touch',x)}}
  }}
out.end()}
