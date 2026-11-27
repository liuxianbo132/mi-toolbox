"""Import approved V3 artwork with the existing Pillow product processing helpers."""
import argparse
import hashlib
import json
import re
import stat
import zipfile
from io import BytesIO
from pathlib import Path, PurePosixPath

from PIL import Image
from runpy import run_path

helpers = run_path(str(Path(__file__).with_name('prepare-v3-products.py')))
inspect, preview = helpers['inspect'], helpers['preview']

ROOT = Path(__file__).resolve().parents[1]
INBOX = ROOT / 'assets-inbox'
TODO = ROOT / 'ASSETS-TODO.md'
BASE = 'assets/illustrations/v3/'
MAP = ROOT / 'utils/constants.js'
LIMIT = 16 * 1024 * 1024
NAME = re.compile(r'[a-z0-9-]+\.png\Z')
Image.MAX_IMAGE_PIXELS = 16_000_000


def digest(data):
    return hashlib.sha256(data).hexdigest()


def stage_files(source, destination):
    files = {}
    if source.is_dir():
        entries = [(p.relative_to(source).as_posix(), p.read_bytes()) for p in source.rglob('*.png')
                   if p.is_file() and not p.is_symlink() and p.stat().st_size <= LIMIT]
    else:
        entries = []
        with zipfile.ZipFile(source) as archive:
            members = archive.infolist()
            if len(members) > 250 or sum(m.file_size for m in members) > 128 * 1024 * 1024:
                raise ValueError('ZIP 超出文件数或解压体积限制')
            for member in members:
                path = PurePosixPath(member.filename)
                if (path.is_absolute() or '..' in path.parts or '\\' in member.filename
                        or ':' in member.filename or stat.S_ISLNK(member.external_attr >> 16)):
                    raise ValueError(f'ZIP 含不安全路径 {member.filename}')
                if not member.is_dir() and path.suffix.lower() == '.png':
                    if member.file_size > LIMIT:
                        raise ValueError(f'原图体积超限 {member.filename}')
                    entries.append((member.filename, archive.read(member)))
    for name, data in entries:
        path = PurePosixPath(name)
        if 'alternatives' in path.parts:
            print(f'  备选原图保留于来源 {name}')
            continue
        if not NAME.fullmatch(path.name):
            print(f'  跳过命名不合规 {name}')
            continue
        if path.name in files and files[path.name] != data:
            raise ValueError(f'同名文件内容不同 {path.name}')
        files[path.name] = data
    destination.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (destination / name).write_bytes(data)
    return files.keys()


MASCOT_SIZES = {
    'mascot-profile-family.png': (640, 480),
}


def encode(path, product, mascot=False):
    image, bounds, (fmt, size, alpha, transparent, coverage) = inspect(path)
    if fmt != 'PNG' or min(size) < 192 or max(size) > 4096:
        raise ValueError(f'需要 PNG，边长 192–4096 px，实际 {size}')
    if product and min(size) / max(size) < .9:
        raise ValueError(f'物品原图应接近正方形，实际 {size}')
    if not alpha or transparent < .10 or not bounds or max(coverage) < .30:
        raise ValueError(f'透明背景或主体比例不合格，透明 {transparent:.1%}，主体 {coverage}')
    if min(bounds[2] - bounds[0], bounds[3] - bounds[1]) < 64:
        raise ValueError('主体过细或有效分辨率不足')
    if mascot:
        target_size = MASCOT_SIZES.get(path.name, (512, 512))
        tile = image.resize(target_size, Image.Resampling.LANCZOS)
        cap = 160000
    else:
        tile = preview(image, bounds, 192 if product else 256, 154 if product else 239)
        cap = 40000 if product else 70000
    for colors in (None, 192, 128, 64):
        output = BytesIO()
        candidate = tile if colors is None else tile.quantize(colors=colors, method=Image.Quantize.FASTOCTREE)
        candidate.save(output, format='PNG', optimize=True)
        if output.tell() <= cap:
            return output.getvalue(), tile.size, coverage
    raise ValueError(f'压缩后仍超过 {cap} B')


