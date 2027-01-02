"""Find stretched sounds ("э-э", "м-м") and short pauses INSIDE phrases that silencedetect and transcripts miss.

usage: filler_check.py video words.txt      (words.txt from asr.py: "  start end word" lines)
Prints 1) words that are too long for their number of syllables, 2) short dips inside speech.
Every line must be looked at: cut it, or write down why it stays.
"""
import re
import subprocess
import sys

import numpy as np

SR = 16000
f, words = sys.argv[1], sys.argv[2]
W = [(float(a), float(b), w) for a, b, w in re.findall(r"^  ([\d.]+) ([\d.]+) +(.+)$", open(words).read(), re.M)]
x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                                 capture_output=True).stdout, dtype=np.float32)
H = SR // 100
db = np.array([20 * np.log10(np.sqrt((x[i:i + 2 * H] ** 2).mean()) + 1e-9) for i in range(0, len(x) - 2 * H, H)])
loud = np.percentile(db, 90)


def around(t):
    return " ".join(w.strip() for a, b, w in W if b > t - 0.7 and a < t + 0.7)


print("loud level %.1f dB" % loud)
print("-- long words (s per syllable)")
for a, b, w in W:
    n = max(1, len(re.findall(r"[аеёиоуыэюя]", w.lower())))
    i, j = int(a * 100), int(b * 100)
    act = (db[i:j] > loud - 22).sum() / 100
    if act / n > 0.24 and act > 0.3:
        print("%6.2f-%6.2f %.2f %s | %s" % (a, b, act / n, w.strip(), around((a + b) / 2)))
print("-- dips inside speech (>=0.07 s, 15 dB below loud)")
low = db < loud - 15
i = 0
while i < len(low):
    if low[i]:
        j = i
        while j < len(low) and low[j]:
            j += 1
        if 0.07 <= (j - i) / 100 <= 1.2 and i > 20:
            print("%6.2f-%6.2f %.2f min %.0f | %s" % (i / 100, j / 100, (j - i) / 100, db[i:j].min() - loud, around((i + j) / 200)))
        i = j
    else:
        i += 1
