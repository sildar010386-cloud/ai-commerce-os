"""dress shirt on a hanger, real cloth simulation -> shirt.json (front/back shell, sleeves hanging)"""
import bpy,math,json,random
from mathutils import Vector
random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True);S=bpy.context.scene
# half outline (x>=0), z up, metres: neck -> shoulder -> sleeve -> armpit -> hem
half=[(.07,.0),(.235,-.065),(.40,-.40),(.455,-.60),(.355,-.635),(.29,-.44),(.235,-.27),(.245,-.55),(.25,-.80),(.13,-.845),(0,-.83)]
P=[(x,z) for x,z in half]+[(-x,z) for x,z in reversed(half[:-1])]+[(0,-.028)]
def inside(x,z):
    c=False;n=len(P)
    for i in range(n):
        (x1,z1),(x2,z2)=P[i],P[i-1]
        if (z1>z)!=(z2>z) and x<(x2-x1)*(z-z1)/(z2-z1)+x1:c=not c
    return c
def edge(x,z):
    d=9
    for i in range(len(P)):
        a,b=Vector(P[i]),Vector(P[i-1]);t=max(0,min(1,(Vector((x,z))-a).dot(b-a)/max(1e-9,(b-a).length_squared)));d=min(d,((a+(b-a)*t)-Vector((x,z))).length)
    return d
h=.0125;V=[];F=[];idx={}
nx=int(.5/h);nz=int(.9/h)
cells=[(i,j) for i in range(-nx,nx) for j in range(-nz,3) if inside((i+.5)*h,(j+.5)*h)]
cs=set(cells)
def bnd(i,j): return not all((a,b) in cs for a,b in ((i,j),(i-1,j),(i,j-1),(i-1,j-1)))
def g(i,j,s):
    b=bnd(i,j);k=(i,j,0 if b else s)
    if k not in idx:
        x,z=i*h,j*h;d=0 if b else min(.045,.55*math.sqrt(max(0,edge(x,z))*.06))
        idx[k]=len(V);V.append((x,s*d if not b else 0,z))
    return idx[k]
for i,j in cells:
    F.append((g(i,j,-1),g(i+1,j,-1),g(i+1,j+1,-1),g(i,j+1,-1)));F.append((g(i,j,1),g(i,j+1,1),g(i+1,j+1,1),g(i+1,j,1)))
# open hem: drop nothing, the hem stays closed but out of sight
me=bpy.data.meshes.new('s');me.from_pydata(V,[],F);o=bpy.data.objects.new('s',me);bpy.context.collection.objects.link(o)
# crumple the rest pose a little so that folds are irregular
for v in me.vertices:
    x,y,z=v.co;v.co.y+=.008*math.sin(31*x+17*z)+.007*math.sin(23*z-29*x+2)+.006*math.sin(47*x*z+11*z)
vg=o.vertex_groups.new(name='pin');vg.add([i for i,v in enumerate(V) if v[2]>-.012-.40*max(0,abs(v[0])-.05) and abs(v[0])<.2],1,'REPLACE')
c=o.modifiers.new('cl','CLOTH');s=c.settings;s.quality=8;s.mass=.18;s.tension_stiffness=12;s.compression_stiffness=8;s.shear_stiffness=4;s.bending_stiffness=.16;s.air_damping=3;s.vertex_group_mass='pin';s.shrink_min=-.05
s.use_pressure=True;s.uniform_pressure_force=.18
k=c.collision_settings;k.use_self_collision=True;k.self_distance_min=.004;k.collision_quality=3
c.point_cache.frame_end=45
for f in range(1,46): S.frame_set(f)
m=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh();X=[[round(q,5) for q in p.co] for p in m.vertices]
json.dump(dict(v=X,f=F,r=V),open('shirt.json','w'));print(len(X),[ (round(min(q[a] for q in X),2),round(max(q[a] for q in X),2)) for a in range(3)])
