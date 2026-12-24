"""All sounds synthesized here (no licences): slippers, metal squeaks, hinge, slam, hallway echo."""
import numpy as np, wave
from scipy.signal import butter, sosfilt, fftconvolve
SR=48000;rng=np.random.default_rng(3);T=3.4;x=np.zeros(int(SR*T))
tt=lambda d:np.arange(int(SR*d))/SR
def bp(s,a,b): return sosfilt(butter(2,[a,b],'band',fs=SR,output='sos'),s)
def lp(s,a): return sosfilt(butter(2,a,'low',fs=SR,output='sos'),s)
def add(s,f,g):
    i=int((f-1)/30*SR);s=s[:max(0,len(x)-i)];x[i:i+len(s)]+=s*g
def step(p):
    t=tt(.16);return np.sin(2*np.pi*(95*p*np.exp(-t*9)+45)*t)*np.exp(-t*34)+.5*bp(rng.normal(size=len(t)),500,2600)*np.exp(-t*75)
def clank(fr):
    t=tt(.12);return sum(np.sin(2*np.pi*fr*k*t+k)*np.exp(-t*(38+9*k))/k for k in (1,2.76,5.4))
def squeak(a,b,d):
    t=tt(d);f=np.linspace(a,b,len(t))*(1+.02*np.sin(2*np.pi*23*t));return bp(np.sign(np.sin(2*np.pi*np.cumsum(f)/SR))*(.6+.4*np.sin(2*np.pi*31*t)),500,3800)*np.sin(np.pi*t/d)**.7
def whoosh(d):
    t=tt(d);return bp(rng.normal(size=len(t)),300,1800)*np.sin(np.pi*t/d)**2
for i,f in enumerate((6,12,18,24,30,36)): add(step(1+.1*(i%2)),f,.55);add(clank(1500+260*(i%2)),f+.6,.07);add(squeak(900+90*(i%2),1150,.07),f-2.4,.035)
for i,f in enumerate((41.5,44.6,47.8)): add(step(1.3),f,.16)
t=tt(.2);v=np.sign(np.sin(2*np.pi*np.cumsum(np.linspace(330,205,len(t)))/SR));add((bp(v,250,520)+.5*bp(v,900,1300))*np.sin(np.pi*t/.2)**.6,47.5,.32)
add(whoosh(.26),52.5,.5)
for i,f in enumerate((54,60,66,72)): add(step(1),f,(.6,.55,.42,.28)[i]);add(clank(1560),f+.5,(.07,.06,.04,.03)[i])
add(squeak(420,760,.32),75,.10);add(whoosh(.3),77,.7)
t=tt(.7);slam=1.5*np.sin(2*np.pi*(62+70*np.exp(-t*38))*t)*np.exp(-t*11)+1.1*lp(rng.normal(size=len(t)),900)*np.exp(-t*26)*3+.6*bp(rng.normal(size=len(t)),1200,5200)*np.exp(-t*70)
add(slam,85,1.15);add(clank(2100),85.4,.12)
for f,g in ((88.5,.10),(91,.07)): add(clank(700),f,g)
for k in range(9): add(clank(3000+rng.integers(0,1500)),88+k*1.1,.018)
n=tt(.5);ir=rng.normal(size=len(n))*np.exp(-n*9);ir=lp(ir,4200);ir/=np.sqrt((ir**2).sum())
y=x+.22*fftconvolve(x,ir)[:len(x)];y=np.tanh(y*1.1);y=y[:int(SR*3.2)];y[-2400:]*=np.linspace(1,0,2400);y*=.89/np.abs(y).max()
w=wave.open('snd.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((y*32767).astype(np.int16).tobytes())
