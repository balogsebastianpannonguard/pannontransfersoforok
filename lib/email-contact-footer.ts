/**
 * Egységes kapcsolati blokk MINDEN kimenő e-mailben (utas, sofőr, partner, belső).
 *
 *   1. Diszpécserközpont – utazás, foglalás, időpont, sofőr, bármi az úttal kapcsolatban.
 *   2. Technikai segítség – csak ha a rendszerrel van gond (belépés, link, e-mail).
 *
 * Kétféleképp kerül a levélbe:
 *   - a cégek saját arculatú sablonjai a kártyán belül hívják: contactBlockHtml({ ...színek })
 *   - minden más levél aljára a központi sendEmail() teszi oda (withContactFooter).
 * A blokk jelölőt hordoz, így egy levélbe sosem kerül kétszer. Adatváltozáskor csak ezt a fájlt kell átírni.
 */

export const DISPATCH_CONTACT = {
  phone: "+36 30 153 4190",
  phoneHref: "+36301534190",
  email: "pannontransfer@pannonguard.hu",
};

export const TECH_CONTACT = {
  name: "Balog Sebastian Máté",
  phone: "+36 30 665 4135",
  phoneHref: "+36306654135",
  email: "balogh.sebastian@pannonguard.hu",
};

const MARKER = "data-pt-contact";

export type ContactLang = "hu" | "en" | "both";

export interface ContactBlockStyle {
  lang?: ContactLang;
  /** Linkek és kiemelések színe. */
  accent?: string;
  /** A kör alakú jel háttere / betűszíne. */
  badgeBg?: string;
  badgeFg?: string;
  /** Nevek, fő szöveg. */
  ink?: string;
  /** Magyarázó szöveg. */
  muted?: string;
  /** Kis címke színe. */
  label?: string;
  /** Elválasztó vonal. */
  line?: string;
  font?: string;
  /** Felső elválasztó vonal + térköz (kártyán belüli használathoz). */
  topBorder?: boolean;
}

