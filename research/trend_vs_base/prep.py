# one binary per study: per stock d,o,h,l,c,v,rs (RS rank 1-99 among the stocks trading that day, the desk's formula)
import os,json,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
X={f[:-4]:np.load('px/'+f) for f in os.listdir('px')}; spy=X.pop('SPY')
C=pd.DataFrame({s:pd.Series(a[:,4],index=a[:,0].astype(int)) for s,a in X.items()}).reindex(spy[:,0].astype(int))
n=C.notna().cumsum(); num=0
for w,a,b in((3,26,1),(2,64,26),(1,127,64),(1,190,127),(.5,253,190)):   # end/c[n-a]-1, c[n-1] is today
    num=num+(w*(C.shift(b-1)/C.shift(a-1)-1)).fillna(0)
num=num.where(C.notna()&(n>=30)); R=(num.rank(axis=1,pct=True)*99).clip(1,99).round()
idx={};off=0
with open('all.bin','wb') as f:
    for s,a in X.items():
        a=a[np.isin(a[:,0].astype(int),R.index.values)]
        m=np.column_stack([a,R[s].reindex(a[:,0].astype(int)).fillna(0).to_numpy()]).T.astype('<f8')
        idx[s]=[off,m.shape[1]]; f.write(m.tobytes()); off+=m.size
    m=np.column_stack([spy,np.zeros(len(spy))]).T.astype('<f8'); idx['SPY']=[off,m.shape[1]]; f.write(m.tobytes())
json.dump(idx,open('idx.json','w')); print(len(idx),off*8/1e6,'MB')
