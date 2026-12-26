# TerraMind Studio → Blender: blast simulation video from the result file (scene.json + motion.bin).
# This script draws the result and calculates nothing: hole firing times, rock motion, muckpile and texts all come from the file.
#
# Use inside Blender (4.2 LTS or newer): Scripting tab → Open → build_scene.py → Run Script.
# Headless:  blender -b -P build_scene.py -- --render [--quality preview|final] [--engine eevee|cycles] [--res 720|1080|2160]
#            [--lang ar,en] [--stills 8] [--at 12.5,20] [--frames a:b] [--scale 50] [--data <folder>] [--no-dust]
#            --verify   compares the built scene with the result file (firing times, rock reach) and writes output/verify.json
import bpy, json, base64, math, os, sys, time, random
import numpy as np
from mathutils import Vector

ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    if name in ARGV:
        i = ARGV.index(name)
        return ARGV[i + 1] if i + 1 < len(ARGV) and not ARGV[i + 1].startswith('--') else True
    return default
def find_data_dir():
    cands = [arg('--data')]
    try: cands.append(os.path.dirname(os.path.abspath(__file__)))
    except NameError: pass
    for t in bpy.data.texts:
        if t.filepath: cands.append(os.path.dirname(bpy.path.abspath(t.filepath)))
    for c in cands + [os.getcwd()]:
        if c and os.path.isfile(os.path.join(c, 'scene.json')): return c
    raise SystemExit('scene.json not found — keep build_scene.py inside the exported folder or pass --data <folder>')
DIR = find_data_dir(); D = json.load(open(os.path.join(DIR, 'scene.json'), encoding='utf-8'))
OPT = D['options']; FPS = int(OPT['fps']); DUR = float(OPT['duration']); NF = int(round(FPS * DUR)); TL = D['timeline']; ST = D['style']; RES = D['result']
FU, FN = D['frame']['u'], D['frame']['n']
def log(*a): print('[TerraMind]', *a, flush=True)
def sec(t): return max(1, int(round(t * FPS)) + 1)
def hexc(h): h = h.lstrip('#'); return tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (0, 2, 4))
def world(u, w, z): return np.stack([u * FU[0] + w * FN[0], u * FU[1] + w * FN[1], z], axis=-1).astype(np.float32)

# ---------------------------------------------------------------- compatibility helpers (Blender 4.2 … 5.x)
def set_enum(obj, prop, values):
    for v in values:
        try: setattr(obj, prop, v); return v
        except Exception: pass
def transparent(mat):
    for prop, val in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
        try: setattr(mat, prop, val)
        except Exception: pass
def fcurves(idb):
    act = idb.animation_data.action if idb.animation_data else None
    if not act: return []
    try: return list(act.fcurves)
    except AttributeError: return [fc for la in act.layers for st in la.strips for cb in st.channelbags for fc in cb.fcurves]
def interp(idb, kind):
    for fc in fcurves(idb):
        for k in fc.keyframe_points: k.interpolation = kind
def set_in(node, names, value):
    for n in names:
        if n in node.inputs:
            try: node.inputs[n].default_value = value; return
            except Exception: pass

# ---------------------------------------------------------------- reset
for sc in list(bpy.data.scenes)[1:]: bpy.data.scenes.remove(sc)
for coll_ in (bpy.data.objects, bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.images, bpy.data.worlds, bpy.data.collections, bpy.data.node_groups):
    for b in list(coll_):
        try: coll_.remove(b)
        except Exception: pass
try:
    import addon_utils; addon_utils.enable('cycles', default_set=True)
except Exception: pass
SC = bpy.data.scenes[0]; SC.name = 'Blast_3D'; SC.render.fps = FPS; SC.frame_start = 1; SC.frame_end = NF; SC.unit_settings.system = 'METRIC'
if bpy.context.window: bpy.context.window.scene = SC
COL = {}
def link(obj, cname):
    if cname not in COL: COL[cname] = bpy.data.collections.new(cname); SC.collection.children.link(COL[cname])
    COL[cname].objects.link(obj); return obj
def key_show(obj, a, b=None):
    obj.hide_render = True; obj.keyframe_insert('hide_render', frame=1); obj.hide_viewport = False
    obj.hide_render = False; obj.keyframe_insert('hide_render', frame=max(1, a))
    if b and b <= NF: obj.hide_render = True; obj.keyframe_insert('hide_render', frame=b)

# ---------------------------------------------------------------- video time → simulated time (seconds); −1 = before the blast
MAP = D['timemap']; T_END = MAP[0][3]
def sim_keys(fn, before):
    fn(1, before)
    for n, (a0, s0, a1, s1) in enumerate(MAP):
        fn(sec(a0) - 1, before); fn(sec(a0), s0); fn(sec(a1), s1)
        nxt = sec(TL['replay'][0]) if n == 0 else None
        if nxt: fn(nxt - 1, s1); fn(nxt, before)
def sim_at(frame):
    t = -1.0
    if frame >= sec(TL['replay'][0]) and frame < sec(MAP[1][0]): return -1.0
    for a0, s0, a1, s1 in MAP:
        f0, f1 = sec(a0), sec(a1)
        if frame >= f0: t = s0 + (s1 - s0) * min(1.0, (frame - f0) / max(1, f1 - f0))
    return t

# ---------------------------------------------------------------- materials
def node_mat(name):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    nt = m.node_tree; return m, nt.nodes, nt.links, nt.nodes.get('Principled BSDF'), nt.nodes.get('Material Output')
def simple_mat(name, color, rough=0.8, emit=0.0):
    m, N, Lk, bsdf, out = node_mat(name); set_in(bsdf, ['Base Color'], (*color, 1)); set_in(bsdf, ['Roughness'], rough)
    if emit: set_in(bsdf, ['Emission Color', 'Emission'], (*color, 1)); set_in(bsdf, ['Emission Strength'], emit)
    return m
