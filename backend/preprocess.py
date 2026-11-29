import argparse,csv
from pathlib import Path
from PIL import Image,ImageOps
import shutil

p = argparse.ArgumentParser()
p.add_argument('dataset',type=Path)
p.add_argument('output',type=Path)
a = p.parse_args()

with (a.dataset/'metadata.csv').open(encoding='utf-8') as f:
    for r in csv.DictReader(f):
        im = ImageOps.invert(Image.open(a.dataset/r['path']).convert('L')); box = im.point(lambda v:255 if v>30 else 0).getbbox()
        if not box:
            continue

        im = im.crop(box)
        im.thumbnail((56,56),Image.Resampling.LANCZOS)

        out=Image.new('L',(64,64))
        out.paste(im,((64-im.width)//2,(64-im.height)//2))

        dest=a.output/r['path']
        dest.parent.mkdir(parents=True,exist_ok=True)

        out.save(dest)

for name in ['metadata.csv','class_mapping.json']:
    shutil.copy(a.dataset/name,a.output/name)
