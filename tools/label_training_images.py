"""Turn the admin's export of consented photos into a box-drawing page, then into YOLO labels.

    python tools/label_training_images.py page aegis-anh-huan-luyen.zip <new folder>
        open <new folder>/index.html, draw, press the download button to get khung.json
    python tools/label_training_images.py labels <that folder> khung.json

The photos belong to users who agreed to their use: keep the folder outside the repository.
"""
import argparse
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

PAGE = Path(__file__).with_name('label_page.html')
IMAGE = re.compile(r'images/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jpg')
CLASSES = 3  # rice_blast, brown_spot, sheath_blight


def make_page(archive, out):
    """Only entries named like the export writes them are read, so a crafted zip cannot write elsewhere."""
    out = Path(out)
    if out.exists() and any(out.iterdir()):
        raise SystemExit(f'{out} đã có dữ liệu; chọn thư mục mới.')
    (out / 'anh').mkdir(parents=True, exist_ok=True)
    items = []
    with zipfile.ZipFile(archive) as zipped:
        for name in zipped.namelist():
            found = IMAGE.fullmatch(name)
            if found:
                (out / 'anh' / f'{found[1]}.jpg').write_bytes(zipped.read(name))
                items.append({'id': f'{found[1]}.jpg'})
    if not items:
        raise SystemExit('File zip không có ảnh nào.')
    (out / 'data.js').write_text('const ITEMS=' + json.dumps(items) + ';\n', encoding='utf-8')
    shutil.copyfile(PAGE, out / 'index.html')
    return len(items)


def make_labels(folder, boxes_file):
    """One label file per finished image; an empty file means 'no disease'. Skipped images get none."""
    from PIL import Image
    folder = Path(folder)
    drawn = json.loads(Path(boxes_file).read_text(encoding='utf-8'))
    target = folder / 'nhan'
    target.mkdir(exist_ok=True)
    written = 0
    for name, entry in drawn.items():
        path = folder / 'anh' / name
        if not IMAGE.fullmatch('images/' + name) or not path.is_file():
            continue
        if not entry.get('done') or entry.get('skip') or not (entry.get('boxes') or entry.get('healthy')):
            continue
        with Image.open(path) as image:
            width, height = image.size
        lines = []
        for cls, x1, y1, x2, y2 in entry.get('boxes', []):
            if cls not in range(CLASSES) or not (0 <= x1 < x2 <= width and 0 <= y1 < y2 <= height):
                raise SystemExit(f'Khung không hợp lệ ở {name}: {[cls, x1, y1, x2, y2]}')
            lines.append(f'{cls} {(x1 + x2) / 2 / width:.6f} {(y1 + y2) / 2 / height:.6f} '
                         f'{(x2 - x1) / width:.6f} {(y2 - y1) / height:.6f}')
        (target / f'{path.stem}.txt').write_text(''.join(line + '\n' for line in lines), encoding='utf-8')
        written += 1
    return written


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=('page', 'labels'))
    parser.add_argument('source')
    parser.add_argument('target')
    args = parser.parse_args(argv)
    if args.command == 'page':
        print(f'{make_page(args.source, args.target)} ảnh. Mở {Path(args.target) / "index.html"}')
    else:
        print(f'Đã ghi {make_labels(args.source, args.target)} file nhãn vào {Path(args.source) / "nhan"}')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
