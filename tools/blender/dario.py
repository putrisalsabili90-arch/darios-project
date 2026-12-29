# Dario character, built per docs/characters/dario-contract.md
# Run: blender -b --factory-startup -P tools/blender/dario.py -- assets/models/dario [--preview]
import bpy, bmesh, math, sys, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["dario"]
OUT = argv[0]
PREVIEW = "--preview" in argv

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

MATS = {}
def mat(name, rgb, rough=0.65):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    MATS[name] = m
    return m

SKIN = mat("skin", (0.95, 0.55, 0.35), 0.55)
RED = mat("cloth_red", (0.65, 0.02, 0.02), 0.75)
DENIM = mat("denim", (0.02, 0.1, 0.45), 0.85)
WHITE = mat("white", (1, 1, 1), 0.5)
BROWN = mat("leather", (0.18, 0.08, 0.03), 0.7)
GOLD = mat("gold", (0.85, 0.62, 0.2), 0.35)
BLUE_EYE = mat("eye_blue", (0.05, 0.35, 0.85), 0.25)
DARK = mat("dark", (0.05, 0.05, 0.08), 0.3)

def finish(obj, material, subsurf=1):
    if material: obj.data.materials.append(material)
    if subsurf:
        mod = obj.modifiers.new("subsurf", "SUBSURF")
        mod.levels = subsurf; mod.render_levels = subsurf
    bpy.ops.object.shade_smooth()
    return obj

def ellipsoid(name, loc, scale, material, subsurf=1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, location=loc)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, material, subsurf)

def capsule(name, a, b, radius, material):
    a, b = Vector(a), Vector(b)
    mid = (a + b) / 2; length = (b - a).length
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=radius, depth=length, location=mid)
    o = bpy.context.object; o.name = name
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference((b - a).normalized())
    finish(o, material, 1)
    for p in (a, b):
        ellipsoid(name + "_cap", p, (radius, radius, radius), material, 1)
    return o

def torus(name, loc, major, minor, material, rot=(0, 0, 0), arc=math.pi * 2):
    bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=12,
        major_radius=major, minor_radius=minor, abso_major_rad=1, abso_minor_rad=1,
        location=loc, rotation=rot)
    o = bpy.context.object; o.name = name
    return finish(o, material, 1)

def box(name, loc, scale, material, bevel=0.03, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    mod = o.modifiers.new("bevel", "BEVEL"); mod.width = bevel; mod.segments = 3
    return finish(o, material, 1)

# Proportions from contract, H = 1.7 units total. Blender z-up, y toward viewer(-y front).
# Torso: lathe-like pear via stacked ellipsoids merged visually
ellipsoid("belly", (0, 0, 0.78), (0.34, 0.29, 0.36), DENIM)
ellipsoid("chest", (0, 0, 1.08), (0.35, 0.28, 0.24), RED)
box("bib", (0, -0.25, 0.94), (0.17, 0.04, 0.13), DENIM, 0.04)
box("pocket", (0, -0.28, 0.9), (0.1, 0.025, 0.07), DENIM, 0.03)
for sx in (-0.15, 0.15):
    box("strap", (sx, -0.23, 1.16), (0.06, 0.03, 0.11), DENIM, 0.02, rot=(math.radians(10), 0, 0))
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.045, depth=0.025,
        location=(sx, -0.28, 1.05), rotation=(math.pi/2, 0, 0))
    finish(bpy.context.object, GOLD, 0)
# Head
ellipsoid("head", (0, 0, 1.42), (0.27, 0.25, 0.27), SKIN)
ellipsoid("nose", (0, -0.26, 1.4), (0.1, 0.08, 0.09), SKIN)
for sx in (-0.1, 0.1):
    ellipsoid("eye_white", (sx, -0.22, 1.48), (0.055, 0.04, 0.07), WHITE, 1)
    ellipsoid("iris", (sx, -0.255, 1.48), (0.032, 0.02, 0.04), BLUE_EYE, 1)
    ellipsoid("pupil", (sx, -0.27, 1.48), (0.016, 0.012, 0.02), DARK, 0)
    capsule("brow", (sx - 0.06, -0.23, 1.58), (sx + 0.06, -0.23, 1.6), 0.022, WHITE)
    ellipsoid("ear", (sx * 2.7, 0, 1.42), (0.04, 0.06, 0.08), SKIN, 1)
    ellipsoid("side_hair", (sx * 2.62, 0.04, 1.47), (0.035, 0.07, 0.07), WHITE, 1)
    # handlebar mustache half: curved capsule chain
    capsule("mustache", (sx * 0.3, -0.27, 1.33), (sx * 1.5, -0.24, 1.3), 0.05, WHITE)
    capsule("mustache_tip", (sx * 1.5, -0.24, 1.3), (sx * 2.0, -0.2, 1.36), 0.04, WHITE)
