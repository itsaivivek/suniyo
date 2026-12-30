"""Makes the warning and information sounds of the app. Run: python3 scripts/sounds.py
The warning is loud beeps in three, all between 900 and 3600 Hz where a phone speaker is loudest. It never glides, so nobody takes it for the siren."""
import math, struct, wave, os
RATE = 32000
OUT = os.path.join(os.path.dirname(__file__), "../app/android/app/src/main/res/raw")

def save(name, samples):
    with wave.open(os.path.join(OUT, name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32000)) for s in samples))

def beep(freq, seconds):
    n = int(RATE * seconds)
    for i in range(n):
        t = i / RATE
        s = sum(a * math.sin(2 * math.pi * freq * k * t) for k, a in ((1, 1.0), (2, .8), (3, .7), (4, .4)))
        yield math.tanh(2.2 * s) * min(1, i / 160, (n - i) / 320)
quiet = lambda seconds: [0.0] * int(RATE * seconds)

one = []                                  # exactly 2 seconds, so that four of them are 8
for freq in (988, 988, 1319):
    one += list(beep(freq, .30)) + quiet(.10)
one += list(beep(1319, .55))
save("warning.wav", (one + quiet(2))[:2 * RATE])

soft = [.22 * math.sin(2 * math.pi * 660 * i / RATE) * math.exp(-i / RATE * 7) * min(1, i / 400) for i in range(int(RATE * .7))]
save("soft.wav", soft)
