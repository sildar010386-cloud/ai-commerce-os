"""soundtrack of the whole board reel: hook (snd.wav) + shirt + live + peek; everything synthesized"""
import numpy as np, wave, json
src=open('snd.py').read().split("for i,f in enumerate((6,12")[0].replace("T=3.4","T=TT"); P=json.load(open('plan.json')); TT=P['frames']/30+.5; exec(src)
w=wave.open('snd.wav');h=np.frombuffer(w.readframes(w.getnframes()),np.int16)/32767.;x[:len(h)]+=h
def slam():
    t=tt(.7);return 1.5*np.sin(2*np.pi*(62+70*np.exp(-t*38))*t)*np.exp(-t*11)+3.3*lp(rng.normal(size=len(t)),900)*np.exp(-t*26)+.6*bp(rng.normal(size=len(t)),1200,5200)*np.exp(-t*70)
y=x.copy();x[:]=0
s=P['at']['shirt']
for k,(f,g) in enumerate(((2,.10),(11,.08),(21,.055),(30,.035))): add(squeak(1250-90*k,980-60*k,.16),s+f,g)      # hanger swings
def breath(d,a,b):
    t=tt(d);return bp(rng.normal(size=len(t)),a,b)*np.sin(np.pi*(t/d)**.6)**1.5
add(breath(.28,900,3200),s+14,.20);add(breath(.75,350,1500),s+23,.55)
t=tt(.6);add(np.sin(2*np.pi*np.cumsum(np.linspace(235,150,len(t)))/SR)*np.sin(np.pi*t/.6)**1.5,s+24,.10)            # sigh tone
s=P['at']['live']
add(clank(900),s+8,.22);t=tt(.05);add(bp(rng.normal(size=len(t)),1500,6000)*np.exp(-t*90),s+8,.8)                    # block unclips
def steam(d):
    t=tt(d);e=np.minimum(1,t/.12)*np.minimum(1,(d-t)/.25);return bp(rng.normal(size=len(t)),2200,9000)*e*(1+.25*np.sin(2*np.pi*5*t))
add(steam(P['len']['steam']/30),P['at']['steam'],.22);add(steam(1.4),P['at']['cta'],.17)
s=P['at']['peek'];add(squeak(330,560,.42),s+6,.13)
t=tt(.16);v=np.sign(np.sin(2*np.pi*np.cumsum(np.linspace(250,330,len(t)))/SR));add((bp(v,250,520)+.4*bp(v,900,1300))*np.sin(np.pi*t/.16)**.6,s+34,.28)
add(whoosh(.2),s+43,.4);add(whoosh(.2),s+49,.6);add(slam(),s+54,1.1);add(clank(700),s+58,.09)
n=tt(.4);ir=lp(rng.normal(size=len(n))*np.exp(-n*10),4200);ir/=np.sqrt((ir**2).sum());y+=x+.18*fftconvolve(x,ir)[:len(x)]
y=np.tanh(y*1.05)[:int(SR*P['frames']/30)];y[-4800:]*=np.linspace(1,0,4800);y*=.89/np.abs(y).max()
w=wave.open('snd_full.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((y*32767).astype(np.int16).tobytes())
