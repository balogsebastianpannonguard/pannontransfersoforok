"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Új fuvar riasztás a Sofőr appban.
 *
 * Amíg van kiküldött, de még vissza nem igazolt fuvar, néhány másodpercenként nagyon hangos
 * sziréna szól (Web Audio, teljes hangerő) és a telefon rezeg. Megszűnik, ha a sofőr
 * visszaigazolja a fuvart vagy elnémítja; új fuvar érkezésekor újra megszólal.
 *
 * A böngészők csak felhasználói érintés után engednek hangot lejátszani: a belépés gombja
 * ezt megadja, de ha az oldal közvetlenül töltődik be, az első koppintásig néma marad
 * (needsUnlock) – ilyenkor a felület felszólítja a sofőrt egy koppintásra.
 */

const BURST_EVERY_MS = 4000;
const BURST_SECONDS = 2.6;

type AudioCtor = typeof AudioContext;

function getAudioCtor(): AudioCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext || w.webkitAudioContext || null;
}

function playSiren(ctx: AudioContext) {
  const start = ctx.currentTime + 0.02;
  const end = start + BURST_SECONDS;

  // Kompresszor + teljes hangerő: a lehető leghangosabb, torzítás nélkül.
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -6;
  compressor.knee.value = 0;
  compressor.ratio.value = 20;
  compressor.attack.value = 0.001;
  compressor.release.value = 0.05;
  compressor.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, start);
  master.gain.exponentialRampToValueAtTime(1, start + 0.03);
  master.gain.setValueAtTime(1, end - 0.05);
  master.gain.exponentialRampToValueAtTime(0.0001, end);
  master.connect(compressor);

  // Két, kissé elhangolt négyszögjel 2–3 kHz körül (itt a legérzékenyebb a fül és a
  // telefonhangszóró is itt a leghangosabb), gyorsan váltakozó két hangmagassággal.
  for (const detune of [0, 14]) {
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.detune.value = detune;
    const step = 0.16;
    let high = false;
    for (let t = start; t < end; t += step) {
      osc.frequency.setValueAtTime(high ? 3100 : 2300, t);
      high = !high;
    }
    osc.connect(master);
    osc.start(start);
    osc.stop(end);
  }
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

  // Riasztás ismétlése, amíg van el nem némított, vissza nem igazolt fuvar.
  useEffect(() => {
    if (!ringing) return;

    const burst = () => {
      const ctx = ensureContext();
      if (ctx && ctx.state === "running") {
        setNeedsUnlock(false);
        try {
          playSiren(ctx);
        } catch {}
      } else {
        setNeedsUnlock(true);
        void ctx?.resume().catch(() => {});
      }
      try {
        navigator.vibrate?.([500, 150, 500, 150, 500, 150, 500]);
      } catch {}
    };

    const first = window.setTimeout(burst, 0);
    const timer = window.setInterval(burst, BURST_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      try {
        navigator.vibrate?.(0);
      } catch {}
    };
  }, [ringing, ensureContext]);

  /** A most csengő fuvarok elnémítása (új fuvarra újra megszólal). */
  const mute = useCallback(() => {
    setMutedIds((prev) => new Set([...prev, ...activeIds]));
  }, [activeIds]);

  return { ringing, needsUnlock: ringing && needsUnlock, mute, unlock, activeCount: activeIds.length };
}
