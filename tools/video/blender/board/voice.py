"""owner's voice: cut pauses, x1.2, place on the plan, duck the effects, subtitles from real word times"""
import json,subprocess as sp,numpy as np,wave
P=json.load(open('plan.json'));at=P['at'];SR=48000;N=int(P['frames']/30*SR);TP=1.2
rd=lambda f:np.frombuffer(sp.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar','48000','-f','f32le','-'],capture_output=True).stdout,np.float32).copy()
# name: source start, end, timeline second
f=lambda k,o=0:(at[k]-1+o)/30
PC=[(3.00,4.88,.03),(5.45,8.12,f('shirt',-1)),(8.54,9.37,f('block',1)),(9.50,12.63,f('block',22)),(13.09,14.53,f('two',1)),(14.86,16.74,f('peek',6)),(17.21,20.24,f('cta',1))]
v=np.zeros(N)
for a,b,t in PC:
    x=np.frombuffer(sp.run(['ffmpeg','-v','error','-i','v0.wav','-af',f'highpass=f=75,atrim={a}:{b},asetpts=PTS-STARTPTS,atempo={TP}','-ac','1','-ar','48000','-f','f32le','-'],capture_output=True).stdout,np.float32).copy()
    k=int(.012*SR);x[:k]*=np.linspace(0,1,k);k=int(.03*SR);x[-k:]*=np.linspace(1,0,k);i=int(t*SR);x=x[:N-i];v[i:i+len(x)]+=x;print('%.2f-%.2f'%(t,t+len(x)/SR))
s=rd('snd_full.wav')[:N];s=np.pad(s,(0,N-len(s)))
e=(np.abs(v)>.012).astype(float);w=int(.18*SR);c=np.cumsum(np.pad(e,(w,0)));e=np.minimum(1,(c[w:]-c[:-w])/w*3);e=np.roll(e,-w//2);env=1-.62*e
v*=.24/np.sqrt((v[np.abs(v)>.01]**2).mean())
from scipy.signal import butter,sosfilt
room=sosfilt(butter(1,900,'low',fs=SR,output='sos'),np.random.default_rng(1).normal(size=N));room*=.0022/room.std()
open('raw.f32','wb').write((v*.9+s*.42*env+room).astype(np.float32).tobytes())
af='acompressor=threshold=-16dB:ratio=2.2:attack=6:release=120,loudnorm=I=-14:TP=-1.5:LRA=11'
IN=['-f','f32le','-ar','48000','-ac','1','-i','raw.f32'];j=sp.run(['ffmpeg','-hide_banner',*IN,'-af',af+':print_format=json','-f','null','-'],capture_output=True,text=True).stderr;j=json.loads(j[j.rindex('{'):j.rindex('}')+1])
sp.run(['ffmpeg','-v','error','-y',*IN,'-af',af+f":measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true",'-ar','48000','mix.wav'],check=True)
# piece, source from, source to, text
W=[(0,3.0,3.84,'От меня ушла'),(0,3.84,5.4,'*гладильная доска'),(1,5.45,6.66,'Остались вдвоём:'),(1,6.66,8.3,'я и *мятая рубашка'),(2,8.54,9.45,'Ну и ладно'),(3,9.5,10.86,'Снял с утюга *блок'),(3,10.86,11.56,'и отпариваю'),(3,11.56,12.75,'прямо *на вешалке'),(4,13.09,14.6,'Это утюг *2 в 1'),(5,14.86,15.44,'Доска,'),(5,15.44,16.95,'можешь *не возвращаться'),(6,17.21,18.12,'Напишите *«ХОЧУ»'),(6,18.12,18.96,'в комментариях'),(6,18.96,20.5,'менеджер с вами свяжется')]
Q=[[round((PC[p][2]+(a-PC[p][0])/TP)*30),min(P['frames'],round((PC[p][2]+(b-PC[p][0])/TP)*30)),t] for p,a,b,t in W]
for i in range(len(Q)-1): Q[i][1]=min(Q[i][1],Q[i+1][0])
json.dump(Q,open('subs.json','w'),ensure_ascii=False);print(Q)
