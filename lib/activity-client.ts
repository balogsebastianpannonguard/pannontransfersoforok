"use client";

/**
 * Sofőr app – felületi események gyűjtése és kötegelt elküldése a naplóba (/api/activity).
 * Begépelt szöveget, jelszót nem gyűjt: csak azt, hogy mire kattintott / hova lépett a sofőr.
 */

type ClientCategory = "navigation" | "click" | "alarm" | "session" | "waybill" | "trip";

interface QueuedEvent {
  category: ClientCategory;
  action: string;
  label: string;
  detail?: string;
  at: number;
}

const queue: QueuedEvent[] = [];
let timer: number | undefined;

function flush(useBeacon = false): Promise<void> {
  window.clearTimeout(timer);
  if (queue.length === 0) return Promise.resolve();
  const events = queue.splice(0, queue.length);
  // sentAt: a telefon órája szerinti küldési idő – a szerver ebből számolja ki a valós
  // időpontot, így rosszul járó telefonóra mellett is pontos a napló.
  const body = JSON.stringify({ events, sentAt: Date.now() });
  try {
    if (useBeacon && typeof navigator.sendBeacon === "function") {
      if (navigator.sendBeacon("/api/activity", new Blob([body], { type: "application/json" }))) {
        return Promise.resolve();
      }
    }
    return fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).then(
      (res) => {
        // Átmeneti szerverhiba: visszatesszük a sorba, a következő küldéssel újra megy.
        if (res.status >= 500 && queue.length < 200) queue.unshift(...events);
      },
      () => {
        // Nincs net: megtartjuk, és a következő eseménynél / visszatéréskor újraküldjük.
        if (queue.length < 200) queue.unshift(...events);
      }
    );
  } catch {
    return Promise.resolve();
  }
}

/** Azonnali küldés (pl. kijelentkezés előtt, amíg még él a munkamenet). Legfeljebb 1,5 mp-et vár. */
export function flushActivity(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return Promise.race([flush(), new Promise<void>((resolve) => window.setTimeout(resolve, 1500))]);
}

export function trackActivity(category: ClientCategory, action: string, label: string, detail?: string) {
  if (typeof window === "undefined" || !label) return;
  queue.push({ category, action, label: label.slice(0, 300), detail: detail?.slice(0, 500), at: Date.now() });
  if (queue.length >= 20) {
    void flush();
    return;
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 2500);
}

function describeElement(el: Element): string {
  const aria = el.getAttribute("aria-label") || el.getAttribute("title");
  const text = (el as HTMLElement).innerText || el.textContent || "";
  const cleaned = (aria || text).replace(/\s+/g, " ").trim();
  return cleaned.slice(0, 90);
}

/**
 * Globális figyelők: minden gomb/link kattintás, az app előtérbe/háttérbe kerülése és bezárása.
 * Visszaad egy leiratkozó függvényt.
 */
export function installActivityTracking(): () => void {
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null;
    const el = target?.closest?.("[data-track], button, a, [role='button'], [role='switch'], summary");
    if (!el) return;
    // Melyik fuvarhoz / részhez tartozik a kattintás (pl. "#261211-TEST").
    const context = el.closest("[data-track-context]")?.getAttribute("data-track-context") || "";
    const tracked = el.getAttribute("data-track");
    if (tracked) {
      trackActivity("click", "ui.click", tracked, context || undefined);
      return;
    }
    const name = describeElement(el);
    const tag = el.tagName === "A" ? "Link" : "Gomb";
    const href = el.tagName === "A" ? (el as HTMLAnchorElement).href : "";
    trackActivity(
      "click",
      "ui.click",
      name ? `${tag}: „${name}”` : `${tag} (felirat nélküli ikon)`,
      [context, href].filter(Boolean).join(" · ") || undefined
    );
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      trackActivity("session", "app.hidden", "Az app háttérbe került / a képernyő lezárult");
      void flush(true);
    } else {
      trackActivity("session", "app.visible", "Visszatért az appba");
      void flush();
    }
  };
  const onPageHide = () => void flush(true);

  document.addEventListener("click", onClick, true);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onPageHide);
    void flush(true);
  };
}
