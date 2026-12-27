# latest reported quarter's profit and sales growth on each signal day, known only after a filing lag (45 days; 60 for a year-end quarter)
import json,glob,numpy as np,pandas as pd
from collections import defaultdict
D=lambda s:int(np.datetime64(s,'D').astype(int))
def table(tags):
    q=defaultdict(dict);y=defaultdict(dict)
    for t in tags[::-1]:                     # the first tag wins
        for f in glob.glob(f'fr/{t}_CY*.json'):
            T=q if 'Q' in f.split('_')[-1] else y
            for c,e,v in json.load(open(f)): T[c][D(e)]=v
    for c in y:
        for e,v in y[c].items():
            p=[x for x in q[c] if e-290<x<e-60]
            if len(p)==3 and not any(abs(x-e)<12 for x in q[c]): q[c][e]=v-sum(q[c][x] for x in p)
    return q
def yoy(q):                                  # {cik: sorted [(known day, end, growth %, or None if the year-ago base was not positive)]}
    out={}
    for c,m in q.items():
        r=[]
        for e in sorted(m):
            o=[x for x in m if abs(e-365-x)<12]
            if o: b=m[o[0]]; r.append((e+60 if e%365.25>330 or e%365.25<5 else e+45,e,(m[e]/b-1)*100 if b>0 else None))
        out[c]=r
    return out
ni=yoy(table(['NetIncomeLoss','ProfitLoss']));rv=yoy(table(['Revenues','RevenueFromContractWithCustomerExcludingAssessedTax','RevenuesNetOfInterestExpense','RevenueFromContractWithCustomerIncludingAssessedTax','SalesRevenueNet']))
K={s:(v if isinstance(v,list) else [v]) for s,v in json.load(open('cik.json')).items()};E=pd.read_pickle('E.pkl');E=E[E['mode']=='close'].copy()
def at(T,s,d):
    b=None
    for c in K.get(s,[]):
        for k,e,g in T.get(c,[]):
            if k<=d and d-e<200 and (b is None or e>b[0]): b=(e,g)
    return b
def lab(b): return 'no data' if b is None else 'from a loss' if b[1] is None else 'down' if b[1]<0 else '0-25' if b[1]<25 else '25-40' if b[1]<40 else '40-100' if b[1]<100 else '100+'
E['np']=[lab(at(ni,s,d)) for s,d in zip(E.sym,E.day)];E['sales']=[lab(at(rv,s,d)) for s,d in zip(E.sym,E.day)];E.to_pickle('G.pkl')
O=['no data','from a loss','down','0-25','25-40','40-100','100+'];pd.set_option('display.width',200)
for c in('np','sales'):
    E[c]=pd.Categorical(E[c],O);print(c);print(E.pivot_table(index=c,columns='kind',values=['ret','ride'],aggfunc='mean',observed=True).round(2).to_string());print(E.pivot_table(index=c,columns='kind',values='ret',aggfunc='size',observed=True).to_string())
hot=E.np.isin(['25-40','40-100','100+'])&E.sales.isin(['25-40','40-100','100+']);cold=~hot&(E.np!='no data')&(E.sales!='no data')
E['can']=np.where(hot,'both 25%+',np.where(cold,'not','?'));E['half']=np.where(E.yr<=2018,'to18','19on')
print(E.groupby(['kind','can','half'])[['ret','ride','x60']].mean().round(2).unstack().to_string());print(E.groupby(['kind','can']).agg(n=('ret','size'),hit20=('exit',lambda x:(x=='target').mean()*100),stop=('exit',lambda x:(x=='stop').mean()*100)).round(1))
r=np.random.default_rng(2)
for k in('base','line','any'):
    X=E[(E.kind==k)&(E.can!='?')];g=X.groupby(['can','mon'])[['ret','ride']].agg(['sum','count']).unstack(0).fillna(0);M=len(g)
    for v in('ret','ride'):
        z=[(lambda s:s[v,'sum','both 25%+']/s[v,'count','both 25%+']-s[v,'sum','not']/s[v,'count','not'])(g.iloc[r.integers(0,M,M)].sum()) for _ in range(800)];print(k,v,'growth minus not',np.percentile(z,[2.5,50,97.5]).round(2))
