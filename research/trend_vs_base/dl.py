import json,time,os,numpy as np,pandas as pd,yfinance as yf
S=sorted(set(json.load(open('../bw-bars/data/markets/broad_universe.json'))['symbols'])|{'SPY'})
t0=time.time()
for rnd in range(3):
    todo=[s for s in S if not os.path.exists(f'px/{s}.npy')]
    if not todo: break
    for i in range(0,len(todo),80):
        part=todo[i:i+80]
        try: df=yf.download(part,start='2009-06-01',end='2026-12-26',interval='1d',group_by='ticker',auto_adjust=False,threads=8,progress=False,timeout=30)
        except Exception as e: print('fail',part[0],e,flush=True); time.sleep(10); continue
        for s in part:
            try: d=df[s].dropna(subset=['Open','High','Low','Close'])
            except KeyError: continue
            if len(d)<60: continue
            day=d.index.values.astype('datetime64[D]').astype(int)
            np.save(f'px/{s}.npy',np.column_stack([day]+[d[k].to_numpy(float) for k in('Open','High','Low','Close','Volume')]))
        print(rnd,i+len(part),len(todo),round(time.time()-t0),flush=True); time.sleep(1)
print('DONE',len(os.listdir('px')),'of',len(S),round(time.time()-t0))
