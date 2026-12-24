# Blender scenes rendered from code (owner command 2026-12-24)

Free: `python3 -m venv v && v/bin/pip install bpy` (Blender 5.3.1 as a Python module, about 1 GB, CPU only).

`board/` — 3.2 s hook «От меня ушла гладильная доска»: an ironing board with a suitcase walks out and slams the door.
Run from a work copy (writes `tex/`, `fr/`):
```
mkdir -p tex fr && python3 tex.py                 # textures (Pillow)
v/bin/python pile.py                              # cloth simulation for the laundry basket -> pile.json
v/bin/python scene.py fr/draft 20 6 1-96          # motion draft, about 1 s per frame on 4 cores
v/bin/python scene.py fr/final 70 20 1-96 blur    # final, about 25-30 s per frame
python3 snd.py                                    # synthesized sound (numpy, scipy)
```
Arguments of `scene.py`: output folder, resolution percent of 1080x1920, samples, frames, optional motion blur.
Rules: 3D is only for the hook and the problem; the product and the result are live footage. Check a contact sheet of the draft before the final render.

Result: `content/ai/board_leaves_3d_v1.mp4` (sent to the owner's bot on 2026-12-24, waiting for approval, not published).
Lesson: do the glow/blend step in ffmpeg in RGB (`format=gbrp`); `blend=screen` in YUV shifts the colours to pink.

Full reel (2026-12-24): `MODE=shirt|peek scene.py ...` renders the sad wrinkled shirt (cloth from `shirt_sim.py`) and the board peeking through the door; `ov.py` title/plate, `snd2.py` sound, `build.py` assembles 480 frames (16 s). Subtitles in `build.py` are temporary until the owner's voice is laid on top.

REEL-106 (2026-12-24): `MODE=back|tree scene.py` adds the board with snow and a bouquet, and the board holding a Christmas tree; assembly in `board/r106/build106.py`.