const TEXT = {
  title: { hu: "Kapcsolat", en: "Contact", both: "Kapcsolat · Contact" },
  dispatchEyebrow: {
    hu: "Utazás · Foglalás · Időpont",
    en: "Trip · Booking · Schedule",
    both: "Utazás · Foglalás · Trip · Booking",
  },
  dispatchName: { hu: "Diszpécserközpont", en: "Dispatch Centre", both: "Diszpécserközpont · Dispatch Centre" },
  dispatchWhen: {
    hu: "Utazással, foglalással, időponttal vagy a sofőrrel kapcsolatos minden kérdésben állunk rendelkezésére.",
    en: "For anything about your trip, booking, pickup time or driver.",
    both: "Utazással, foglalással, időponttal vagy a sofőrrel kapcsolatos minden kérdésben.<br>For anything about your trip, booking, pickup time or driver.",
  },
  techEyebrow: { hu: "Technikai segítség", en: "Technical support", both: "Technikai segítség · Technical support" },
  techWhen: {
    hu: "Kizárólag technikai probléma esetén: belépés, link, e-mail vagy a rendszer hibája.",
    en: "Technical issues only: sign-in, links, e-mails or system errors.",
    both: "Kizárólag technikai probléma esetén: belépés, link, e-mail, rendszerhiba.<br>Technical issues only: sign-in, links, e-mails, system errors.",
  },
  phone: { hu: "Telefon", en: "Phone", both: "Telefon" },
  email: { hu: "E-mail", en: "E-mail", both: "E-mail" },
} as const;

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A kétkapcsolatos blokk – elöl a diszpécser, utána a technikai segítség. */
export function contactBlockHtml(style: ContactBlockStyle = {}): string {
  const lang = style.lang ?? "both";
  const accent = style.accent ?? "#0B3D91";
  const ink = style.ink ?? "#0F172A";
  const muted = style.muted ?? "#475569";
  const label = style.label ?? "#94A3B8";
  const line = style.line ?? "#E2E8F0";
  const font = style.font ?? "Arial,Helvetica,sans-serif";

  const row = (name: string, value: string) =>
    `<tr><td width="64" valign="baseline" style="width:64px; padding:3px 0; font-family:${font}; font-size:11px; letter-spacing:0.6px; text-transform:uppercase; color:${label};">${name}</td><td valign="baseline" style="padding:3px 0; font-family:${font};">${value}</td></tr>`;
  const phoneLink = (href: string, text: string, strong: boolean) =>
    `<a href="tel:${href}" style="color:${ink}; text-decoration:none; font-weight:700; font-size:${strong ? 18 : 14}px; letter-spacing:0.3px; white-space:nowrap;">${text}</a>`;
  const mailLink = (addr: string) =>
    `<a href="mailto:${addr}" style="color:${accent}; text-decoration:none; font-weight:600; font-size:13px;">${addr}</a>`;

  const card = (opts: { primary: boolean; eyebrow: string; name: string; when: string; rows: string }) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${line}; border-left:3px solid ${opts.primary ? accent : line}; border-radius:10px;"><tr><td style="padding:16px 18px 14px 18px;">
<div style="font-family:${font}; font-size:10px; font-weight:700; letter-spacing:1.6px; text-transform:uppercase; color:${opts.primary ? accent : label};">${opts.eyebrow}</div>
<div style="font-family:${font}; font-size:16px; line-height:1.35; font-weight:700; color:${ink}; padding-top:5px;">${opts.name}</div>
<div style="font-family:${font}; font-size:12.5px; line-height:1.6; color:${muted}; padding-top:3px;">${opts.when}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
${opts.rows}
</table>
</td></tr></table>`;

  return `<table ${MARKER}="1" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${style.topBorder ? ` style="border-top:1px solid ${line};"` : ""}><tr><td style="${style.topBorder ? "padding-top:24px;" : ""}">
<div style="font-family:${font}; font-size:10px; font-weight:700; letter-spacing:1.8px; text-transform:uppercase; color:${label}; margin-bottom:12px;">${TEXT.title[lang]}</div>
${card({
  primary: true,
  eyebrow: TEXT.dispatchEyebrow[lang],
  name: TEXT.dispatchName[lang],
  when: TEXT.dispatchWhen[lang],
  rows:
    row(TEXT.phone[lang], phoneLink(DISPATCH_CONTACT.phoneHref, DISPATCH_CONTACT.phone, true)) +
    row(TEXT.email[lang], mailLink(DISPATCH_CONTACT.email)),
})}
<div style="height:10px; line-height:10px; font-size:10px;">&nbsp;</div>
${card({
  primary: false,
  eyebrow: TEXT.techEyebrow[lang],
  name: esc(TECH_CONTACT.name),
  when: TEXT.techWhen[lang],
  rows:
    row(TEXT.email[lang], mailLink(TECH_CONTACT.email)) +
    row(TEXT.phone[lang], phoneLink(TECH_CONTACT.phoneHref, TECH_CONTACT.phone, false)),
})}
</td></tr></table>`;
}

/** Önálló kártya azokhoz a levelekhez, amelyeknek nincs saját kapcsolati helye. */
export function contactFooterHtml(lang: ContactLang = "both"): string {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0; padding:0; background:#EEF2F7;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:14px;">
<tr><td style="padding:24px 26px;">
${contactBlockHtml({ lang })}
</td></tr>
</table>
</td></tr>
</table>`;
}

export function contactFooterText(): string {
  return [
    "",
    "----------------------------------------",
    "KAPCSOLAT / CONTACT",
    "",
    "Diszpécserközpont / Dispatch centre – utazás, foglalás, időpont, sofőr / anything about your trip:",
    `  ${DISPATCH_CONTACT.phone}`,
    `  ${DISPATCH_CONTACT.email}`,
    "",
    `${TECH_CONTACT.name} – csak technikai probléma esetén / technical issues only:`,
    `  ${TECH_CONTACT.email}`,
    `  ${TECH_CONTACT.phone}`,
  ].join("\n");
}

/** A HTML végére (a </body> elé) teszi a kártyát; ha a levélben már van kapcsolati blokk, nem nyúl hozzá. */
export function appendContactFooterHtml(html: string): string {
  if (!html || html.includes(MARKER)) return html;
  const block = contactFooterHtml();
  const idx = html.toLowerCase().lastIndexOf("</body>");
  return idx === -1 ? html + block : html.slice(0, idx) + block + html.slice(idx);
}

export function appendContactFooterText(text: string): string {
  if (!text || text.includes("KAPCSOLAT / CONTACT")) return text;
  return text + "\n" + contactFooterText();
}

/** A sendEmail() elején hívandó: a html és a text mezőt is kiegészíti. */
export function withContactFooter<T extends { html?: string; text?: string }>(options: T): T {
  return {
    ...options,
    html: options.html ? appendContactFooterHtml(options.html) : options.html,
    text: options.text ? appendContactFooterText(options.text) : options.text,
  };
}