def image_material(name, path, strength=1.0):
    m, N, Lk, bsdf, out = node_mat(name); N.remove(bsdf)
    img = N.new('ShaderNodeTexImage'); img.image = bpy.data.images.load(path, check_existing=True); em = N.new('ShaderNodeEmission'); set_in(em, ['Strength'], strength); tr = N.new('ShaderNodeBsdfTransparent'); mix = N.new('ShaderNodeMixShader')
    Lk.new(img.outputs['Color'], em.inputs['Color']); Lk.new(img.outputs['Alpha'], mix.inputs[0]); Lk.new(tr.outputs[0], mix.inputs[1]); Lk.new(em.outputs[0], mix.inputs[2]); Lk.new(mix.outputs[0], out.inputs['Surface']); transparent(m); return m, img.image
def mix_rgb(N, Lk, fac, a, b):
    x = N.new('ShaderNodeMix'); x.data_type = 'RGBA'
    for sock, v in ((x.inputs[0], fac), (x.inputs[6], a), (x.inputs[7], b)):
        if hasattr(v, 'links'): Lk.new(v, sock)
        else: sock.default_value = v
    return x.outputs[2]
def rock_noise(N, Lk, scale, detail=8.0):
    tc = N.new('ShaderNodeTexCoord'); n = N.new('ShaderNodeTexNoise'); set_in(n, ['Scale'], scale); set_in(n, ['Detail'], detail); Lk.new(tc.outputs['Object'], n.inputs['Vector'])
    return n.outputs[0]
def ground_material():
    m, N, Lk, bsdf, out = node_mat('Ground'); c = lambda k: (*hexc(ST[k]), 1); big, small = rock_noise(N, Lk, 0.06), rock_noise(N, Lk, 0.9, 12.0)
    geo = N.new('ShaderNodeNewGeometry'); sn = N.new('ShaderNodeSeparateXYZ'); Lk.new(geo.outputs['Normal'], sn.inputs[0]); slope = N.new('ShaderNodeMapRange'); set_in(slope, ['From Min'], 0.95); set_in(slope, ['From Max'], 0.7); Lk.new(sn.outputs['Z'], slope.inputs[0])
    base = mix_rgb(N, Lk, big, c('sand_dark'), c('sand_light')); base = mix_rgb(N, Lk, slope.outputs[0], base, c('rock'))
    # broken rock wherever the surface no longer matches the original ground
    at = N.new('ShaderNodeAttribute'); at.attribute_name = 'z0'; sp = N.new('ShaderNodeSeparateXYZ'); Lk.new(geo.outputs['Position'], sp.inputs[0]); sub = N.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'; Lk.new(sp.outputs['Z'], sub.inputs[0]); Lk.new(at.outputs['Fac'], sub.inputs[1]); ab = N.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; Lk.new(sub.outputs[0], ab.inputs[0])
    dig = N.new('ShaderNodeMapRange'); set_in(dig, ['From Min'], 0.15); set_in(dig, ['From Max'], 0.6); Lk.new(ab.outputs[0], dig.inputs[0]); bc = hexc(ST['broken']); broken = mix_rgb(N, Lk, small, (bc[0] * 0.35, bc[1] * 0.35, bc[2] * 0.35, 1), (*bc, 1)); base = mix_rgb(N, Lk, dig.outputs[0], base, broken)
    Lk.new(base, bsdf.inputs['Base Color']); set_in(bsdf, ['Roughness'], 0.95); bump = N.new('ShaderNodeBump'); set_in(bump, ['Strength'], 0.6); set_in(bump, ['Distance'], 0.9); rough = N.new('ShaderNodeMath'); rough.operation = 'MAXIMUM'; Lk.new(slope.outputs[0], rough.inputs[0]); Lk.new(dig.outputs[0], rough.inputs[1]); st_ = N.new('ShaderNodeMapRange'); set_in(st_, ['To Min'], 0.12); set_in(st_, ['To Max'], 1.0); Lk.new(rough.outputs[0], st_.inputs[0]); Lk.new(st_.outputs[0], bump.inputs['Strength'])
    mid = rock_noise(N, Lk, 0.28, 10.0); hsum = N.new('ShaderNodeMath'); hsum.operation = 'MULTIPLY_ADD'; Lk.new(mid, hsum.inputs[0]); hsum.inputs[1].default_value = 3.0; Lk.new(small, hsum.inputs[2]); Lk.new(hsum.outputs[0], bump.inputs['Height']); Lk.new(bump.outputs['Normal'], bsdf.inputs['Normal']); return m
def rock_material(k):
    m, N, Lk, bsdf, out = node_mat(f'Rock_{k}'); bc = hexc(ST['broken']); f = 0.75 + 0.12 * k; n = rock_noise(N, Lk, 3.0); Lk.new(mix_rgb(N, Lk, n, tuple(v * f * 0.45 for v in bc) + (1,), tuple(min(1, v * f * 1.25) for v in bc) + (1,)), bsdf.inputs['Base Color']); set_in(bsdf, ['Roughness'], 0.9); return m
def ramp_material():
    m, N, Lk, bsdf, out = node_mat('Firing_time'); at = N.new('ShaderNodeAttribute'); at.attribute_name = 't01'; r = N.new('ShaderNodeValToRGB'); cs = D['ramp']; e = r.color_ramp.elements
    while len(e) < len(cs): e.new(0.5)
    for i, c in enumerate(cs): e[i].position = i / (len(cs) - 1); e[i].color = (*hexc(c), 1)
    Lk.new(at.outputs['Fac'], r.inputs[0]); Lk.new(r.outputs[0], bsdf.inputs['Base Color']); Lk.new(r.outputs[0], bsdf.inputs['Emission Color' if 'Emission Color' in bsdf.inputs else 'Emission']); set_in(bsdf, ['Emission Strength'], 0.9); return m

