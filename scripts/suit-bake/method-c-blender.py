# Method C Blender stage: headless Cycles renders + projection bake.
# Invoked by method-c.py; not run directly. Args after '--':
#   work.npz  tag  shots_dir  out_dir  renders|-  bake|-
# Renders: posed (arms-down) low shell, vertex-colour design + lenses,
# ortho front/back/side/neck/chest. Bake: selected-to-active EMIT
# (albedo, roughness) and NORMAL (displaced high-poly) from the
# subdivided design mesh onto the low shell's anatomical ffhUV atlas,
# plus an AO bake on the target alone.
import os, sys
import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
work_path, tag, shots_dir, out_dir, do_renders, do_bake = argv
data = np.load(work_path)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.cycles.device = 'CPU'
scene.view_settings.view_transform = 'Filmic'
scene.view_settings.look = 'Medium High Contrast'
scene.render.film_transparent = False
world = bpy.data.worlds.new('W')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.055, 0.055, 0.06, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 1.0

def make_mesh(name, verts, tris, uv=None, colors=None, rough=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [],
                     [tuple(int(i) for i in t) for t in tris])
    mesh.update()
    if uv is not None:
        layer = mesh.uv_layers.new(name='ffhUV')
        layer.data.foreach_set('uv', uv.ravel())
    for attr_name, arr in (('design', colors), ('rough', rough)):
        if arr is not None:
            attr = mesh.color_attributes.new(attr_name, 'FLOAT_COLOR', 'CORNER')
            rgba = np.hstack([arr, np.ones((len(arr), 1), np.float32)])
            attr.data.foreach_set('color', rgba.ravel())
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj

def principled(obj, attr='design'):
    mat = bpy.data.materials.new(obj.name + '-mat')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = attr
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.60
    bsdf.inputs['Specular IOR Level'].default_value = 0.25
    obj.data.materials.append(mat)
    return mat

def emission(obj, attr='design'):
    mat = bpy.data.materials.new(obj.name + '-emit')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.remove(nt.nodes['Principled BSDF'])
    em = nt.nodes.new('ShaderNodeEmission')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = attr
    nt.links.new(vc.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], nt.nodes['Material Output'].inputs['Surface'])
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return mat

low_tris = data['low_tris']
seam = data['seam_faces'] if 'seam_faces' in data else np.zeros(len(low_tris), bool)

# ------------------------------------------------------------- renders
if do_renders == 'renders':
    obj = make_mesh('render', data['posed_verts'], data['render_tris'] if 'render_tris' in data else low_tris,
                    colors=data['render_colors'])
    principled(obj)
    # Key / fill / rim area lights (Blender: z up, front faces -y).
    def area(name, loc, energy, size, target=(0, 0, 0.95)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy, ld.shape, ld.size = energy, 'RECTANGLE', size
        ld.size_y = size * 1.6
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        scene.collection.objects.link(lo)
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area('key', (-1.6, -2.6, 2.2), 420, 1.4)
    area('fill', (1.8, -2.0, 1.0), 170, 1.6)
    area('rim', (0.6, 2.4, 2.0), 330, 1.2)
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam = bpy.data.objects.new('cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    # view: (cam loc, target, ortho scale, resolution)
    views = {
        'front': ((0, -3.4, 0.90), (0, 0, 0.90), 1.92, (512, 768)),
        'back': ((0, 3.4, 0.90), (0, 0, 0.90), 1.92, (512, 768)),
        'side': ((3.4, 0, 0.90), (0, 0, 0.90), 1.92, (512, 768)),
        'neck': ((0, -2.2, 1.50), (0, 0, 1.50), 0.78, (640, 512)),
        'chest': ((0, -2.2, 1.30), (0, 0, 1.30), 0.92, (640, 512)),
    }
    for view, (loc, target, scale, res) in views.items():
        cam.location = loc
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        cam_data.ortho_scale = scale
        scene.render.resolution_x, scene.render.resolution_y = res
        scene.render.resolution_percentage = 100
        path = os.path.join(shots_dir, f'method-c-{tag}-{view}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print('METHODC render', path)

# ---------------------------------------------------------------- bake
if do_bake == 'bake':
    # Target: low shell in bind pose, seam-crossing faces removed so
    # they cannot streak across the atlas (margin + dilation fill).
    keep = ~seam
    target = make_mesh('target', data['low_verts'], low_tris[keep],
                       uv=data['low_uv'].reshape(-1, 3, 2)[keep].reshape(-1, 2))
    src = make_mesh('source', data['src_verts'], data['src_tris'],
                    colors=data['src_colors'], rough=data['src_rough'])
    hi = make_mesh('highpoly', data['hi_verts'], data['src_tris'])
    scene.cycles.samples = 4
    scene.render.bake.margin = 14
    scene.render.bake.use_clear = True
    scene.cycles.bake_type = 'EMIT'
    scene.render.bake.use_selected_to_active = True
    scene.render.bake.cage_extrusion = 0.012
    scene.render.bake.max_ray_distance = 0.05

    def bake_image(name, bake_type, source, attr=None):
        img = bpy.data.images.new(name, 1024, 1024, alpha=True, float_buffer=False)
        # Target material holds the bake image node (active).
        mat = bpy.data.materials.new(name + '-target')
        mat.use_nodes = True
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = img
        mat.node_tree.nodes.active = tex
        target.data.materials.clear()
        target.data.materials.append(mat)
        if source is not None and attr:
            emission(source, attr)
        for o in (target, src, hi):
            o.select_set(False)
            o.hide_render = True
        target.hide_render = False
        if source is not None:
            source.hide_render = False
            source.select_set(True)
            scene.render.bake.use_selected_to_active = True
        else:
            scene.render.bake.use_selected_to_active = False
        bpy.context.view_layer.objects.active = target
        target.select_set(True)
        scene.cycles.bake_type = bake_type
        bpy.ops.object.bake(type=bake_type)
        path = os.path.join(out_dir, name + '.png')
        img.filepath_raw = path
        img.file_format = 'PNG'
        img.save()
        print('METHODC bake', path)
        bpy.data.images.remove(img)

    bake_image('bake-albedo', 'EMIT', src, 'design')
    bake_image('bake-rough', 'EMIT', src, 'rough')
    bake_image('bake-normal', 'NORMAL', hi)
    scene.cycles.samples = 16
    bake_image('bake-ao', 'AO', None)
print('METHODC done')
