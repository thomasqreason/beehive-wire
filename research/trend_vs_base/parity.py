import sys,json,os,random,subprocess,numpy as np;sys.path.insert(0,'../bw-bars');import trendlines as T,patterns as P,inspect
print([n for n,_ in inspect.getmembers(P,inspect.isfunction)]);print(inspect.signature(P.best) if hasattr(P,'best') else '')
random.seed(4);fs=sorted(os.listdir('px'));J=[]
for f in random.sample(fs,min(40,len(fs))):
    a=np.load('px/'+f)
    if len(a)<400: continue
    H,L,C=a[:,2],a[:,3],a[:,4]
    for e in random.sample(range(260,len(a)),12):
        ln=T.find_line(H[:e+1],C[:e+1],e); J.append([f,e,[ln['a'],ln['touch'],ln['broke']] if ln else None])
json.dump(J,open('par.json','w'))
js='''const fs=require('fs'),S=require('./sim.js');const J=JSON.parse(fs.readFileSync('par.json'));let bad=0,n=0;
for(const[f,e,w]of J){const b=fs.readFileSync('px/'+f),h=b.readUInt16LE(8)+10,hd=b.toString('latin1',10,h),F=/fortran_order': True/.test(hd),N=+/shape': \\((\\d+)/.exec(hd)[1],x=new Float64Array(b.buffer.slice(b.byteOffset+h)),g=k=>Array.from({length:e+1},(_,i)=>F?x[k*N+i]:x[i*6+k]);
const H=g(2),C=g(4),r=S.findLine(H,C,S.swings(H),e),q=r?[r.a,r.touch,r.broke]:null;n++;if(JSON.stringify(q)!==JSON.stringify(w)){bad++;if(bad<4)console.log(f,e,q,w)}}console.log('checked',n,'mismatch',bad)'''
open('par.js','w').write(js);print(subprocess.run(['node','par.js'],capture_output=True,text=True))
