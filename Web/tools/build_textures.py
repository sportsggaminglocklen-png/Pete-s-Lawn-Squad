"""Skin textures: only the parts that show (face, neck, arms). Everything else is replaced with plain skin tone."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import makehuman as mh
from build_character import OUT, game_bone

SIZE = 1024
dominant = np.zeros(len(mh.POSITIONS), int)
names = [game_bone(b['name']) for b in mh.META['bones']]
for v in range(len(dominant)):
    a, b = mh.BASE['wOff'][v], mh.BASE['wOff'][v + 1]
    dominant[v] = mh.BASE['wBone'][a + np.argmax(mh.BASE['wVal'][a:b])] if b > a else 0
visible = np.array([names[d][:4] in ('head', 'neck', 'armL', 'armR', 'fore', 'hand') for d in dominant])

for out, src in {'dark': 'young_african_male', 'light': 'young_caucasian_male', 'brown': 'middleage_african_male'}.items():
    img = Image.open(os.path.join(mh.DATA, 'textures', f'skin_{src}_bare.jpg')).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    mask = Image.new('L', (SIZE, SIZE)); draw = ImageDraw.Draw(mask)
    for f, u in zip(mh.FACES, mh.FACE_UVS):
        if (f < 13380).all() and visible[f].all():
            draw.polygon([(mh.UVS[k][0] * SIZE, (1 - mh.UVS[k][1]) * SIZE) for k in u], fill=255)
    mask = mask.filter(ImageFilter.MaxFilter(9))
    tone = np.array(img)[np.array(mask) > 0].mean(0).astype(int)
    Image.composite(img, Image.new('RGB', img.size, tuple(tone)), mask).save(os.path.join(OUT, f'skin_{out}.jpg'), quality=86)
    print(out, tone, 'kept %.0f%%' % (np.array(mask).mean() / 2.55))
