import pandas as pd,numpy as np
E=pd.read_pickle('E.pkl');E=E[E['mode']=='close']
print('ride rule:');print(E.groupby('kind').ride.agg(['size','mean','median',lambda x:(x>0).mean()*100,lambda x:(x>=50).mean()*100]).round(2).to_string())
print(E.assign(h=np.where(E.yr<=2018,'to18','19on')).groupby(['kind','h']).ride.mean().round(2).to_string())
g=E.groupby(['kind','mon']).ride.agg(['sum','count']).unstack(0).fillna(0);r=np.random.default_rng(1);M=len(g)
for a,b in(('line','base'),('line','any'),('base','any')):
    z=[(lambda s:s['sum',a]/s['count',a]-s['sum',b]/s['count',b])(g.iloc[r.integers(0,M,M)].sum()) for _ in range(1500)];print(a,'-',b,np.percentile(z,[2.5,50,97.5]).round(2))
# can a score be built? fit on one half of history, judge on the other, both ways
for kind in('line','base'):
    X=E[E.kind==kind].copy();X['tp']=pd.to_numeric(X.b,errors='coerce') if kind=='line' else pd.to_numeric(X.b);X['tpn']=X.tp.isna()*1.;X['c']=pd.to_numeric(X.c)
    F=['rs','offhi','vs50','spy50','spy200','vol','m3','tp','tpn','c'];X[F]=X[F].astype(float).fillna(0);X=X.dropna(subset=['ret'])
    Z=X[F].clip(X[F].quantile(.01),X[F].quantile(.99),axis=1);Z=(Z-Z.mean())/Z.std().replace(0,1);Z=np.column_stack([np.ones(len(Z)),Z,Z.rs**2,Z.offhi**2,Z.vol**2,Z.rs*Z.spy50])
    A=Z;w=np.linalg.solve(A.T@A+300*np.eye(A.shape[1]),A.T@X.ret);print(kind,'same years (sanity):',X.groupby(pd.qcut(A@w,5,labels=False)).ret.mean().round(2).tolist())
    for nm,tr in(('fit to 2018, judged 2019-26',X.yr<=2018),('fit 2019-26, judged to 2018',X.yr>2018)):
        tr=tr.to_numpy();A=Z[tr];w=np.linalg.solve(A.T@A+300*np.eye(A.shape[1]),A.T@X.ret[tr]);p=Z[~tr]@w;q=pd.qcut(p,5,labels=False);o=X[~tr]
        print(kind,nm,'worst to best fifth:',o.groupby(q).ret.mean().round(2).tolist(),'ride',o.groupby(q).ride.mean().round(2).tolist())
