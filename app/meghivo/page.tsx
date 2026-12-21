"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Car, Check, ChevronRight, Clock3, Eye, EyeOff, Lock, Mail, Phone, User } from "lucide-react";

const MIN_PASSWORD = 8;
const ATTENDANCE_DRIVER_URL = "https://pannontransferjelenletiiv.vercel.app/driver";

const inputClass =
  "w-full pl-11 pr-4 py-4 bg-slate-50 border border-slate-200 rounded-2xl text-[15px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C9A962]/50 focus:border-[#C9A962] transition-all";
const labelClass = "text-xs font-bold text-slate-500 uppercase tracking-wider pl-1";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-8 font-sans relative overflow-hidden">
      <div className="absolute top-0 left-0 right-0 h-64 bg-[#0B1A2A] rounded-b-[3rem] shadow-2xl" />
      <div className="w-full max-w-md bg-white rounded-[2.5rem] shadow-xl shadow-slate-900/10 border border-slate-100 p-7 sm:p-10 relative z-10">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#0B1A2A] to-[#1a365d] flex items-center justify-center shadow-lg shadow-[#0B1A2A]/20 mb-5">
            <Car className="w-8 h-8 text-[#C9A962]" />
          </div>
          <h1 className="text-2xl font-bold text-[#0B1A2A] tracking-tight mb-2">Pannon Transfer</h1>
          <div className="inline-flex items-center px-3 py-1 rounded-full bg-slate-100 border border-slate-200">
            <span className="text-xs font-black tracking-widest uppercase text-slate-500">Komplex • Sofőr Modul</span>
          </div>
        </div>
        {children}
      </div>
      <p className="mt-8 text-center text-xs font-bold text-slate-400 uppercase tracking-widest relative z-10">
        © {new Date().getFullYear()} Pannon Transfer
      </p>
    </div>
  );
}

function Spinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="w-10 h-10 border-4 border-[#C9A962] border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function InviteForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") || "";

  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState<{ message: string; accepted: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ loggedIn: boolean } | null>(null);
  // Beugrós sofőr: neki csak a Sofőr app szól, a Jelenléti ív rész zárolva lesz.
  const [substitute, setSubstitute] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (!token) {
        setInvalid({ message: "Hiányzik a meghívó azonosítója. Nyisd meg a linket közvetlenül a kapott e-mailből.", accepted: false });
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/invite?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (data.valid) {
          setEmail(data.email || "");
          setName(data.name || "");
          setPhone(data.phone || "");
          setSubstitute(data.substitute === true);
        } else {
          setInvalid({ message: data.message || "Érvénytelen meghívó.", accepted: data.state === "accepted" });
        }
      } catch {
        if (!cancelled) setInvalid({ message: "Hálózati hiba. Ellenőrizd az internetkapcsolatot, és töltsd újra az oldalt.", accepted: false });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void check();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (name.trim().length < 3) return setError("Add meg a teljes nevedet.");
    if (phone.replace(/\D/g, "").length < 8) return setError("Adj meg egy érvényes telefonszámot (pl. +36 30 123 4567).");
    if (password.length < MIN_PASSWORD) return setError(`A jelszónak legalább ${MIN_PASSWORD} karakter hosszúnak kell lennie.`);
    if (password !== confirmPassword) return setError("A két jelszó nem egyezik meg.");

    setSubmitting(true);
    try {
      const res = await fetch("/api/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, phone, password, confirmPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setDone({ loggedIn: data.loggedIn === true });
      } else {
        setError(data.error || "A regisztráció nem sikerült. Próbáld újra.");
      }
    } catch {
      setError("Hálózati hiba. Ellenőrizd az internetkapcsolatot, és próbáld újra.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner />;

  if (invalid) {
    return (
      <Shell>
        <div className="text-center">
          <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4 ${invalid.accepted ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}>
            {invalid.accepted ? <Check className="w-7 h-7" /> : <Clock3 className="w-7 h-7" />}
          </div>
          <h2 className="text-xl font-bold text-[#0B1A2A] mb-2">{invalid.accepted ? "Már regisztráltál" : "A meghívó nem használható"}</h2>
          <p className="text-slate-500 text-sm font-medium leading-relaxed mb-7">{invalid.message}</p>
          <button
            onClick={() => router.push("/")}
            className="w-full bg-[#0B1A2A] hover:bg-[#11263c] text-white rounded-2xl py-4 px-6 font-bold text-[15px] shadow-lg shadow-[#0B1A2A]/20 transition-all active:scale-[0.98]"
          >
            Tovább a belépéshez
          </button>
        </div>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell>
        <div className="text-center">
          <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <Check className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-black text-[#0B1A2A] mb-2">Sikeres regisztráció!</h2>
          <p className="text-slate-500 text-sm font-medium leading-relaxed">
            {substitute
              ? "A fiókod elkészült, a Sofőr app mostantól használható. Ezzel lépsz be:"
              : "A fiókod elkészült a Sofőr appban és a Jelenléti ívben is. Mindkét helyen ezzel lépsz be:"}
          </p>
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left">
            <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">E-mail cím</div>
            <div className="text-[15px] font-bold text-[#0B1A2A] break-all">{email}</div>
            <div className="mt-2 text-[11px] font-black uppercase tracking-widest text-slate-400">Jelszó</div>
            <div className="text-[14px] font-medium text-slate-600">amit most megadtál</div>
          </div>
          {!done.loggedIn && (
            <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-[13px] font-medium text-amber-900">
              A Sofőr app ezen a fiókon jelenleg ki van kapcsolva vagy kijelölt készülékhez kötött – a belépéshez keresd a diszpécserközpontot.
            </p>
          )}
          <button
            onClick={() => router.push(done.loggedIn ? "/dashboard" : "/")}
            className="w-full mt-6 bg-[#0B1A2A] hover:bg-[#11263c] text-white rounded-2xl py-4 px-6 flex items-center justify-between font-bold text-[15px] shadow-lg shadow-[#0B1A2A]/20 transition-all active:scale-[0.98]"
          >
            <span>{done.loggedIn ? "Tovább a Sofőr appba" : "Tovább a belépéshez"}</span>
            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center">
              <ChevronRight className="w-5 h-5 text-[#C9A962]" />
            </div>
          </button>
          {!substitute && (
            <a
              href={ATTENDANCE_DRIVER_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 block w-full rounded-2xl border border-slate-200 bg-white py-3.5 px-6 text-[14px] font-bold text-[#0B1A2A] transition-all hover:bg-slate-50"
            >
              Jelenléti ív megnyitása
            </a>
          )}
          <p className="mt-4 text-[12px] font-medium text-slate-400">A belépési adatokat e-mailben is elküldtük.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-6">
        <h2 className="text-xl font-bold text-[#0B1A2A] mb-1">Regisztráció</h2>
        <p className="text-slate-500 text-sm font-medium leading-relaxed">
          {substitute
            ? "Add meg az adataidat és egy jelszót – ezzel lépsz majd be a Sofőr appba."
            : "Egy regisztrációval a Sofőr appot és a Jelenléti ívet is használhatod – ugyanazzal a jelszóval."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label className={labelClass}>E-mail cím (ezzel lépsz be)</label>
          <div className="w-full px-4 py-4 bg-slate-100 border border-slate-200 rounded-2xl text-[15px] font-bold text-slate-600 flex items-center gap-3">
            <Mail className="h-5 w-5 shrink-0 text-slate-400" />
            <span className="break-all">{email}</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invite-name" className={labelClass}>Teljes név</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <User className="h-5 w-5 text-slate-400" />
            </div>
            <input id="invite-name" type="text" required maxLength={60} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kovács János" className={inputClass} />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invite-phone" className={labelClass}>Telefonszám</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <Phone className="h-5 w-5 text-slate-400" />
            </div>
            <input id="invite-phone" type="tel" required inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+36 30 123 4567" className={inputClass} />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invite-password" className={labelClass}>Jelszó (legalább {MIN_PASSWORD} karakter)</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <Lock className="h-5 w-5 text-slate-400" />
            </div>
            <input
              id="invite-password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className={`${inputClass} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Jelszó elrejtése" : "Jelszó megjelenítése"}
              className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600"
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invite-password2" className={labelClass}>Jelszó még egyszer</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <Lock className="h-5 w-5 text-slate-400" />
            </div>
            <input
              id="invite-password2"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className={inputClass}
            />
          </div>
          {confirmPassword.length > 0 && password !== confirmPassword && (
            <p className="pl-1 text-[12px] font-bold text-rose-600">A két jelszó még nem egyezik.</p>
          )}
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-100 text-red-600 text-sm font-medium text-center shadow-sm">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full mt-2 bg-[#0B1A2A] hover:bg-[#11263c] text-white rounded-2xl py-4 px-6 flex items-center justify-between font-bold text-[15px] shadow-lg shadow-[#0B1A2A]/20 transition-all active:scale-[0.98] disabled:opacity-70 disabled:pointer-events-none"
        >
          <span>{submitting ? "Regisztráció folyamatban..." : "Regisztráció"}</span>
          {!submitting && (
            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center">
              <ChevronRight className="w-5 h-5 text-[#C9A962]" />
            </div>
          )}
        </button>
      </form>
    </Shell>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <InviteForm />
    </Suspense>
  );
}
