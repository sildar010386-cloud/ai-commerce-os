"""assemble the board reel; missing 3D frames fall back to the draft folder"""
import json,subprocess as sp,os,glob
from PIL import Image,ImageDraw,ImageFont
L='/home/user/bikas-music/product_iron/ready/IR-';os.makedirs('seg',exist_ok=True)
def ff(*a): sp.run(['ffmpeg','-loglevel','error','-y',*a],check=True)
ENC=['-c:v','libx264','-crf','14','-preset','fast','-pix_fmt','yuv420p','-r','30','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']
GLOW="format=gbrp,scale=1080:1920:flags=lanczos,split[a][b];[b]gblur=16,lutrgb=r='max(val-70,0)':g='max(val-70,0)':b='max(val-70,0)'[g];[a][g]blend=all_mode=screen:all_opacity=0.10,unsharp=5:5:0.45,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
BR="eq=brightness=0.05:gamma=1.22:saturation=1.05"
# name, kind, source, frames, filter
S=[('hook','3d','fr/final',90,''),('shirt','3d','fr/shirt',66,''),
 ('block','live','18',38,"trim=0:1.3,setpts=PTS-STARTPTS,reverse,"+BR),('hand','live','17',18,"trim=0:0.7,setpts=PTS-STARTPTS,"+BR),
 ('steam','live','06',48,"trim=0.3:2.5,setpts=PTS-STARTPTS,scale=1296:2304:flags=lanczos,crop=1080:1920:(iw-1080)/2:(ih-1920)/2,unsharp=7:7:0.7"),('two','live','14',38,"trim=0.4:2.3,setpts=PTS-STARTPTS,"+BR),
 ('peek','3d','fr/peek',58,''),('cta','live','19',40,BR),('hero','live','21',42,"trim=0.2:2.2,setpts=PTS-STARTPTS,"+BR)]
at={};n=1
for nm,k,s,f,fl in S:
    at[nm]=n;o=f'seg/{nm}.mp4'
    if k=='3d':
        if len(glob.glob(s+'/*.png'))<f: ff('-f','lavfi','-i',f'color=c=0x888888:s=1080x1920:r=30','-frames:v',str(f),*ENC,o)
        elif sp.run(['ffprobe','-v','error','-show_entries','stream=nb_frames','-of','csv=p=0',o],capture_output=True,text=True).stdout.strip()!=str(f): ff('-framerate','30','-i',s+'/%04d.png','-filter_complex',GLOW,'-frames:v',str(f),*ENC,o)
    else: ff('-i',f'{L}{s}_full.mp4','-vf',fl+',fps=30,scale=in_range=tv:out_range=tv,tpad=stop_mode=clone:stop_duration=1,setsar=1','-an','-frames:v',str(f),*ENC,o)
    n+=f
at['live']=at['block'];N=n-1;json.dump(dict(frames=N,at=at,len={s[0]:s[3] for s in S}),open('plan.json','w'));print(N,N/30,at)
sp.run(['python3','snd2.py'],check=True);sp.run(['python3','voice.py'],check=True);SUB=json.load(open('subs.json'))
F=ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf",62);ins=[];fc='';last='0:v'
json_in=['-f','concat','-safe','0','-i','list.txt','-i','mix.wav','-i','title.png','-i','plate.png'];open('list.txt','w').write(''.join(f"file 'seg/{s[0]}.mp4'\n" for s in S))
fc=f"[0:v][2:v]overlay=0:0[v0];[v0][3:v]overlay=0:0:enable='gte(n,{at['cta']-1})'[v1];";last='v1'
for i,(a,b,t) in enumerate(SUB):
    im=Image.new('RGBA',(1080,120));d=ImageDraw.Draw(im);p=t.split('*');w=sum(d.textlength(q,font=F) for q in p);x=(1080-w)/2
    for j,q in enumerate(p): d.text((x,20),q,font=F,fill=(242,226,125) if j else (255,255,255),stroke_width=6,stroke_fill=(0,0,0));x+=d.textlength(q,font=F)
    im.save(f'seg/s{i}.png');json_in+=['-i',f'seg/s{i}.png'];fc+=f"[{last}][{4+i}:v]overlay=0:1370:enable='between(n,{a},{b-1})'[w{i}];";last=f'w{i}'
ff(*json_in,'-filter_complex',fc+"[1:a]anull[au]",'-map',f'[{last}]','-map','[au]','-frames:v',str(N),'-c:v','libx264','-crf','17','-preset','medium','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','192k','-movflags','+faststart','-map_metadata','-1','DOSKA_V2.mp4')
