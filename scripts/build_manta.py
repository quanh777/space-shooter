"""Build the pelagic wildlife mesh with Blender in background mode.
blender -b --factory-startup --python-exit-code 1 -P scripts/build_manta.py
"""
from pathlib import Path
from math import cos, sin, pi, sqrt, exp
import bpy

if not bpy.app.background:
    raise RuntimeError("Run in a fresh Blender background process")
bpy.ops.wm.read_factory_settings(use_empty=True)
vertices, faces, uv = [], [], []


def surface(cols, rows, sample, channel):
    start = len(vertices)
    for j in range(rows + 1):
        for i in range(cols + 1):
            u, v = i / cols, j / rows
            vertices.append(sample(u, v))
            uv.append((u, channel + v * .9))
            if i and j:
                p = start + j * (cols + 1) + i
                faces.append((p - cols - 2, p - cols - 1, p, p - 1))


# +X is the direction of travel. The contour sweeps back to a scythe tip.
def wing(u, v):
    s = 2 * u - 1
    a = abs(s)
    front = .39 - .72 * a ** 1.69 + .047 * sin(pi * a)
    rear = -.45 + .36 * sin(pi * a ** .68) - .075 * a
    chord = (front - rear) * sqrt(max(.0001, 1 - a ** 4))
    x = front - v * chord
    camber = (.048 + .15 * exp(-s*s*37)) * (1 - a*a)
    z = camber * sin(pi * v) ** .72 - .077 * a + .12 * a ** 5
    return (x, s, z)


surface(56, 16, wing, 0)


def tail(u, v):
    r = .035 * (1 - u) ** 1.4 + .003
    return (-.34 - 1.52 * u, cos(v * pi * 2) * r, .025 + r * sin(v * pi * 2) + u * u * .12)


surface(34, 8, tail, 1)
for side in (-1, 1):
    def horn(u, v):
        r = .048 * (1 - u ** 2) + .004
        y = .145 + .05 * sin(u * pi) - .086 * u ** 3
        return (.29 + .32 * u, side * (y + r * sin(v * pi * 2)), .08 - u * .1 + r * cos(v * pi * 2))
    surface(14, 8, horn, 2)

mesh = bpy.data.meshes.new("Tidal ray")
mesh.from_pydata(vertices, [], faces)
mesh.update()
layer = mesh.uv_layers.new(name="Mantle")
for loop in mesh.loops:
    layer.data[loop.index].uv = uv[loop.vertex_index]
for poly in mesh.polygons:
    poly.use_smooth = True
ray = bpy.data.objects.new("Tidal ray", mesh)
bpy.context.collection.objects.link(ray)
out = Path(__file__).resolve().parent.parent / "public" / "assets" / "models" / "ambient_manta.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True,
                          export_animations=False, export_texcoords=True, export_materials='NONE')
