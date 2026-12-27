import pandas as pd,numpy as np,glob
c=['sym','day','kind','mode','p','ret','exit','held','r20','x20','r60','x60','rs','offhi','vs50','spy50','spy200','a','b','c','d','ride','vol','m3']
E=pd.concat([pd.read_csv(f,names=c,low_memory=False) for f in glob.glob('ev*.csv')]);E['date']=pd.to_datetime(E.day,unit='D');E['yr']=E.date.dt.year;E['mon']=E.date.dt.to_period('M').astype(str)
E.to_pickle('E.pkl')
def row(x): return pd.Series(dict(n=len(x),avg=x.ret.mean(),mid=x.ret.median(),win=(x.ret>0).mean()*100,hit20=(x.exit=='target').mean()*100,stop8=(x.exit=='stop').mean()*100,held=x.held.mean(),x20=x.x20.mean(),x60=x.x60.mean()))
pd.set_option('display.width',200);T=lambda d,k:print(d.groupby(k,observed=True).apply(row,include_groups=False).round(2).to_string(),'\n')
T(E,['mode','kind'])
Q=E[E['mode']=='close'];T(Q,['kind','spy50'])
# difference with a month-by-month bootstrap (signals bunch up in the same weeks)
g=Q.groupby(['kind','mon']).ret.agg(['sum','count']).unstack(0).fillna(0);rng=np.random.default_rng(1);M=len(g)
def d(a,b):
    r=[]
    for _ in range(3000):
        s=g.iloc[rng.integers(0,M,M)].sum();r.append(s['sum',a]/s['count',a]-s['sum',b]/s['count',b])
    print(a,'minus',b,'95% range',np.percentile(r,[2.5,50,97.5]).round(2))
d('base','line');d('base','any');d('line','any')
print(Q.pivot_table(index='yr',columns='kind',values='ret',aggfunc=['mean','count']).round(2).to_string())
