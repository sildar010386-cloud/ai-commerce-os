"""REEL-106 assembly with the owner's voice. One command from anywhere: python3 /home/user/work/board3d/r106/build106.py
3D chunks come from ../fr/back and ../fr/tree (grey stub until all frames exist, rebuilt automatically afterwards)."""
import json,subprocess as sp,os,glob
from PIL import Image,ImageDraw,ImageFont
HERE=os.path.dirname(os.path.abspath(__file__));BASE=os.path.dirname(HERE);os.chdir(HERE);os.makedirs('seg106',exist_ok=True)
L='/home/user/bikas-music/product_iron/ready/IR-'
def ff(*a): sp.run(['ffmpeg','-loglevel','error','-y',*a],check=True)
ENC=['-c:v','libx264','-crf','14','-preset','fast','-pix_fmt','yuv420p','-r','30','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']
GLOW="format=gbrp,scale=1080:1920:flags=lanczos,split[a][b];[b]gblur=16,lutrgb=r='max(val-70,0)':g='max(val-70,0)':b='max(val-70,0)'[g];[a][g]blend=all_mode=screen:all_opacity=0.10,unsharp=5:5:0.45,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
BR="eq=brightness=0.05:gamma=1.22:saturation=1.05"
ZM="scale=1350:2400:flags=lanczos,crop=1080:1920:(iw-1080)/2:(ih-1920)/2,unsharp=7:7:0.7"
SEQ=[*range(1,55),*range(53,49,-1),*range(51,72),*range(70,66,-1),*range(68,111)]  # ping-pong holds: she waits for 'come in'
os.makedirs('backseq',exist_ok=True)
for i,q in enumerate(SEQ):
    l=f'backseq/{i+1:04d}.png'
    if os.path.lexists(l): os.remove(l)
    os.symlink(f'{BASE}/fr/back/{q:04d}.png',l)
# name, kind, source, frames, filter
S=[('back','3d','backseq',len(SEQ),''),
 ('two','live','15',46,"trim=0.4:2.3,setpts=PTS-STARTPTS,"+BR),
 ('steam','live','07',54,"trim=0.3:2.2,setpts=PTS-STARTPTS,"+ZM),
 ('block','live','18',33,"trim=0:1.3,setpts=PTS-STARTPTS,tpad=start_mode=clone:start_duration=0.1,"+BR),
 ('iron','live','04',50,"trim=0.3:2.5,setpts=PTS-STARTPTS,"+ZM.replace('1350:2400','1512:2688')),
 ('tree','3d',BASE+'/fr/tree',74,''),
 ('cta1','live','22',40,"trim=0.2:1.8,setpts=PTS-STARTPTS,"+BR),('cta2','live','17',42,"trim=0:1.6,setpts=PTS-STARTPTS,"+BR)]
TOUCH=13  # block: iron touches the block at this frame of the chunk
at={};n=1;state={}
for nm,k,s,f,fl in S:
    at[nm]=n;o=f'seg106/{nm}.mp4'
    if k=='3d':
        have=all(os.path.exists(f'{s}/{i:04d}.png') for i in range(1,f+1));st='real' if have else 'grey'
        if st=='grey' and sp.run(['true']).returncode==0:
            if not(os.path.exists(o) and open(o+'.st').read()=='grey'): ff('-f','lavfi','-i','color=c=0x888888:s=1080x1920:r=30','-frames:v',str(f),*ENC,o)
        elif not(os.path.exists(o) and open(o+'.st').read()=='real'+str(f)): ff('-framerate','30','-start_number','1','-i',s+'/%04d.png','-filter_complex',GLOW,'-frames:v',str(f),*ENC,o)
        open(o+'.st','w').write(st+str(f) if st=='real' else st);state[nm]=st
    else: ff('-i',f'{L}{s}_full.mp4','-vf',fl+',fps=30,scale=in_range=tv:out_range=tv,tpad=stop_mode=clone:stop_duration=1,setsar=1','-an','-frames:v',str(f),*ENC,o)
    n+=f
N=n-1;json.dump(dict(frames=N,at=at,touch=TOUCH-1,len={s[0]:s[3] for s in S}),open('plan106.json','w'));print(N,N/30,at,state)
sp.run(['python3','ov106.py'],check=True);sp.run(['python3','snd106.py'],check=True);sp.run(['python3','voice106.py'],check=True)
a=at;E=lambda k:a[k]-1
SUB=json.load(open('subs106.json'))
F=ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf",62)
open('list106.txt','w').write(''.join(f"file 'seg106/{s[0]}.mp4'\n" for s in S))
ins=['-f','concat','-safe','0','-i','list106.txt','-i','mix106.wav','-i','title106.png','-i','plate106.png']
fc=f"[0:v][2:v]overlay=0:0[v0];[v0][3:v]overlay=0:0:enable='gte(n,{E('cta1')})'[v1];";last='v1'
for i,(p,q,t) in enumerate(SUB):
    im=Image.new('RGBA',(1080,120));d=ImageDraw.Draw(im);pp=t.split('*');w=sum(d.textlength(z,font=F) for z in pp);x=(1080-w)/2
    for j,z in enumerate(pp): d.text((x,20),z,font=F,fill=(242,226,125) if j else (255,255,255),stroke_width=6,stroke_fill=(0,0,0));x+=d.textlength(z,font=F)
    im.save(f'seg106/s{i}.png');ins+=['-i',f'seg106/s{i}.png'];fc+=f"[{last}][{4+i}:v]overlay=0:1370:enable='between(n,{p},{q-1})'[w{i}];";last=f'w{i}'
ff(*ins,'-filter_complex',fc+"[1:a]anull[au]",'-map',f'[{last}]','-map','[au]','-frames:v',str(N),'-c:v','libx264','-crf','17','-preset','medium','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','192k','-movflags','+faststart','-map_metadata','-1','REEL-106.mp4')
print('done',N)
