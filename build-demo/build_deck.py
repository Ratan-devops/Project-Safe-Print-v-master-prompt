"""Create editable Office Open XML slides using the verified local demo screenshots."""
from pathlib import Path
from xml.sax.saxutils import escape
import zipfile, json, base64

ROOT=Path(__file__).resolve().parents[1]
BUILD=ROOT/'build-demo'
OUT=ROOT/'deliverables'
EMU=9525
slides=[
 ('Project Safe','A WhatsApp bot for temporary document printing',None,['Customer and shopkeeper walkthrough','Ratan Naresh Dubey · 11 November 2026']),
 ('Interactive HTML demo','A companion you can click through','customer.png',['Open Project-Safe-Demo.html in your browser.','Keep the HTML beside this PowerPoint so the demo link works.','All examples are simulated. No messages or real files leave the page.']),
 ('Customer journey','The customer confirms the shop before uploading','review.png',['Print, enter the shop number and confirm.','Choose a PDF or send photos in print order.','Review the destination, copies, colour and paper size before Send.']),
 ('Files and conversion','Photos become one PDF',None,['PDF, JPEG and PNG. Up to 16 MiB per file.','Up to 20 photos per order. Final PDF stays within 16 MiB.','PDFs allow 1–200 pages. Content checks reject corrupt or unsupported files.','Source images leave temporary storage after conversion.']),
 ('Settings and clickable menus','Defaults can change before an order','settings.png',['English, Hindi and Marathi.','Black & White or Colour. A4 by default, with A3 and Legal.','Choose 1–10 copies. Preferences persist between visits.','Terminate ends a draft. Optional shortcuts include 1b, b1 and 2 colour.']),
 ('Dispatch and collection','The shop receives a link and collection token','sent.png',['Collection tokens use 2–3 digits.','Active tokens are unique per shop. Different shops may reuse the same number.','The bot omits the customer’s WhatsApp number from the shop notification.','The server removes active document copies after 15 minutes.']),
 ('Shopkeeper lookup','FT retrieves the existing active link','shop.png',['Accepts FT 47, ft47 and find 47.','Lookup uses the sender’s shop identity.','The same link keeps its original expiry and opening count.','A plain text link accompanies the optional Open & Print button.']),
 ('Viewer and printing','Two sessions per link','viewer.png',['Refresh reuses the current tab session. A new session consumes another opening.','The browser attempts the print dialog once per tab session.','Print now allows a deliberate retry.','The shop confirms the printer, copies, colour and paper settings.']),
 ('Termination and expiry','The server stops access immediately','terminated.png',['Delete now and Print received remove the server document copy.','An open viewer checks status every 30 seconds and when the tab becomes active.','Connection loss hides the document. A local timer handles expiry.','Copies already captured or sent to a printer cannot be recalled.']),
 ('Multiple customers','Y: conversations have separate sessions','scenarios.png',['Each customer has a separate message queue.','A verified test lets a second customer proceed during another customer’s slow upload.','Duplicate IDs and repeated Send actions do not create extra orders.','The prototype shares one Node.js process and SQLite database. Capacity at heavy load is unmeasured.']),
 ('Limits and recovery','Cleanup keeps the document window short',None,['Five successful dispatches per customer per day, across all shops. Reset at midnight IST.','Deleting a submitted order does not refund the allowance. Failed dispatches do not consume it.','Drafts expire after five minutes without activity. Starting Send protects the draft during dispatch.','Restart preserves active deadlines, preferences and quotas. Incomplete chat drafts restart at Home.']),
 ('Unsupported input and errors','Clear replies help customers recover',None,['Polls, location, audio, video, stickers and Word files receive an unsupported-type response.','Invalid or locked files prompt a new PDF or photo upload.','Ambiguous shortcuts need clarification. The bot accepts harmless spacing and word variations.','An unavailable public viewer blocks dispatch. Old buttons point customers to the latest menu.']),
 ('Privacy and current boundaries','Encryption protects stored temporary files',None,['Stored files and link secrets use AES-256-GCM. The server still processes identity and document contents.','Secret viewer links are separate from short collection tokens. Strong shop authentication is deferred.','Websites cannot guarantee blocking screenshots, extensions or Save as PDF.','Baileys controls, public HTTPS access and actual printing still need real-device verification.']),
 ('Next demonstration','Open the companion HTML',None,['Try Customer, Shopkeeper, Viewer and Scenarios.','All features lists the full workflow and its current limits.','Deferred: shop-selection QR, Word conversion, strong viewer authentication and a native app.','Local tools require no paid API. A working public HTTPS route is still required for other devices.'])
]
def x(v):return escape(str(v),{'"':'&quot;'})
def shape(id,text,left,top,width,height,size=26,color='173B35',bold=False,link=False):
    runs=[]
    for line in text.split('\n'):
        runs.append(f'<a:p><a:pPr/><a:r><a:rPr lang="en-US" sz="{int(size*75)}" b="{int(bold)}"><a:solidFill><a:srgbClr val="{color}"/></a:solidFill><a:latin typeface="Arial"/>'+('<a:hlinkClick r:id="rIdDemo"/>' if link else '')+f'</a:rPr><a:t>{x(line)}</a:t></a:r><a:endParaRPr lang="en-US"/></a:p>')
    return f'<p:sp><p:nvSpPr><p:cNvPr id="{id}" name="Text {id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{int(left*EMU)}" y="{int(top*EMU)}"/><a:ext cx="{int(width*EMU)}" cy="{int(height*EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/>'+''.join(runs)+'</p:txBody></p:sp>'
