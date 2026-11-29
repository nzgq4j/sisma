'use client';
// Earthquake sounds (Me → Earthquake sounds, off by default): in an earthquake's details, a Listen card that loads a
// real seismometer recording from the nearest open station (/api/quake/sound) and plays it sped up SPEEDUP×, with the
// seismogram and a playhead; in the list, SoundIcon marks earthquakes with a recording. Playback uses an <audio> element with a WAV made on the device, so it is heard on iPhone
// even with the silent switch on (Web Audio is muted by it).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '@/i18n/I18nProvider';
import { useDistance } from './Units';
import type { Row } from './QuakeData';
import type { SoundResponse, SoundResult } from '@/app/api/quake/sound/route';
import { SPEEDUP } from '@/lib/seismo/speed';
import styles from './sound.module.css';

// Setting: off unless switched on. Per device.
const KEY = 'sisma.sounds';
const subs = new Set<() => void>();
const readOn = () => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } };
export function setQuakeSounds(on: boolean) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  subs.forEach(f => f());
}
export const useQuakeSounds = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, readOn, () => false);

/** Playback sample rate of the WAV (the sped-up recording is resampled to it). */
const OUT_RATE = 22050;

/** A mono 16-bit WAV of the recording played `speedup`× faster, linearly resampled to OUT_RATE. */
export function makeWav(pcm: Int16Array, rate: number, speedup: number): Blob {
  const inRate = rate * speedup;
  const n = Math.max(1, Math.floor((pcm.length / inRate) * OUT_RATE));
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i * inRate) / OUT_RATE, k = Math.floor(t), f = t - k;
    const a = pcm[Math.min(k, pcm.length - 1)], b = pcm[Math.min(k + 1, pcm.length - 1)];
    out[i] = Math.round(a + (b - a) * f);
  }
  const header = new DataView(new ArrayBuffer(44));
  const str = (at: number, s: string) => [...s].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF'); header.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 1, true);
  header.setUint32(24, OUT_RATE, true); header.setUint32(28, OUT_RATE * 2, true); header.setUint16(32, 2, true); header.setUint16(34, 16, true);
  str(36, 'data'); header.setUint32(40, n * 2, true);
  return new Blob([header.buffer, out.buffer], { type: 'audio/wav' });
}

