"""owner's voice: cut pauses, x1.2, place on the plan, duck the effects, subtitles from real word times"""
import json,subprocess as sp,numpy as np,wave
P=json.load(open('plan106.json'));at=P['at'];SR=48000;N=int(P['frames']/30*SR);TP=1.2
rd=lambda f:np.frombuffer(sp.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar','48000','-f','f32le','-'],capture_output=True).stdout,np.float32).copy()
# name: source start, end, timeline second
f=lambda k,o=0:(at[k]-1+o)/30
PC=[(3.42,5.05,.04),(5.22,7.14,1.46),(7.64,8.79,3.14),(9.40,11.10,f('two',1)),(11.50,13.60,f('steam',1)),(14.08,15.20,f('block',1)),(15.30,17.24,f('iron',0)),(17.70,18.74,f('tree',2)),(18.90,20.18,f('tree',31)),(20.74,23.80,f('cta1',1))]
v=np.zeros(N)
for a,b,t in PC:
    x=np.frombuffer(sp.run(['ffmpeg','-v','error','-i','v0.wav','-af',f'highpass=f=75,atrim={a}:{b},asetpts=PTS-STARTPTS,atempo={TP}','-ac','1','-ar','48000','-f','f32le','-'],capture_output=True).stdout,np.float32).copy()
    k=int(.012*SR);x[:k]*=np.linspace(0,1,k);k=int(.03*SR);x[-k:]*=np.linspace(1,0,k);i=int(t*SR);x=x[:N-i];v[i:i+len(x)]+=x;print('%.2f-%.2f'%(t,t+len(x)/SR))
s=rd('snd106.wav')[:N];s=np.pad(s,(0,N-len(s)))
e=(np.abs(v)>.012).astype(float);w=int(.18*SR);c=np.cumsum(np.pad(e,(w,0)));e=np.minimum(1,(c[w:]-c[:-w])/w*3);e=np.roll(e,-w//2);env=1-.62*e
v*=.24/np.sqrt((v[np.abs(v)>.01]**2).mean())
from scipy.signal import butter,sosfilt
room=sosfilt(butter(1,900,'low',fs=SR,output='sos'),np.random.default_rng(1).normal(size=N));room*=.0022/room.std()
open('raw.f32','wb').write((v*.9+s*.42*env+room).astype(np.float32).tobytes())
af='acompressor=threshold=-16dB:ratio=2.2:attack=6:release=120,loudnorm=I=-14:TP=-1.5:LRA=11'
IN=['-f','f32le','-ar','48000','-ac','1','-i','raw.f32'];j=sp.run(['ffmpeg','-hide_banner',*IN,'-af',af+':print_format=json','-f','null','-'],capture_output=True,text=True).stderr;j=json.loads(j[j.rindex('{'):j.rindex('}')+1])
sp.run(['ffmpeg','-v','error','-y',*IN,'-af',af+f":measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true",'-ar','48000','mix106.wav'],check=True)
# piece, source from, source to, text
W=[(0,3.42,5.2,'Гладильная доска вернулась'),(1,5.22,7.3,'Стоит под дверью *с цветами'),(2,7.64,9.0,'Ладно, заходи'),(3,9.4,11.3,'У меня теперь утюг *2 в 1'),(4,11.5,12.56,'Рубашку отпариваю'),(4,12.56,13.8,'прямо *на вешалке'),(5,14.08,15.3,'А поставил *блок —'),(6,15.3,16.42,'глажу на доске,'),(6,16.42,17.4,'*по старинке'),(7,17.7,18.85,'Так что мир'),(8,18.9,20.4,'Подержи пока *ёлку'),(9,20.74,21.6,'Напишите *«ХОЧУ»'),(9,21.6,22.4,'в комментариях'),(9,22.4,24.2,'менеджер с вами свяжется')]
Q=[[round((PC[p][2]+(a-PC[p][0])/TP)*30),min(P['frames'],round((PC[p][2]+(b-PC[p][0])/TP)*30)),t] for p,a,b,t in W]
for i in range(len(Q)-1): Q[i][1]=min(Q[i][1],Q[i+1][0])
json.dump(Q,open('subs106.json','w'),ensure_ascii=False);print(Q)
