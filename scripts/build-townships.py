"""Generate compact map paths and a shared-border graph from pinned taiwan-atlas.
Usage: npm pack taiwan-atlas@2021.9.20; tar -xzf <tarball> package/towns-10t.json
       python scripts/build-townships.py package/towns-10t.json
No population values are claimed as actual local census data: county totals and
neutral defenses are divided evenly, preserving their totals for the sandbox.
"""
import collections, json, math, pathlib, sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
data=ROOT/'src/data'
source=json.load(open(sys.argv[1],encoding='utf-8'))
counties=json.load(open(data/'counties.json',encoding='utf-8'))
by_name={c['name']:c for c in counties}
by_id={c['id']:c for c in counties}
fix=lambda s:s.replace('台','臺')
sx,sy=source['transform']['scale']; tx,ty=source['transform']['translate']
decoded=[]
for arc in source['arcs']:
    x=y=0; pts=[]
    for dx,dy in arc:
        x+=dx;y+=dy;pts.append((tx+x*sx,ty+y*sy))
    decoded.append(pts)

def indexes(v):
    if isinstance(v,int):yield v if v>=0 else ~v
    else:
        for a in v:yield from indexes(a)

def ring(indices):
    result=[]
    for arc in indices:
        pts=decoded[arc] if arc>=0 else decoded[~arc][::-1]
        result.extend(pts if not result else pts[1:])
    return result

def polygons(g):
    nested=g['arcs'] if g['type']=='MultiPolygon' else [g['arcs']]
    return [[ring(r) for r in p] for p in nested]

def simplify(pts,tolerance=.00025):
    # Apply only to already decoded shared arcs, never to each polygon separately.
    if len(pts)<4:return pts
    a,b=pts[0],pts[-1]; vx,vy=b[0]-a[0],b[1]-a[1]; vv=vx*vx+vy*vy
    ds=[]
    for x,y in pts[1:-1]:
        t=max(0,min(1,((x-a[0])*vx+(y-a[1])*vy)/vv)) if vv else 0
        ds.append((x-a[0]-t*vx)**2+(y-a[1]-t*vy)**2)
    m=max(ds)
    if m<=tolerance*tolerance:return [a,b] if a!=b else pts
    i=ds.index(m)+1
    return simplify(pts[:i+1],tolerance)[:-1]+simplify(pts[i:],tolerance)

# adjacency derived BEFORE simplifying any arcs. Point contacts are not borders.
towns=source['objects']['towns']['geometries']
assert len(towns)==368
groups=collections.defaultdict(list); used=collections.defaultdict(set)
for g in towns:
    p=g['properties']; pid=by_name[fix(p['COUNTYNAME'])]['id']; ident='t-'+p['TOWNCODE']
    groups[pid].append((ident,fix(p['TOWNNAME']),g))
    for a in indexes(g['arcs']):
        if len(set(decoded[a]))>1:used[a].add(ident)
neighbors=collections.defaultdict(set)
for ids in used.values():
    for ident in ids:neighbors[ident].update(ids-{ident})

decoded=[simplify(a) for a in decoded]
county_geo={by_name[fix(g['properties']['COUNTYNAME'])]['id']:polygons(g) for g in source['objects']['counties']['geometries']}
centers={'lienchiang':(90,170),'kinmen':(90,306),'penghu':(90,442)}
def project(pid,pt):
    x,y=pt
    if pid in centers:
        (cx,cy,scale)=insets[pid]; ox,oy=centers[pid]
        return (ox+(x-cx)*scale,oy-(y-cy)*scale)
    return (200+(x-120)*169,58+(25.36-y)*185)
insets={}
for pid in centers:
    pts=[a for p in county_geo[pid] for r in p for a in r]; xs,ys=zip(*pts)
    l,r,b,t=min(xs),max(xs),min(ys),max(ys)
    insets[pid]=((l+r)/2,(b+t)/2,min(87/max(.001,r-l),67/max(.001,t-b)))
def shape(pid,poly):
    polys=[[[project(pid,pt) for pt in r] for r in p if len(r)>2] for p in poly]
    def area(r):return abs(sum(x*y1-x1*y for (x,y),(x1,y1) in zip(r,r[1:]+r[:1]))/2)
    rings=[r for p in polys for r in p]; largest=max(rings,key=area)
    cross=[x*y1-x1*y for (x,y),(x1,y1) in zip(largest,largest[1:]+largest[:1])]
    a=sum(cross)
    if abs(a)>1e-9:
        pairs=list(zip(largest,largest[1:]+largest[:1]))
        center=[sum((p[0]+q[0])*k for (p,q),k in zip(pairs,cross))/(3*a),sum((p[1]+q[1])*k for (p,q),k in zip(pairs,cross))/(3*a)]
    else:center=list(largest[0])
    return {'center':[round(v,2) for v in center]}
metadata=[]; shapes=[]; outlines=[]
for c in counties:
    children=sorted(groups[c['id']]); n=len(children)
    assert n>0
    g=next(g for g in source['objects']['counties']['geometries'] if fix(g['properties']['COUNTYNAME'])==c['name'])
    outlines.append({'id':c['id'],'parent':c['id'],'polygons':g['arcs'] if g['type']=='MultiPolygon' else [g['arcs']],**shape(c['id'],county_geo[c['id']])})
    for i,(ident,name,g) in enumerate(children):
        # Round remainder deterministically by ascending MOI town code.
        def split(v):return v//n+int(i<v%n)
        metadata.append(dict(id=ident,name=name,level='township',parent_id=c['id'],parent_name=c['name'],population=split(c['population']),population_estimated=True,initial_defense=split(c['initial_defense']),owner=None,current_defense=split(c['initial_defense']),neighbors=sorted(neighbors[ident])))
        shapes.append({'id':ident,'parent':c['id'],'polygons':g['arcs'] if g['type']=='MultiPolygon' else [g['arcs']],**shape(c['id'],polygons(g))})
assert len(metadata)==len(shapes)==368
assert sum(len(m['neighbors']) for m in metadata)==1920
def delta(pts):
    result=[]; x=y=0
    for lon,lat in pts:
        nx,ny=round(lon*100000),round(lat*100000);result.append([nx-x,ny-y]);x,y=nx,ny
    return result
for name,obj in [('townships.json',metadata),('township-shapes.json',{'arcs':[delta(a) for a in decoded],'insets':insets,'towns':shapes,'counties':outlines})]:
    (data/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
print('368 townships,',sum(len(m['neighbors']) for m in metadata)//2,'shared borders,',len([m for m in metadata if not m['neighbors']]),'islands without land neighbors')
