import sys,json,os,time;sys.path.insert(0,'../bw-bars');import quarters as Q
from concurrent.futures import ThreadPoolExecutor
os.makedirs('fr',exist_ok=True)
J=[(t,p) for t in('NetIncomeLoss','ProfitLoss')+Q.REV_TAGS for y in range(2009,2027) for p in[f'CY{y}']+[f'CY{y}Q{q}' for q in(1,2,3,4)]]
def g(j):
    f=f'fr/{j[0]}_{j[1]}.json'
    if os.path.exists(f): return
    for k in range(3):
        try: d=Q._sec(f'https://data.sec.gov/api/xbrl/frames/us-gaap/{j[0]}/USD/{j[1]}.json'); json.dump([[x['cik'],x['end'],x['val']] for x in d['data']],open(f,'w')); return
        except Exception as e:
            if getattr(getattr(e,'response',None),'status_code',0)==404: return
            time.sleep(2)
    print('fail',j,flush=True)
with ThreadPoolExecutor(4) as p: list(p.map(g,J))
print('DONE',len(os.listdir('fr')),'of',len(J))
