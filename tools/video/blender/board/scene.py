"""3D hook «От меня ушла гладильная доска»: a living ironing board walks out and slams the door.
python scene.py OUTDIR PERCENT SAMPLES FRAMES(e.g. 1-96 or 1,20,44) [blur]"""
import bpy, math, random, sys, time, os
from mathutils import Vector, Matrix, Quaternion
HERE = os.path.dirname(os.path.abspath(__file__))
OUT, PCT, SPP, FR = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
BLUR = len(sys.argv) > 5
MODE = os.environ.get('MODE', 'hook')      # hook | shirt | peek | back | tree
N = dict(hook=96, shirt=66, peek=60, back=116, tree=80)[MODE]
NEW = MODE in ('back', 'tree')
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
C = bpy.context.collection


# ---------- helpers
def mat(name, col=(.8, .8, .8), rough=.5, metal=0, img=None, scale=(1, 1), bump=0, bscale=60, sheen=0, coat=0, emit=0, sss=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal; b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Subsurface Weight'].default_value = sss
    if emit:
        b.inputs['Emission Color'].default_value = (*col, 1); b.inputs['Emission Strength'].default_value = emit
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{HERE}/tex/{img}')
        u = nt.nodes.new('ShaderNodeUVMap'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (*scale, 1)
        nt.links.new(u.outputs[0], mp.inputs[0]); nt.links.new(mp.outputs[0], t.inputs[0]); nt.links.new(t.outputs[0], b.inputs['Base Color'])
    if bump:
        tc = nt.nodes.new('ShaderNodeTexCoord'); n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = bscale
        bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = .01
        nt.links.new(tc.outputs['Object'], n.inputs['Vector']); nt.links.new(n.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    return m


def obj(name, verts, faces, m, uv=None, smooth=True, parent=None, sub=0):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    if uv:
        l = me.uv_layers.new(name='UVMap')
        for lp in me.loops: l.data[lp.index].uv = uv(verts[lp.vertex_index])
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    o = bpy.data.objects.new(name, me); C.objects.link(o); me.materials.append(m)
    if sub:
        s = o.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = sub
    if parent: o.parent = parent
    return o


def box(name, size, loc, m, parent=None, bevel=.01, uv=None):
    x, y, z = [s / 2 for s in size]
    v = [(a, b, c) for a in (-x, x) for b in (-y, y) for c in (-z, z)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = obj(name, v, f, m, uv, smooth=False, parent=parent); o.location = loc
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 4
        o.data.polygons.foreach_set('use_smooth', [True] * 6)
        o.modifiers.new('w', 'WEIGHTED_NORMAL')
    return o


def ell(name, r, loc, m, parent=None, seg=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1)
    o = bpy.context.object; o.name = name; o.scale = r; o.location = loc; o.data.materials.append(m)
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); o.parent = parent
    return o


def tube(name, r, length, m, parent=None):
    """cylinder from the origin along +Z with round ends"""
    v, f, seg = [], [], 16
    prof = [(0.0, -r)] + [(r * math.cos(a), r * math.sin(a)) for a in (-1.1, -.55, 0)] + [(r * math.cos(a), length + r * math.sin(a)) for a in (0, .55, 1.1)] + [(0.0, length + r)]
    for R, z in prof: v += [(R * math.cos(2 * math.pi * i / seg), R * math.sin(2 * math.pi * i / seg), z) for i in range(seg)]
    for k in range(len(prof) - 1):
        f += [(k * seg + i, k * seg + (i + 1) % seg, (k + 1) * seg + (i + 1) % seg, (k + 1) * seg + i) for i in range(seg)]
    return obj(name, v, f, m, parent=parent)


def curve(name, pts, r, m, parent=None, cyclic=False):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 4; cu.use_fill_caps = True
    s = cu.splines.new('NURBS'); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    s.use_endpoint_u = not cyclic; s.use_cyclic_u = cyclic; s.order_u = 3; s.resolution_u = 10
    o = bpy.data.objects.new(name, cu); C.objects.link(o); cu.materials.append(m); o.parent = parent
    return o


def empty(name, parent=None, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); C.objects.link(o); o.parent = parent; o.location = loc
    return o


def light(kind, loc, target, energy, col, size=1):
    l = bpy.data.lights.new('L', kind); l.energy = energy; l.color = col
    if kind == 'AREA': l.size = size
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new('L', l); C.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o


def lathe(name, prof, m, seg=28, parent=None, mod=None, sub=1):
    v, f = [], []
    for j, (r, z) in enumerate(prof):
        for i in range(seg):
            a = 2 * math.pi * i / seg; rs, dz = mod(i, a, j) if mod else (1, 0)
            v.append((r * rs * math.cos(a), r * rs * math.sin(a), z + dz))
    for j in range(len(prof) - 1):
        for i in range(seg): f.append((j * seg + i, j * seg + (i + 1) % seg, (j + 1) * seg + (i + 1) % seg, (j + 1) * seg + i))
    return obj(name, v, f, m, parent=parent, sub=sub)


def sweep(name, pts, rx, ry, m, parent=None, seg=18, sub=1):
    n = len(pts); v, f = [], []
    for i, p in enumerate(pts):
        p = Vector(p); t = (Vector(pts[min(i + 1, n - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        u = t.cross(Vector((0, 1, 0))).normalized(); w = Vector((0, 1, 0))
        for k in range(seg):
            a = 2 * math.pi * k / seg; v.append(tuple(p + u * (rx[i] * math.cos(a)) + w * (ry[i] * math.sin(a))))
    for i in range(n - 1):
        for k in range(seg): f.append((i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k))
    f += [tuple(reversed(range(seg))), tuple((n - 1) * seg + k for k in range(seg))]
    return obj(name, v, f, m, parent=parent, sub=sub)


def orient(name, parent, loc, d):
    d = Vector(d).normalized(); e = empty(name, parent, loc); e.rotation_mode = 'QUATERNION'
    e.rotation_quaternion = d.to_track_quat('Z', 'X' if abs(d.y) > .9 else 'Y'); return e


ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(max(0, min(1, (x - a) / (b - a))))
lerp = lambda a, b, t: a + (b - a) * t


def T(f, pts):
    """smooth interpolation through (frame, value) points"""
    if f <= pts[0][0]: return pts[0][1]
    for (a, va), (b, vb) in zip(pts, pts[1:]):
        if f <= b: return lerp(va, vb, ss(a, b, f))
    return pts[-1][1]


def blinkm(f, cs, w=1.6): return max([max(0, 1 - abs(f - c) / w) for c in cs] or [0])

# ---------- materials
M = dict(
    cover=mat('cover', img='cover.png', rough=.85, sheen=.3, bump=.35, bscale=26), steel=mat('steel', (.78, .8, .83), .22, 1),
    rim=mat('rim', (.93, .9, .82), .8, bump=.2, bscale=90), white=mat('eye', (.95, .95, .93), .12, coat=1), iris=mat('iris', (.16, .07, .025), .2, coat=1),
    black=mat('black', (.006, .006, .008), .15, coat=1), lid=mat('lid', (.055, .3, .37), .8, sheen=.3), brow=mat('brow', (.05, .022, .012), .7),
    glove=mat('glove', (.93, .92, .9), .7, sheen=.4, sss=.05), scarf=mat('scarf', (.62, .025, .03), .95, sheen=.8, bump=1, bscale=120),
    slip=mat('slip', (.86, .2, .3), .9, sheen=.8, bump=.8, bscale=140), sole=mat('sole', (.9, .84, .74), .8),
    case=mat('case', (.42, .16, .05), .42, bump=.25, bscale=70, coat=.25), strap=mat('strap', (.09, .035, .015), .5), brass=mat('brass', (.85, .58, .2), .25, 1),
    wall=mat('wall', img='wall.png', scale=(2.2, 2.2), rough=.9), floor=mat('floor', img='floor.png', scale=(.55, .55), rough=.32, coat=.15),
    paint=mat('paint', (.9, .87, .8), .45), ceil=mat('ceil', (.9, .86, .78), .95), door=mat('door', (.2, .062, .025), .38, coat=.35, bump=.12, bscale=130),
    stair=mat('stair', img='stair.png', rough=.6), conc=mat('conc', (.45, .45, .44), .9, bump=.3), pic=mat('pic', img='pic.png', rough=.5),
    mat=mat('mat', (.16, .19, .12), 1, bump=1, bscale=160), wick=mat('wick', (.42, .25, .11), .75, bump=.5, bscale=120),
    c1=mat('c1', (.88, .88, .9), .9, sheen=.4), c2=mat('c2', (.35, .5, .78), .9, sheen=.4), c3=mat('c3', (.85, .5, .5), .9, sheen=.4),
    wood=mat('wood', (.3, .14, .06), .4, coat=.3), b0=mat('b0', (1, .42, .03), emit=1.1), b1=mat('b1', (.95, .03, .03), emit=.9), b2=mat('b2', (.03, .55, .1), emit=.9), b3=mat('b3', (.04, .2, .95), emit=1.1), shoe=mat('shoe', (.03, .03, .035), .35, coat=.4),
    red=mat('red', (.6, .03, .03), .5), sock=mat('sock', (.92, .75, .12), .95, sheen=.5, bump=.6, bscale=120))

# ---------- room. Camera looks along +Y; back wall front face y=2, door opening x -0.12..0.86, z 0..2.12
DX0, DX1, DH, WY = -.12, .86, 2.12, 2.0
wuv = lambda v: (v[0], v[2])


def wallbox(x0, x1, z0, z1):
    v = [(x, y, z) for x in (x0, x1) for y in (WY, WY + .16) for z in (z0, z1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    obj('wall', v, f, M['wall'], wuv, smooth=False)


wallbox(-4, DX0, 0, 2.9); wallbox(DX1, 4, 0, 2.9); wallbox(DX0, DX1, DH, 2.9)
obj('floor', [(-5, -7, 0), (5, -7, 0), (5, WY + .16, 0), (-5, WY + .16, 0)], [(0, 1, 2, 3)], M['floor'], lambda v: (v[0], v[1]), False)
obj('ceil', [(-5, -7, 2.9), (5, -7, 2.9), (5, WY, 2.9), (-5, WY, 2.9)], [(3, 2, 1, 0)], M['ceil'], None, False)
for x0, x1 in ((-4, DX0 - .1), (DX1 + .1, 4)): box('base', (x1 - x0, .03, .11), ((x0 + x1) / 2, WY - .015, .055), M['paint'])
box('corn', (8, .09, .09), (0, WY - .045, 2.855), M['paint'], bevel=.03)
box('tr1', (.1, .06, DH), (DX0 - .05, WY - .02, DH / 2), M['paint'], bevel=.015)
box('tr2', (.1, .06, DH), (DX1 + .05, WY - .02, DH / 2), M['paint'], bevel=.015)
box('tr3', (DX1 - DX0 + .24, .075, .1), ((DX0 + DX1) / 2, WY - .02, DH + .05), M['paint'], bevel=.015)
# stairwell
obj('sfl', [(-3, WY + .16, -.01), (4, WY + .16, -.01), (4, 5, -.01), (-3, 5, -.01)], [(0, 1, 2, 3)], M['conc'], None, False)
obj('sbk', [(-3, 4.4, 0), (4, 4.4, 0), (4, 4.4, 3), (-3, 4.4, 3)], [(0, 1, 2, 3)], M['stair'], lambda v: (v[0], v[2] / 3), False)
for i in range(6): box('step', (1.2, .28, .16), (1.35, 3.0 + i * .28, .08 + i * .16), M['conc'], bevel=.01)
for i in range(7): tube('bal', .012, .85, M['steel']).location = (.72, 2.9 + i * .22, .02 + i * .12)
curve('rail', [(.72, 2.85, .85), (.72, 3.6, 1.24), (.72, 4.3, 1.62)], .03, M['wood'])
# quilted leatherette door, hinge on the right, opens into the stairwell
hinge = empty('hinge', loc=(DX1, WY + .1, 0))
nx, nz, dw = 50, 104, DX1 - DX0 - .01
dv, df = [], []
for j in range(nz + 1):
    for i in range(nx + 1):
        u, w = i / nx, j / nz
        a, b = u * 4 + w * 8.6, u * 4 - w * 8.6
        q = (abs(math.sin(math.pi * a)) * abs(math.sin(math.pi * b))) ** .42
        e = min(1, min(u, 1 - u, w, 1 - w) * 16)
        dv.append((-u * dw, -.05 - .035 * q * e, w * (DH - .01)))
for j in range(nz):
    for i in range(nx): df.append((j * (nx + 1) + i + 1, j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1))
obj('quilt', dv, df, M['door'], parent=hinge)
box('leaf', (dw, .05, DH - .01), (-dw / 2, -.022, DH / 2), M['wood'], hinge)
for j in range(1, 17):
    for i in range(0, 9):
        u, w = i / 8, j / 17.2
        if (i + j) % 2 == 0 and 0 < u < 1: ell('btn', (.013, .008, .013), (-u * dw, -.056, w * DH), M['brass'], hinge, 12)
tube('kn', .013, .12, M['brass'], hinge).location = (-dw + .1, -.1, 1.0)
ell('kn2', (.03, .03, .03), (-dw + .1, -.09, .97), M['brass'], hinge, 16)
# garland above the door
gar = []
for k in range(3):
    x0, x1 = DX0 - .15 + k * .43, DX0 - .15 + (k + 1) * .43
    pts = [(lerp(x0, x1, t / 8), WY - .07, DH + .22 - .11 * (1 - (2 * t / 8 - 1) ** 2)) for t in range(9)]
    curve('gw', pts, .005, M['lid'])
    for t in range(1, 8, 2): gar.append(ell('gb', (.023, .023, .033), Vector(pts[t]) + Vector((0, 0, -.03)), M['b%d' % (len(gar) % 4)], None, 12))
# painting on a nail
nail = empty('nail', loc=(-.88, WY - .03, 1.98))
box('frame', (.82, .04, .6), (0, 0, -.38), M['wood'], nail, .015)
obj('pc', [(-.35, -.024, -.62), (.35, -.024, -.62), (.35, -.024, -.14), (-.35, -.024, -.14)], [(0, 1, 2, 3)], M['pic'], lambda v: ((v[0] + .35) / .7, (v[2] + .62) / .48), False, nail)
# doormat, shoes, laundry basket
box('mat', (.8, .42, .02), (.37, 1.62, .01), M['mat'], bevel=.008)
for k, x in enumerate((1.06, 1.24)):
    ell('sh', (.055, .13, .05), (x, 1.68, .05), M['shoe']); ell('sh2', (.05, .06, .075), (x, 1.75, .075), M['shoe'])
bk = empty('basket', loc=(-1.02, 1.5, 0))
v, f = [], []
for j in range(13):
    for i in range(48):
        r = .22 + .06 * j / 12 + .011 * (1 if (i // 3 + j) % 2 else -1); a = 2 * math.pi * i / 48
        v.append((r * math.cos(a), r * math.sin(a), .42 * j / 12))
for j in range(12):
    for i in range(48): f.append((j * 48 + i, j * 48 + (i + 1) % 48, (j + 1) * 48 + (i + 1) % 48, (j + 1) * 48 + i))
obj('wick', v, f, M['wick'], parent=bk)
import json
for k, m in zip(json.load(open(f'{HERE}/pile.json')), ('c1', 'c2', 'c3')):
    o = obj('cl', [tuple(q) for q in k['v']], [tuple(q) for q in k['f']], M[m], parent=bk)
    s_ = o.modifiers.new('th', 'SOLIDIFY'); s_.thickness = .005; q_ = o.modifiers.new('s', 'SUBSURF'); q_.levels = q_.render_levels = 1

# ---------- wrinkled shirt with a sad face, only in MODE=shirt
if MODE == 'shirt':
    from mathutils.bvhtree import BVHTree
    sd_ = json.load(open(f'{HERE}/shirt.json')); SV = [tuple(q) for q in sd_['v']]; SF = [tuple(q) for q in sd_['f']]
    bvh = BVHTree.FromPolygons(SV, SF)
    def front(x, z, off=0):
        h_ = bvh.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0]
        return Vector((x, (h_.y if h_ else -.03) - off, z))
    ms = mat('shirt', (.60, .66, .76), .92, sheen=.35); nt = ms.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tc = nt.nodes.new('ShaderNodeTexCoord'); prev = None
    for sc_, dist, st in ((5, .032, .85), (12, .013, .75)):      # sharp creases = distance to Voronoi cell edges, warped by noise
        nz_ = nt.nodes.new('ShaderNodeTexNoise'); nz_.inputs['Scale'].default_value = 5
        mx = nt.nodes.new('ShaderNodeVectorMath'); mx.operation = 'MULTIPLY_ADD'; mx.inputs[1].default_value = (.22, .22, .22)
        nt.links.new(tc.outputs['Object'], nz_.inputs['Vector']); nt.links.new(nz_.outputs['Color'], mx.inputs[0]); nt.links.new(tc.outputs['Object'], mx.inputs[2])
        vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = sc_; nt.links.new(mx.outputs[0], vo.inputs['Vector'])
        bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = st; bp.inputs['Distance'].default_value = dist * 2.2
        nt.links.new(vo.outputs[0], bp.inputs['Height'])
        if prev: nt.links.new(prev.outputs[0], bp.inputs['Normal'])
        prev = bp
    nt.links.new(prev.outputs[0], bs.inputs['Normal'])
    HK = empty('HOOK', loc=(-1.86, WY - .10, 1.86)); SH = empty('SHIRT', HK, (0, 0, -.13))
    o = obj('shirt', SV, SF, ms, parent=SH, sub=1)
    box('peg', (.07, .05, .07), (-1.86, WY - .02, 1.875), M['wood'], bevel=.012); tube('peg2', .011, .1, M['brass']).location = (-1.86, WY - .03, 1.86); bpy.data.objects['peg2'].rotation_euler = (math.radians(80), 0, 0)
    curve('hk', [(0, 0, -.12), (0, 0, -.04), (.028, 0, -.012), (.022, 0, .02), (-.004, 0, .026), (-.022, 0, .012)], .0045, M['steel'], HK)
    mc = ms
    for q in (-1, 1):       # collar flaps
        pts = [(q * .008, -.062, -.035), (q * .062, -.058, -.128), (q * .118, -.045, -.062), (q * .078, -.012, .012), (q * .04, .0, .018)]
        c_ = obj('col', pts, [(0, 1, 2, 3, 4)] if q < 0 else [(4, 3, 2, 1, 0)], mc, None, False, SH); so = c_.modifiers.new('t', 'SOLIDIFY'); so.thickness = .008; bv = c_.modifiers.new('b', 'BEVEL'); bv.width = .003; bv.segments = 3
    curve('neck', [(-.062, -.02, .006), (0, .03, .014), (.062, -.02, .006)], .014, mc, SH)
    zz = [-.06 - .035 * i for i in range(22)]; pv_, pf_ = [], []
    for z_ in zz:
        for x_ in (-.017, .017): pv_.append(tuple(front(x_, z_, .005)))
    for i in range(len(zz) - 1): pf_.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    pl_ = obj('plk', pv_, pf_, mc, parent=SH); so = pl_.modifiers.new('t', 'SOLIDIFY'); so.thickness = .004
    for z_ in (-.10, -.47, -.60, -.73):
        b_ = ell('but', (.0105, .005, .0105), front(0, z_, .011), M['white'], SH, 16)
    SE = []
    for q in (-1, 1):
        e = empty('E', SH, front(q * .068, -.235, .004)); ell('ew', (.056, .036, .062), (0, 0, 0), M['white'], e); pu = empty('P', e)
        ell('ir', (.029, .01, .032), (0, -.031, 0), mat('ib', (.03, .13, .32), .2, coat=1), pu); ell('pp', (.017, .007, .019), (0, -.0385, 0), M['black'], pu); ell('hl', (.007, .003, .008), (-.01, -.045, .011), M['white'], pu, 12)
        lv, lf = [], []
        for j in range(13):
            for i in range(25):
                a, b = math.pi * i / 24, math.pi * j / 12; lv.append((.062 * math.cos(a), -.043 * math.sin(a) * math.cos(b), .068 * math.sin(a) * math.sin(b)))
        for j in range(12):
            for i in range(24): lf.append((j * 25 + i, j * 25 + i + 1, (j + 1) * 25 + i + 1, (j + 1) * 25 + i))
        ld = obj('lid', lv, lf, mat('ls', (.46, .53, .66), .9, sheen=.3), parent=e)
        bw = curve('br', [(-.05, 0, -.006), (-.02, -.01, .009), (.02, -.01, .009), (.05, 0, -.006)], .010, M['brow'], SH); bw.location = front(q * .07, -.150, .03)
        SE.append((q, e, pu, ld, bw))
    mo = curve('mo', [(-.04, 0, -.016), (-.022, -.003, .004), (0, -.004, .009), (.022, -.003, .004), (.04, 0, -.016)], .0068, M['brow'], SH); mo.location = front(0, -.352, .012)

# ---------- the board
R = empty('ROOT'); B = empty('BODY', R)
Z0, L, TH = .56, 1.14, .035


def hw(v): return .205 if v < .42 else .205 * max(0, 1 - ((v - .42) / .58) ** 2.3) ** .55


def ringpts(v, grow=0, seg=40):
    w = max(hw(v), .004) + grow; th = (TH + grow) * min(1, .35 + 9 * min(v + .02, 1.004 - v)); p = []
    for i in range(seg):
        a = 2 * math.pi * i / seg; c, s = math.cos(a), math.sin(a)
        p.append((w * math.copysign(abs(c) ** .55, c), th * math.copysign(abs(s) ** .75, s), Z0 + L * v))
    return p


vs = [0, .006, .02, .05] + [.1 + .05 * i for i in range(15)] + [.84, .88, .92, .95, .975, .99, 1]
v, f = [], []
for t in vs: v += ringpts(t)
for j in range(len(vs) - 1):
    for i in range(40): f.append((j * 40 + i, j * 40 + (i + 1) % 40, (j + 1) * 40 + (i + 1) % 40, (j + 1) * 40 + i))
f += [tuple(reversed(range(40))), tuple((len(vs) - 1) * 40 + i for i in range(40))]
body = obj('body', v, f, M['cover'], lambda p: ((p[0] + .25) / .5, (p[2] - Z0 + .03) / 1.2), parent=B, sub=1)
body.shape_key_add(name='Basis')
for nm, ax in (('fwd', 1), ('side', 0)):
    k = body.shape_key_add(name=nm); k.slider_min = -2; k.slider_max = 2
    for i, p in enumerate(v):
        q = list(p); t = (p[2] - Z0) / L; q[ax] += .3 * t * t * (-1 if ax else 1); k.data[i].co = q
SK = body.data.shape_keys.key_blocks
# steel under-frame at the bottom edge
box('pl', (.34, .06, .05), (0, 0, Z0 - .01), M['steel'], B, .02)
F = empty('FACE', B)                      # follows the bend of the board
EZ = Z0 + L * .665
eyes = []
for sx in (-1, 1):
    e = empty('E', F, (sx * .072, -TH - .012, EZ))
    ell('ew', (.07, .045, .083), (0, 0, 0), M['white'], e)
    pu = empty('P', e)
    ell('ir', (.036, .012, .04), (0, -.038, 0), M['iris'], pu); ell('pp', (.021, .008, .024), (0, -.0465, 0), M['black'], pu); ell('hl', (.0085, .004, .0095), (-.012, -.0545, .014), M['white'], pu, 12)
    # upper lid: a half shell rotated over the eye
    lv, lf = [], []
    for j in range(13):
        for i in range(25):
            a, b = math.pi * i / 24, math.pi * j / 12
            lv.append((.077 * math.cos(a), -.053 * math.sin(a) * math.cos(b) , .09 * math.sin(a) * math.sin(b)))
    for j in range(12):
        for i in range(24): lf.append((j * 25 + i, j * 25 + i + 1, (j + 1) * 25 + i + 1, (j + 1) * 25 + i))
    lid = obj('lid', lv, lf, M['lid'], parent=e)
    br = curve('br', [(-.066, 0, -.008), (-.03, -.012, .012), (.02, -.012, .014), (.066, 0, -.004)], .0145, M['brow'], F)
    eyes.append((sx, e, pu, lid, br))
mouth = curve('mouth', [(-.055, 0, -.022), (-.03, -.004, .004), (0, -.006, .012), (.03, -.004, .004), (.055, 0, -.022)], .0085, M['brow'], F)
mouth.location = (0, -TH - .004, Z0 + L * .52)
# scarf
SZ = Z0 + L * .40
SCF = empty('SC', B)
for k in range(2):
    pts = [((.235 + .008 * k) * math.copysign(abs(math.cos(a)) ** .6, math.cos(a)), (.078) * math.copysign(abs(math.sin(a)) ** .8, math.sin(a)), SZ + .036 * k + .012 * math.sin(3 * a + k)) for a in [2 * math.pi * i / 20 for i in range(20)]]
    curve('sf', pts, .034, M['scarf'], SCF, True)
tails = []
for k, (x, ln) in enumerate(((.09, .3), (.15, .22))):
    tl = empty('T', SCF, (x, -.085, SZ))
    v = [(sx * (.036 + .004 * (j / 10)), sy * .012, -ln * j / 10) for j in range(11) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = [(j * 4 + i, j * 4 + (i + 1) % 4, j * 4 + 4 + (i + 1) % 4, j * 4 + 4 + i) for j in range(10) for i in range(4)] + [(3, 2, 1, 0), (40, 41, 42, 43)]
    obj('tl', v, f, M['scarf'], parent=tl, sub=2)
    for q in range(5): tube('fr', .005, .045, M['scarf'], tl).location = (-.03 + .015 * q, 0, -ln - .045)
    tails.append(tl)
kn_ = ell('knot', (.05, .036, .055), (0, 0, 0), M['scarf']); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); kn_.parent = SCF; kn_.location = (.12, -.1, SZ + .005)

# limbs
TL, SL, UA, FA = .3, .3, .23, .23
limb = {}
for sx in (-1, 1):
    limb['th', sx] = tube('th', .017, TL, M['steel'], R); limb['shn', sx] = tube('shn', .015, SL, M['steel'], R)
    limb['ua', sx] = tube('ua', .015, UA, M['steel'], R); limb['fa', sx] = tube('fa', .014, FA, M['steel'], R)
    limb['kn', sx] = ell('k', (.026,) * 3, (0, 0, 0), M['steel'], R, 16); limb['el', sx] = ell('e', (.023,) * 3, (0, 0, 0), M['steel'], R, 16)
    ft = empty('FT', R); limb['ft', sx] = ft
    ell('s1', (.066, .125, .022), (0, -.045, -.045), M['sole'], ft); ell('s2', (.062, .078, .052), (0, -.085, -.025), M['slip'], ft); ell('s3', (.03, .03, .03), (0, -.115, .03), M['c1'], ft, 16)
    ell('hl', (.034, .042, .04), (0, 0, -.015), M['glove'], ft, 16)
    hd = empty('HD', R); limb['hd', sx] = hd
    ell('pm', (.046, .042, .05), (0, 0, 0), M['glove'], hd)
    for q in range(3): ell('fg', (.018, .03, .018), (-.026 + .026 * q, -.03, -.032), M['glove'], hd, 16)
    ell('tb', (.017, .017, .034), (-sx * .042, -.02, .012), M['glove'], hd, 16)
    tube('cf', .03, .02, M['glove'], hd).location = (0, 0, .045)
# the lost slipper
LS = empty('LOST'); ell('s1', (.066, .125, .022), (0, -.045, -.045), M['sole'], LS); ell('s2', (.062, .078, .052), (0, -.085, -.025), M['slip'], LS); ell('s3', (.03, .03, .03), (0, -.115, .03), M['c1'], LS, 16)
# suitcase, origin at the handle
K = empty('CASE', R)
box('cs', (.17, .46, .33), (0, 0, -.225), M['case'], K, .035)
for y in (-.13, .13): box('st', (.178, .035, .338), (0, y, -.225), M['strap'], K, .008); box('bk', (.012, .05, .04), (-.092, y, -.17), M['brass'], K, .004); box('bk', (.012, .05, .04), (.092, y, -.17), M['brass'], K, .004)
box('sm', (.176, .466, .012), (0, 0, -.2), M['strap'], K, .003)
for y in (-.2, .2):
    for z in (-.09, -.36):
        for x in (-.062, .062): ell('cr', (.03, .036, .034), (x, y, z), M['brass'], K, 16)
curve('hn', [(0, -.075, -.06), (0, -.07, -.005), (0, 0, .006), (0, .07, -.005), (0, .075, -.06)], .013, M['strap'], K)
curve('sock', [(-.03, .2, -.2), (-.04, .26, -.21), (-.05, .285, -.27), (-.06, .27, -.35)], .026, M['sock'], K)

# ---------- sequel modes (REEL-106): back = snow + bouquet, tree = Santa hat + little fir
ST = {}
if NEW:
    for o in K.children: o.hide_render = True
    zt0 = Z0 + L * .95
    TOP = empty('TOP', B, (0, 0, zt0))
if MODE == 'back':
    snow = mat('snow', (.96, .975, 1), .9, sheen=.5, sss=.2, bump=.25, bscale=220)
    SNOW = []
    def sn(name, r, loc, parent, grp, zoff=0):
        o = ell(name, r, (loc[0], loc[1], loc[2] - zoff), snow, parent, 16); SNOW.append((o, Vector(r), grp)); return o
    sn('cap', (.108, .054, .05), (0, 0, 1.665), TOP, 'cap', zt0)
    sn('cL', (.05, .04, .036), (-.088, -.012, 1.633), TOP, 'top', zt0); sn('cR', (.05, .04, .034), (.082, -.016, 1.626), TOP, 'top', zt0)
    sn('cF', (.056, .03, .03), (0, -.046, 1.652), TOP, 'top', zt0); sn('cT', (.05, .04, .03), (.012, 0, 1.712), TOP, 'cap', zt0)
    for q in (-1, 1):
        sn('sh2', (.04, .034, .028), (q * .19, -.006, .93), B, 'sh')
        sn('sc', (.05, .038, .028), (q * .2, -.058, 1.05), SCF, 'sc'); sn('sc2', (.04, .03, .024), (q * .235, -.01, 1.052), SCF, 'sc')
    sn('sc3', (.045, .034, .026), (-.1, -.08, 1.056), SCF, 'sc'); sn('sc4', (.04, .03, .024), (.04, -.082, 1.052), SCF, 'sc')
    FALL = []
    for (lx, ly, lz) in ((-.088, -.012, 1.633), (.082, -.016, 1.626), (0, -.046, 1.652), (-.19, -.006, .93), (.19, -.006, .93), (-.2, -.058, 1.05), (.2, -.058, 1.05), (.04, -.08, 1.05)):
        o = ell('ch', (.03, .026, .02), (0, 0, -5), snow, None, 12)
        FALL.append((o, (lx, ly, lz), (random.uniform(-.25, .25), random.uniform(-.35, .05)), random.uniform(0, 2), .02))
    for i in range(26):
        rr = random.uniform(.008, .016); o = ell('fl', (rr, rr, rr), (0, 0, -5), snow, None, 8)
        FALL.append((o, (random.uniform(-.2, .2), random.uniform(-.06, .03), random.uniform(1.0, 1.68)), (random.uniform(-.2, .2), random.uniform(-.3, .05)), random.uniform(0, 4), rr))
    # bouquet in the right hand
    paper = mat('paper', (.98, .78, .74), .7, bump=.3, bscale=60); leaf = mat('leaf', (.02, .2, .05), .6, sheen=.3)
    rib = mat('rib', (.75, .06, .12), .4, sheen=.8, coat=.3)
    fl = [mat('fr', (.78, .03, .07), .5, sheen=.6, sss=.1), mat('fp', (.97, .46, .6), .5, sheen=.6, sss=.1), mat('fw', (.98, .95, .9), .5, sheen=.6, sss=.1)]
    fc = mat('fc', (1, .8, .05), .5, emit=.5)
    BQ = empty('BQ', limb['hd', 1], (0, .03, .10)); BQ.scale = (1.4,) * 3
    zs = [-.18, -.14, -.08, -.02, .04, .10, .14]
    cone = lathe('cone', [(.1 * (z + .18) / .32, z) for z in zs], paper, 22, BQ, lambda i, a, j: (1 + .06 * math.cos(7 * a) + .03 * math.cos(13 * a + 1), 0), sub=0)
    sd_ = cone.modifiers.new('t', 'SOLIDIFY'); sd_.thickness = .004
    dirs = [(0, 0, 1)] + [(math.sin(.95) * math.cos(a), math.sin(.95) * math.sin(a), math.cos(.95)) for a in [.3 + 2 * math.pi * i / 6 for i in range(6)]]
    for n_, d in enumerate(dirs):
        d = Vector(d); e = orient('fl', BQ, Vector((0, 0, .095)) + d * .1, d); m_ = fl[0] if n_ == 0 else fl[[2, 0, 1][(n_ - 1) % 3]]
        for q in range(6): a = 2 * math.pi * q / 6 + n_; ell('pe', (.02, .02, .011), (.02 * math.cos(a), .02 * math.sin(a), 0), m_, e, 12)
        for q in range(5): a = 2 * math.pi * q / 5 + .5 * n_; ell('pi', (.014, .014, .01), (.011 * math.cos(a), .011 * math.sin(a), .01), m_, e, 12)
        ell('bu', (.014, .014, .012), (0, 0, .02), fc, e, 12)
    for i in range(8):
        a = 2 * math.pi * i / 8 + .2; d = Vector((math.cos(a) * .9, math.sin(a) * .9, .3))
        e = orient('lf', BQ, Vector((.07 * math.cos(a), .07 * math.sin(a), .085)), d); ell('l', (.015, .004, .035), (0, 0, .033), leaf, e, 10)
    for q in (-1, 1):
        o = ell('bw', (.034, .011, .02), (q * .03, -.072, .045), rib, BQ, 14); o.rotation_euler = (0, q * .45, 0)
        o = ell('bt', (.01, .006, .04), (q * .012, -.077, .0), rib, BQ, 10); o.rotation_euler = (0, q * .25, 0)
    ell('bk', (.016, .013, .015), (0, -.075, .043), rib, BQ, 12)
if MODE == 'tree':
    fir = mat('fir', (.03, .2, .06), .8, sheen=.5, bump=.6, bscale=90); fir2 = mat('fir2', (.08, .34, .09), .75, sheen=.6, bump=.4, bscale=120)
    pot = mat('pot', (.72, .3, .16), .7, bump=.3, bscale=80); soil = mat('soil', (.1, .06, .035), 1)
    red_h = mat('hatr', (.78, .03, .05), .85, sheen=.8, bump=.2, bscale=100); fur = mat('fur', (.97, .97, .95), 1, sheen=1, sss=.1, bump=.5, bscale=200)
    orn = [mat('o1', (.85, .04, .06), .12, metal=.4, coat=1), M['brass'], mat('o3', (.1, .28, .92), .12, metal=.4, coat=1)]
    starm = mat('star', (1, .78, .2), .25, 1, emit=1.6); wire = mat('wire', (.02, .06, .02), .6)
    TR = empty('TREE', R)
    lathe('pot', [(0, 0), (.05, 0), (.052, .01), (.072, .08), (.084, .082), (.086, .1), (.075, .1), (.07, .09), (0, .088)], pot, 28, TR)
    ell('soil', (.068, .068, .012), (0, 0, .092), soil, TR, 16)
    TIERS = [(.08, .15, .17), (.18, .125, .16), (.27, .10, .15), (.35, .075, .13), (.42, .052, .12)]
    def sil(z): return max([Rk * (1 - (z - zb) / h) for zb, Rk, h in TIERS if zb <= z <= zb + h] + [.0]) * 1.03 + .008
    for k, (zb, Rk, h) in enumerate(TIERS):
        ph = k * .9
        def mod(i, a, j, ph=ph):
            if j == 2: return (1 + .12 * math.cos(6 * a + ph) + .05 * math.cos(11 * a + 2 * ph), -.022 * max(0, math.cos(6 * a + ph)))
            if j == 1: return (1 + .05 * math.cos(6 * a + ph), 0)
            return (1, 0)
        lathe('tier', [(0, zb + .05 * h), (.6 * Rk, zb + .01), (Rk, zb), (.92 * Rk, zb + .12 * h), (.62 * Rk, zb + .42 * h), (.3 * Rk, zb + .75 * h), (0, zb + h)], fir, 28, TR, mod)
        for i in range(20):
            a = 2 * math.pi * i / 20 + k * .3 + random.uniform(-.06, .06); rr = Rk * (1 + .12 * math.cos(6 * a + ph) + .05 * math.cos(11 * a + 2 * ph)) * .97
            e = orient('br', TR, (rr * math.cos(a), rr * math.sin(a), zb + .012 - .022 * max(0, math.cos(6 * a + ph))), (math.cos(a) * .8, math.sin(a) * .8, -.5))
            ell('n', (.013, .011, .036), (0, 0, .02), fir2 if i % 2 else fir, e, 8)
        for i in range(10):
            a = 2 * math.pi * i / 10 + k * .5; e = orient('br', TR, (.6 * Rk * math.cos(a), .6 * Rk * math.sin(a), zb + .4 * h), (math.cos(a), math.sin(a), -.1))
            ell('n', (.012, .011, .034), (0, 0, .02), fir2, e, 8)
    for n_, (k, a) in enumerate(((0, -1.6), (0, -2.5), (0, -.7), (1, -1.9), (1, -1.2), (2, -1.5), (2, -2.3), (3, -1.65), (1, -.5), (3, -.9))):
        zb, Rk, h = TIERS[k]; ell('ob', (.016, .016, .016), (Rk * .85 * math.cos(a), Rk * .85 * math.sin(a), zb + .015), orn[n_ % 3], TR, 14)
    gp = []
    for j in range(41):
        t = j / 40; z = .5 - .37 * t; a = 2 * math.pi * 3.2 * t + .5; r = sil(z) + .012; gp.append((r * math.cos(a), r * math.sin(a), z))
    curve('gw', gp, .0025, wire, TR)
    BULBS = []
    for j in range(2, 40, 2):
        k = (j // 2) % 4; BULBS.append((ell('bl', (.011, .011, .015), gp[j], M['b%d' % k], TR, 10), k, j))
    verts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5; r_ = .036 if i % 2 == 0 else .016; verts.append((r_ * math.cos(a), r_ * math.sin(a)))
    sv = [(x, -.007, z) for x, z in verts] + [(x, .007, z) for x, z in verts] + [(0, -.007, 0), (0, .007, 0)]
    sf = []
    for i in range(10):
        j = (i + 1) % 10; sf += [(20, j, i), (21, 10 + i, 10 + j), (i, j, 10 + j, 10 + i)]
    STAR = empty('STAR', TR, (0, 0, .53)); so_ = obj('star', sv, sf, starm, parent=STAR, smooth=False); so_.location = (0, 0, .042); so_.scale = (1.5,) * 3
    # Santa hat on top of the board (follows the bend through TOP)
    HZ = 1.60 - zt0
    b_ = curve('brim', [((.125) * math.cos(2 * math.pi * i / 20), .07 * math.sin(2 * math.pi * i / 20), HZ) for i in range(20)], .024, fur, TOP, True)
    sweep('hat', [(0, 0, HZ), (0, 0, HZ + .04), (0, 0, HZ + .08), (.01, 0, HZ + .12), (.03, 0, HZ + .155)], [.118, .105, .088, .066, .046], [.066, .06, .052, .042, .034], red_h, TOP)
    TAIL = empty('TAIL', TOP, (.03, 0, HZ + .155))
    sweep('tail', [(0, 0, 0), (.03, 0, .04), (.075, 0, .055), (.12, 0, .035), (.15, 0, -.02), (.16, 0, -.08)], [.046, .04, .036, .033, .031, .03], [.034, .032, .03, .03, .029, .029], red_h, TAIL)
    ell('pom', (.038, .038, .038), (.162, 0, -.105), fur, TAIL, 16)


# ---------- animation (baked: every value is keyed on every frame)
def P(f):
    if MODE == 'back': return Vector((.34, 1.85 - .04 * max(0, min(24, f - 92)), 0))
    if MODE == 'tree': return Vector((.32, .95, 0))
    if MODE == 'peek': return Vector((lerp(-.78, -.16, ss(9, 20, f)) - .75 * ss(43, 50, f), 2.62, 0))
    if MODE == 'shirt': return Vector((-9, 0, 0))
    a = ss(-14, 36, f)                    # approach, already moving at frame 1
    x = lerp(-1.42, .30, a); y = lerp(.15, .55, a)
    e = max(0, (f - 55) / 24); e = e * e * (1.6 - .6 * e) if e < 1 else 1
    y += 2.35 * e; x += .07 * ss(55, 68, f) - 1.5 * ss(70, 84, f)
    return Vector((x, y, 0))


def H(f):
    if MODE != 'hook': return 0 if NEW else math.radians(6)
    return math.radians(46 - 46 * ss(32, 39, f) + 10 * math.sin(math.pi * ss(48, 56, f)) * -1 + 180 * ss(53, 61, f) + 70 * ss(69, 76, f))


STEP = 6


def foot(f, k):
    """world position + swing phase of foot k (0/1): plants alternate every STEP frames"""
    f0 = f + k * STEP; c = math.floor(f0 / (2 * STEP)); ph = f0 - c * 2 * STEP
    def plant(c):
        t = c * 2 * STEP - k * STEP + STEP * .5; t = max(-20, min(N + 10, t)); h = H(t); s = -1 if k == 0 else 1
        return P(t) + Matrix.Rotation(h, 3, 'Z') @ Vector((s * .1, 0, 0)), h
    a, ha = plant(c); b, hb = plant(c + 1)
    if ph <= STEP: return a, ha, 0
    t = (ph - STEP) / STEP; u = t * t * (3 - 2 * t); d = min(1, (b - a).length / .16 + abs(hb - ha) * .8)
    q = a.lerp(b, u); q.z = .15 * math.sin(math.pi * t) * d
    return q, lerp(ha, hb, u), t * d


def jmp(f):
    u = max(0, min(1, (f - 85) / 7)); return math.sin(math.pi * u) if 0 < u < 1 else 0


def DZ(f):
    if MODE == 'back':
        return -.07 * ss(79, 84, f) * (1 - ss(84, 85.5, f)) + .22 * jmp(f) - .05 * max(0, 1 - abs(f - 93) / 3) * (f >= 92)
    if MODE == 'tree':
        sq = math.sin(math.pi * max(0, min(1, (f - 8) / 6))); sp = .02 * math.exp(-max(0, f - 14) * .3) * math.sin(max(0, f - 14) * .9) if f > 14 else 0
        return -.11 * sq + sp + .008 * math.sin(f * .25) * ss(66, 72, f)
    return 0


def JL(f): return .14 * jmp(f) if MODE == 'back' else 0


def BODY(f):
    """lean deg, dz, extra forward bend, extra side bend, (x jitter, roll jitter)"""
    dz = DZ(f)
    if MODE == 'back':
        r = ss(34, 42, f) * (1 - ss(70, 78, f)); shiv = 1 - ss(14, 18, f); pl = blinkm(f, [58, 63], 2)
        return 3 * (1 - ss(15, 22, f)) + 8 * r + 2 * pl, dz, .15 * r, 0, (.004 * math.sin(f * 4.1) * shiv, .008 * math.sin(f * 3.7) * shiv)
    ln = 3.5 * ss(12, 17, f) * (1 - ss(26, 31, f))
    return ln, dz, .03 * ss(12, 17, f) * (1 - ss(26, 31, f)), 0, (0, math.radians(2.5) * math.sin((f - 66) * .25) * ss(66, 70, f))


def TRP(f): return Vector((0, -.22 - .07 * (1 - ss(1, 8, f)), DZ(f) + .05 * (1 - ss(1, 8, f))))


def FACE(f, sx):
    """pupil x, pupil z, lid openness, brow angle (+ = inner end up), brow raise"""
    if MODE == 'back':
        sh_ = 1 - ss(14, 18, f); bl = max(blinkm(f, [30]), blinkm(f, [58, 63], 1.3))
        op = T(f, [(1, .9), (9, .9), (12, .62), (18, .62), (21, .9), (76, .9), (80, 1.12), (88, 1.12), (100, 1.0)]) * (1 - bl)
        px = .007 * math.sin(f * .9) * sh_; pz = T(f, [(1, -.003), (9, -.003), (13, -.024), (18, -.024), (24, -.003), (116, -.003)]) + .004 * math.sin(f * 1.7) * sh_
        ba = T(f, [(1, 28), (78, 32), (82, -4), (90, -2), (100, 8)])
        bu = T(f, [(1, .008), (78, .008), (81, .045), (92, .04), (104, .012)])
        return px, pz, op, ba, bu
    wk = ss(58, 61, f) * (1 - ss(65, 68, f)) if sx < 0 else 0
    op = T(f, [(1, 1.08), (14, 1.08), (20, .8), (28, .8), (34, 1.0), (80, 1.0)]) * (1 - blinkm(f, [42])) * (1 - .93 * wk)
    px = T(f, [(1, 0), (49, 0), (52, .022), (58, .022), (62, 0)]); pz = T(f, [(1, -.026), (28, -.026), (34, -.004), (49, -.004), (52, .02), (58, .02), (62, -.004)])
    ba = T(f, [(1, 2), (14, 2), (20, 8), (28, 8), (34, 3), (80, 3)]); bu = T(f, [(1, .04), (14, .04), (22, 0), (28, 0), (34, .04), (50, .03), (80, .02)]) - .028 * wk
    return px, pz, op, ba, bu


def MOUTH(f):
    if MODE == 'back':
        return T(f, [(1, 1.0), (76, 1.0), (84, 1.5)]), T(f, [(1, 1.2), (36, 1.2), (46, 1.2), (76, 1.0), (78, 1.0), (84, -1.5), (116, -1.5)])
    return T(f, [(1, .7), (14, .8), (22, 1.2), (34, 1.45), (80, 1.45)]), T(f, [(1, .5), (14, .5), (22, -1.0), (34, -1.5), (80, -1.5)])


def ARM(f, sx, walk):
    if MODE == 'back':
        j = ss(78, 84, f) * (1 - ss(92, 98, f))
        if sx < 0:
            tg = Vector((-.13, .09, .74)).lerp(Vector((-.36, -.02 - .06 * math.sin(math.pi * f / STEP), .72)), walk).lerp(Vector((-.40, -.10, 1.0)), j)
            return tg, Vector((-1, .6, -.2)), (0, 0, 0)
        r = ss(34, 42, f) * (1 - ss(70, 78, f))
        tg = Vector((.26, -.27, .72)).lerp(Vector((.24, -.42, .86)), r).lerp(Vector((.34, -.16, .94)), j)
        tg = tg.lerp(Vector((.17, -.24, .76)), walk); tg += Vector((.004 * math.sin(f * 3.3), 0, .004 * math.sin(f * 4.1))) * (1 - ss(14, 18, f)); tg.z += .025 * math.sin(2 * math.pi * f / STEP) * walk
        tx = 26 + 30 * r + 18 * j + 4 * math.sin(f * .3) * r; ty = 10 - 6 * r
        ST['bq'] = (math.radians(.4 * tx), math.radians(.4 * ty), 0)
        return tg, Vector((1, .35, -.5)), (math.radians(.6 * tx), math.radians(.6 * ty), 0)
    sq = math.sin(math.pi * max(0, min(1, (f - 8) / 6)))
    return TRP(f) + Vector((sx * (.11 - .01 * sq), -.08, .65)), Vector((sx * 1.0, .4, -.5)), (0, 0, 0)


def seg(o, a, b, f):
    d = b - a; o.location = a; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y'); key(o, f)


def ik(a, b, l1, l2, pole):
    d = b - a; n = min(d.length, l1 + l2 - .002); u = d.normalized(); x = (l1 * l1 - l2 * l2 + n * n) / (2 * n); h = math.sqrt(max(0, l1 * l1 - x * x))
    p = (pole - u * pole.dot(u)).normalized(); return a + u * x + p * h, a + u * n


def key(o, f):
    o.keyframe_insert('location', frame=f)
    o.keyframe_insert('rotation_quaternion' if o.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=f)


cam = bpy.data.objects.new('CAM', bpy.data.cameras.new('CAM')); C.objects.link(cam); S.camera = cam
cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 24; cam.data.lens = 37
cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 2.6 if NEW else 1.6
SLAM = 85 if MODE == 'hook' else (54 if MODE == 'peek' else -40)
LOST_F = 66
crumbs = []
for i in range(26):
    o = ell('cr', (random.uniform(.004, .012),) * 3, (0, 0, -5), M['ceil'], None, 8)
    crumbs.append((o, random.uniform(DX0 - .12, DX1 + .12), random.uniform(-.7, .7), random.uniform(.2, 1.3), random.uniform(0, 3)))
lost_pos = None
for f in range(0, N + 2):
    p, h = P(f), H(f); hold = ss(36, 41, f) * (1 - ss(52, 56, f)); walk = 1 - hold
    if MODE in ('peek', 'shirt'): hold, walk = 1, 0
    elif NEW: hold, walk = 0, (ss(92, 96, f) if MODE == 'back' else 0)
    st = abs(math.sin(math.pi * f / STEP)); bob = .035 * st * walk
    humph = ss(47, 50, f) * (1 - ss(52, 55, f))
    if NEW: humph = 0
    breathe = .006 * math.sin(f * .5)
    R.location = p; R.rotation_euler = (0, 0, h); key(R, f)
    side = .055 * math.sin(math.pi * f / STEP) * walk
    lean = math.radians(7 * walk + 9 * ss(38, 43, f) * (1 - ss(46, 50, f)) - 9 * humph)     # + = towards its front
    B.location = (0, 0, -.03 + bob + breathe + .03 * humph); B.rotation_euler = (lean, side, 0); key(B, f)
    fw = .10 * walk * (1 + .6 * math.sin(2 * math.pi * f / STEP + 1)) + .22 * ss(38, 43, f) * (1 - ss(46, 50, f)) - .28 * humph
    sd = -.22 * math.sin(math.pi * f / STEP - .7) * walk
    if NEW:
        ln0, dz, fx, sdx, sjit = BODY(f)
        B.location = (sjit[0], 0, -.03 + bob + breathe + dz); B.rotation_euler = (math.radians(7 * walk + ln0), side + sjit[1], 0); key(B, f)
        fw = .10 * walk * (1 + .6 * math.sin(2 * math.pi * f / STEP + 1)) + fx; sd += sdx
    for k_, v_ in (('fwd', fw), ('side', sd)): SK[k_].value = v_; SK[k_].keyframe_insert('value', frame=f)
    t = .62; F.location = (sd * .3 * t * t, -fw * .3 * t * t, 0); F.rotation_euler = (fw * .3 * 2 * t / L * .8, sd * .3 * 2 * t / L, 0)
    pv = Vector((0, 0, Z0 + L * t)); F.location += (pv - F.rotation_euler.to_matrix() @ pv) * (1 if NEW else ss(42, 46, f) * (1 - ss(56, 60, f)))  # tilt around the face, not the feet
    key(F, f)
    t = .40; SCF.location = (sd * .3 * t * t, -fw * .3 * t * t, 0); key(SCF, f)
    for q, tl in enumerate(tails): tl.rotation_euler = (math.radians(-10 - 14 * walk * math.sin(math.pi * f / STEP + q)), math.radians(16 * math.sin(math.pi * f / STEP + 1 + q) * walk + (9 if q else -5)), 0); key(tl, f)
    if MODE == 'peek':                     # leans into the gap, then jerks back
        B.rotation_euler = (math.radians(4), math.radians(lerp(2, 13, ss(10, 21, f)) - 9 * ss(42, 48, f)), 0); key(B, f)
    # face
    blink = max(0, 1 - abs(f - 44.5) / 1.6); squint = .40 + .16 * ss(38, 42, f) + .2 * humph
    op = lerp(squint, 1.0, blink)
    for sx, e, pu, lid, br in eyes:
        pu.location = (lerp(.020, 0, hold) + (.022 * (ss(20, 22, f) - 2 * ss(25, 27, f) + ss(30, 32, f)) if MODE == 'peek' else 0), 0, lerp(-.004, -.012, hold)); key(pu, f)
        lid.rotation_euler = (math.radians(-lerp(0, 1, op) * 120 + 62), 0, 0); lid.rotation_euler[1] = sx * -.16; key(lid, f)
        br.location = (sx * .078, -TH - .05, EZ + .088 - .022 * hold + .012 * st * walk + .02 * humph); br.rotation_euler = (0, sx * -math.radians(22 + 8 * hold - (52 * (1 - ss(33, 37, f)) if MODE == 'peek' else 0)), 0); key(br, f)
    mouth.scale = (1 + .15 * hold - .25 * humph,) * 3; mouth.keyframe_insert('scale', frame=f)
    if NEW:
        for sx, e, pu, lid, br in eyes:
            px, pz, op, ba, bu = FACE(f, sx)
            pu.location = (px, 0, pz); key(pu, f)
            lid.rotation_euler = (math.radians(-op * 120 + 62), 0, 0); lid.rotation_euler[1] = sx * -.16; key(lid, f)
            br.location = (sx * .078, -TH - .05, EZ + .088 + bu); br.rotation_euler = (0, sx * math.radians(ba), 0); key(br, f)
        kx, kz = MOUTH(f); mouth.scale = (kx, kx, kz); mouth.keyframe_insert('scale', frame=f)
    BM = Matrix.Translation(B.location) @ B.rotation_euler.to_matrix().to_4x4()
    inv = Matrix.Rotation(-h, 3, 'Z')
    for k, sx in ((0, -1), (1, 1)):
        w, fh, sw = foot(f, k); ank = inv @ (w - p); ank.z = w.z + .07 + (.03 * math.sin(math.pi * sw) if sw else 0)
        tap = .05 * max(0, math.sin((f - 40) * 1.0)) * hold if sx > 0 else 0          # impatient foot tapping
        ank.z += JL(f)
        hip = BM @ Vector((sx * .1, 0, Z0 - .01)); knee, ank2 = ik(hip, ank, TL, SL, Vector((sx * .25, -1, 0)))
        seg(limb['th', sx], hip, knee, f); seg(limb['shn', sx], knee, ank2, f); limb['kn', sx].location = knee; key(limb['kn', sx], f)
        ft = limb['ft', sx]; ft.location = ank2; ft.rotation_euler = (math.radians(38 * math.sin(math.pi * sw) * (1 if sw < .5 else -.3)) - tap * 6, 0, fh - h + sx * (0 if NEW else .16)); key(ft, f)
        if sx > 0 and f == LOST_F: lost_pos = (w.copy(), fh)
        # arms
        sh = BM @ Vector((sx * .2 + sd * .06, 0, Z0 + L * .33))
        sg = math.sin(math.pi * f / STEP + (0 if sx < 0 else math.pi))
        if sx < 0: tg = Vector((-.36, -.02 - .05 * sg * walk, .70 + .015 * st * walk))
        else:
            tw = Vector((.31, -.17 * sg - .08, .80 + .06 * abs(sg))); th = Vector((.225, -.03, .74))
            tg = tw.lerp(th, hold)
        pole_ = Vector((sx * 1.0, .55, -.1))
        if NEW: tg, pole_, hrot_ = ARM(f, sx, walk)
        el, hn = ik(sh, tg, UA, FA, pole_)
        seg(limb['ua', sx], sh, el, f); seg(limb['fa', sx], el, hn, f); limb['el', sx].location = el; key(limb['el', sx], f)
        hd = limb['hd', sx]; hd.location = hn; hd.rotation_euler = (0, 0, 0) if sx < 0 else (0, math.radians(-50 * hold), 0); key(hd, f)
        if NEW:
            hd.rotation_euler = hrot_; key(hd, f)
            if MODE == 'back' and sx > 0: BQ.rotation_euler = ST['bq']; key(BQ, f)
        if sx < 0:
            K.location = hn + Vector((0, -.015, -.035)); K.rotation_euler = (math.radians(9 * math.sin(math.pi * f / STEP - .9) * walk), math.radians(4 * walk * math.sin(math.pi * f / STEP)), math.radians(-32 - 22 * hold)); key(K, f)
    # door
    dt = max(0, min(1, (f - 74) / (SLAM - 74))); ang = -100 * (1 - dt ** 2.2)
    if f > SLAM: ang = -3.2 * math.exp(-(f - SLAM) * .8) * abs(math.sin((f - SLAM) * 1.5))
    if MODE == 'peek':
        dt = max(0, min(1, (f - 47) / (SLAM - 47))); ang = -56 * ss(5, 18, f) * (1 - dt ** 2)
        if f > SLAM: ang = -2.5 * math.exp(-(f - SLAM) * .8) * abs(math.sin((f - SLAM) * 1.5))
    if MODE in ('shirt', 'tree'): ang = 0
    if MODE == 'back': ang = -100
    hinge.rotation_euler = (0, 0, math.radians(ang)); key(hinge, f)
    # camera: tracks, eases in on the look, shakes on the slam
    g = f - SLAM; sk = math.exp(-g * .33) if g >= 0 else 0
    cx = lerp(-.62, .20, ss(-6, 40, f)); push = .5 * ss(30, 48, f) + .35 * ss(56, 84, f)
    cam.location = (cx + .035 * sk * math.sin(g * 2.6), -4.75 + push, 1.32 + .05 * sk * math.cos(g * 3.1))
    look = Vector((cx + .01 + .02 * sk * math.sin(g * 3.3), 1.2, 1.09 + .035 * sk * math.sin(g * 2.9 + 1)))
    if MODE == 'peek':
        cam.location = (.20 + .02 * sk * math.sin(g * 2.6), -3.9 + .75 * ss(0, 30, f), 1.32 + .03 * sk * math.cos(g * 3.1)); look = Vector((.21, 1.2, 1.09 + .02 * sk * math.sin(g * 2.9 + 1)))
    if MODE == 'shirt':
        q_ = ss(-10, 60, f); cam.location = (lerp(-1.66, -1.78, q_), lerp(-1.45, -.95, q_), 1.38); look = Vector((lerp(-1.76, -1.85, q_), 1.9, lerp(1.36, 1.39, q_)))
        cam.data.dof.focus_distance = (Vector((-1.86, 1.85, 1.6)) - cam.location).length
        sw = 5.5 * math.exp(-f * .05) * math.cos(f * .33); HK.rotation_euler = (0, math.radians(sw), 0); key(HK, f)
        sigh = ss(16, 21, f) * (1 - ss(24, 31, f)); slump = ss(24, 33, f); SH.scale = (1 + .02 * sigh, 1 + .25 * sigh, 1 + .025 * sigh - .012 * slump); SH.keyframe_insert('scale', frame=f)
        bl_ = max(0, 1 - abs(f - 35) / 2, 1 - abs(f - 55) / 1.8)
        for q, e, pu, ld, bw in SE:
            cam_t = ss(34, 38, f); pu.location = (lerp(.017, .001, cam_t), 0, lerp(.004, -.004, cam_t) - .016 * ss(20, 24, f) * (1 - cam_t)); key(pu, f)
            ld.rotation_euler = (math.radians(-lerp(0, 1, lerp(.42 + .1 * slump, 1, bl_)) * 120 + 62), q * .22, 0); key(ld, f)
            bw.rotation_euler = (0, q * math.radians(20 + 6 * sigh), 0); key(bw, f)
    if MODE == 'back':
        cam.location = (.32 + .01 * math.sin(f * .05), lerp(-2.5, -2.15, ss(0, 80, f)) - .55 * ss(84, 116, f), 1.28); look = Vector((.34, 1.9, 1.12))
    if MODE == 'tree':
        cam.location = (.32, lerp(-3.1, -2.85, ss(0, 80, f)), 1.24); look = Vector((.33, 1.0, 1.2))
    if NEW: cam.data.dof.focus_distance = (Vector((p.x, p.y, 1.2)) - cam.location).length
    cam.rotation_euler = (look - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.rotation_euler[1] += .012 * sk * math.sin(g * 2.2); key(cam, f)
    if MODE in ('hook', 'peek'): cam.data.dof.focus_distance = lerp((p - cam.location).length, 6.2, ss(66, 82, f))
    cam.data.dof.keyframe_insert('focus_distance', frame=f)
    nail.rotation_euler = (0, math.radians(-13 * (1 - math.exp(-g * .5) * math.cos(g * 1.1))) if g > 0 and MODE == 'hook' else (0 if MODE == 'hook' else math.radians(-13)), 0); key(nail, f)
    for i, b in enumerate(gar):
        b.rotation_euler = (0, (.5 if MODE == 'hook' else .2) * sk * math.sin(g * 1.7 + i), 0); key(b, f)
    for o, x, vx, vy, d0 in crumbs:
        if NEW: o.location = (0, 0, -5); key(o, f); continue
        tt = max(0, (g - d0) / 30); o.location = (x + vx * tt, WY - .08 - vy * tt, max(.008, DH + .1 - 4.9 * tt * tt)) if g > d0 else (x, WY + .1, DH + .3); key(o, f)
    if NEW:
        TOP.location = (sd * .3 * .9025, -fw * .3 * .9025, zt0); TOP.rotation_euler = (fw * .3 * 2 * .95 / L * .8, sd * .3 * 2 * .95 / L, 0); key(TOP, f)
    if MODE == 'back':
        sf_ = dict(top=1 - ss(85, 88, f), cap=1 - .5 * ss(85, 90, f), sh=1 - .8 * ss(85, 91, f), sc=1 - .65 * ss(86, 93, f))
        for o, bs, g_ in SNOW: o.scale = bs * sf_[g_]; o.keyframe_insert('scale', frame=f)
        p85 = P(85)
        for o, (lx, ly, lz), (vx, vy), d0, rr in FALL:
            if f < 85 + d0: o.location = (0, 0, -5)
            else:
                tt = (f - 85 - d0) / 30; tl = math.sqrt(max(0, lz - rr) / 4.9); tc = min(tt, tl)
                o.location = (p85.x + lx + vx * tc, p85.y + ly + vy * tc, max(rr, lz - 4.9 * tt * tt))
            key(o, f)
    if MODE == 'tree':
        sq = math.sin(math.pi * max(0, min(1, (f - 8) / 6)))
        TR.location = TRP(f) + Vector((0, 0, .34)); TR.scale = (1.25 * (1 + .03 * sq), 1.25 * (1 + .03 * sq), 1.25 * (1 - .05 * sq)); TR.rotation_euler = (0, math.radians(1.2) * math.sin((f - 66) * .25) * ss(66, 70, f), 0)
        TR.keyframe_insert('location', frame=f); TR.keyframe_insert('scale', frame=f); TR.keyframe_insert('rotation_euler', frame=f)
        tl_ = .3 * ss(48, 53, f) + .36 * ss(48, 53, f) * (1 - ss(58, 63, f)) + (.06 * math.sin((f - 63) * .8) * math.exp(-(f - 63) * .15) if f > 63 else 0)
        STAR.rotation_euler = (0, tl_, 0); key(STAR, f)
        vz = DZ(f) - DZ(f - 1); TAIL.rotation_euler = (0, math.radians(6 * math.sin(f * .33) - 300 * vz + 5 * math.sin(f * .7)), 0); key(TAIL, f)
        for k in range(4):
            on = 1 if ((f - 1) // 3 + k) % 4 < 2 else 0
            inp = M['b%d' % k].node_tree.nodes['Principled BSDF'].inputs['Emission Strength']; inp.default_value = .3 + 4 * on; inp.keyframe_insert('default_value', frame=f)
        for o, k, j in BULBS:
            on = 1 if ((f - 1) // 3 + k) % 4 < 2 else 0; o.scale = (.011 * (1 + .4 * on), .011 * (1 + .4 * on), .015 * (1 + .4 * on)); o.keyframe_insert('scale', frame=f)
# slipper comes off at the threshold and stays
if MODE == 'hook': w, fh = lost_pos
else: w, fh, LOST_F = Vector((.32, 0, 0)), math.radians(180), -20
for f in range(0, N + 2):
    t = max(0, min(1, (f - LOST_F) / 7)); hop = .13 * math.sin(math.pi * t)
    LS.location = (w.x + .05 * t, 1.66 - .1 * t, .067 + hop); LS.rotation_euler = (-2.2 * math.sin(math.pi * t) * .5, 0, fh + 2.4 * t); key(LS, f)
    on = f >= LOST_F
    for o in LS.children: o.hide_render = not on; o.keyframe_insert('hide_render', frame=f)
    for o in limb['ft', 1].children:
        if o.name.startswith(('s1', 's2', 's3')): o.hide_render = on; o.keyframe_insert('hide_render', frame=f)
for a in bpy.data.actions:
    try: cs = a.fcurves
    except AttributeError: cs = [c for l in a.layers for s_ in l.strips for b in s_.channelbags for c in b.fcurves]
    for c in cs:
        for k in c.keyframe_points: k.interpolation = 'CONSTANT' if 'hide' in c.data_path else 'LINEAR'

# ---------- light
light('AREA', (-3.4, -3.6, 2.6), (.1, 1.0, .9), 390, (1, .92, .82), .9)
light('AREA', (2.6, -4.4, 2.0), (.1, 1.0, .9), 34, (.66, .8, 1), 2)
if MODE == 'shirt': light('AREA', (-3.3, .5, 2.2), (-1.8, 1.9, 1.5), 26, (1, .9, .78), .35)
light('AREA', (0, .6, 2.86), (0, .9, 0), 38, (1, .8, .58), 1.1)
light('AREA', (.2, 3.2, 2.9), (.2, 3.0, 0), 95, (.72, .88, 1), 1.2)
w_ = bpy.data.worlds.new('W'); S.world = w_; w_.use_nodes = True
bg = next(n for n in w_.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (1, .9, .8, 1); bg.inputs[1].default_value = .08

# ---------- render
S.render.engine = 'CYCLES'; c = S.cycles; c.device = 'CPU'; c.samples = SPP; c.use_denoising = True; c.use_adaptive_sampling = True; c.adaptive_threshold = .03
c.max_bounces = 5; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.sample_clamp_indirect = 4; c.caustics_reflective = c.caustics_refractive = False
S.render.use_persistent_data = True; S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = 1080, 1920, PCT
S.render.fps = 30; S.render.use_motion_blur = BLUR; S.render.motion_blur_shutter = .32
S.view_settings.view_transform = 'Khronos PBR Neutral'; S.view_settings.exposure = .18
S.render.image_settings.file_format = 'PNG'
fl = [int(x) for x in FR.split(',')] if '-' not in FR else list(range(int(FR.split('-')[0]), int(FR.split('-')[1]) + 1, int((FR.split('/') + [1])[1]) if '/' in FR else 1))
os.makedirs(OUT, exist_ok=True)
for f in fl:
    fn = f'{OUT}/{f:04d}.png'
    if os.path.exists(fn): continue
    a = time.time(); S.frame_set(f); S.render.filepath = fn; bpy.ops.render.render(write_still=True); print('FRAME', f, round(time.time() - a, 1), flush=True)
