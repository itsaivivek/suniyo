// Records the officer's voice and turns it into a small WAV, which phones and phone calls can both play.
const RATE = 16_000;
export const MAX_SECONDS = 40;

export async function startRecording(): Promise<{ stop: () => Promise<Blob>; cancel: () => void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.start();
  const close = () => stream.getTracks().forEach((t) => t.stop());
  return {
    cancel: () => { recorder.stop(); close(); },
    stop: () => new Promise((done, fail) => {
      recorder.onstop = () => { close(); new Blob(parts, { type: recorder.mimeType }).arrayBuffer().then(toWav).then(done, fail); };
      recorder.stop();
    }),
  };
}
async function toWav(data: ArrayBuffer): Promise<Blob> {
  const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data); // also changes it to 16 kHz
  const from = sound.getChannelData(0), out = new DataView(new ArrayBuffer(44 + from.length * 2));
  const word = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"); out.setUint32(4, 36 + from.length * 2, true); word(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); word(36, "data"); out.setUint32(40, from.length * 2, true);
  from.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([out.buffer], { type: "audio/wav" });
}
