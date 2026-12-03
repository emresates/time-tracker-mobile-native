"""
App Store screenshot framer for Timelance.

Takes raw simulator screenshots and produces 6.9" App Store images (1320x2868): the brand's night background
with a soft blue-violet glow, a two-line caption on top and the screen below with rounded corners.

Usage (Pillow required: python3 -m pip install pillow):
    python3 store/tools/frame.py store/screenshots/raw store/screenshots/out --lang tr
Raw files are matched by name to CAPTIONS below (e.g. raw/today.png); missing ones are skipped.
Capture raw screens with a clean status bar first:
    xcrun simctl status_bar booted override --time 9:41 --batteryState charged --batteryLevel 100
    xcrun simctl io booted screenshot store/screenshots/raw/today.png
"""
import argparse
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1320, 2868
NIGHT = (7, 11, 36)
GLOW = [((63, 107, 255), 0.42), ((139, 92, 246), 0.30)]
TEXT = (244, 246, 255)
ACCENT = (56, 199, 245)

# Order is the App Store order. Each: (accent line, main line).
CAPTIONS = {
    'tr': [
        ('today', 'TEK DOKUNUŞLA', 'Zamanını takip et'),
        ('planner', 'PLANLA VE KARŞILAŞTIR', 'Gününü planla,\ntakviminle birlikte'),
        ('recap', 'HER HAFTA', 'Haftanın hikâyesini gör'),
        ('goals', 'SERİNİ KORU', 'Hedef koy, seriyi büyüt'),
        ('earnings', 'FREELANCER İÇİN', 'Saatlik ücret ve kazanç'),
        ('premium', 'TIMELANCE PREMIUM', 'Tüm özelliklerin kilidini aç'),
    ],
    'en': [
        ('today', 'ONE TAP', 'Track your time'),
        ('planner', 'PLAN AND COMPARE', 'Plan your day,\nnext to your calendar'),
        ('recap', 'EVERY WEEK', 'See the story of your week'),
        ('goals', 'KEEP THE STREAK', 'Set goals, grow streaks'),
        ('earnings', 'FOR FREELANCERS', 'Hourly rates and earnings'),
        ('premium', 'TIMELANCE PREMIUM', 'Unlock everything'),
    ],
}

FONT_CANDIDATES = [('/System/Library/Fonts/Avenir Next.ttc', {'bold': 2, 'demi': 2}), ('/System/Library/Fonts/Helvetica.ttc', {'bold': 1, 'demi': 1})]


def font(size, weight='bold'):
    for path, index in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size, index=index[weight])
    return ImageFont.load_default()


def background():
    base = Image.new('RGB', (W, H), NIGHT)
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glow)
    draw.ellipse((-200, -300, W + 200, 1100), fill=GLOW[0][0] + (int(255 * GLOW[0][1]),))
    draw.ellipse((W * 0.35, 1900, W + 500, H + 400), fill=GLOW[1][0] + (int(255 * GLOW[1][1]),))
    glow = glow.filter(ImageFilter.GaussianBlur(220))
    return Image.alpha_composite(base.convert('RGBA'), glow)


def rounded(image, radius):
    mask = Image.new('L', (image.width * 3, image.height * 3), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), radius=radius * 3, fill=255)
    out = image.convert('RGBA')
    out.putalpha(mask.resize(image.size, Image.LANCZOS))
    return out


def frame(raw_path, accent, title, out_path):
    canvas = background()
    draw = ImageDraw.Draw(canvas)
    small = font(46, 'demi')
    # The longest line decides the size, so every caption keeps a margin of at least 90 px.
    size = 104
    while size > 64 and max(draw.textlength(line, font=font(size)) for line in title.split('\n')) > W - 180:
        size -= 4
    big = font(size, 'bold')
    y = 190
    w = draw.textlength(accent, font=small)
    draw.text(((W - w) / 2, y), accent, font=small, fill=ACCENT)
    y += 92
    for line in title.split('\n'):
        w = draw.textlength(line, font=big)
        draw.text(((W - w) / 2, y), line, font=big, fill=TEXT)
        y += round(size * 1.2)
    screen = Image.open(raw_path).convert('RGB')
    target_w = 1080
    screen = screen.resize((target_w, round(screen.height * target_w / screen.width)), Image.LANCZOS)
    top = max(y + 70, 640)
    screen = rounded(screen, 96)
    # Soft shadow and a thin light rim so the screen lifts off the background.
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(((W - target_w) / 2, top + 30, (W + target_w) / 2, top + 30 + screen.height), radius=96, fill=(0, 0, 0, 150))
    canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(50)))
    canvas.alpha_composite(screen, ((W - target_w) // 2, top))
    ImageDraw.Draw(canvas).rounded_rectangle(((W - target_w) / 2, top, (W + target_w) / 2 - 1, top + screen.height), radius=96, outline=(255, 255, 255, 46), width=3)
    canvas.convert('RGB').save(out_path, optimize=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('raw')
    parser.add_argument('out')
    parser.add_argument('--lang', default='tr', choices=sorted(CAPTIONS))
    args = parser.parse_args()
    os.makedirs(args.out, exist_ok=True)
    for index, (name, accent, title) in enumerate(CAPTIONS[args.lang], start=1):
        raw = os.path.join(args.raw, f'{name}.png')
        if not os.path.exists(raw):
            print(f'skip {name} (no {raw})')
            continue
        out = os.path.join(args.out, f'{index:02d}-{name}-{args.lang}.png')
        frame(raw, accent, title, out)
        print('wrote', out)


if __name__ == '__main__':
    main()
