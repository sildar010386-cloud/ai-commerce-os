"""real cloth simulation: garments dropped into the basket -> pile.json"""
import bpy,math,json,random
bpy.ops.wm.read_factory_settings(use_empty=True);S=bpy.context.scene;S.frame_end=75
def col(o,t=.012):
    m=o.modifiers.new('c','COLLISION');o.collision.thickness_outer=t;o.collision.cloth_friction=30
bpy.ops.mesh.primitive_uv_sphere_add(radius=1,location=(0,0,.36));o=bpy.context.object;o.scale=(.2,.2,.22);bpy.ops.object.transform_apply(location=False);col(o)
bpy.ops.mesh.primitive_torus_add(major_radius=.265,minor_radius=.02,location=(0,0,.42),major_segments=40,minor_segments=8);col(bpy.context.object)
V=[];F=[];PT=[]
def shirt(z,x,y,rot,sc):
    n=40;idx={};c,q=math.cos(rot),math.sin(rot);b0=len(V)
    ins=lambda a,b:(abs(a)<.26 and -.42<b<.36) or (abs(a)<.55 and .12<b+abs(a)*.25<.36)
    def g(i,j):
        if (i,j) not in idx:
            a=(i/n-.5)*1.12*sc;b=(j/n-.5)*sc;idx[i,j]=len(V);V.append((x+a*c-b*q,y+a*q+b*c,z+.02*math.sin(a*14+z*7)*math.cos(b*12)+.12*a))
        return idx[i,j]
    f0=len(F)
    for i in range(n):
        for j in range(n):
            if ins(((i+.5)/n-.5)*1.12,(j+.5)/n-.5):F.append((g(i,j),g(i+1,j),g(i+1,j+1),g(i,j+1)))
    PT.append((b0,len(V),f0,len(F)))
shirt(.75,.02,0,.4,.8);shirt(.95,-.04,-.03,2.2,.78);shirt(1.15,.04,.02,3.9,.75)
me=bpy.data.meshes.new('c');me.from_pydata(V,[],F);o=bpy.data.objects.new('c',me);bpy.context.collection.objects.link(o)
c=o.modifiers.new('cl','CLOTH');s=c.settings;s.quality=8;s.mass=.2;s.tension_stiffness=15;s.compression_stiffness=15;s.shear_stiffness=5;s.bending_stiffness=.1;s.air_damping=2
k=c.collision_settings;k.use_self_collision=True;k.self_distance_min=.008;k.distance_min=.01;k.collision_quality=4
c.point_cache.frame_end=60
for f in range(1,61): S.frame_set(f)
e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();X=[list(p.co) for p in m.vertices]
out=[dict(v=X[a:b],f=[[i-a for i in q] for q in F[c_:d]]) for a,b,c_,d in PT]
json.dump(out,open('pile.json','w'));print([(round(min(q[2] for q in k['v']),2),round(max(q[2] for q in k['v']),2),round(max(abs(q[0]) for q in k['v']),2)) for k in out])
