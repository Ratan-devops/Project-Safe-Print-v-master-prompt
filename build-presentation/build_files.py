from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree import ElementTree as ET
import json, zipfile, base64, math
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
BUILD=ROOT/'build-presentation'
OUT=ROOT/'deliverables'
DATA=json.loads((BUILD/'content.json').read_text(encoding='utf-8-sig'))
EMU=9525
GREEN='087F68'; INK='173B35'; PALE='F5F6EF'; GRAY='526B63'; LIME='CCF36B'
NS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
GROUP='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
def x(t): return escape(str(t), {'"':'&quot;'})
def rels(items):
 return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(f'<Relationship Id="{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{typ}" Target="{x(target)}"/>' for i,typ,target in items)+'</Relationships>'
def para(text,size=28,color=INK,bold=False,after=0):
 return f'<a:p><a:pPr><a:lnSpc><a:spcPct val="112000"/></a:lnSpc><a:spcAft><a:spcPts val="{after*75}"/></a:spcAft></a:pPr><a:r><a:rPr lang="en-US" sz="{int(size*75)}" b="{int(bold)}"><a:solidFill><a:srgbClr val="{color}"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>{x(text)}</a:t></a:r><a:endParaRPr lang="en-US" sz="{int(size*75)}"/></a:p>'
def shape(i,parts,left,top,width,height,name='Text'):
 if isinstance(parts,str): parts=[(parts,28,INK,False,0)]
 return f'<p:sp><p:nvSpPr><p:cNvPr id="{i}" name="{name} {i}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{int(left*EMU)}" y="{int(top*EMU)}"/><a:ext cx="{int(width*EMU)}" cy="{int(height*EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>'+''.join(para(*p) for p in parts)+'</p:txBody></p:sp>'
def table(i,headers,rows,widths,top=182,height=438):
 rowh=height/(len(rows)+1)
 result=f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{i}" name="Editable table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="{64*EMU}" y="{top*EMU}"/><a:ext cx="{1136*EMU}" cy="{height*EMU}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="0"/><a:tblGrid>'+''.join(f'<a:gridCol w="{w*EMU}"/>' for w in widths)+'</a:tblGrid>'
 for ri,row in enumerate([headers]+rows):
  result+=f'<a:tr h="{int(rowh*EMU)}">'
  for value in row:
   fill=GREEN if ri==0 else ('FFFFFF' if ri%2 else 'E9EFE8')
   result+='<a:tc><a:txBody><a:bodyPr wrap="square" lIns="114300" rIns="114300" tIns="38100" bIns="38100" anchor="ctr"/><a:lstStyle/>'+para(value,24,'FFFFFF' if ri==0 else INK,ri==0)+f'</a:txBody><a:tcPr><a:lnL w="0"><a:noFill/></a:lnL><a:lnR w="0"><a:noFill/></a:lnR><a:lnT w="0"><a:noFill/></a:lnT><a:lnB w="0"><a:noFill/></a:lnB><a:solidFill><a:srgbClr val="{fill}"/></a:solidFill></a:tcPr></a:tc>'
  result+='</a:tr>'
 return result+'</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
def pic(i,rid,left,top,w,h,alt):
 return f'<p:pic><p:nvPicPr><p:cNvPr id="{i}" name="Product image" descr="{x(alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="{int(left*EMU)}" y="{int(top*EMU)}"/><a:ext cx="{int(w*EMU)}" cy="{int(h*EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
def timing(target):
 return f'''<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="{target}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="350"/><p:tgtEl><p:spTgt spid="{target}"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'''

