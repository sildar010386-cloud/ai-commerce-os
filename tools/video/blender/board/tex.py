from PIL import Image,ImageDraw,ImageFilter
import random,math
random.seed(4)
# board cover: 0.5 m x 1.2 m -> 1000x2400
W,H=1000,2400;im=Image.new('RGB',(W,H),(52,140,158));d=ImageDraw.Draw(im)
for r in range(0,27):
    for c in range(-1,12):
        x=c*96+(48 if r%2 else 0);y=r*92+30;d.ellipse([x-17,y-17,x+17,y+17],fill=(240,244,236))
# iron-shaped scorch mark on the belly
m=Image.new('L',(W,H),0);md=ImageDraw.Draw(m);cx,cy=385,1800;pts=[]
for i in range(61):
    t=i/60;w=138*(math.sin(math.pi/2*min(t/.8,1))**.62)*(1 if t<.86 else math.sqrt(max(0,1-((t-.86)/.14)**2*.75)));pts.append((t,w))
poly=[(cx-w,cy-215+t*430) for t,w in pts]+[(cx+w,cy-215+t*430) for t,w in reversed(pts)]
md.polygon(poly,fill=255);md.ellipse([0,0,1,1],fill=0)
for hx,hy in ((0,-120),(-34,-60),(34,-60),(-62,10),(62,10),(-74,80),(74,80)): md.ellipse([cx+hx-9,cy+hy-9,cx+hx+9,cy+hy+9],fill=25)
m=m.rotate(-14,center=(cx,cy)).filter(ImageFilter.GaussianBlur(5))
im.paste(Image.new('RGB',(W,H),(92,50,24)),(0,0),m.point(lambda v:int(v*.9)))
m2=m.filter(ImageFilter.GaussianBlur(20));im=Image.composite(Image.new('RGB',(W,H),(120,82,48)),im,m2.point(lambda v:int(v*.6)))
im.save('tex/cover.png')
# wallpaper
im=Image.new('RGB',(1024,1024),(233,219,196));d=ImageDraw.Draw(im)
for i in range(8): d.rectangle([i*128,0,i*128+63,1024],fill=(223,205,178))
for i in range(8):
    for j in range(8):
        x=i*128+96;y=j*128+(64 if i%2 else 0);d.ellipse([x-6,y-14,x+6,y+14],fill=(196,160,128));d.ellipse([x-14,y-5,x+14,y+5],fill=(196,160,128))
im.save('tex/wall.png')
# floor planks
im=Image.new('RGB',(2048,2048));d=ImageDraw.Draw(im)
for r in range(12):
    x=-random.randint(0,600)
    while x<2048:
        L=random.randint(560,900);b=random.uniform(.82,1.1);c=tuple(int(v*b) for v in (140,98,66));y=r*171
        d.rectangle([x,y,x+L,y+171],fill=c)
        for k in range(26):
            yy=y+random.randint(4,166);g=random.uniform(.86,1.0);d.line([x+3,yy,x+L-3,yy+random.randint(-6,6)],fill=tuple(int(v*g) for v in c),width=random.randint(1,3))
        d.rectangle([x,y,x+L,y+171],outline=(84,50,28),width=4);x+=L
im.save('tex/floor.png')
# painting: mountains
im=Image.new('RGB',(900,640));d=ImageDraw.Draw(im)
for y in range(640): d.line([0,y,900,y],fill=(120+y//6,170+y//10,225-y//14))
def ridge(base,amp,col,seed,snow=False):
    random.seed(seed);p=[(0,base)];x=0
    while x<900:
        x+=random.randint(60,130);p.append((x,base-random.randint(amp//4,amp)))
    d.polygon([(0,640)]+p+[(900,640)],fill=col)
    if snow:
        for i in range(1,len(p)-1):
            a=p[i]
            if a[1]<p[i-1][1] and a[1]<p[i+1][1]: d.polygon([a,(a[0]-32,a[1]+48),(a[0]-8,a[1]+34),(a[0]+10,a[1]+52),(a[0]+34,a[1]+44)],fill=(250,250,255))
ridge(400,300,(96,116,160),3,True);ridge(470,130,(52,92,84),5);ridge(560,90,(74,130,66),8)
im.save('tex/pic.png')
# stairwell: painted lower half
im=Image.new('RGB',(512,512),(226,226,214));d=ImageDraw.Draw(im);d.rectangle([0,250,512,512],fill=(150,170,196));d.rectangle([0,244,512,252],fill=(96,112,140));im.save('tex/stair.png')