# ---------------------------------------------------------------- world
t0 = time.time(); w = bpy.data.worlds.new('Sky'); SC.world = w
try: w.use_nodes = True
except Exception: pass
WN, WL = w.node_tree.nodes, w.node_tree.links; bg = WN.get('Background') or WN.new('ShaderNodeBackground'); sky = WN.new('ShaderNodeTexSky'); set_enum(sky, 'sky_type', ['NISHITA', 'MULTIPLE_SCATTERING', 'SINGLE_SCATTERING', 'HOSEK_WILKIE'])
for p, v in (('sun_elevation', math.radians(52)), ('sun_disc', False), ('air_density', 1.2), ('sun_rotation', math.atan2(FN[0], FN[1]))):
    try: setattr(sky, p, v)
    except Exception: pass
WL.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.07
sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 3.4; sun.angle = math.radians(0.8); sun.color = (1.0, 0.94, 0.85); so = link(bpy.data.objects.new('Sun', sun), 'Lights'); el = math.radians(ST['sun_elevation']); a = math.radians(50)
hx, hy = FN[0] * math.cos(a) + FU[0] * math.sin(a), FN[1] * math.cos(a) + FU[1] * math.sin(a); so.rotation_mode = 'QUATERNION'; so.rotation_quaternion = Vector((-hx * math.cos(el), -hy * math.cos(el), -math.sin(el))).to_track_quat('-Z', 'Y')   # lights the free face from one side

# ---------------------------------------------------------------- motion data
MO = D['motion']; n, NFR, GR = MO['n'], MO['frames'], D['ground']; nc = GR['inu'] * GR['inw']; raw = np.fromfile(os.path.join(DIR, MO['file']), dtype='<i2')
assert raw.size == NFR * (n * 3 + nc), 'motion.bin does not match scene.json'
raw = raw.reshape(NFR, n * 3 + nc).astype(np.float32) * MO['scale']; PARC = raw[:, :n * 3].reshape(NFR, n, 3); SURF = raw[:, n * 3:].reshape(NFR, GR['inw'], GR['inu'])
def animate_keys(me, frames_co):
    # absolute shape keys, one per simulation frame: the mesh follows the result file exactly, without scripts at render time
    ob = me['ob']; ob.shape_key_add(name='f0', from_mix=False)
    for k in range(1, NFR): ob.shape_key_add(name=f'f{k}', from_mix=False)
    for k, kb in enumerate(me['me'].shape_keys.key_blocks):
        kb.data.foreach_set('co', frames_co(k).ravel()); kb.interpolation = 'KEY_LINEAR'
    sk = me['me'].shape_keys; sk.use_relative = False; fr = [kb.frame for kb in sk.key_blocks]; x0, dx = fr[0], (fr[-1] - fr[0]) / max(1, NFR - 1)
    def put(f, t): sk.eval_time = x0 + dx * min(NFR - 1, max(0.0, t) * MO['fps']); sk.keyframe_insert('eval_time', frame=f)
    sim_keys(put, -1.0); interp(sk, 'LINEAR')

# ground: bench, floor and muckpile as one surface
US, WS = np.array(GR['us'], np.float32), np.array(GR['ws'], np.float32); NU, NW = GR['nu'], GR['nw']; Z = np.frombuffer(base64.b64decode(GR['z']), dtype='<f4').reshape(NW, NU).copy(); gu, gw = np.meshgrid(US, WS)
idx = np.arange(NU * NW).reshape(NW, NU); q = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
if FU[0] * FN[1] - FU[1] * FN[0] < 0: q = q[:, ::-1]
me = bpy.data.meshes.new('Ground'); me.from_pydata(world(gu.ravel(), gw.ravel(), Z.ravel()).tolist(), [], q.tolist()); me.update(); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
try: me.set_sharp_from_angle(angle=math.radians(38))
except Exception: pass
me.attributes.new('z0', 'FLOAT', 'POINT').data.foreach_set('value', Z.ravel()); ground = link(bpy.data.objects.new('Ground', me), 'Site'); me.materials.append(ground_material())
def ground_co(k):
    z = Z.copy(); z[GR['j0']:GR['j0'] + GR['inw'], GR['i0']:GR['i0'] + GR['inu']] = SURF[k]; return world(gu.ravel(), gw.ravel(), z.ravel())
animate_keys({'ob': ground, 'me': me}, ground_co)

# ---------------------------------------------------------------- geometry nodes: small helpers
def geo_group(name):
    g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    return g, g.nodes.new('NodeGroupInput'), g.nodes.new('NodeGroupOutput')
def out_(node, name=None): return next(o for o in node.outputs if o.enabled and (name is None or o.name == name))
def attr(g, name, typ):
    x = g.nodes.new('GeometryNodeInputNamedAttribute'); x.data_type = typ; x.inputs['Name'].default_value = name; return out_(x, 'Attribute')
def math_(g, op, a, b=None, vec=False):
    x = g.nodes.new('ShaderNodeVectorMath' if vec else 'ShaderNodeMath'); x.operation = op; ins = [s for s in x.inputs if s.enabled]
    for s, v in zip(ins, (a, b)):
        if v is None: continue
        if hasattr(v, 'links'): g.links.new(v, s)
        else: s.default_value = v
    return out_(x)
def sim_value(g):
    v = g.nodes.new('ShaderNodeValue'); v.name = 'SIM_MS'
    def put(f, t): v.outputs[0].default_value = t * 1000; v.outputs[0].keyframe_insert('default_value', frame=f)
    sim_keys(put, -1.0); interp(g, 'LINEAR'); return v.outputs[0]
