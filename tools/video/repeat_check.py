# Hidden-repeat check: short overlapping windows (1.5 s, step 0.75 s) so whisper cannot merge a repeated phrase.
import os,sys,subprocess,numpy as np
os.environ["HF_HUB_DISABLE_XET"]="1"
from faster_whisper import WhisperModel
m=WhisperModel("medium",compute_type="int8",cpu_threads=2)
f=sys.argv[1];a0=float(sys.argv[2]);b0=float(sys.argv[3]);W=1.5
x=np.frombuffer(subprocess.run(["ffmpeg","-v","error","-i",f,"-ac","1","-ar","16000","-af","atempo=0.85","-f","f32le","-"],capture_output=True).stdout,dtype=np.float32)
t=a0
while t<b0-0.3:
    s=x[int(t/.85*16000):int((t+W)/.85*16000)]
    seg,_=m.transcribe(np.concatenate([s,np.zeros(6400,np.float32)]),language="ru",condition_on_previous_text=False,beam_size=3)
    print("%5.2f %s"%(t," ".join(q.text.strip() for q in seg)),flush=True); t+=0.75
