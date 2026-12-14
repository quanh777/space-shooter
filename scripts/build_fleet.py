"""Build the complete fleet in a fresh background Blender 4.2 process.
blender -b --factory-startup --python-exit-code 1 -P scripts/build_fleet.py
Optional model IDs after -- restrict the export. Forward = +X, port = +Y.
"""
import sys
from pathlib import Path
from math import cos, sin, pi, tau, atan2
from collections import defaultdict

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
import blender_sculpt_lib as lib


def paint(name, hexcode, metal=.28, rough=.29, light=0):
    rgb = tuple((int(hexcode[i:i+2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    m = lib.make_material(name, rgb, metal, rough, rgb if light else None, light)
    m.diffuse_color = (*rgb, 1)
    m.use_backface_culling = True
    return m


# Batch surfaces by animated part, visibility and material before baking/export.
def surface(name, mat, rows, bone='Keel', loop=False):
    verts, faces = batches[name, mat, bone]
    start = len(verts)
    count = len(rows[0])
    for row in rows:
        verts.extend(row)
    for i in range(len(rows) if loop else len(rows)-1):
        a = start + i * count
        b = start + ((i+1) % len(rows)) * count
        for j in range(count):
            k = (j+1) % count
            faces.append((a+j, a+k, b+k, b+j))
    if not loop:
        faces.append(tuple(reversed(range(start, start+count))))
        faces.append(tuple(range(b, b+count)))


def assemble():
    parts = defaultdict(list)
    for (name, mat, bone), (verts, faces) in batches.items():
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(name + '_' + mat.name, mesh)
        bpy.context.collection.objects.link(obj)
        parts[bone].append(obj)
    return parts

def bead(name, m, pos, radii, angle=0, bone='Keel', n=16):
    x, y, z = pos
    rx, ry, rz = radii
    c, s = cos(angle), sin(angle)
    rows = []
    for i in range(n//2+1):
        u = (i/(n//2)-.5)*(pi-.024)
        row = []
        for j in range(n):
            v = tau*j/n
            a, b = rx*cos(u)*cos(v), ry*cos(u)*sin(v)
            row.append((x+a*c-b*s, y+a*s+b*c, z+rz*sin(u)))
        rows.append(row)
    surface(name, m, rows, bone)


def arc(name, m, pos, radius, width, start=0, span=tau, bone='Keel', n=40):
    closed = span == tau
    x, y, z = pos
    rows = []
    for i in range(n if closed else n+1):
        a = start + span*i/n
        w = width if closed else width*(.08+.92*sin(pi*i/n)**.55)
        rows.append([(x+(radius+w*cos(j*pi/4))*cos(a), y+(radius+w*cos(j*pi/4))*sin(a),
                      z+w*sin(j*pi/4)) for j in range(8)])
    surface(name, m, rows, bone, closed)


def blade(name, m, path, height=.46, bone='Keel', stripe=None, n=12, steps=4):
    """Hermite spine with a changing elliptical cross-section and optional raised vein."""
    pts = [Vector(p) for p in path]
    controls = [pts[0]] + pts + [pts[-1]]
    spine = []
    for i in range(len(pts)-1):
        a,b,c,d = controls[i:i+4]
        for j in range(steps):
            t = j/steps
            spine.append(b + .5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*(b-c)+d-a))))
    spine.append(pts[-1])
    rows, veins = [], []
    for i, (x,y,z,w) in enumerate(spine):
        dx,dy,*_ = spine[min(len(spine)-1,i+1)] - spine[max(i-1,0)]
        a = atan2(dy,dx)
        w = max(.004, w)
        def ring(ww, hh, zz, count):
            return [(x-ww*cos(tau*j/count)*sin(a), y+ww*cos(tau*j/count)*cos(a),
                     zz+hh*sin(tau*j/count)) for j in range(count)]
        rows.append(ring(w,w*height,z,n))
        if stripe:
            veins.append(ring(w*.105, w*.065, z+w*height*.995, 6))
    surface(name,m,rows,bone)
    if stripe:
        surface(name,stripe,veins,bone)


def radial(name, mat, angle, path, *args, **kwargs):
    c,s = cos(angle), sin(angle)
    blade(name,mat,[(c*x-s*y,s*x+c*y,z,w) for x,y,z,w in path],*args,**kwargs)


def pair(name, mat, path, height=.46, stripe=None, mobile=True, **kwargs):
    for side, bone in [(1,'Port'),(-1,'Starboard')]:
        blade(name,mat,[(x,y*side,z,w) for x,y,z,w in path],height,
              bone if mobile else 'Keel',stripe,**kwargs)


def animate(parts, clips):
    bones = {'Keel': ((0,0,0),(0,1,0),None)}
    for bone in parts:
        if bone != 'Keel':
            bones[bone] = ((0,0,0),(0,.6,0),'Keel')
    rig = lib.create_rig('Pelagic',bones)
    for bone, meshes in parts.items():
        lib.parent_to_bone(meshes,rig,bone)
    # Duration, wing opening, pulse, fore/aft motion, roll.
    motion = {
        'Idle': (48, 4, .07, 0, 1), 'Dash': (14, -23, .35, .07, -2),
        'Overheat': (12, 8, .33, -.02, 3), 'Attack': (12, -9, .26, -.085, -3),
        'Charge': (24, 14, .3, -.05, 2), 'Rest': (48, -7, -.12, 0, -2),
        'PhaseShift': (28, 26, .46, 0, 6), 'ShiftToForm2': (32, 28, .38, 0, -7),
        'ShiftToForm3': (36, 32, .42, 0, 8), 'Form2': (36, 7, .14, 0, 2),
        'Form3': (24, 10, .19, 0, 3),
    }
    for clip in clips:
        lib.start_action(rig,clip)
        frames, fan, pulse, thrust, roll = motion[clip]
        for i,k in enumerate([0, .65, 1, .35, 0]):
            frame = 1+i*frames//4
            lib.key_bone(rig,'Keel',frame,loc=(thrust*k,0,.028*k),rot_deg=(0,k*roll,0))
            for bone in parts:
                if bone in ('Port','Starboard'):
                    side = 1 if bone == 'Port' else -1
                    lib.key_bone(rig,bone,frame,rot_deg=(side*fan*k,0,side*thrust*k*35))
                if bone == 'Heart':
                    lib.key_bone(rig,bone,frame,scale=(1+pulse*k,)*3)
                if bone == 'Crown':
                    lib.key_bone(rig,bone,frame,rot_deg=(0,0,fan*k*1.8))
        lib.finalize_action_to_nla(rig,clip)


def panel(mat,x,y,z,length,width,angle=0,height=.055):
    c,s = cos(angle),sin(angle)
    outline = [(-.5,-.32),(-.39,-.5),(.27,-.5),(.5,-.22),(.5,.32),(.33,.5),(-.41,.5),(-.5,.36)]
    rows = []
    for dz,k in [(0,.91),(.12,1),(.81,1),(1,.92)]:
        rows.append([(x+k*(u*length*c-v*width*s),y+k*(u*length*s+v*width*c),z+height*dz)
                     for u,v in outline])
    surface('FlightPlates',mat,rows)


def field_armor():
    # Rolled bevels, exposed fasteners and offset service panels.
    for side in (-1,1):
        panel(dark,-.66,.54*side,.114,1.55,.44,-.14*side,.18)
        panel(shell,-.53,.54*side,.28,1.13,.398,-.14*side,.085)
        panel(accent,-.96,.60*side,.367,.18,.38,-.14*side,.012)
        panel(frame,-.45,.53*side,.365,.50,.26,-.14*side,.016)
        for i in range(6):
            panel(gold,-.64+i*.072,side*(.56-.01*i),.383,.034,.227,-.22*side,.018)
        for i in range(4):
            panel(dark,-1.52+i*.087,side*.47,.22,.06,.31,-.24*side,.063)
        panel(frame,.47,.374*side,.145,1.16,.23,-.34*side,.17)
        panel(shell,.55,.344*side,.303,.83,.173,-.34*side,.042)
        for i in range(3):
            panel(accent,.36+i*.093,side*(.413-i*.034),.345,.05,.16,-.5*side,.01)
        for i in range(6):
            bead('Bolts',gold,(-1+i*.18,(.46-.025*i)*side,.374),(.018,.018,.011),n=8)
        panel(frame,-.43,side*.84,.105,.95,.205,-.92*side,.102)
        panel(shell,-.44,side*.84,.204,.85,.185,-.92*side,.038)
        panel(accent,-.61,side*1.065,.244,.14,.17,-.92*side,.015)
    panel(frame,-.81,0,.34,.8,.59,0,.109)
    for i in range(5):
        panel(gold,-1.09+i*.119,0,.45,.072,.48,0,.024)
    panel(glow,-.8,0,.477,.54,.035,0,.01)


def player():
    field_armor()
    # Central nautilus shell, a smoked lens and paired siphons.
    bead('Keel',dark,(-.14,0,0),(1.47,.50,.31),n=32)
    blade('StockHullShell',shell,[(-1.42,0,.08,.03),(-.78,0,.11,.47),(.16,0,.12,.53),(.99,0,.03,.22),(1.46,0,0,.006)],.53,n=24)
    blade('StockNose',gold,[(.47,0,.18,.22),(1.14,0,.1,.18),(1.72,0,-.06,.006)],.53,stripe=glow)
    bead('Lens',gold,(.36,0,.31),(.64,.31,.19),n=24)
    bead('Lens',glass,(.36,0,.36),(.59,.265,.2),n=28)
    pair('Brow',shell,[(1.4,.05,.05,.008),(.69,.25,.26,.085),(.04,.33,.33,.115),(-.61,.23,.36,.008)],.81,glow,False)
    bead('StockSpine',dark,(-.67,0,.29),(.45,.31,.15))
    for r,m in [(.265,gold),(.212,glow)]:
        arc('StockSpine',m,(-.68,0,.40),r,.025)
    bead('StockSpine',glow,(-.68,0,.425),(.14,.14,.095))
    for side, key in [(1,'L'),(-1,'R')]:
        for i,y in enumerate([.52,1.56]):
            x = -.18 if i == 0 else -.42
            name = ('StockWingIn_' if i == 0 else 'StockWingOut_') + key
            bead(name,gold,(x,side*y,.135),(.27,.145,.092),side*.26)
            bead(name,glow,(x+.02,side*y,.20),(.165,.073,.055),side*.26)
        for i in range(3):
            bead('Gills',gold,(-.16-i*.17,side*.45,.26),(.065,.18,.063),side*.39)
        for i,key in enumerate(['StockEngine','CoreEngine_T1','CoreEngine_T2']):
            y = .36*side
            blade(key,dark,[(-1.78,y,0,.14+i*.033),(-1.26,y,0,.24),(-.74,y,.1,.12)],.86)
            bead(key,glow,(-1.78,y,0),(.09,.135+i*.03,.12+i*.034))
            for j in range(i+1):
                bead(key,gold,(-1.64+.19*j,y,.03),(.06,.2,.18))
    pair('Siphon',shell,[(-.1,.46,.04,.08),(-.83,.54,.09,.24),(-1.32,.44,.10,.21),(-1.94,.38,.15,.006)],.74,glow,False)
    for i in range(2):
        pair(f'CoreArmor_T{i+1}',shell,[(.99-i*.42,.05,.19,.01),(.18-i*.41,.42,.24+i*.06,.26),(-.56-i*.48,.67,.19,.02)],.62,gold,False)
    arc('CoreShield',glow,(-.12,0,.4),.71,.038,1.01,4.26)
    pair('CoreCryo',glow,[(-.54,.54,.18,.02),(-1,.81,.3,.11),(-1.52,.86,.46,.005)])
    pair('CoreSensor',gold,[(.6,.25,.28,.08),(1.1,.4,.23,.04),(1.66,.38,.36,.01)],.7,glow)

    # Four silhouettes sharing the same hardpoint positions.
    for hull in HULLS:
        h = 'Hull_'+hull
        if hull == 'interceptor':
            pair(h,dark,[(.92,.18,0,.035),(.03,.75,0,.48),(-.34,1.44,.04,.32),(-1.24,2.14,.42,.008)])
            pair(h,shell,[(1.09,.13,.08,.01),(.24,.67,.11,.32),(-.19,1.34,.16,.31),(-.62,1.89,.24,.17),(-1.33,2.24,.53,.005)],.34,gold)
            for i in range(3):
                pair(h, [shell,accent,dark][i],[(-.17,.53+i*.23,.07,.04),(-.66,.89+i*.23,.05,.19),(-1.27-i*.18,1.12+i*.29,.26-i*.12,.006)],.46,glow)
        elif hull == 'carrier':
            pair(h,shell,[(.81,.08,.02,.03),(.05,.82,.05,.52),(-.46,1.36,.05,.61),(-.8,2.24,.05,.07)],.33,gold)
            for s in [-1,1]:
                for i in range(2):
                    y = s*(.95+i*.73)
                    bead(h,dark,(-.62,y,.17),(1.06-i*.16,.36,.24))
                    arc(h,gold,(-.61,y,.41),.3,.042)
                    for j in range(6):
                        a = j*pi/3
                        bead(h,glow,(-.61+.17*cos(a),y+.17*sin(a),.43),(.066,.066,.06),n=10)
            pair(h,accent,[(.2,1.66,.08,.03),(-.6,2.05,.1,.2),(-1.94,1.88,.32,.01)],.55,glow)
        elif hull == 'juggernaut':
            pair(h,dark,[(1.4,.27,0,.025),(.13,1,0,.79),(-.54,1.23,0,.65),(-1.41,1.15,0,.08)],.47)
            for i in range(4):
                pair(h,shell if i%2==0 else accent,[(1.52-i*.46,.22+i*.07,.09,.02),(.86-i*.46,.86,.28,.33),(.35-i*.45,1.61,.17,.32),(-.04-i*.46,1.89,.08,.015)],.57,gold)
            pair(h,gold,[(.08,1.63,.13,.22),(.95,1.32,.21,.18),(1.73,.69,.38,.005)],.63,glow)
        else:
            pair(h,shell,[(.44,.21,.14,.13),(-.67,.97,.03,.33),(-.48,1.54,.1,.23),(.96,2.05,.33,.005)],.46,glow)
            pair(h,accent,[(-1.95,1.43,.11,.008),(-.61,1.35,.12,.22),(.33,1.26,.22,.105),(1.75,.94,.38,.006)],.6,gold)
            pair(h,gold,[(-1.75,.84,.35,.01),(-.21,.56,.19,.12),(1.95,.19,.19,.008)],.5,glow)
            pair(h,dark,[(.28,.28,.15,.09),(-.87,.8,.04,.21),(-2.03,.94,.26,.006)],.52,glow)


ENEMY_COLORS = {
    'small': ('d45032','302622','ceaa79','ff482c'),
    'medium': ('955953','292632','c2af93','ff4992'),
    'large': ('c96835','352928','e0b562','ff3421'),
    'elite': ('d3ae66','373235','a3362b','ff1969'),
    'splitter': ('c36c5c','322930','ddc8a4','fa4872'),
}
BOSS_COLORS = {
    'destroyer': ('aa3829','291f1d','ccb088','ff274b'),
    'summoner': ('785968','28232c','c7ac93','ef50ff'),
    'overlord': ('b38c52','352a26','ded1ab','ff7a13'),
    'leviathan': ('47817a','1c2b30','abb89f','18ffb9'),
    'gemini': ('648694','20282f','c6be9c','51e7ff'),
    'bastion': ('bb612c','392e29','cec1a3','ff8116'),
}


def reactor_armor(boss):
    # Ceramic segments on a recessed race, with alternating cooling slats and status lights.
    count = 12 if boss else 6
    for i in range(count):
        a = tau*(i+.5)/count
        c,s = cos(a),sin(a)
        width = .31 if boss else .48
        panel(dark,.67*c,.67*s,.31,.42,width,a,.128)
        panel(accent if i%3==0 else shell,.68*c,.68*s,.431,.343,width*.87,a,.077)
        if boss:
            for j in (-1,0,1):
                r = .70+j*.077
                panel(glow if j==0 and i%3==1 else dark,r*c,r*s,.503,.044,.208,a,.027)
            bead('Rivets',gold,(.565*c,.565*s,.51),(.04,.04,.029),n=8)
    if boss:
        for side in (-1,1):
            panel(dark,-.6,.58*side,.16,.88,.33,-.61*side,.195)
            for k in range(4):
                panel(gold,-.914+k*.091,(.79-k*.063)*side,.346,.046,.271,-.61*side,.042)


def creature(label):
    boss = label in BOSSES
    reactor_armor(boss)
    # Eye and concentric limbus. Shader replacement requires a separate core mesh.
    bead('Mantle',dark,(-.1,0,0),(1.12,.82,.45),n=24)
    for side in [-1,1]:
        bead('Mandible',accent,(.72,.33*side,.22),(.67,.21,.19),-.4*side)
    for r,w,m,z in [(.62,.12,shell,.27),(.475,.057,gold,.39),(.414,.044,glow,.42)]:
        arc('Iris',m,(0,0,z),r,w)
    bead('ReactorCore' if boss else 'Eye',glow,(0,0,.42),(.36,.36,.31),n=24)
    if not boss:
        bead('Pupil',frame,(.06,0,.65),(.22,.084,.1))
    if label in ('small','destroyer'):
        # Twin inward-hooked scythes.
        for i in range(3 if boss else 1):
            d = i*.36
            pair('Claw',shell if i!=1 else accent,[(-.99,.15,.0,.03),(-.59,.96-d,.03,.32),(.15,1.43-d,.06,.27),(.99,1.31-d,.17,.14),(1.86-d,.72-d,.27,.006)],.7,glow)
        pair('Fang',accent,[(.17,1.46,.05,.08),(.74,1.73,.17,.17),(1.53,1.68,.34,.01)],.53)
        if boss:
            pair('Jaw',dark,[(.36,.49,0,.17),(1.26,.55,.07,.23),(2.04,.13,.22,.01)],.77,gold)
    elif label in ('medium','summoner'):
        # Jellyfish bell with illuminated ova along its train.
        pair('Hood',shell,[(-.96,1.48,.1,.008),(-.07,1.06,.1,.33),(.78,.76,.14,.38),(1.47,0,.04,.01)],.7,gold)
        for i in range(4 if boss else 2):
            y = .21+i*.36
            pair('Tendril',accent if i%2 else shell,[(.4,.31+y*.46,0,.09),(-.32,y,.11,.165),(-1.17,y+.19,.06,.069),(-2.14+.13*i,y-.12,.22,.01)],.72,glow)
            for s in [-1,1]:
                bead('Pearl',glow,(-1.38+i*.09,s*(y+.1),.16),(.138,.105,.115),bone='Port' if s==1 else 'Starboard',n=12)
        if boss:
            for s in [-1,1]:
                arc('Nursery',gold,(-.28,s*1.54,.19),.47,.074)
                bead('Nursery',glow,(-.28,s*1.54,.19),(.285,.285,.28))
    elif label in ('large','bastion'):
        # Armored ammonite with four detachable shell quadrants.
        for i in range(4):
            a = i*pi/2+pi/4
            name = f'Plate_{i}' if boss else 'Carapace'
            arc(name,shell,(0,0,.02),1.13,.411,a-.76,1.52,n=22)
            arc(name,gold,(0,0,.37),1.16,.075,a-.64,1.28,n=18)
            for j in [-1,0,1]:
                radial(name,dark,a+j*.31,[(.62,0,.25,.056),(1.14,0,.46,.094),(1.6,.18,.1,.013)],.65,stripe=glow,n=8,steps=3)
        pair('Pincer',accent,[(-.93,.86,0,.07),(-.14,1.54,.1,.29),(1.17,1.49,.16,.32),(1.92,.67,.29,.01)],.79,gold)
    elif label in ('elite','overlord','splitter'):
        # A rotating sun-star with alternating serrated petals.
        count = {'elite':5,'overlord':9,'splitter':3}[label]
        for i in range(count):
            a = i*tau/count
            radial('Star',shell,a,[(.34,0,0,.14),(.95,0,.06,.32),(1.52,.19,.04,.22),(1.87,.69,.35,.007)],.64,'Crown',glow)
            radial('Barb',accent,a+pi/count,[(.52,0,-.13,.08),(1.04,0,-.05,.22),(1.49,.04,.22,.006)],.61,'Crown')
        if boss:
            for i in range(3):
                arc('Diadem',gold,(0,0,.39),1.7,.05,i*tau/3,1.85,'Crown',24)
    elif label == 'leviathan':
        pair('Rostrum',shell,[(-1.31,.29,.07,.13),(-.22,.88,.07,.4),(.92,.64,.17,.36),(1.87,.18,.05,.03)],.82,gold)
        for i in range(5):
            pair('Frill',accent if i%2==0 else shell,[(.72-i*.33,.51,.04,.09),(.25-i*.31,1.12,.05,.23),(-.87-i*.29,1.97-i*.18,.53,.007)],.46,glow)
        pair('Whisker',glow,[(1.36,.34,.21,.074),(1.68,1.01,.18,.042),(.69,1.96,.3,.032),(-.94,2.24,.34,.006)],.86)
    elif label == 'gemini':
        for i in range(2):
            a = i*pi
            radial('Comet',shell,a,[(-.72,.3,.02,.03),(.18,.91,.08,.4),(1.24,.74,.13,.36),(1.68,-.14,.26,.21),(1.28,-1.39,.42,.008)],.63,'Crown',glow)
            arc('Orbit',gold,(0,0,.08),1.91,.056,a,2.67,'Crown')
            bead('Moon',accent,(0,(-1)**i*1.52,.16),(.25,.25,.24),bone='Crown')
    # Growth stages: swept tail, double sail, then a corona of bioluminescent spines.
    pair('Form1Only_Tail',shell,[(-.46,.25,.12,.17),(-1.12,.35,.15,.18),(-1.62,.14,.31,.006)],.6,glow)
    pair('Form2_Sail',accent,[(-.05,.46,.18,.08),(-.86,.59,.37,.23),(-1.8,.84,.68,.01)],.57,gold)
    for i in range(7 if boss else 3):
        a = pi+(i-(3 if boss else 1))*.49
        radial('Form3_Halo',shell,a,[(.61,0,.28,.035),(1.2,.05,.54,.122),(2.18,.35,.85,.006)],.61,'Crown',glow)
    arc('Form3_Halo',glow,(0,0,.54),.83,.036,bone='Crown')

def module(label):
    if label.startswith('skill'):
        bead('Dorsal',dark,(0,0,.22),(.63,.48,.18))
        arc('Halo',gold,(0,0,.35),.45,.058)
        if label == 'skill_beam':
            pair('Prism',shell,[(-.77,.23,.2,.01),(-.14,.32,.41,.19),(.55,.23,.49,.105),(1.46,.12,.64,.009)],.74,glow)
            blade('Prism',glow,[(-.54,0,.36,.02),(.04,0,.45,.18),(1.14,0,.6,.02)],.9)
        elif label == 'skill_salvo':
            for i in range(3):
                y = .21+.235*i
                for s in [-1,1]:
                    bead('Roe',shell,(-.18,s*y,.32),(.51,.175,.2),s*i*.19)
                    bead('Roe',glow,(.12,s*y,.455),(.17,.09,.055))
            pair('Kite',accent,[(.28,.42,.33,.06),(-.24,.83,.32,.16),(-.94,1.05,.58,.008)],.46,gold)
        else:
            for i in range(6):
                radial('Bloom',shell,i*pi/3,[(.2,0,.32,.082),(.61,.11,.37,.2),(.92,.26,.57,.01)],.64,'Crown',glow)
            arc('Wave',glow,(0,0,.35),.87,.026)
            bead('Heart',glow,(0,0,.38),(.3,.3,.28),bone='Heart')
        for i in [2,3]:
            arc(f'Tier{i}_Halo',glow,(0,0,.43+i*.05),.38+i*.09,.024)
        return
    for slot,x,y in [('SlotNose',0,0),('SlotWingIn',.1,.28),('SlotWingOut',0,0)]:
        if slot=='SlotWingIn':
            blade(slot,dark,[(-.1,-.1,.08,.09),(-.1,.31,.1,.24),(-.22,.83,.06,.08)],.57,stripe=gold)
            blade(slot+'_OuterCap',shell,[(-.1,.51,.07,.07),(-.25,.9,.12,.13),(-.82,1.34,.31,.008)],.56,stripe=glow)
        bead(slot,dark,(x,y,.17),(.53,.24,.175))
        bead(slot,shell,(x-.04,y,.235),(.44,.235,.17))
        for s in [-1,1]:
            blade(slot,accent,[(-.63,y+s*.26,.22,.006),(-.1,y+s*.21,.29,.08),(.53,y+s*.1,.28,.012)],.75,stripe=gold)
        if label == 'thermal_sink':
            for i in range(5):
                blade(slot,glass,[(.24-i*.12,y-.18,.25,.05),(.16-i*.14,y,.47,.08),(-.2-i*.12,y+.24,.61,.008)],.96,stripe=glow)
        elif label == 'arc_weaver':
            for s in (-1,1):
                blade(slot,frame,[(.1,y+s*.12,.31,.14),(.53,y+s*.28,.41,.102),(.97,y+s*.18,.5,.012)],.78,stripe=glow)
                bead(slot,glow,(.92,y+s*.18,.51),(.097,.08,.083))
            bead(slot,glow,(.55,y,.46),(.21,.16,.18))
        elif label == 'sun_crescent':
            for s in (-1,1):
                blade(slot,gold,[(.64,y,.39,.11),(.48,y+s*.27,.4,.17),(.14,y+s*.48,.47,.085),(-.31,y+s*.63,.55,.006)],.47,stripe=glow)
            bead(slot,glow,(.34,y,.46),(.19,.17,.16))
        elif label == 'frost_nova':
            for i in range(6):
                a = i*pi/3
                blade(slot,glass,[(.35,y,.36,.082),(.35+.21*cos(a),y+.21*sin(a),.45,.119),(.35+.55*cos(a),y+.55*sin(a),.59,.006)],.85,stripe=glow)
            bead(slot,glow,(.35,y,.53),(.147,.147,.166))
        elif label == 'void_bloom':
            bead(slot,frame,(.38,y,.41),(.29,.29,.24))
            for i in range(3):
                arc(slot,glow,(.38,y,.52),.35,.054,i*tau/3,1.68)
                arc(slot,gold,(.38,y,.46),.44,.038,i*tau/3+1,1.31)
        elif label == 'homing_pod':
            for i in range(3):
                for s in [-1,1]:
                    bead(slot,gold,(.4-i*.26,y+s*.115,.36),(.14,.115,.1))
                    bead(slot,glow,(.44-i*.26,y+s*.115,.42),(.093,.068,.063))
        else:
            count,length = {'pulse_blaster':(1,1.22),'scatter_cannon':(3,.97),'rail_sniper':(2,1.81)}[label]
            for i in range(count):
                offset = (i-(count-1)*.5)*.175
                w = .128 if count==1 else .069
                blade(slot,frame,[(.03,y+offset,.28,w),(.62,y+offset,.31,w*1.14),(length,y+offset*1.45,.29,w*.7)],.96,stripe=glow)
                bead(slot,gold,(length-.05,y+offset*1.45,.29),(.085,w,w))
                bead(slot,glow,(length+.018,y+offset*1.45,.29),(.063,w*.73,w*.73))
            if count==1:
                arc(slot,glow,(.08,y,.4),.142,.033)
        for i,s in [(2,1),(3,-1)]:
            blade(slot+f'_Tier{i}_',gold,[(.28,y,.3,.02),(.05,y+s*.27,.33,.081),(-.55,y+s*.39,.52,.006)],.68,stripe=glow)


def prop(label):
    if label == 'asteroid_ore':
        # Layered mineral nodules embedded in a porous dark rock.
        for i in range(9):
            a = i*2.4
            r = .59 if i else 0
            bead('Basalt',frame if i%3 else dark,(r*cos(a),r*sin(a),.23*sin(i*7)),(.57,.49,.51),a,n=9)
            radial('Geode',gold if i%2 else glow,a,[(.21,0,.08,.11),(.64,0,.49,.15),(.96,.09,.81+.19*sin(i),.008)],1,n=6)
    elif label == 'room_portal':
        for i in range(3):
            arc('Current',glow,(0,0,.11*i),.92+.11*i,.029)
        for i in range(9):
            radial('Petal',shell,i*tau/9,[(.99,-.17,0,.05),(1.26,.12,.14,.17),(1.27,.67,.39,.007)],.68,'Crown',gold)
            arc('Streak',glow,(0,0,.09),.76,.047,i*tau/9,.53,'Crown',12)
    elif label == 'combat_drone':
        bead('Seed',dark,(0,0,0),(.53,.31,.235))
        bead('Eye',glow,(.31,0,.11),(.22,.2,.13))
        for i in range(2):
            pair('Fin',shell if i==0 else gold,[(.41,.05,0,.03),(.01,.44,.08,.185),(-.61,.95-i*.38,.23-i*.18,.008)],.51,glow)
    elif label == 'nova_bomb':
        bead('Torpedo',shell,(0,0,0),(.9,.31,.31),n=28)
        for s in [-1,1]:
            bead('Vent',glow,(-.65,.15*s,0),(.39,.08,.09))
        bead('Cap',glow,(.69,0,0),(.31,.24,.24))
        pair('Tail',gold,[(.42,.12,.15,.04),(-.54,.31,.1,.145),(-1.29,.49,.17,.008)],.62,glow)
    elif label.startswith('mine'):
        bead('Spore',dark,(0,0,0),(.55,.55,.44))
        count = 5 if label=='mine_homing' else 8
        for i in range(count):
            radial('Spine',accent,i*tau/count,[(.21,0,.18,.14),(.56,.04,.16,.14),(1,.38 if count==5 else 0,.04,.007)],.78,'Crown',glow)
        bead('Alarm',glow,(0,0,.33),(.265,.265,.22),bone='Heart')
    elif label in ('medkit_pod','powerup_pod'):
        arc('Float',shell,(0,0,0),.77,.118)
        arc('Aura',glow,(0,0,.04),.94,.03)
        if label=='medkit_pod':
            for i in range(4):
                radial('Cross',glow,i*pi/2,[(-.01,0,.1,.16),(.43,0,.1,.16),(.56,0,.1,.11)],.84,'Heart')
        else:
            for i in range(5):
                radial('Crystal',glow,i*tau/5,[(0,0,.24,.153),(.38,0,.28,.22),(.75,0,.21,.012)],.83,'Crown')
            bead('Crystal',glow,(0,0,.23),(.37,.37,.65))
    elif label=='raid_convoy':
        bead('Spine',dark,(0,0,0),(1.58,.56,.38),n=22)
        for i in range(4):
            for s in [-1,1]:
                bead('Cargo',shell if i%2 else gold,(-1+i*.64,s*.47,.15),(.38,.41,.34))
                bead('Port',glow,(-1+i*.64,s*.47,.45),(.19,.11,.06))
        pair('Pilot',accent,[(1.76,.04,0,.008),(1.04,.54,.1,.21),(-1.6,1,.1,.008)],.87,glow)
    else:
        r = .71 if label=='plasma_barrel' else 1
        bead('Chamber',dark,(0,0,0),(r*.84,r*.84,r*.77))
        for s in [-1,1]:
            arc('Rim',gold,(0,0,s*r*.48),r*.71,.088)
        count = {'plasma_barrel':3,'raid_vault':6,'raid_reactor':9}[label]
        for i in range(count):
            radial('Casing',accent if count==3 else shell,i*tau/count,
                   [(.24*r,0,.53*r,.06),(.82*r,.07,.32*r,.17),(1.06*r,.2,-.1,.075),(.73*r,.33,-.52*r,.022)],.82,'Crown',glow)
        if count==6:
            for i in range(3):
                arc('Seal',glow,(0,0,.77),.22+i*.13,.036,i*2,4.9)
        else:
            bead('Plasma',glow,(0,0,r*.65),(.42*r,.42*r,r*(.78 if count==9 else .38)),bone='Heart')
            arc('Plasma',glow,(0,0,0),r*.96,.04)

HULLS = ['interceptor','carrier','juggernaut','sniper']
ENEMIES = ['small','medium','large','elite','splitter']
BOSSES = ['destroyer','summoner','overlord','leviathan','gemini','bastion']
MODULES = ['pulse_blaster','scatter_cannon','rail_sniper','homing_pod','thermal_sink',
           'skill_salvo','skill_beam','skill_emp','arc_weaver','sun_crescent','frost_nova','void_bloom']
PROPS = ['prop_nova_bomb','prop_mine_static','prop_mine_homing','prop_powerup_pod',
         'prop_medkit_pod','prop_combat_drone','obj_asteroid_ore','obj_plasma_barrel',
         'obj_raid_reactor','obj_raid_convoy','obj_raid_vault','obj_room_portal']
MODELS = (['player_vanguard'] + ['enemy_'+e for e in ENEMIES] + ['boss_'+b for b in BOSSES]
          + ['wpn_'+m for m in MODULES] + PROPS)


def build(model):
    global batches,shell,glow,dark,accent,gold,glass,frame
    lib.reset_scene()
    batches = defaultdict(lambda: ([],[]))
    kind, label = model.split('_',1)
    main, second, trim, light = 'f6efda','122947','f36956','51ffde'
    if kind in ('enemy','boss'):
        main,second,trim,light = (ENEMY_COLORS if kind=='enemy' else BOSS_COLORS)[label]
    elif kind == 'wpn':
        light = ['58ffe8','ff855e','6acaff','ff68cd','80ffaf','ffa946','63e5ff','b089ff','78baff','ff9540','53f7ec','d08aff'][MODULES.index(label)]
    elif model in PROPS:
        light = ['56fff3','ff2957','ff8251','55ffaf','4cf3aa','4bffdc','ffd870','fa3754',
                 'ff4955','ffad47','68b9ff','49ffe6'][PROPS.index(model)]
    if kind == 'player':
        main, second, trim, light = 'bfb8a3','363737','ed6420','aaffde'
    shell = paint('ShipHull_Primary',main,.32,.45)
    dark = paint('ShipHull_Secondary',second,.35,.26)
    frame = paint('ShipHull_Frame','151333',.46,.28)
    accent = paint('ShipHull_Accent',trim,.28,.25)
    glow = paint('EnergyCrystal' if model=='prop_powerup_pod' else 'ShipHull_Glow',light,.12,.22,2.1)
    gold = paint('Sunlit_Nacre','96816a' if kind in ('player','enemy','boss') else 'f7bb62',.65,.39)
    glass = paint('Opal_Canopy','15313b' if kind=='player' else '17647a',.59,.14)
    clips = ['Idle']
    if kind == 'player':
        player()
        clips += ['Attack','Dash','Overheat']
    elif kind == 'wpn':
        module(label)
        clips += ['Attack']
    elif kind in ('enemy','boss'):
        creature(label)
        clips += ['Charge','Attack']
        if kind == 'boss':
            clips += ['PhaseShift','Rest','ShiftToForm2','Form2','ShiftToForm3','Form3']
    else:
        prop(label)
        clips.append('Attack')
    parts = assemble()
    meshes = sum(parts.values(),[])
    if kind == 'player':
        lib.bake_modular_vertex_ao(meshes,[[o for o in meshes if o.name.startswith('Hull_'+h)] for h in HULLS],ao_samples=7,ao_radius=.38)
    elif kind == 'wpn':
        lib.bake_modular_vertex_ao(meshes,[[o for o in meshes if o.name.startswith(h)] for h in ['SlotWingIn','SlotWingOut','SlotNose']],ao_samples=6,ao_radius=.23)
    else:
        lib.bake_staged_vertex_ao(meshes,ao_samples=7,ao_radius=.45)
    animate(parts,clips)
    lib.export_glb(model+'.glb')


if __name__ == '__main__':
    if not bpy.app.background:
        raise RuntimeError('Use a fresh background process to protect your open scene')
    for model in sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else MODELS:
        if model not in MODELS:
            raise ValueError(model)
        build(model)