def use(obj, g): md = obj.modifiers.new('TerraMind', 'NODES'); md.node_group = g

# fragments: instances riding on the parcels of the result file. Sizes follow the predicted size curve; without a prediction one piece per parcel is drawn.
# Parcels that end on top of the muckpile carry extra pieces, which settle on its surface: the inside of the pile is hidden anyway.
rng = np.random.default_rng(7); sizes = D.get('sizes'); dims = np.array(MO['dims'], np.float32); u_, w_ax = US[GR['i0']:GR['i0'] + GR['inu']], WS[GR['j0']:GR['j0'] + GR['inw']]; du_, dw_ = float(u_[1] - u_[0]), float(w_ax[1] - w_ax[0])
def surf_at(k, u, w):                                                     # height of the drawn surface under a point (bilinear, same vertices as the mesh)
    fu = np.clip((u - u_[0]) / du_, 0, len(u_) - 1.001); fw = np.clip((w - w_ax[0]) / dw_, 0, len(w_ax) - 1.001); i, j = fu.astype(int), fw.astype(int); a, b = fu - i, fw - j; s = SURF[k]
    return (s[j, i] * (1 - a) + s[j, i + 1] * a) * (1 - b) + (s[j + 1, i] * (1 - a) + s[j + 1, i + 1] * a) * b
