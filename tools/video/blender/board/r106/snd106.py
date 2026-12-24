"""REEL-106 effects (no voice), synthesized; reads plan106.json, writes snd106.wav (peak <= -1.5 dB)"""
import numpy as np, wave, json, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
from scipy.signal import fftconvolve
src=open('../snd.py').read().split("for i,f in enumerate((6,12")[0].replace("T=3.4","T=TT"); P=json.load(open('plan106.json')); TT=P['frames']/30+.5; exec(src)
x[:]=0;A=P['at']
def steam(d):
    t=tt(d);e=np.minimum(1,t/.12)*np.minimum(1,(d-t)/.25);return bp(rng.normal(size=len(t)),2200,9000)*e*(1+.25*np.sin(2*np.pi*5*t))
def bell(f0,d=.7):
    t=tt(d);return sum(np.sin(2*np.pi*f0*k*t)*a for k,a in ((1,1),(2.4,.45),(3.9,.2)))*np.exp(-t*6)
def thud(g=1):
    t=tt(.5);return g*(np.sin(2*np.pi*(55+60*np.exp(-t*30))*t)*np.exp(-t*12)+.5*lp(rng.normal(size=len(t)),700)*np.exp(-t*30))
def click():
    t=tt(.06);return bp(rng.normal(size=len(t)),1500,7000)*np.exp(-t*110)+.4*clank(1800)[:len(t)]*0+0
# ---- back
b=A['back'];m=lambda f:f+8*(f>54)+8*(f>71)
add(bell(880),b,.16);add(bell(660,.9),b+m(9),.15)
for f in range(1,16,2): add(clank(2300+90*(f%5)),b+f,.025)                                 # metal shiver
t=tt(.4);add(bp(rng.normal(size=len(t)),2000,8500)*np.sin(np.pi*t/.4)**2*(.6+.4*np.sin(2*np.pi*17*t)),b+m(37),.16)  # paper
for f in (58,63): t=tt(.06);add(np.sin(2*np.pi*1900*t)*np.exp(-t*45),b+m(f)-1,.07)
add(squeak(700,1500,.2),b+m(81),.12);add(whoosh(.2),b+m(84),.22);add(thud(.55),b+m(91),1)
t=tt(.9);add(bp(rng.normal(size=len(t)),2500,9000)*np.minimum(1,t/.1)*np.exp(-t*3.5)*(.6+.4*np.sin(2*np.pi*9*t)),b+m(86),.10)   # snow
for i,f in enumerate(range(95,111,3)): add(step(1+.1*(i%2)),b+m(f),.22)
# ---- live
add(clank(1800),A['two'],.14);t=tt(.04);add(bp(rng.normal(size=len(t)),1500,6000)*np.exp(-t*90),A['two'],.35)
add(steam(P['len']['steam']/30),A['steam'],.2)
c=A['block']+P['touch'];add(clank(900),c,.24);t=tt(.05);add(bp(rng.normal(size=len(t)),1500,6000)*np.exp(-t*90),c,.8)
t=tt(1.2);add(bp(rng.normal(size=len(t)),400,2500)*np.sin(np.pi*t/1.2)**2*(.7+.3*np.sin(2*np.pi*3*t)),A['iron'],.09);add(steam(.5),A['iron']+18,.1)
# ---- tree
r=A['tree'];t=tt(.35);add(lp(np.sign(np.sin(2*np.pi*np.cumsum(np.linspace(230,130,len(t)))/SR)),700)*np.sin(np.pi*t/.35)**.8,r+1,.2)
add(thud(.7),r+8,.9)
for i,f in enumerate((10,12,14,16,22,24)):
    t=tt(.5);add(sum(np.sin(2*np.pi*q*t) for q in (3100+130*i,4300+90*i,5200))*np.exp(-t*(9+i)),r+f,.012)
add(squeak(300,520,.35),r+49,.12)
t=tt(.7);add(sum(np.sin(2*np.pi*q*t) for q in (2600,3900,5800))*np.exp(-t*7),r+61,.03);add(clank(2600),r+61,.1)
add(steam(1.4),A['cta1'],.15)
n=tt(.4);ir=lp(rng.normal(size=len(n))*np.exp(-n*10),4200);ir/=np.sqrt((ir**2).sum());y=x+.18*fftconvolve(x,ir)[:len(x)]
rt=lp(rng.normal(size=len(y)),500);y=y+rt/np.sqrt((rt**2).mean())*.006;y=np.tanh(y*1.05)[:int(SR*P['frames']/30)];y[-4800:]*=np.linspace(1,0,4800);y*=.84/np.abs(y).max()
w=wave.open('snd106.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((y*32767).astype(np.int16).tobytes())
