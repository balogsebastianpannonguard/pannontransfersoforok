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

function flush(useBeacon = false) {
  if (queue.length === 0) return;
  const events = queue.splice(0, queue.length);
  const body = JSON.stringify({ events });
  try {
    if (useBeacon && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/activity", new Blob([body], { type: "application/json" }));
      return;
    }
    void fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

export function trackActivity(category: ClientCategory, action: string, label: string, detail?: string) {
  if (typeof window === "undefined" || !label) return;
  queue.push({ category, action, label: label.slice(0, 300), detail: detail?.slice(0, 500), at: Date.now() });
  if (queue.length >= 20) {
    flush();
    return;
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => flush(), 2500);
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
    if (!name) return;
    const tag = el.tagName === "A" ? "Link" : "Gomb";
    const href = el.tagName === "A" ? (el as HTMLAnchorElement).href : "";
    trackActivity("click", "ui.click", `${tag}: „${name}”`, [context, href].filter(Boolean).join(" · ") || undefined);
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      trackActivity("session", "app.hidden", "Az app háttérbe került / a képernyő lezárult");
      flush(true);
    } else {
      trackActivity("session", "app.visible", "Visszatért az appba");
    }
  };
  const onPageHide = () => flush(true);

  document.addEventListener("click", onClick, true);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onPageHide);
    flush(true);
  };
}