last = PARC[-1]; moved_ = np.abs(last - PARC[0]).max(1) > 0.05; vol = float(np.prod(dims)); ci_u = np.clip(((last[:, 0] - u_[0]) / du_ + 0.5).astype(int), 0, len(u_) - 1); ci_w = np.clip(((last[:, 1] - w_ax[0]) / dw_ + 0.5).astype(int), 0, len(w_ax) - 1)
topmost = moved_ & (SURF[-1][ci_w, ci_u] - last[:, 2] < vol * 1.45 / (du_ * dw_) * 0.8); base_n = max(1, min(3, 40000 // n)) if sizes else 1; skin = np.where(topmost)[0] if sizes else np.zeros(0, int); extra = int(min(90, 60000 // max(1, len(skin)))) if len(skin) else 0
pv = np.concatenate([np.tile(np.arange(n), base_n), np.repeat(skin, extra)]); N_ = len(pv); is_skin = np.arange(N_) >= n * base_n; off = (rng.random((N_, 3), dtype=np.float32) - 0.5) * dims * 1.15; off[:n] = 0     # the first piece of every parcel sits exactly on it
spread = np.stack([(rng.random(N_) - 0.5) * du_ * 1.15, (rng.random(N_) - 0.5) * dw_ * 1.15], 1).astype(np.float32); spread[~is_skin] = 0; off[is_skin] = np.stack([spread[is_skin, 0], spread[is_skin, 1], off[is_skin, 2] * 2.2], 1)     # in flight the extra pieces fill the space between parcels
size = np.interp(rng.random(N_), np.linspace(0, 1, len(sizes)), sizes).astype(np.float32) if sizes else np.full(N_, vol ** (1 / 3) * 0.9, np.float32); size = np.minimum(size, float(dims.min()) * 1.4)
settle = np.array([NFR - 1 - np.argmax(np.abs(PARC[::-1, k] - last[k]).max(1) > 0.02) for k in skin]) if len(skin) else np.zeros(0, int); st_f = np.zeros(N_, int); st_f[is_skin] = np.repeat(settle, extra)
def parcel_co(k):
    c = PARC[k][pv] + off
    if extra:
        m = is_skin; t = np.clip((k - st_f[m] + 3) / 4.0, 0, 1)[:, None]; land = PARC[k][pv[m]].copy(); land[:, :2] += spread[m]; land[:, 2] = surf_at(k, land[:, 0], land[:, 1]) + size[m] * 0.12; c[m] = c[m] * (1 - t) + land * t
    return world(c[:, 0], c[:, 1], c[:, 2])
pm = bpy.data.meshes.new('Parcels'); p0 = parcel_co(0); pm.from_pydata(p0.tolist(), [], []); pm.update(); par = link(bpy.data.objects.new('Parcels', pm), 'Blast')
pm.attributes.new('p0', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', p0.ravel()); pm.attributes.new('rot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', (rng.random((N_, 3)) * 6.28).astype(np.float32).ravel())
pm.attributes.new('spin', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', ((rng.random((N_, 3)) - 0.5) * 1.2).astype(np.float32).ravel()); pm.attributes.new('size', 'FLOAT', 'POINT').data.foreach_set('value', size); pm.attributes.new('pick', 'INT', 'POINT').data.foreach_set('value', rng.integers(0, 6, N_).astype(np.int32))
animate_keys({'ob': par, 'me': pm}, parcel_co)
rocks = bpy.data.collections.new('Rock_shapes'); rnd = random.Random(3)
import bmesh
for k in range(6):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.5); ax = [rnd.uniform(0.7, 1.15) for _ in range(3)]
    for _ in range(7):                                                   # flat broken faces: cut the sphere with random planes
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized(); h = rnd.uniform(0.28, 0.4)
        for v in bm.verts:
            e = v.co.dot(d) - h
            if e > 0: v.co -= d * e
    for v in bm.verts: v.co = Vector((v.co.x * ax[0], v.co.y * ax[1], v.co.z * ax[2]))
    rm = bpy.data.meshes.new(f'Rock_{k}'); bm.to_mesh(rm); bm.free(); rm.materials.append(rock_material(k)); rocks.objects.link(bpy.data.objects.new(f'Rock_{k}', rm))
g, gi, go = geo_group('Fragments'); pos = g.nodes.new('GeometryNodeInputPosition').outputs[0]; dist = math_(g, 'DISTANCE', pos, attr(g, 'p0', 'FLOAT_VECTOR'), vec=True)
cmp_ = g.nodes.new('FunctionNodeCompare'); cmp_.data_type = 'FLOAT'; cmp_.operation = 'GREATER_THAN'; ci = [s for s in cmp_.inputs if s.enabled]; g.links.new(dist, ci[0]); ci[1].default_value = 0.03      # rock still in place is part of the bench
sc_ = g.nodes.new('ShaderNodeVectorMath'); sc_.operation = 'SCALE'; g.links.new(attr(g, 'spin', 'FLOAT_VECTOR'), sc_.inputs[0]); g.links.new(dist, sc_.inputs['Scale']); rot = math_(g, 'ADD', attr(g, 'rot', 'FLOAT_VECTOR'), sc_.outputs[0], vec=True)
ci_ = g.nodes.new('GeometryNodeCollectionInfo'); ci_.inputs['Collection'].default_value = rocks; ci_.inputs['Separate Children'].default_value = True; ci_.inputs['Reset Children'].default_value = True
iop = g.nodes.new('GeometryNodeInstanceOnPoints'); g.links.new(gi.outputs[0], iop.inputs['Points']); g.links.new(cmp_.outputs[0], iop.inputs['Selection']); g.links.new(ci_.outputs[0], iop.inputs['Instance']); iop.inputs['Pick Instance'].default_value = True
g.links.new(attr(g, 'pick', 'INT'), iop.inputs['Instance Index']); g.links.new(rot, iop.inputs['Rotation']); g.links.new(attr(g, 'size', 'FLOAT'), iop.inputs['Scale']); g.links.new(iop.outputs[0], go.inputs[0]); use(par, g)

# holes: a coloured collar until the hole fires, then a short flash
HO = D['holes']; hc = [h['a'] for h in HO]; dl = np.array([h['d'] for h in HO], np.float32); lo, hi = float(dl.min()), float(dl.max())
def hole_points(name):
    m = bpy.data.meshes.new(name); m.from_pydata(hc, [], []); m.update(); m.attributes.new('delay', 'FLOAT', 'POINT').data.foreach_set('value', dl); m.attributes.new('t01', 'FLOAT', 'POINT').data.foreach_set('value', (dl - lo) / max(1.0, hi - lo)); m.attributes.new('live', 'FLOAT', 'POINT').data.foreach_set('value', np.array([1.0 if h['q'] > 0 else 0.0 for h in HO], np.float32)); return link(bpy.data.objects.new(name, m), 'Blast')
def shape(name, build, mat):
    bm = bmesh.new(); build(bm); m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); m.materials.append(mat); o = bpy.data.objects.new(name, m); return o
def on_holes(name, src, select):
    g, gi, go = geo_group(name); iop = g.nodes.new('GeometryNodeInstanceOnPoints'); oi = g.nodes.new('GeometryNodeObjectInfo'); oi.inputs['Object'].default_value = src; g.links.new(gi.outputs[0], iop.inputs['Points']); g.links.new(oi.outputs['Geometry'], iop.inputs['Instance']); g.links.new(select(g), iop.inputs['Selection'])
    rl = g.nodes.new('GeometryNodeRealizeInstances'); g.links.new(iop.outputs[0], rl.inputs[0]); g.links.new(rl.outputs[0], go.inputs[0]); use(hole_points(name), g)
collar = shape('Collar', lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.32, radius2=0.32, depth=1.6), ramp_material()); COLLAR_V = len(collar.data.vertices)
flash = shape('Flash', lambda bm: bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.9), simple_mat('Flash', (1.0, 0.55, 0.18), 1.0, 25.0))
def not_fired(g): return math_(g, 'MAXIMUM', math_(g, 'GREATER_THAN', math_(g, 'SUBTRACT', attr(g, 'delay', 'FLOAT'), sim_value(g)), 1e-3), math_(g, 'SUBTRACT', 1.0, attr(g, 'live', 'FLOAT')))
def firing(g):
    age = math_(g, 'SUBTRACT', sim_value(g), attr(g, 'delay', 'FLOAT')); return math_(g, 'MULTIPLY', attr(g, 'live', 'FLOAT'), math_(g, 'MULTIPLY', math_(g, 'GREATER_THAN', age, -1e-3), math_(g, 'LESS_THAN', age, 45.0)))
on_holes('Collars', collar, not_fired); on_holes('Flashes', flash, firing)

