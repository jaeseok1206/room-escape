"""앱 아이콘 생성 (Pillow 필요): 어두운 배경 + 주황색 문과 열쇠구멍.
사용법: python3 scripts/make_icons.py
"""
import pathlib
from PIL import Image, ImageDraw

root = pathlib.Path(__file__).resolve().parent.parent / 'icons'
root.mkdir(exist_ok=True)
BG, AMBER, INK = (18, 20, 28, 255), (255, 181, 71, 255), (18, 20, 28, 255)

def icon(size, scale):
    S = size * 4  # 4배로 그리고 축소 (안티에일리어싱)
    im = Image.new('RGBA', (S, S), BG)
    d = ImageDraw.Draw(im)
    w, h = S * scale * 0.62, S * scale
    x0, y0 = (S - w) / 2, (S - h) / 2
    d.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=w * 0.5, fill=AMBER)   # 아치형 문
    cx, cy, r = S / 2, y0 + h * 0.52, w * 0.13
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)                        # 열쇠구멍
    d.polygon([(cx - r * 0.55, cy), (cx + r * 0.55, cy), (cx + r * 0.9, cy + r * 3), (cx - r * 0.9, cy + r * 3)], fill=INK)
    d.ellipse([x0 + w * 0.74, y0 + h * 0.6, x0 + w * 0.86, y0 + h * 0.6 + w * 0.12], fill=INK)  # 손잡이
    return im.resize((size, size), Image.LANCZOS)

for size in (192, 512):
    icon(size, 0.66).save(root / f'icon-{size}.png')
icon(512, 0.5).save(root / 'icon-maskable-512.png')
icon(180, 0.66).save(root / 'apple-touch-icon.png')
print('done')
