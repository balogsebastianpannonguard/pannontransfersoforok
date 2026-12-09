"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Új fuvar jelzés a Sofőr appban.
 *
 * Amíg van kiküldött, de még vissza nem igazolt fuvar, kellemes, de figyelemfelkeltő
 * csengő-dallam szól, egyre hosszabban: 5 mp, majd 5 perc szünet, 10 mp, 5 perc szünet,
 * utána 5 percenként 15 mp. Azonnal elhallgat, ha a sofőr visszaigazolja a fuvart vagy
 * elnémítja; új fuvar érkezésekor elölről indul.
 *
 * A böngészők csak felhasználói érintés után engednek hangot lejátszani: a belépés gombja
 * ezt megadja, de ha az oldal közvetlenül töltődik be, az első koppintásig néma marad
 * (needsUnlock) – ilyenkor a felület felszólítja a sofőrt egy koppintásra.
 */

/** Az egymást követő jelzések hossza másodpercben; az utolsó érték ismétlődik. */
const RING_SECONDS = [5, 10, 15];
const PAUSE_MS = 5 * 60 * 1000;
const UNLOCK_RETRY_MS = 1500;

type AudioCtor = typeof AudioContext;

function getAudioCtor(): AudioCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext || w.webkitAudioContext || null;
}

/**
 * Csengő-dallam (harang-szerű, lecsengő hangok): három emelkedő hang és egy hosszabb
 * záróhang, kb. 1,25 másodpercenként ismételve. Visszaad egy leállító függvényt.
 */
function playChime(ctx: AudioContext, seconds: number): () => void {
  const start = ctx.currentTime + 0.03;
  const end = start + seconds;

  const master = ctx.createGain();
  master.gain.value = 0.9;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.ratio.value = 6;
  master.connect(compressor);
  compressor.connect(ctx.destination);

  const oscillators: OscillatorNode[] = [];
  // E-dúr hármas felfelé, majd oktáv: E5, G#5, B5, E6
  const phrase: { at: number; freq: number; decay: number }[] = [
    { at: 0, freq: 659.25, decay: 0.45 },
    { at: 0.17, freq: 830.61, decay: 0.45 },
    { at: 0.34, freq: 987.77, decay: 0.45 },
    { at: 0.51, freq: 1318.51, decay: 0.7 },
  ];
  const PHRASE_SECONDS = 1.25;

  for (let p = start; p < end - 0.3; p += PHRASE_SECONDS) {
    for (const note of phrase) {
      const t = p + note.at;
      if (t >= end) break;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(1, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + note.decay);
      env.connect(master);
      // Alaphang + két halk felhang → harangszerű, tiszta hangszín
      for (const [mult, level] of [
        [1, 0.7],
        [2, 0.2],
        [3, 0.08],
      ] as const) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = note.freq * mult;
        const g = ctx.createGain();
        g.gain.value = level;
        osc.connect(g);
        g.connect(env);
        osc.start(t);
        osc.stop(t + note.decay + 0.05);
        oscillators.push(osc);
      }
    }
  }

  return () => {
    try {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.08);
      for (const osc of oscillators) {
        try {
          osc.stop(now + 0.1);
        } catch {}
      }
    } catch {}
  };
}

export function useTripAlarm(pendingTripIds: string[]) {
  const ctxRef = useRef<AudioContext | null>(null);
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [needsUnlock, setNeedsUnlock] = useState(false);

  const pendingKey = useMemo(() => [...pendingTripIds].sort().join(","), [pendingTripIds]);
  const activeIds = useMemo(
    () => (pendingKey ? pendingKey.split(",").filter((id) => !mutedIds.has(id)) : []),
    [pendingKey, mutedIds]
  );
  const ringing = activeIds.length > 0;

  const ensureContext = useCallback((): AudioContext | null => {
    if (ctxRef.current) return ctxRef.current;
    const Ctor = getAudioCtor();
    if (!Ctor) return null;
    try {
      ctxRef.current = new Ctor();
    } catch {
      ctxRef.current = null;
    }
    return ctxRef.current;
  }, []);

  /** Felhasználói érintésre hívandó: feloldja a hang lejátszását. */
  const unlock = useCallback(() => {
    const ctx = ensureContext();
    if (!ctx) return;
    void ctx
      .resume()
      .then(() => setNeedsUnlock(ctx.state !== "running"))
      .catch(() => {});
  }, [ensureContext]);

  // Bármilyen érintés/kattintás/billentyű feloldja a hangot.
  useEffect(() => {
    const handler = () => unlock();
    window.addEventListener("pointerdown", handler, { passive: true });
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("pointerdown", handler);
      window.removeEventListener("keydown", handler);
    };
  }, [unlock]);

  // Jelzés-sorozat: 5 mp → 5 perc szünet → 10 mp → 5 perc szünet → 15 mp → …
  // A sorozat elölről indul, ha változik a csengő fuvarok köre (pl. új fuvar érkezik).
  const activeKey = activeIds.join(",");
  useEffect(() => {
    if (!activeKey) return;

    let timer: number | undefined;
    let stopSound: (() => void) | null = null;
    let cancelled = false;

    const ring = (index: number) => {
      if (cancelled) return;
      const ctx = ensureContext();
      if (!ctx || ctx.state !== "running") {
        // Még nincs feloldva a hang: jelezzük, és rövidesen újrapróbáljuk ugyanazt a kört.
        setNeedsUnlock(true);
        void ctx?.resume().catch(() => {});
        timer = window.setTimeout(() => ring(index), UNLOCK_RETRY_MS);
        return;
      }
      setNeedsUnlock(false);
      const seconds = RING_SECONDS[Math.min(index, RING_SECONDS.length - 1)];
      try {
        stopSound = playChime(ctx, seconds);
      } catch {}
      try {
        navigator.vibrate?.([300, 120, 300, 120, 300]);
      } catch {}
      timer = window.setTimeout(() => ring(index + 1), seconds * 1000 + PAUSE_MS);
    };

    timer = window.setTimeout(() => ring(0), 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stopSound?.();
      try {
        navigator.vibrate?.(0);
      } catch {}
    };
  }, [activeKey, ensureContext]);

  /** A most csengő fuvarok elnémítása (új fuvarra újra megszólal). */
  const mute = useCallback(() => {
    setMutedIds((prev) => new Set([...prev, ...activeIds]));
  }, [activeIds]);

  return { ringing, needsUnlock: ringing && needsUnlock, mute, unlock, activeCount: activeIds.length };
}
