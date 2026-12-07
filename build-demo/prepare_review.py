from pathlib import Path
from xml.etree import ElementTree as ET
import zipfile,base64,html,json
root=Path(__file__).resolve().parents[1]; build=root/'build-demo'
ns={'p':'http://schemas.openxmlformats.org/presentationml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
z=zipfile.ZipFile(root/'deliverables/Project-Safe-Features.pptx'); result=['<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#ddd;font-family:Arial}.slide{width:1280px;height:720px;position:relative;overflow:hidden;margin-bottom:20px}.txt{position:absolute;white-space:pre-wrap;line-height:1.17}img{position:absolute}</style>']
for i in range(1,15):
 s=ET.fromstring(z.read(f'ppt/slides/slide{i}.xml'));bg=s.find('.//p:bg//a:srgbClr',ns).get('val'); result.append(f'<section id="slide{i}" class="slide" style="background:#{bg}">')
 for shape in s.findall('.//p:spTree/p:sp',ns):
  pos=shape.find('p:spPr/a:xfrm',ns);off=pos.find('a:off',ns);ext=pos.find('a:ext',ns);r=shape.find('.//a:rPr',ns);color=r.find('a:solidFill/a:srgbClr',ns).get('val');text='\n'.join(''.join(p.itertext()) for p in shape.findall('p:txBody/a:p',ns));style=f"left:{int(off.get('x'))/9525}px;top:{int(off.get('y'))/9525}px;width:{int(ext.get('cx'))/9525}px;height:{int(ext.get('cy'))/9525}px;font-size:{int(r.get('sz'))/75}px;color:#{color};font-weight:{'700' if r.get('b')=='1' else '400'}"
  result.append(f'<div class="txt" style="{style}">{html.escape(text)}</div>')
 for pic in s.findall('.//p:pic',ns):
  pos=pic.find('p:spPr/a:xfrm',ns);off=pos.find('a:off',ns);ext=pos.find('a:ext',ns);raw=z.read(f'ppt/media/feature{i}.png');style=f"left:{int(off.get('x'))/9525}px;top:{int(off.get('y'))/9525}px;width:{int(ext.get('cx'))/9525}px;height:{int(ext.get('cy'))/9525}px"
  result.append(f'<img style="{style}" src="data:image/png;base64,{base64.b64encode(raw).decode()}">')
 result.append('</section>')
(build/'slide-review.html').write_text(''.join(result),encoding='utf8')
# Only explicit source paths enter the portable archive. Never include auth, data or environment files.
with zipfile.ZipFile(root/'deliverables/Project-Safe-Updated-Source.zip','w',zipfile.ZIP_DEFLATED) as source:
 for folder in ['src','public','test']:
  for f in (root/folder).rglob('*'):
   if f.is_file():source.write(f,f.relative_to(root))
 for name in ['README.md','package.json','package-lock.json','tools/demo.js','tools/start-public.ps1','tools/start-whatsapp.js','tools/stop-whatsapp.js']:
  f=root/name
  if f.is_file():source.write(f,name)
upload={'uploads':[{'local_path':str(root/'deliverables'/name),'purpose':'create_library_file','library_artifact_type':kind} for name,kind in [('Project-Safe-Features.pptx','slides'),('Project-Safe-Demo.html','other'),('Project-Safe-Updated-Source.zip','other')]]}
(build/'upload-request.json').write_text(json.dumps(upload),encoding='utf8')
print('Review and safe source archive prepared')
