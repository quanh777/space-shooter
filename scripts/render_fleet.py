"""Render the fleet plate, hull portraits and module icons from the shipped GLBs."""
from pathlib import Path
import sys
from math import radians
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).parent))
from build_fleet import MODULES, PROPS, BOSSES, ENEMIES, HULLS

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT/'public'/'assets'
OUT = ROOT/'previews'
PALETTES = [
    ('bfb8a3','363737','ed6420','aaffde'),
    ('919c83','253835','efcc7a','78ffde'),
    ('c05b30','39322e','f6cf92','ffc353'),
    ('8c98a0','242a33','d75d37','b7ddff')
]


def rgb(h):
    return tuple((int(h[i:i+2],16)/255)**2.2 for i in (0,2,4))


def studio(width, height, scale, samples=6):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.cycles.use_adaptive_sampling = True
    sc.render.resolution_x = width
    sc.render.resolution_y = height
    sc.render.resolution_percentage = 100
    sc.render.image_settings.quality = 96
    sc.world = bpy.data.worlds.new('Bathysphere')
    sc.world.color = (.14,.19,.28)
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    bpy.ops.object.camera_add(location=(0,0,40))
    sc.camera = bpy.context.object
    sc.camera.data.type = 'ORTHO'
    sc.camera.data.ortho_scale = scale
    for loc,color,energy,size in [((-6,-7,16),'fff2df',5400,11),((3,9,7),'70eaff',4400,8),
                                  ((12,-3,6),'ff817c',2200,7)]:
        bpy.ops.object.light_add(type='AREA',location=loc)
        light = bpy.context.object
        light.rotation_euler = (-light.location).to_track_quat('-Z','Y').to_euler()
        light.data.energy = energy
        light.data.color = rgb(color)
        light.data.shape = 'DISK'
        light.data.size = size
    return sc


def ink(color, strength=1):
    mat = bpy.data.materials.new('Ink')
    mat.use_nodes = True
    tree = mat.node_tree
    out = next(n for n in tree.nodes if n.type=='OUTPUT_MATERIAL')
    em = tree.nodes.new('ShaderNodeEmission')
    em.inputs[0].default_value = (*rgb(color),1)
    em.inputs[1].default_value = strength
    tree.links.new(em.outputs[0],out.inputs[0])
    return mat


def background(color):
    bpy.ops.mesh.primitive_plane_add(size=55,location=(0,0,-4))
    bpy.context.object.data.materials.append(ink(color))


def caption(body,x,y,size,color,align='CENTER'):
    data = bpy.data.curves.new('Label','FONT')
    data.body = body
    data.align_x = align
    data.space_character = 1.18
    data.size = size
    data.materials.append(ink(color,1.7))
    obj = bpy.data.objects.new('Caption',data)
    bpy.context.collection.objects.link(obj)
    obj.location = (x,y,2)


def place(model,x=0,y=0,size=1,hull=0,angle=0,tilt=0,stage=1,slot='SlotNose',tier=1):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.import_scene.gltf(filepath=str(ART/'models'/(model+'.glb')))
    objects = list(bpy.context.selected_objects)
    root = bpy.data.objects.new(model,None)
    bpy.context.collection.objects.link(root)
    for o in objects:
        if o.parent is None:
            o.parent = root
        if o.type != 'MESH':
            continue
        nm = o.name
        if (nm.startswith('Core') or (nm.startswith('Hull_') and not nm.startswith('Hull_'+HULLS[hull]))
                or (nm.startswith('Slot') and not nm.startswith(slot))
                or ('Tier2_' in nm and tier<2) or ('Tier3_' in nm and tier<3)
                or ('Form1Only_' in nm and stage!=1) or ('Form2_' in nm and stage<2)
                or ('Form3_' in nm and stage<3) or ('Plate_' in nm and stage==3)):
            o.hide_render = o.hide_viewport = True
        if model == 'player_vanguard':
            m = o.active_material
            for key, color in zip(['Primary','Secondary','Accent','Glow'],PALETTES[hull]):
                if 'ShipHull_'+key in m.name:
                    p = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
                    p.inputs['Base Color'].default_value = (*rgb(color),1)
                    for node in m.node_tree.nodes:
                        if node.type=='MIX_RGB':
                            node.inputs[1].default_value = (*rgb(color),1)
                        if node.type=='MIX' and node.data_type=='RGBA':
                            for socket in node.inputs:
                                if socket.type=='RGBA' and not socket.is_linked:
                                    socket.default_value = (*rgb(color),1)
                    if key=='Glow':
                        p.inputs['Emission Color'].default_value = (*rgb(color),1)
    root.location = (x,y,0)
    root.rotation_euler = (radians(tilt),0,radians(angle))
    root.scale = (size,)*3
    return root


def render(sc, path):
    sc.render.image_settings.file_format = 'JPEG' if path.suffix=='.jpg' else 'PNG'
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def sheet():
    sc = studio(1800,1920,25.8,7)
    background('0a1526')
    caption('PELAGIC',-11.2,11.43,1.04,'e7f7ec','LEFT')
    caption('NEBULA VANGUARD    /    FLEET STUDIES     +     01',11.12,11.62,.28,'66ebd6','RIGHT')
    for i,h in enumerate(HULLS):
        x = (i-1.5)*5.73
        place('player_vanguard',x,9.17,.92,i,32,-26)
        caption(h.upper(),x,6.54,.30,'fbd595')
    for i,b in enumerate(BOSSES):
        x = (i-2.5)*3.82
        place('boss_'+b,x,4.05,.813,angle=90,tilt=-18,stage=2)
        caption(b.upper(),x,1.93,.228,'fcb5a1')
    for i,e in enumerate(ENEMIES):
        x = (i-2)*4.46
        place('enemy_'+e,x,.04,.69,angle=90,tilt=-22)
        caption(e.upper(),x,-1.79,.222,'ffaaba')
    for i,m in enumerate(MODULES):
        x = (i-3.5)*2.88
        place('wpn_'+m,x,-3.88,1.04,angle=55,tilt=-36,tier=3)
        caption(m.replace('_',' ').upper(),x,-5.38,.175,'96eade')
    for i,p in enumerate(PROPS):
        x,y = (i%6-2.5)*3.82,-7.28-i//6*3.44
        place(p,x,y,1.12 if i<8 else .87,angle=28,tilt=-30)
        caption(p.split('_',1)[1].replace('_',' ').upper(),x,y-1.60,.20,'98c9ee')
    sc.frame_set(1)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'Pelagic.blend'),compress=True)
    render(sc, OUT/'fleet.jpg')


def portraits():
    for i,h in enumerate(HULLS):
        sc = studio(1120,600,7.62,10)
        background('20252a')
        place('player_vanguard',y=.15,hull=i,angle=29,tilt=-50)
        render(sc,ART/'hulls'/('hull_'+h+'.jpg'))


def cards():
    portraits()
    for m in MODULES:
        sc = studio(256,256,2.83 if m=='rail_sniper' else 2.36,9)
        sc.render.film_transparent = True
        place('wpn_'+m,-.31 if m=='rail_sniper' else -.08,-.27 if m=='rail_sniper' else -.08,1,angle=42,tilt=-34)
        render(sc,ART/'icons'/(m+'.png'))


if __name__ == '__main__':
    if not bpy.app.background:
        raise RuntimeError('Run in a fresh background Blender process')
    OUT.mkdir(exist_ok=True)
    if '--portraits' in sys.argv:
        portraits()
    else:
        sheet()
        cards()