const decodePcm = (b64: string) => {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

type QuakePoint = Pick<Row, 'lat' | 'lon' | 'time' | 'mag'>;
const soundUrl = (q: QuakePoint, meta = false) =>
  `/api/quake/sound?${new URLSearchParams({ lat: String(q.lat), lon: String(q.lon), time: String(q.time), mag: String(q.mag), ...(meta ? { meta: '1' } : {}) })}`;

// List check: which earthquakes have a recording. Rows on screen are checked two at a time; answers are kept for the
// session ("none" or "not yet" for 10 minutes, as on the server). The check uses the same cached service as Listen.
type Known = { ok: boolean; at: number };
const known = new Map<string, Known>();
const waiting: { key: string; q: QuakePoint; done: () => void }[] = [];
let running = 0;
const keyOf = (q: QuakePoint) => `${q.lat.toFixed(2)},${q.lon.toFixed(2)},${Math.round(q.time / 1000)},${q.mag.toFixed(1)}`;
const fresh = (k: Known | undefined) => !!k && (k.ok || Date.now() - k.at < 600_000);
function pump() {
  while (running < 2 && waiting.length) {
    const job = waiting.shift()!;
    if (fresh(known.get(job.key))) { job.done(); continue; }
    running++;
    fetch(soundUrl(job.q, true)).then(r => (r.ok ? r.json() : null)).then((d: { ok?: boolean } | null) => {
      if (d) known.set(job.key, { ok: !!d.ok, at: Date.now() });
    }).catch(() => {}).finally(() => { running--; job.done(); pump(); });
  }
}

/** List-row icon: shown when Earthquake sounds is on and a recording of this earthquake is available. */
export function SoundIcon({ q }: { q: QuakePoint }) {
  const on = useQuakeSounds();
  const { m } = useT();
  const ref = useRef<HTMLSpanElement>(null);
  const key = keyOf(q);
  const [ok, setOk] = useState(() => !!known.get(key)?.ok);
  useEffect(() => {
    const el = ref.current;
    if (!on || !el || ok) return;
    // Too recent for any station to have sent its data: not checked yet.
    if (Date.now() - q.time < 5 * 60_000) return;
    let cancelled = false;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      if (fresh(known.get(key))) { setOk(!!known.get(key)?.ok); return; }
      waiting.push({ key, q, done: () => { if (!cancelled) setOk(!!known.get(key)?.ok); } });
      pump();
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { cancelled = true; io.disconnect(); };
  }, [on, ok, key, q]);
  if (!on) return null;
  return (
    <span ref={ref} className="ms" role={ok ? 'img' : undefined} aria-label={ok ? m.sound.available : undefined} title={ok ? m.sound.available : undefined}
      aria-hidden={ok ? undefined : true} style={{ color: 'var(--violet-text)', fontSize: 20, width: ok ? undefined : 0, overflow: 'hidden', marginLeft: ok ? 0 : -12 /* no row gap while hidden */ }}>
      {ok ? 'graphic_eq' : ''}
    </span>
  );
}

type State = { s: 'idle' } | { s: 'loading' } | { s: 'ready'; d: SoundResponse; url: string } | { s: 'none' } | { s: 'too_soon' } | { s: 'error' };

export function QuakeSound({ q }: { q: Row }) {
  const on = useQuakeSounds();
  const { m } = useT();
  const k = m.sound;
  const [st, setSt] = useState<State>({ s: 'idle' });
  // Release the WAV when the card goes away or a new one is made.
  useEffect(() => () => { if (st.s === 'ready') URL.revokeObjectURL(st.url); }, [st]);
  if (!on) return null;

  const load = async () => {
    setSt({ s: 'loading' });
    try {
      const r = await fetch(soundUrl(q));
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as SoundResult;
      if (!d.ok) { setSt({ s: d.reason }); return; }
      setSt({ s: 'ready', d, url: URL.createObjectURL(makeWav(decodePcm(d.sound.pcm), d.sound.rate, d.speedup)) });
    } catch { setSt({ s: 'error' }); }
  };

  return (
    <section className={styles.card} aria-label={k.title}>
      <div className={styles.head}>
        <span className="ms" aria-hidden="true">graphic_eq</span>
        <span className={styles.title}>{k.title}</span>
      </div>
      {st.s === 'ready' ? <Player d={st.d} url={st.url} /> : (
        <>
          <p className={styles.hint}>{k.hint.replace('{n}', String(SPEEDUP))}</p>
          {st.s === 'none' && <p className={styles.msg}>{k.none}</p>}
          {st.s === 'too_soon' && <p className={styles.msg}>{k.too_soon}</p>}
          {st.s === 'error' && <p className={styles.msg} role="alert">{k.error}</p>}
          {st.s !== 'none' && (
            <button type="button" className={styles.listen} onClick={() => void load()} disabled={st.s === 'loading'}>
              <span className="ms" aria-hidden="true">{st.s === 'loading' ? 'hourglass_top' : 'headphones'}</span>
              {st.s === 'loading' ? k.loading : st.s === 'idle' ? k.listen : k.retry}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Player({ d, url }: { d: SoundResponse; url: string }) {
  const { m, nf } = useT();
  const k = m.sound;
  const u = useDistance();
  const audio = useRef<HTMLAudioElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0); // 0…1 through the recording
  const seconds = (d.to - d.from) / 1000;

  // Seismogram: the envelope, the earthquake's origin time, and what has played so far.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const css = getComputedStyle(c);
      const env = d.sound.envelope, mid = h / 2, amp = h / 2 - 2;
      const played = css.getPropertyValue('--played').trim() || '#F2A93B', rest = css.getPropertyValue('--rest').trim() || '#8A84A3';
      for (let i = 0; i < env.length; i++) {
        const x = (i / env.length) * w;
        g.fillStyle = i / env.length <= pos ? played : rest;
        g.fillRect(x, mid - env[i][1] * amp, Math.max(1, w / env.length), (env[i][1] - env[i][0]) * amp || 1);
      }
      const ox = ((d.origin - d.from) / (d.to - d.from)) * w;
      g.fillStyle = css.getPropertyValue('--mark').trim() || '#E4DFF5';
      g.fillRect(ox, 0, 1, h);
      g.fillRect(pos * w, 0, 2, h);
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(c);
    return () => ro.disconnect();
  }, [d, pos]);

  // Playhead follows the audio smoothly while playing.
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    const tick = () => { const a = audio.current; if (a && a.duration) setPos(a.currentTime / a.duration); id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) { if (a.ended || pos >= 1) a.currentTime = 0; void a.play(); } else a.pause();
  };
  const seek = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = audio.current, r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (a && a.duration) a.currentTime = f * a.duration;
    setPos(f);
  };
  const t = pos * seconds - (d.origin - d.from) / 1000; // seconds after the earthquake
  const station = `${d.station.net}.${d.station.sta}`;

  return (
    <div className={styles.player}>
      <audio ref={audio} src={url} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setPos(1); }} />
      <div className={styles.row}>
        <button type="button" className={styles.play} onClick={toggle} aria-label={playing ? k.pause : k.play}>
          <span className="ms" aria-hidden="true">{playing ? 'pause' : 'play_arrow'}</span>
        </button>
        <div className={styles.clock}>
          <b>{t < 0 ? `−${clock(-t)}` : `+${clock(t)}`}</b>
          <span>{k.after}</span>
        </div>
      </div>
      <canvas ref={canvas} className={styles.wave} role="img" onPointerDown={seek}
        aria-label={k.wave_label.replace('{station}', station).replace('{min}', nf.format(Math.round(seconds / 60)))} />
      <p className={styles.meta}>
        {k.recorded.replace('{site}', d.station.site ?? station).replace('{station}', station).replace('{dist}', u.dist(d.station.distanceKm))}
      </p>
      <p className={styles.credit}>
        {k.credit.replace('{network}', d.network.name ?? d.network.code).replace('{code}', d.network.code).replace('{n}', String(d.speedup))}{' '}
        <a href={d.network.page} target="_blank" rel="noopener noreferrer">{k.network_link}</a>
      </p>
    </div>
  );
}
