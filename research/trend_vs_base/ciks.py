import sys,json,os,time;sys.path.insert(0,'../bw-bars');import quarters as Q
from concurrent.futures import ThreadPoolExecutor
b=json.load(open('../bw-bars/data/markets/quarters.json'));M={s:v['cik'] for s,v in b.items() if v.get('cik')}
S=[f[:-4] for f in os.listdir('px') if f[:-4] not in M and f!='SPY.npy'];t=time.time();bad=[]
def g(s):
    for k in range(2):
        try: return s,Q.find_ciks(s)
        except Exception as e: time.sleep(3)
    bad.append(s); return s,[]
with ThreadPoolExecutor(6) as p:
    for i,(s,c) in enumerate(p.map(g,S)):
        if c: M[s]=c
        if i%200==0: print(i,len(S),round(time.time()-t),flush=True); json.dump(M,open('cik.json','w'))
json.dump(M,open('cik.json','w'));print('DONE',len(M),'failed',len(bad))