NS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
GROUP='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
def rels(items):return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(f'<Relationship Id="{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{t}" Target="{x(target)}"'+(' TargetMode="External"' if ext else '')+'/>' for i,t,target,ext in items)+'</Relationships>'
files={}
files['_rels/.rels']=rels([('rId1','officeDocument','ppt/presentation.xml',False)])
files['ppt/presentation.xml']=f'<?xml version="1.0" encoding="UTF-8"?><p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst><p:sldIdLst>'+''.join(f'<p:sldId id="{256+i}" r:id="rId{i}"/>' for i in range(1,len(slides)+1))+f'</p:sldIdLst><p:sldSz cx="{1280*EMU}" cy="{720*EMU}" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
files['ppt/_rels/presentation.xml.rels']=rels([('rIdMaster','slideMaster','slideMasters/slideMaster1.xml',False)]+[(f'rId{i}','slide',f'slides/slide{i}.xml',False) for i in range(1,len(slides)+1)])
files['ppt/slideMasters/slideMaster1.xml']=f'<p:sldMaster {NS}><p:cSld><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rIdLayout"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>'
files['ppt/slideMasters/_rels/slideMaster1.xml.rels']=rels([('rIdLayout','slideLayout','../slideLayouts/slideLayout1.xml',False),('rIdTheme','theme','../theme/theme1.xml',False)])
files['ppt/slideLayouts/slideLayout1.xml']=f'<p:sldLayout {NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'
files['ppt/slideLayouts/_rels/slideLayout1.xml.rels']=rels([('rId1','slideMaster','../slideMasters/slideMaster1.xml',False)])
palette={'dk1':'173B35','lt1':'FFFFFF','dk2':'087F68','lt2':'F5F6EF','accent1':'087F68','accent2':'CCF36B','accent3':'667C73','accent4':'D7E2D6','accent5':'173B35','accent6':'E3ECDF','hlink':'087F68','folHlink':'667C73'}
files['ppt/theme/theme1.xml']='<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Project Safe"><a:themeElements><a:clrScheme name="Project Safe">'+''.join(f'<a:{k}><a:srgbClr val="{v}"/></a:{k}>' for k,v in palette.items())+'</a:clrScheme><a:fontScheme name="Arial"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Simple"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
preview=[]
for i,(title,sub,img,body) in enumerate(slides,1):
    cover=i==1;bg='173B35' if cover else 'F5F6EF';fg='FFFFFF' if cover else '173B35'
    shapes=shape(2,title,64,104 if cover else 45,1152,120 if cover else 65,76 if cover else 46,fg,True)
    shapes+=shape(3,sub,68,265 if cover else 118,1100,90 if cover else 56,31 if cover else 25,'CCF36B' if cover else '087F68')
    width=500 if img else 1130;y=208
    if cover:
        shapes+=shape(4,'\n'.join(body),70,490,1050,120,27,'FFFFFF')
    else:
        for k,line in enumerate(body):
            h=104 if img else 95
            shapes+=shape(4+k,line,68,y+k*h,width,h-12,25 if img else 29)
    relationships=[('rIdLayout','slideLayout','../slideLayouts/slideLayout1.xml',False),('rIdDemo','hyperlink','Project-Safe-Demo.html',True)]
    if img:
        from PIL import Image
        raw=Image.open(BUILD/img);crop=raw.copy()
        crop.thumbnail((600,450));buff=__import__('io').BytesIO();crop.save(buff,format='PNG');image_name=f'feature{i}.png';files['ppt/media/'+image_name]=buff.getvalue()
        w,h=crop.size;left=625+(575-w)/2;top=210+(450-h)/2
        shapes+=f'<p:pic><p:nvPicPr><p:cNvPr id="30" name="Demo screenshot" descr="{x(sub)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImage"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="{int(left*EMU)}" y="{int(top*EMU)}"/><a:ext cx="{w*EMU}" cy="{h*EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
        relationships.append(('rIdImage','image','../media/'+image_name,False))
    shapes+=shape(50,f'{i:02} / {len(slides):02}',1130,680,90,25,15,'CCF36B' if cover else '667C73')
    if i in [2,len(slides)]:shapes+=shape(51,'Open interactive demo',68,645,400,35,24,'087F68',True,True)
    files[f'ppt/slides/slide{i}.xml']=f'<p:sld {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="{bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{GROUP}{shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
    files[f'ppt/slides/_rels/slide{i}.xml.rels']=rels(relationships)
    preview.append({'slide':i,'title':title,'body':body})
overrides=[('/ppt/presentation.xml','application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'),('/ppt/slideMasters/slideMaster1.xml','application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml'),('/ppt/slideLayouts/slideLayout1.xml','application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml'),('/ppt/theme/theme1.xml','application/vnd.openxmlformats-officedocument.theme+xml')]+[(f'/ppt/slides/slide{i}.xml','application/vnd.openxmlformats-officedocument.presentationml.slide+xml') for i in range(1,len(slides)+1)]
files['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+''.join(f'<Override PartName="{n}" ContentType="{t}"/>' for n,t in overrides)+'</Types>'
dest=OUT/'Project-Safe-Features.pptx'
with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as z:
    for name,content in files.items():z.writestr(name,content)
(BUILD/'slide-content.json').write_text(json.dumps(preview,indent=2),encoding='utf8')
print(f'Created {dest} with {len(slides)} editable slides and companion HTML hyperlinks.')
