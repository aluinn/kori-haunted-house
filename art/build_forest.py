"""Renders the Poly Haven fir (CC0) into the pictures the forest is built from, and copies surface textures.

Run with: npm run forest
"""
from math import radians
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'art-source/polyhaven'
OUT = ROOT / 'public/textures'
OUT.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(SRC / 'fir/fir_sapling_medium.gltf'))
scene = bpy.context.scene
trees = sorted((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: o.name)

scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.transparent_max_bounces = 64
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 85

world = bpy.data.worlds.new('sky')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9

camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
camera.data.type = 'ORTHO'
scene.collection.objects.link(camera)
scene.camera = camera


def render(tree, angle, path):
    for o in trees:
        o.hide_render = o is not tree
    corners = [tree.matrix_world @ Vector(c) for c in tree.bound_box]
    top = max(c.z for c in corners)
    centre = tree.matrix_world.translation
    height = top * 1.02
    width = height / 2  # every picture is 1:2, trunk in the middle
    scene.render.resolution_x, scene.render.resolution_y = 512, 1024
    camera.data.ortho_scale = max(height, width * 2)
    direction = Vector((__import__('math').sin(angle), -__import__('math').cos(angle), 0))
    camera.location = Vector((centre.x, centre.y, height / 2)) + direction * 20
    camera.rotation_euler = (radians(90), 0, angle)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


for letter, tree in zip('abc', trees):
    for i, angle in enumerate((0, 60, 120)):
        render(tree, radians(angle), OUT / f'fir_{letter}{i}.webp')

# Bare trees: the same firs with the needles made invisible.
for material in bpy.data.materials:
    if 'twigs' in material.name:
        nodes = material.node_tree.nodes
        clear = nodes.new('ShaderNodeBsdfTransparent')
        output = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
        material.node_tree.links.new(clear.outputs[0], output.inputs['Surface'])
for letter, tree in zip('ab', trees):
    for i, angle in enumerate((20, 80, 140)):
        render(tree, radians(angle), OUT / f'bare_{letter}{i}.webp')
print('FOREST DONE')
