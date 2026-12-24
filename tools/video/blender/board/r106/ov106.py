"""title and end plate for REEL-106 (style of ov.py); writes title106.png and plate106.png in cwd"""
from PIL import Image,ImageDraw,ImageFont
W,H=1080,1920;RED=(229,57,53);YEL=(242,226,125);WH=(255,255,255);FB="/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf";sz=76;f=ImageFont.truetype(FB,sz)
im=Image.new("RGBA",(W,H));d=ImageDraw.Draw(im)
for li,parts in enumerate(([("X",0),("ДОСКА",WH)],[("ВЕРНУЛАСЬ",WH)],[("С ЦВЕТАМИ",YEL),(" !!!",RED)])):
    tw=sum(sz*.8+20 if t=="X" else d.textlength(t,font=f) for t,_ in parts);x=(W-tw)/2;y=250+li*(sz+24)
    for t,c in parts:
        if t=="X":
            s=int(sz*.62);a,b=x+sz*.1,y+sz*.18
            for col,w in(((0,0,0,255),.30),(RED,.20)):
                d.line([(a,b),(a+s,b+s)],fill=col,width=int(sz*w));d.line([(a+s,b),(a,b+s)],fill=col,width=int(sz*w))
            x+=sz*.8+20
        else: d.text((x,y),t,font=f,fill=c,stroke_width=5,stroke_fill=(0,0,0,255));x+=d.textlength(t,font=f)
im.save("title106.png")
im=Image.new("RGBA",(W,H));d=ImageDraw.Draw(im);g=ImageFont.truetype(FB,56);t="ХОЧУ — В КОММЕНТАРИИ";w=d.textlength(t,font=g)+70
d.rounded_rectangle([(W-w)/2,1180,(W+w)/2,1290],radius=18,fill=YEL+(255,));d.text((W/2,1235),t,font=g,fill=(20,20,20,255),anchor="mm");im.save("plate106.png")
