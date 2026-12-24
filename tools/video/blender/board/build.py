"""assemble the board reel; missing 3D frames fall back to the draft folder"""
import json,subprocess as sp,os,glob
from PIL import Image,ImageDraw,ImageFont
L='/home/user/bikas-music/product_iron/ready/IR-';os.makedirs('seg',exist_ok=True)
def ff(*a): sp.run(['ffmpeg','-loglevel','error','-y',*a],check=True)
ENC=['-c:v','libx264','-crf','14','-preset','fast','-pix_fmt','yuv420p','-r','30','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']
GLOW="format=gbrp,scale=1080:1920:flags=lanczos,split[a][b];[b]gblur=16,lutrgb=r='max(val-70,0)':g='max(val-70,0)':b='max(val-70,0)'[g];[a][g]blend=all_mode=screen:all_opacity=0.10,unsharp=5:5:0.45,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
BR="eq=brightness=0.05:gamma=1.22:saturation=1.05"
# name, kind, source, frames, filter
S=[('hook','3d','fr/final',96,''),('shirt','3d','fr/shirt',66,''),
 ('block','live','18',30,"trim=0:1.0,setpts=PTS-STARTPTS,reverse,"+BR),('hand','live','17',30,"trim=0:1.0,setpts=PTS-STARTPTS,"+BR),
 ('steam','live','06',62,"scale=1296:2304,crop=1080:1920:(iw-1080)/2:(ih-1920)/2"),('two','live','14',50,"trim=0.3:2.3,setpts=PTS-STARTPTS,"+BR),
 ('peek','3d','fr/peek',60,''),('cta','live','20',42,BR),('hero','live','21',44,"trim=0.2:2.2,setpts=PTS-STARTPTS,"+BR)]
at={};n=1
for nm,k,s,f,fl in S:
    at[nm]=n;o=f'seg/{nm}.mp4'
    if k=='3d':
        if len(glob.glob(s+'/*.png'))<f: ff('-f','lavfi','-i',f'color=c=0x888888:s=1080x1920:r=30','-frames:v',str(f),*ENC,o)
        elif not(os.path.exists(o) and os.path.getmtime(o)>max(map(os.path.getmtime,glob.glob(s+'/*.png')))): ff('-framerate','30','-i',s+'/%04d.png','-filter_complex',GLOW,'-frames:v',str(f),*ENC,o)
    else: ff('-i',f'{L}{s}_full.mp4','-vf',fl+',fps=30,scale=in_range=tv:out_range=tv,tpad=stop_mode=clone:stop_duration=1,setsar=1','-an','-frames:v',str(f),*ENC,o)
    n+=f
at['live']=at['block'];N=n-1;json.dump(dict(frames=N,at=at,len={s[0]:s[3] for s in S}),open('plan.json','w'));print(N,N/30,at)
sp.run(['python3','snd2.py'],check=True)
# temporary subtitles: replaced by real speech timing once the owner's voice is in
SUB=[('hook',12,40,'От меня ушла'),('hook',40,92,'*гладильная доска'),('shirt',2,26,'Остались вдвоём:'),('shirt',26,66,'я и *мятая рубашка'),('block',0,14,'Ну и ладно'),('block',14,60,'Снял с утюга блок'),('steam',0,62,'и отпариваю *на вешалке'),('two',0,50,'Это утюг *2 в 1'),('peek',4,26,'Доска,'),('peek',26,60,'можешь *не возвращаться'),('cta',0,40,'Напишите *«ХОЧУ»'),('cta',40,86,'менеджер свяжется с вами')]
F=ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf",62);ins=[];fc='';last='0:v'
json_in=['-f','concat','-safe','0','-i','list.txt','-i','snd_full.wav','-i','title.png','-i','plate.png'];open('list.txt','w').write(''.join(f"file 'seg/{s[0]}.mp4'\n" for s in S))
fc=f"[0:v][2:v]overlay=0:0[v0];[v0][3:v]overlay=0:0:enable='gte(n,{at['cta']-1})'[v1];";last='v1'
for i,(s,a,b,t) in enumerate(SUB):
    im=Image.new('RGBA',(1080,120));d=ImageDraw.Draw(im);p=t.split('*');w=sum(d.textlength(q,font=F) for q in p);x=(1080-w)/2
    for j,q in enumerate(p): d.text((x,20),q,font=F,fill=(242,226,125) if j else (255,255,255),stroke_width=6,stroke_fill=(0,0,0));x+=d.textlength(q,font=F)
    im.save(f'seg/s{i}.png');json_in+=['-i',f'seg/s{i}.png'];o=at[s]-1;fc+=f"[{last}][{4+i}:v]overlay=0:1370:enable='between(n,{o+a},{o+b-1})'[w{i}];";last=f'w{i}'
ff(*json_in,'-filter_complex',fc+"[1:a]loudnorm=I=-16:TP=-1.5,aresample=48000[au]",'-map',f'[{last}]','-map','[au]','-frames:v',str(N),'-c:v','libx264','-crf','17','-preset','medium','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','192k','-movflags','+faststart','-map_metadata','-1','DOSKA_REEL.mp4')