# Cap: dome + brim + emblem
bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, location=(0, 0.01, 1.56))
cap = bpy.context.object; cap.name = "cap"; cap.scale = (0.29, 0.27, 0.2)
bpy.ops.object.transform_apply(scale=True)
bm = bmesh.new(); bm.from_mesh(cap.data)
verts = [v for v in bm.verts if v.co.z < -0.02]
bmesh.ops.delete(bm, geom=verts, context="VERTS")
bm.to_mesh(cap.data); bm.free()
solid = cap.modifiers.new("solidify", "SOLIDIFY"); solid.thickness = 0.025
finish(cap, RED, 1)
ellipsoid("brim", (0, -0.28, 1.57), (0.22, 0.14, 0.045), RED, 1)
bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.085, depth=0.02,
    location=(0, -0.24, 1.64), rotation=(math.radians(65), 0, 0))
finish(bpy.context.object, WHITE, 0)
bpy.ops.object.text_add(location=(0, -0.27, 1.62), rotation=(math.radians(65), 0, 0))
letter = bpy.context.object; letter.name = "emblem_D"
letter.data.body = "D"; letter.data.size = 0.11; letter.data.extrude = 0.008
letter.data.align_x = "CENTER"; letter.data.align_y = "CENTER"
letter.data.materials.append(RED)
# Arms outside belly silhouette, gloves big
for side in (-1, 1):
    shoulder = (0.38 * side, 0, 1.16); elbow = (0.5 * side, -0.03, 0.92); wrist = (0.52 * side, -0.1, 0.68)
    capsule("sleeve", shoulder, (0.46 * side, -0.02, 1.0), 0.13, RED)
    capsule("forearm", elbow, wrist, 0.085, SKIN)
    torus("cuff", wrist, 0.09, 0.035, WHITE, rot=(math.radians(15), 0, 0))
    ellipsoid("glove", (0.53 * side, -0.12, 0.55), (0.11, 0.11, 0.14), WHITE)
    ellipsoid("thumb", (0.46 * side, -0.18, 0.58), (0.05, 0.05, 0.08), WHITE, 1)
# Legs short thick, boots broad
for side in (-1, 1):
    capsule("thigh", (0.16 * side, 0, 0.62), (0.17 * side, 0, 0.38), 0.15, DENIM)
    capsule("shin", (0.17 * side, 0, 0.38), (0.17 * side, 0, 0.16), 0.125, DENIM)
    ellipsoid("boot", (0.17 * side, -0.07, 0.07), (0.13, 0.2, 0.08), BROWN)

tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
print(f"CHARACTER_DONE parts={len(bpy.data.objects)} tris={tris}")

if PREVIEW:
    scene.render.engine = "BLENDER_EEVEE"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.render.resolution_x = 640; scene.render.resolution_y = 800
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("W")
    scene.world.color = (0.75, 0.85, 0.95)
    sun_data = bpy.data.lights.new("sun", "SUN"); sun_data.energy = 3
    sun = bpy.data.objects.new("sun", sun_data); sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    scene.collection.objects.link(sun)
    cam_data = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam); scene.camera = cam
    for name, loc in [("front", (0, -4.2, 0.95)), ("side", (4.2, 0, 0.95)), ("threequarter", (2.8, -3.2, 1.2))]:
        cam.location = loc
        direction = Vector((0, 0, 0.9)) - Vector(loc)
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{OUT}_preview_{name}.png"
        bpy.ops.render.render(write_still=True)
else:
    bpy.ops.export_scene.gltf(filepath=OUT + ".glb", export_format="GLB", export_apply=True)