def integration(name, target, keys, references):
    changes = {}
    url = '/' + target
    if keys != '—':
        source = MAP.read_text(encoding='utf-8')
        if url not in source:
            anchor = 'const ITEM_ILLUSTRATIONS = [\n'
            if source.count(anchor) != 1:
                raise ValueError('共享图片映射插入点未找到')
            labels = json.dumps(keys.split('、'), ensure_ascii=False)
            pet = 'pet: true, ' if name == 'cat-dry-food.png' else ''
            if pet:
                anchor = next(line for line in source.splitlines(keepends=True) if '/cat-litter.png' in line)
            changes[MAP] = source.replace(anchor, anchor + f'  {{ {pet}keys: {labels}, path: "{url}" }},\n', 1)
    if references != '—':
        for item in references.split('、'):
            page, cls, old = item.split(':')
            file = ROOT / f'pages/{page}/{page}.wxml'
            source = changes.get(file) or file.read_text(encoding='utf-8')
            selector = f'class="{cls}"' if cls != 'empty-state' else 'wx:elif="{{totalCount === 0}}"'
            pattern = r'(<[^>]*' + re.escape(selector) + r'[^>]*?(?:src|icon)=")([^"]+)(")'
            hits = list(re.finditer(pattern, source))
            if len(hits) != 1 or hits[0][2] not in (old, url):
                raise ValueError(f'资源引用与清单不匹配 {page}:{cls}')
            changes[file] = re.sub(pattern, lambda match: match[1] + url + match[3], source)
    return changes


def import_batch(source):
    if source.is_file():
        if source.stat().st_size > 128 * 1024 * 1024:
            raise ValueError('ZIP 文件过大')
        key = digest(source.read_bytes())
    else:
        files = [(p.relative_to(source).as_posix(), digest(p.read_bytes())) for p in sorted(source.rglob('*.png'))
                 if p.is_file() and not p.is_symlink() and p.stat().st_size <= LIMIT]
        key = digest(json.dumps(files).encode())
    stage = INBOX / 'staging' / key
    receipt = stage / 'report.json'
    if receipt.exists():
        print(f'{source.name} 内容已处理，跳过')
        return key
    names = stage_files(source, stage / 'originals')
    if not names:
        raise ValueError('没有可导入的 PNG')
    lines = TODO.read_text(encoding='utf-8').splitlines()
    result = {}
    registered = set()
    for index, line in enumerate(lines):
        if not line.startswith('| `'):
            continue
        cells = [s.strip() for s in line.strip('|').split('|')]
        name = cells[0].strip('`')
        if len(cells) < 8 or not NAME.fullmatch(name):
            continue
        target, keys, refs, status = (cell.strip('`') for cell in cells[-4:])
        if target not in [BASE + kind + '/' + name for kind in ('products', 'mascot', 'scenes')]:
            continue
        registered.add(name)
        if name not in names:
            continue
        try:
            encoded, size, coverage = encode(
                stage / 'originals' / name,
                '/products/' in target,
                '/mascot/' in target,
            )
            output = ROOT / target
            if output.exists() and output.read_bytes() != encoded:
                raise ValueError('同名资源内容不同，保留现有资源')
            changes = integration(name, target, keys, refs)
            duplicate = output.exists() and not changes and status == '已接入'
            if not output.exists():
                output.write_bytes(encoded)
            for path, body in changes.items():
                path.write_text(body, encoding='utf-8')
            if refs != '—':
                cells[-2] = '、'.join(
                    f'{page}:{class_name}:{url}'
                    for page, class_name, _ in (entry.split(':') for entry in refs.split('、'))
                )
            cells[-1] = '已接入'
            lines[index] = '| ' + ' | '.join(cells) + ' |'
            result[name] = f'{"重复" if duplicate else "已接入"} {size[0]}×{size[1]}，主体 {coverage}，{len(encoded)} B'
        except (ValueError, OSError, Image.DecompressionBombError) as error:
            cells[-1] = '待修正'
            lines[index] = '| ' + ' | '.join(cells) + ' |'
            result[name] = f'异常 {error}'
    for name in sorted(set(names) - registered):
        result[name] = '未在清单登记'
    TODO.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    receipt.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name, message in result.items():
        print(f'  {name} · {message}')
    print(f'  报告 {receipt.relative_to(ROOT)}')
    return key


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--folder', help='处理 assets-inbox 中已解压的直接子目录')
    args = parser.parse_args()
    INBOX.mkdir(exist_ok=True)
    sources = sorted(INBOX.glob('*.zip'))
    if args.folder:
        folder = INBOX / args.folder
        if folder.resolve().parent != INBOX.resolve() or not folder.is_dir():
            parser.error('--folder 必须是 assets-inbox 内的直接子目录')
        sources = [folder]
    if not sources:
        print('没有待处理 ZIP')
    failed = False
    for source in sources:
        try:
            print(source.name)
            key = import_batch(source)
            if not source.is_dir():
                archive = INBOX / 'archive' / key
                archive.mkdir(parents=True, exist_ok=True)
                destination = archive / source.name
                index = 2
                while destination.exists():
                    destination = archive / f'{source.stem}-{index}.zip'
                    index += 1
                source.rename(destination)
        except (ValueError, OSError, RuntimeError, zipfile.BadZipFile, NotImplementedError) as error:
            print(f'  批次失败 · {error}')
            failed = True
    return int(failed)


if __name__ == '__main__':
    raise SystemExit(main())