# dust: visual effect only — one soft cloud per row and pass, growing from the firing time of the row
if not arg('--no-dust'):
    m, N, Lk, bsdf, out = node_mat('Dust'); N.remove(bsdf); vol = N.new('ShaderNodeVolumeScatter'); set_in(vol, ['Color'], (0.90, 0.76, 0.58, 1)); glow = N.new('ShaderNodeEmission'); set_in(glow, ['Color'], (0.62, 0.46, 0.30, 1)); addv = N.new('ShaderNodeAddShader'); tc = N.new('ShaderNodeTexCoord'); ln = N.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; Lk.new(tc.outputs['Object'], ln.inputs[0]); fall = N.new('ShaderNodeMapRange'); set_in(fall, ['From Min'], 1.0); set_in(fall, ['From Max'], 0.25); Lk.new(ln.outputs['Value'], fall.inputs[0])
    nz = N.new('ShaderNodeTexNoise'); set_in(nz, ['Scale'], 2.2); set_in(nz, ['Detail'], 5.0); Lk.new(tc.outputs['Object'], nz.inputs['Vector']); cut = N.new('ShaderNodeMapRange'); set_in(cut, ['From Min'], 0.45); set_in(cut, ['From Max'], 0.75); Lk.new(nz.outputs[0], cut.inputs[0]); inf = N.new('ShaderNodeObjectInfo')
    d = cut.outputs[0]
    for s in (fall.outputs[0], inf.outputs['Alpha']): x = N.new('ShaderNodeMath'); x.operation = 'MULTIPLY'; Lk.new(d, x.inputs[0]); Lk.new(s, x.inputs[1]); d = x.outputs[0]
    g_ = N.new('ShaderNodeMath'); g_.operation = 'MULTIPLY'; g_.inputs[1].default_value = 0.42; Lk.new(d, g_.inputs[0]); Lk.new(g_.outputs[0], glow.inputs['Strength']); Lk.new(d, vol.inputs['Density']); Lk.new(vol.outputs[0], addv.inputs[0]); Lk.new(glow.outputs[0], addv.inputs[1]); Lk.new(addv.outputs[0], out.inputs['Volume']); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0); dm = bpy.data.meshes.new('Dust'); bm.to_mesh(dm); bm.free(); dm.materials.append(m)
    rows = {}
    for h in HO:
        if h['q'] > 0: rows.setdefault(h['row'], []).append(h)
    rows = [rows[k] for k in sorted(rows)]; rows = rows[::max(1, math.ceil(len(rows) / 7))]
    for r, hs in enumerate(rows):
        P = np.array([h['a'] for h in hs]); us = P[:, 0] * FU[0] + P[:, 1] * FU[1]; ws = P[:, 0] * FN[0] + P[:, 1] * FN[1]; span = float(us.max() - us.min()); parts = max(1, min(4, int(span / 22) + 1))
        for k in range(parts):
            uc = float(us.min()) + span * (k + 0.5) / parts; near = min(hs, key=lambda h: abs(h['a'][0] * FU[0] + h['a'][1] * FU[1] - uc)); ts = near['d'] / 1000.0; o = link(bpy.data.objects.new(f'Dust_{r}_{k}', dm), 'Dust'); wc = float(ws.mean()); o.rotation_euler = (0, 0, math.atan2(FU[1], FU[0])); half = max(5.0, span / parts * 0.75); H = D['frame']['H']
            o.hide_render = True; o.keyframe_insert('hide_render', frame=1)
            for (a0, s0, a1, s1), end in zip(MAP, (TL['replay'][0], TL['result'][0] + 1.5)):
                rate = (a1 - a0) / (s1 - s0)
                for age, gx, gz, lift, alpha in ((0.0, 0.15, 0.1, 0.0, 0.0), (0.12, 0.7, 0.5, 0.1, 0.5), (0.6, 1.0, 1.0, 0.35, 0.32), (2.2, 1.25, 1.35, 0.6, 0.10), (3.4, 1.4, 1.5, 0.75, 0.0)):
                    f = sec(min(end, a0 + (ts + age) * rate)); o.scale = (half * gx * 1.15, 8.0 * gx + 4 * gz, (4.0 + H * 0.6) * gz); o.location = Vector(world(np.float32(uc), np.float32(wc + 2.5 * gx), np.float32(near['a'][2] + H * lift)).tolist()); o.color = (1, 1, 1, alpha); o.keyframe_insert('scale', frame=f); o.keyframe_insert('location', frame=f); o.keyframe_insert('color', frame=f)
                o.hide_render = False; o.keyframe_insert('hide_render', frame=sec(a0 + ts * rate)); o.hide_render = True; o.keyframe_insert('hide_render', frame=sec(end))