def build_ppt():
 files={}; pages=[]; layouts=[]
 files['_rels/.rels']=rels([('rId1','officeDocument','ppt/presentation.xml')])
 files['ppt/presentation.xml']=f'<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst><p:sldIdLst>'+''.join(f'<p:sldId id="{256+i}" r:id="rId{i}"/>' for i in range(1,len(DATA)+1))+f'</p:sldIdLst><p:sldSz cx="{1280*EMU}" cy="{720*EMU}" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
 files['ppt/_rels/presentation.xml.rels']=rels([('rIdMaster','slideMaster','slideMasters/slideMaster1.xml'),('rIdNotesMaster','notesMaster','notesMasters/notesMaster1.xml')]+[(f'rId{i}','slide',f'slides/slide{i}.xml') for i in range(1,len(DATA)+1)])
 # Notes master is declared explicitly for portable speaker notes.
 files['ppt/presentation.xml']=files['ppt/presentation.xml'].replace('<p:sldIdLst>','<p:notesMasterIdLst><p:notesMasterId r:id="rIdNotesMaster"/></p:notesMasterIdLst><p:sldIdLst>')
 files['ppt/slideMasters/slideMaster1.xml']=f'<p:sldMaster {NS}><p:cSld><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rIdLayout"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>'
 files['ppt/slideMasters/_rels/slideMaster1.xml.rels']=rels([('rIdLayout','slideLayout','../slideLayouts/slideLayout1.xml'),('rIdTheme','theme','../theme/theme1.xml')])
 files['ppt/slideLayouts/slideLayout1.xml']=f'<p:sldLayout {NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'
 files['ppt/slideLayouts/_rels/slideLayout1.xml.rels']=rels([('rId1','slideMaster','../slideMasters/slideMaster1.xml')])
 files['ppt/notesMasters/notesMaster1.xml']=f'<p:notesMaster {NS}><p:cSld><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:notesStyle/></p:notesMaster>'
 files['ppt/notesMasters/_rels/notesMaster1.xml.rels']=rels([('rIdTheme','theme','../theme/theme1.xml')])
 palette={'dk1':INK,'lt1':'FFFFFF','dk2':GREEN,'lt2':PALE,'accent1':GREEN,'accent2':LIME,'accent3':GRAY,'accent4':'D7E2D6','accent5':INK,'accent6':'E3ECDF','hlink':GREEN,'folHlink':GRAY}
 files['ppt/theme/theme1.xml']='<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Project Safe"><a:themeElements><a:clrScheme name="Project Safe">'+''.join(f'<a:{k}><a:srgbClr val="{v}"/></a:{k}>' for k,v in palette.items())+'</a:clrScheme><a:fontScheme name="Arial"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Simple"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst>'+('<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'*3)+'</a:lnStyleLst><a:effectStyleLst>'+('<a:effectStyle><a:effectLst/></a:effectStyle>'*3)+'</a:effectStyleLst><a:bgFillStyleLst>'+('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'*3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
 for n,d in enumerate(DATA,1):
  dark=d['kind'] in ['cover','close']; bg=INK if dark else PALE; fg='FFFFFF' if dark else INK; muted='D7E2D6' if dark else GRAY
  objs=[]; html=[]; bounds=[]; nextid=2; target=None
  def addtext(text,l,t,w,h,size=28,color=None,bold=False):
   nonlocal nextid
   i=nextid;nextid+=1; col=color or fg
   objs.append(shape(i,[(text,size,col,bold,0)],l,t,w,h))
   html.append(f'<div class="tx" style="left:{l}px;top:{t}px;width:{w}px;height:{h}px;font-size:{size}px;color:#{col};font-weight:{700 if bold else 400}">{x(text)}</div>')
   bounds.append({'id':i,'text':text,'x':l,'y':t,'w':w,'h':h,'font':size})
   return i
  if d['kind']=='cover':
   addtext('PROJECT PRESENTATION',64,72,1050,32,20,LIME,True)
   target=addtext(d['title'],64,191,1120,100,76,fg,True)
   addtext(d['subtitle'],68,310,1040,85,40,fg)
   addtext(d['points'][0],68,430,1030,55,27,'D7E2D6')
   addtext('Presented by '+d['points'][1],68,578,1060,35,24,fg)
   addtext(d['points'][2]+'   /   Local prototype',68,624,1060,32,20,'D7E2D6')
  else:
   addtext(d['title'],64,49,1136,62,44,fg,True)
   addtext(d['subtitle'],64,121,1136,43,26,muted)
   if d['kind']=='table':
    target=nextid;nextid+=1
    hh=460 if len(d['rows'])>=6 else 440
    objs.append(table(target,d['headers'],d['rows'],d['widths'],183,hh))
    rows=''.join('<tr>'+''.join(f'<{tag} style="width:{w}px">{x(v)}</{tag}>' for w,v in zip(d['widths'],row))+'</tr>' for tag,row in [('th',d['headers'])]+[('td',r) for r in d['rows']])
    html.append(f'<table class="tbl" style="left:64px;top:183px;width:1136px;height:{hh}px">{rows}</table>')
   elif d['kind'] in ['image','viewer']:
    source=ROOT/'build-demo'/d['image']
    iw,ih=Image.open(source).size
    if d['kind']=='viewer':
     crop=BUILD/'viewer-crop.png';Image.open(source).crop((0,0,iw,650)).save(crop);source=crop;iw,ih=Image.open(source).size
     maxw,maxh,left,top=1136,350,64,185
     scale=min(maxw/iw,maxh/ih);w=iw*scale;h=ih*scale
     for j,p in enumerate(d['points']):
      tid=addtext(p,64,553+j*34,1136,33,24)
      if target is None:target=tid
     addtext('2',850,198,320,112,100,GREEN,True)
     addtext('browser sessions\nper link',850,318,330,76,27)
     addtext('15 min',850,416,340,80,64,GREEN,True)
     addtext('submitted order window',850,498,350,35,24)
     cap_top=650
    else:
     maxw,maxh,left,top=530,420,670,192
     scale=min(maxw/iw,maxh/ih);w=iw*scale;h=ih*scale
     for j,(label,desc) in enumerate(d['points']):
      tid=addtext(label,64,192+j*139,555,38,29,GREEN,True)
      addtext(desc,64,236+j*139,555,90,27)
      if target is None:target=tid
     cap_top=625
    rid='rIdImage'; pi=nextid;nextid+=1
    objs.append(pic(pi,rid,left,top,w,h,d['caption']))
    image_path=f'ppt/media/product{n}.png'; files[image_path]=source.read_bytes()
    html.append(f'<img style="left:{left}px;top:{top}px;width:{w}px;height:{h}px" src="data:image/png;base64,{base64.b64encode(source.read_bytes()).decode()}">')
    addtext(d['caption'],64 if d['kind']=='viewer' else 670,cap_top,1136 if d['kind']=='viewer' else 530,35,16,GRAY)
   else:
    count=len(d['points']); gap=90 if count==5 else 111
    start=188
    for j,(label,desc) in enumerate(d['points']):
     y=start+j*gap
     # Flat two-column typography keeps each explanation beside its label.
     tid=addtext(label,64,y,310,77,27,LIME if dark else GREEN,True)
     addtext(desc,405,y,795,90 if count==5 else 100,27,fg)
     if target is None:target=tid
   addtext(f'PROJECT SAFE GPT   /   {n:02d}',64,683,1100,22,15,muted)
  split=1 if d['kind']=='cover' else 2
  ending=[] if d['kind']=='cover' else [objs[-1]]
  body=objs[split:] if d['kind']=='cover' else objs[split:-1]
  group='<p:grpSp><p:nvGrpSpPr><p:cNvPr id="999" name="Animated slide content"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/><a:chOff x="0" y="0"/><a:chExt cx="12192000" cy="6858000"/></a:xfrm></p:grpSpPr>'+''.join(body)+'</p:grpSp>'
  files[f'ppt/slides/slide{n}.xml']=f'<p:sld {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="{bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{GROUP}'+''.join(objs[:split])+group+''.join(ending)+f'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr><p:transition spd="med" advClick="1"><p:fade/></p:transition>{timing(999)}</p:sld>'
  rr=[('rIdLayout','slideLayout','../slideLayouts/slideLayout1.xml'),('rIdNotes','notesSlide',f'../notesSlides/notesSlide{n}.xml')]
  if d.get('image'):rr.append(('rIdImage','image',f'../media/product{n}.png'))
  files[f'ppt/slides/_rels/slide{n}.xml.rels']=rels(rr)
  note='Speech\n'+d['speech']+'\n\nPresenter cue\n'+d['cue']+'\n\nTiming: about '+str(d['seconds'])+' seconds. Click once for a subtle fade reveal.\n\nSource\n'+d['source']
  note_shape=shape(2,[(s,18,INK,False,6) for s in note.split('\n')],50,90,600,750,'Speaker notes').replace('<p:nvPr/>','<p:nvPr><p:ph type="body" idx="1"/></p:nvPr>',1)
  files[f'ppt/notesSlides/notesSlide{n}.xml']=f'<p:notes {NS}><p:cSld><p:spTree>{GROUP}{note_shape}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>'
  files[f'ppt/notesSlides/_rels/notesSlide{n}.xml.rels']=rels([('rIdSlide','slide',f'../slides/slide{n}.xml'),('rIdMaster','notesMaster','../notesMasters/notesMaster1.xml')])
  pages.append(f'<section class="slide" id="slide{n}" style="background:#{bg}">'+''.join(html)+'</section>')
  layouts.append(bounds)
 types=[('/ppt/presentation.xml','application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'),('/ppt/slideMasters/slideMaster1.xml','application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml'),('/ppt/slideLayouts/slideLayout1.xml','application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml'),('/ppt/theme/theme1.xml','application/vnd.openxmlformats-officedocument.theme+xml'),('/ppt/notesMasters/notesMaster1.xml','application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml')]
 types += [(f'/ppt/slides/slide{i}.xml','application/vnd.openxmlformats-officedocument.presentationml.slide+xml') for i in range(1,len(DATA)+1)]
 types += [(f'/ppt/notesSlides/notesSlide{i}.xml','application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml') for i in range(1,len(DATA)+1)]
 files['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+''.join(f'<Override PartName="{p}" ContentType="{t}"/>' for p,t in types)+'</Types>'
 with zipfile.ZipFile(OUT/'Project-Safe-GPT-Presentation.pptx','w',zipfile.ZIP_DEFLATED) as z:
  for p,b in files.items():
   if isinstance(b,str):ET.fromstring(b)
   z.writestr(p,b)
 style='body{margin:0;background:#ddd;font-family:Arial}.slide{position:relative;width:1280px;height:720px;overflow:hidden;margin:0 0 20px}.tx{position:absolute;line-height:1.12;white-space:pre-wrap;overflow:visible;box-sizing:border-box}img{position:absolute}.tbl{position:absolute;table-layout:fixed;border-collapse:collapse;font-size:24px;line-height:1.12;color:#173B35}.tbl th{background:#087F68;color:white;font-weight:700;text-align:left}.tbl td,.tbl th{padding:8px 12px;box-sizing:border-box;vertical-align:middle}.tbl td{background:white}.tbl tr:nth-child(odd) td{background:#E9EFE8}'
 (BUILD/'slides.html').write_text('<!doctype html><meta charset="utf-8"><style>'+style+'</style>'+''.join(pages),encoding='utf-8')
 (BUILD/'layout.json').write_text(json.dumps(layouts),encoding='utf-8')
 print('Created editable 18-slide PPTX with notes, native tables, four images, fade transitions and entrance animations')

if __name__=='__main__':build_ppt()
