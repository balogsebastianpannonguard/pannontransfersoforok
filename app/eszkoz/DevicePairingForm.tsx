"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, ShieldCheck, TabletSmartphone } from "lucide-react";

/** Készülék adatai, amennyit a böngésző elárul (csak tájékoztatásul az adminnak). */
async function readDeviceInfo(): Promise<{ model: string; platform: string; screen: string }> {
  let model = "";
  let platform = "";
  try {
    const uaData = (navigator as Navigator & {
      userAgentData?: {
        platform?: string;
        getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string; platformVersion?: string; platform?: string }>;
      };
    }).userAgentData;
    if (uaData?.getHighEntropyValues) {
      const v = await uaData.getHighEntropyValues(["model", "platformVersion"]);
      model = v.model || "";
      platform = [v.platform || uaData.platform || "", v.platformVersion || ""].filter(Boolean).join(" ");
    }
  } catch {}
  const screenSize = typeof window !== "undefined" ? `${window.screen.width}×${window.screen.height}` : "";
  return { model, platform, screen: screenSize };
}

function formatCode(digits: string): string {
  return digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
}

export default function DevicePairingForm({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pairedName, setPairedName] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || code.length !== 8) return;
    setBusy(true);
    setError(null);
    try {
      const info = await readDeviceInfo();
      const res = await fetch("/api/device/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ...info }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "A párosítás nem sikerült.");
      setPairedName(typeof json.name === "string" ? json.name : "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "A párosítás nem sikerült.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#111827] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl sm:p-9">
        {pairedName !== null ? (
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h1 className="mt-5 text-2xl font-black tracking-tight text-slate-900">A készülék párosítva</h1>
            <p className="mt-2 text-sm font-medium leading-relaxed text-slate-600">
              {pairedName ? (
                <>
                  <strong className="text-slate-900">{pairedName}</strong> fiókjával mostantól csak erről a készülékről lehet belépni a Sofőr appba.
                </>
              ) : (
                "A fiókkal mostantól csak erről a készülékről lehet belépni a Sofőr appba."
              )}
            </p>
            <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-left text-[13px] font-medium leading-relaxed text-amber-900">
              Fontos: ne töröld a böngésző adatait (sütiket) ezen a készüléken, mert akkor újra párosítani kell.
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex w-full items-center justify-center rounded-2xl bg-[#C9A962] px-5 py-3.5 text-sm font-black uppercase tracking-widest text-[#111827] transition hover:brightness-105"
            >
              Tovább a belépéshez
            </Link>
          </div>
        ) : (
          <form onSubmit={submit}>
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#111827] text-[#C9A962]">
              <TabletSmartphone className="h-7 w-7" />
            </div>
            <h1 className="mt-5 text-2xl font-black tracking-tight text-slate-900">Készülék párosítása</h1>
            <p className="mt-2 text-sm font-medium leading-relaxed text-slate-600">
              Írd be a 8 számjegyű párosító kódot, amit az informatikus adott. A párosítás után a sofőr fiókja csak erről a készülékről használható.
            </p>

            <label htmlFor="pair-code" className="mt-6 block text-[11px] font-black uppercase tracking-widest text-slate-500">
              Párosító kód
            </label>
            <input
              id="pair-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={formatCode(code)}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
              placeholder="1234 5678"
              className="mt-2 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-4 text-center font-mono text-3xl font-black tracking-[0.2em] text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-[#C9A962] focus:bg-white"
            />

            {error && (
              <div role="alert" className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || code.length !== 8}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#111827] px-5 py-4 text-sm font-black uppercase tracking-widest text-white transition hover:bg-black disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
              Készülék párosítása
            </button>
            <p className="mt-4 text-center text-[12px] font-medium text-slate-400">A kód 15 percig érvényes, és csak egyszer használható.</p>
          </form>
        )}
      </div>
    </main>
  );
}