# clearance outlines, muckpile reach, protected points
cam_data = bpy.data.cameras.new('Camera'); cam = link(bpy.data.objects.new('Camera', cam_data), 'Camera'); SC.camera = cam; cam_data.clip_start = 0.5; cam_data.clip_end = 60000
for k, l in enumerate(D['lines']):
    cu = bpy.data.curves.new(f'Line_{k}', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = l['width']; sp = cu.splines.new('POLY'); sp.points.add(len(l['pts']) - 1); sp.points.foreach_set('co', [v for p in l['pts'] for v in (*p, 1)]); sp.use_cyclic_u = bool(l.get('closed')); cu.materials.append(simple_mat(f'Line_{k}', hexc(l['color']), 0.6, 1.6)); o = link(bpy.data.objects.new(f'Line_{k}', cu), 'Zones'); o.visible_shadow = False; key_show(o, sec(l['show'][0]), sec(l['show'][1]))
for k, l in enumerate(D['labels']):
    p = os.path.join(DIR, l['file'])
    if not os.path.isfile(p): continue
    mat, img = image_material(f'Label_{k}', p, 1.3); hgt = l['size']; wid = hgt * img.size[0] / max(1, img.size[1]); bm = bmesh.new(); vs = [bm.verts.new((x * wid / 2, y * hgt / 2, 0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; bm.faces.new(vs); uvl = bm.loops.layers.uv.new('UVMap')
    for lo_, uv in zip(bm.faces[:][0].loops if hasattr(bm.faces, 'ensure_lookup_table') and not bm.faces.ensure_lookup_table() else [], ((0, 0), (1, 0), (1, 1), (0, 1))): lo_[uvl].uv = uv
    lm = bpy.data.meshes.new(f'Label_{k}'); bm.to_mesh(lm); bm.free(); lm.materials.append(mat); o = link(bpy.data.objects.new(f'Label_{k}', lm), 'Labels'); base = Vector(l['pos']); lift = hgt * (1.6 if l['pin'] else 1.0); o.location = base + Vector((0, 0, lift)); o.visible_shadow = False
    con = o.constraints.new('COPY_ROTATION'); con.target = cam; key_show(o, sec(l['show'][0]), sec(l['show'][1]))
    pin = shape(f'Pin_{k}', lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=hgt * 0.02, radius2=hgt * 0.02, depth=lift), simple_mat(f'Pin_{k}', hexc(l['color']), 0.5, 1.0)); link(pin, 'Labels'); pin.location = base + Vector((0, 0, lift / 2)); pin.visible_shadow = False; key_show(pin, sec(l['show'][0]), sec(l['show'][1]))

# camera
target = link(bpy.data.objects.new('CamTarget', None), 'Camera'); tt = cam.constraints.new('TRACK_TO'); tt.target = target; tt.track_axis = 'TRACK_NEGATIVE_Z'; tt.up_axis = 'UP_Y'
for s in D['camera']:
    fa, fb = sec(s['t'][0]), sec(s['t'][1]) - 1
    for fr, pos, tgt in ((fa, s['from'], s['look'][0]), (max(fa + 1, fb), s['to'], s['look'][1])):
        cam.location = pos; cam.keyframe_insert('location', frame=fr); target.location = tgt; target.keyframe_insert('location', frame=fr)
    cam_data.lens = s['lens']; cam_data.keyframe_insert('lens', frame=fa)
interp(cam_data, 'CONSTANT'); interp(cam, 'LINEAR'); interp(target, 'LINEAR')
log('scene built in', round(time.time() - t0, 1), 's ·', n, 'parcels ·', N_, 'fragments ·', NFR, 'frames of motion ·', len(HO), 'holes')

# ---------------------------------------------------------------- render settings
def setup_render(scene, engine, res, quality):
    r = scene.render; wd = {'720': 1280, '1080': 1920, '2160': 3840}.get(str(res), 1920); k = float(arg('--scale', 100)) / 100; r.resolution_x = int(wd * k / 2) * 2; r.resolution_y = int(wd * 9 / 16 * k / 2) * 2; r.resolution_percentage = 100      # H.264 needs even sizes
    if engine == 'cycles':
        r.engine = 'CYCLES'; scene.cycles.samples = int(arg('--samples', 24 if quality == 'preview' else 96)); scene.cycles.use_denoising = True; scene.cycles.volume_bounces = 0 if quality == 'preview' else 1; scene.cycles.max_bounces = 4
        try: scene.cycles.volume_step_rate = 4.0 if quality == 'preview' else 2.0
        except Exception: pass
        try:
            pr = bpy.context.preferences.addons['cycles'].preferences
            for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
                try: pr.compute_device_type = kind; pr.get_devices()
                except Exception: continue
                gpu = [d for d in pr.devices if d.type != 'CPU']
                if gpu:
                    for d in gpu: d.use = True
                    scene.cycles.device = 'GPU'; break
        except Exception: pass
    else:
        set_enum(r, 'engine', ['BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'])
        for p, v in (('taa_render_samples', 12 if quality == 'preview' else 64), ('use_shadows', True), ('use_raytracing', quality != 'preview'), ('volumetric_tile_size', '8' if quality == 'preview' else '4'), ('volumetric_end', 600.0), ('use_volumetric_shadows', True)):
            try: setattr(scene.eevee, p, v)
            except Exception: pass
    for vt, looks in (('Khronos PBR Neutral', ('None',)), ('AgX', ('AgX - Punchy',)), ('Filmic', ('Medium High Contrast',))):
        try: scene.view_settings.view_transform = vt
        except Exception: continue
        for look in looks:
            try: scene.view_settings.look = look; break
            except Exception: pass
        break
    scene.view_settings.exposure = float(ST.get('exposure', 0.0))
def set_video(scene, path):
    s = scene.render.image_settings
    try: s.media_type = 'VIDEO'
    except Exception: pass
    s.file_format = 'FFMPEG'; ff = scene.render.ffmpeg; ff.format = 'MPEG4'; ff.codec = 'H264'
    try: ff.constant_rate_factor = 'HIGH'
    except Exception: pass
    ff.audio_codec = 'NONE'; scene.render.filepath = path
ENGINE = arg('--engine', OPT.get('engine', 'eevee')); QUALITY = arg('--quality', OPT.get('quality', 'final')); setup_render(SC, ENGINE, arg('--res', OPT.get('res', '1080')), QUALITY)

# titles: one compositing scene per language (3D + transparent overlays)
def new_strip(fn, *a):
    try: return fn(*a, fit_method='FIT')
    except TypeError: return fn(*a)
def final_scene(lang, source):
    sc = bpy.data.scenes.new('Final_' + lang.upper()); sc.render.fps = FPS; sc.frame_start = 1; sc.frame_end = NF
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = SC.render.resolution_x, SC.render.resolution_y, SC.render.resolution_percentage; sc.view_settings.view_transform = 'Standard'
    se = sc.sequence_editor_create(); st = se.strips if hasattr(se, 'strips') else se.sequences; off_ = SC.frame_start
    base = st.new_scene('3D', SC, 1, 1) if source == 'scene' else new_strip(st.new_movie, '3D', source, 1, off_)
    if source == 'scene': base.frame_final_end = NF + 1
    for k, ov in enumerate(D['overlays']):
        p = os.path.join(DIR, ov['files'].get(lang, ''))
        if not os.path.isfile(p): continue
        a, b = sec(ov['t'][0]), max(sec(ov['t'][0]) + 1, sec(ov['t'][1])); im = new_strip(st.new_image, f'ov{k}', p, 6 + (k % 2) if ov.get('cut') else 2 + (k % 4), a); im.frame_final_end = b
        if ov.get('box'):                                                 # cropped card: put it back at its place on the 1920 × 1080 page
            x, y, bw, bh = ov['box'][lang]; s1 = sc.render.resolution_x / 1920; im.transform.scale_x = im.transform.scale_y = s1; im.transform.offset_x = (x + bw / 2 - 960) * s1; im.transform.offset_y = (540 - y - bh / 2) * s1
        try: im.blend_type = 'ALPHA_OVER'
        except Exception: pass
        if ov.get('cut'): continue
        fade = min(int(FPS * 0.4), max(1, (b - a) // 4))
        for fr, v in ((a, 0.0), (a + fade, 1.0), (b - fade, 1.0), (b, 0.0)): im.blend_alpha = v; im.keyframe_insert('blend_alpha', frame=fr)
    return sc

# ---------------------------------------------------------------- check the scene against the result file
def verify():
    rep = {'holes': len(HO), 'frames_checked': 0, 'firing_mismatches': [], 'blender': bpy.app.version_string}; live = np.array([h['q'] > 0 for h in HO]); dg = bpy.context.evaluated_depsgraph_get()
    for a0, s0, a1, s1 in MAP:
        f0, f1 = sec(a0) - 1, sec(a1); step = max(1, (f1 - f0) // 70); prev = None
        for f in list(range(f0, f1, step)) + [f1]:
            SC.frame_set(f); dg.update(); ev = bpy.data.objects['Collars'].evaluated_get(dg); shown = len(ev.data.vertices) // COLLAR_V; want = int(np.sum(~live | (dl > sim_at(f) * 1000 + 1e-3))); rep['frames_checked'] += 1
            near = np.any(np.abs(dl - sim_at(f) * 1000) < 0.05)                 # a hole firing exactly on this frame may fall on either side
            if abs(shown - want) > (1 if near else 0) * int(np.sum(np.abs(dl - sim_at(f) * 1000) < 0.05)): rep['firing_mismatches'].append([f, shown, want])
    co = np.empty(N_ * 3, np.float32); SC.frame_set(sec(MAP[0][2])); dg.update(); g = par.modifiers['TerraMind']; g.show_viewport = False; dg.update(); par.evaluated_get(dg).data.vertices.foreach_get('co', co); g.show_viewport = True; c = co.reshape(-1, 3)[:n]
    u = c[:, 0] * FU[0] + c[:, 1] * FU[1]; w_ = c[:, 0] * FN[0] + c[:, 1] * FN[1]; fr = np.array(MO['front'])[np.clip(((u - MO['u0']) / MO['cu']).astype(int), 0, len(MO['front']) - 1)]; fired = np.repeat(live, MO['perHole'])[:n]; ds = np.sort((w_ - fr)[fired]); r95 = float(max(0, ds[min(len(ds) - 1, int(len(ds) * 0.95))])); top = float(c[fired, 2].max())
    rep.update({'reach95_video_m': round(r95, 2), 'reach95_file_m': RES['reach95_m'], 'reach_max_video_m': round(float(ds[-1]), 2), 'reach_max_file_m': RES['reach_max_m'], 'muck_top_video_m': round(top, 2), 'muck_height_file_m': RES['muck_height_m']})
    rep['ok'] = not rep['firing_mismatches'] and abs(r95 - RES['reach95_m']) < 0.1 and abs(rep['reach_max_video_m'] - RES['reach_max_m']) < 0.1; return rep

OUT = os.path.join(DIR, 'output'); name = D['project']['file']; LANGS = [l for l in str(arg('--lang', ','.join(OPT['langs']))).split(',') if l]
if arg('--verify'):
    os.makedirs(OUT, exist_ok=True); rep = verify(); json.dump(rep, open(os.path.join(OUT, 'verify.json'), 'w'), indent=1); log('VERIFY', 'OK' if rep['ok'] else 'FAILED', json.dumps(rep))
    if not rep['ok']: sys.exit(1)
elif not arg('--render'):
    for l in LANGS: final_scene(l, 'scene')
    if bpy.context.window: bpy.context.window.scene = SC
    log('done. Render "Blast_3D" for the clean video, or "Final_AR" / "Final_EN" for the version with titles.')
else:
    os.makedirs(OUT, exist_ok=True); stills = arg('--stills'); at_ = arg('--at')
    if stills or at_:
        os.makedirs(os.path.join(OUT, 'stills'), exist_ok=True); fr_ = [sec(float(x)) for x in str(at_).split(',')] if at_ else [max(1, int((k + 0.5) / int(stills) * NF)) for k in range(int(stills))]
        for k, fr in enumerate(fr_): SC.frame_set(fr); SC.render.image_settings.file_format = 'PNG'; SC.render.filepath = os.path.join(OUT, 'stills', f'frame_{fr:05d}.png'); t = time.time(); bpy.ops.render.render(write_still=True); log(f'TMPROGRESS {k + 1}/{len(fr_)} still frame {fr} ({round(time.time() - t, 1)} s)')
        sys.exit(0)
    if arg('--frames'): SC.frame_start, SC.frame_end = map(int, str(arg('--frames')).split(':'))
    clean = os.path.join(OUT, f'{name}_3D.mp4'); set_video(SC, clean); t = time.time(); log('rendering 3D', SC.frame_start, '→', SC.frame_end, ENGINE, QUALITY)
    def on_frame(scene, *_): log(f'TMPROGRESS {scene.frame_current - SC.frame_start + 1}/{SC.frame_end - SC.frame_start + 1} 3D')
    bpy.app.handlers.render_write.append(on_frame); bpy.ops.render.render(animation=True, scene=SC.name); bpy.app.handlers.render_write.clear(); log('3D render', round(time.time() - t), 's')
    for l in LANGS:
        fs = final_scene(l, clean); fs.frame_start, fs.frame_end = SC.frame_start, SC.frame_end; set_video(fs, os.path.join(OUT, f'{name}_{l.upper()}.mp4')); bpy.ops.render.render(animation=True, scene=fs.name); log('wrote', fs.render.filepath)
    log('TMDONE', OUT)
