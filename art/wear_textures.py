"""Turns the product photos into garment textures.

Front and back flat photos become one side-by-side atlas. The white background is filled with the
neighbouring fabric colour, so a garment never picks up white at its edges.
"""
import subprocess
from pathlib import Path

import bpy
import numpy as np

SIZE = 1024
# id: (folder, front photo, back photo) - file names start with these
PHOTOS = {
    'kori-henley': ('kori-henley', '2ac13', 'e0179'),
    'grey-wash-hoodie': ('washed tracksuit', 'ee588', 'f2adb'),
    'kori-music-jeans': ('kori-music-jeans', '9fab9', 'eff65'),
    'fleece-drawstring-straight-leg-sweatpants': ('fleece-drawstring-straight-leg-sweatpants', None, None),
    'grey-wash-sweatpants': ('washed tracksuit', '4d228', 'a8804'),
}
LEOPARD = 'leopard-print-waffle-hoodie'
# Pieces with only a front photo (transparent background). The back is a plain patch of the same cloth,
# given as (x0, x1, y0, y1) in fractions of the photo.
FRONT_ONLY = {
    'kori-distressed-tank': ('vest_black.png', (0.16, 0.43, 0.61, 0.88)),
    'kori-flared-sweatpants': ('sweatpants_black_flared.png', (0.66, 0.76, 0.30, 0.56)),
}


def files(root, folder):
    return sorted((root / 'public/assets/products' / folder).glob('*.avif'))


def load(photo, work):
    """(SIZE, SIZE, 4) floats, row 0 at the top."""
    png = work / (photo.name.split('.')[0] + '.png')
    subprocess.run(['sips', '-s', 'format', 'png', str(photo), '--out', str(png)], check=True, capture_output=True)
    img = bpy.data.images.load(str(png))
    img.scale(SIZE, SIZE)
    data = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(data)
    bpy.data.images.remove(img)
    return data.reshape(SIZE, SIZE, 4)[::-1].copy()


def save(rgb, path):
    h, w, _ = rgb.shape
    img = bpy.data.images.new(path.stem, w, h, alpha=True)
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = rgb[::-1]
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = str(path)
    img.file_format = 'JPEG'
    img.save(quality=88)
    bpy.data.images.remove(img)


def silhouette(rgba):
    # Only white that reaches the edge of the photo is background; white prints stay.
    white = (rgba[..., :3].min(axis=2) > 0.972) | (rgba[..., 3] < 0.5)
    outside = np.zeros_like(white)
    outside[0], outside[-1], outside[:, 0], outside[:, -1] = white[0], white[-1], white[:, 0], white[:, -1]
    while True:
        grown = outside.copy()
        grown[1:] |= outside[:-1]
        grown[:-1] |= outside[1:]
        grown[:, 1:] |= outside[:, :-1]
        grown[:, :-1] |= outside[:, 1:]
        grown &= white
        if np.array_equal(grown, outside):
            break
        outside = grown
    mask = ~outside
    # Trim a couple of pixels so the soft photo edge is not sampled.
    for _ in range(3):
        mask &= np.roll(mask, 1, 0) & np.roll(mask, -1, 0) & np.roll(mask, 1, 1) & np.roll(mask, -1, 1)
    return mask


def spread(rgb, mask, steps=140):
    rgb, known = rgb.copy(), mask.copy()
    rgb[~known] = 0
    for _ in range(steps):
        total, count = np.zeros_like(rgb), np.zeros(known.shape, np.float32)
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            total += np.roll(rgb * known[..., None], shift, axis)
            count += np.roll(known, shift, axis)
        new = ~known & (count > 0)
        rgb[new] = total[new] / count[new][:, None]
        known |= new
    rgb[~known] = rgb[mask].mean(axis=0)
    return rgb


def photo_pair(root, key):
    folder, front, back = PHOTOS[key]
    found = files(root, folder)
    if front is None:  # a folder holding just the two photos: the one with the big thigh print is the front
        return found[0], found[1]
    pick = lambda start: next(f for f in found if f.name.startswith(start))
    return pick(front), pick(back)


def build(root, out):
    """Writes out/<id>.jpg for every product. Returns {id: (front mask, back mask)}."""
    work = root / 'art-source/wear'
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    masks = {}
    for key in PHOTOS:
        images = [load(p, work) for p in photo_pair(root, key)]
        masks[key] = [silhouette(i) for i in images]
        halves = [spread(i[..., :3], m) for i, m in zip(images, masks[key])]
        if key.startswith('grey-wash'):  # deepen the pale wash so the white print stands out in game light
            halves = [np.clip(1 - (1 - h) * 1.8, 0, 1) for h in halves]
        save(np.concatenate(halves, axis=1), out / f'{key}.jpg')

    for key, (name, (x0, x1, y0, y1)) in FRONT_ONLY.items():
        front = load(root / 'public/assets' / name, work)
        mask = silhouette(front)
        swatch = front[int(y0 * SIZE):int(y1 * SIZE), int(x0 * SIZE):int(x1 * SIZE), :3]
        swatch = np.concatenate([swatch, swatch[:, ::-1]], axis=1)
        swatch = np.concatenate([swatch, swatch[::-1]], axis=0)
        h, w, _ = swatch.shape
        back = np.tile(swatch, (SIZE // h + 1, SIZE // w + 1, 1))[:SIZE, :SIZE]
        masks[key] = [mask, mask[:, ::-1]]
        save(np.concatenate([spread(front[..., :3], mask), back], axis=1), out / f'{key}.jpg')

    # Leopard: a clean swatch of the cloth from below the back print.
    back = next(f for f in files(root, LEOPARD) if f.name.startswith('10265'))
    photo = load(back, work)
    x0, x1, y0, y1 = (int(v / 400 * SIZE) for v in (128, 252, 232, 308))
    swatch = photo[y0:y1, x0:x1, :3]
    swatch = np.concatenate([swatch, swatch[:, ::-1]], axis=1)
    save(np.concatenate([swatch, swatch[::-1]], axis=0), out / f'{LEOPARD}.jpg')
    return masks
