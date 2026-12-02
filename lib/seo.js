// Suchmaschinen und Link-Vorschau: Kopfangaben und eine statische Zusammenfassung für die Seite eines Materials,
// Sitemap und robots.txt. Die Oberfläche selbst lädt ihre Daten per Skript; ohne diese Angaben sähen Suchmaschinen
// und Vorschauen (Messenger, soziale Netzwerke) nur eine leere Seite.

const TITEL = {
  de: 'Materialdatenbank für Fahrradwagen Community',
  en: 'Materials database for the bicycle caravan community'
};
const BESCHREIBUNG_START = {
  de: 'Baustoffe für den Fahrradwohnwagen-Bau im Vergleich: Flächengewicht, Stärke, Wärmewerte und Bezugsquellen für Sperrholz, Verbundplatten, Dämmung, Kunststoffe und Textilien.',
  en: 'Building materials for bicycle caravans compared: area weight, thickness, thermal values and sources for plywood, composite panels, insulation, plastics and textiles.'
};

export const sprache = (wert) => (wert === 'en' ? 'en' : 'de');

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** JSON für ein <script type="application/ld+json">: "<" wird maskiert, damit der Block nicht vorzeitig endet */
export function jsonFuerSkript(objekt) {
  const RUECK = String.fromCharCode(92); // Schrägstrich nach links, ohne ihn im Quelltext zu schreiben
  const maskiere = (zeichen) => `${RUECK}u${zeichen.charCodeAt(0).toString(16).padStart(4, '0')}`;
  const muster = new RegExp(`[<${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, 'g');
  return JSON.stringify(objekt).replace(muster, maskiere);
}

/**
 * Öffentliche Adresse der Seite ohne Schrägstrich am Ende. Aus PUBLIC_URL (nur http/https); ohne Angabe aus der Anfrage.
 * Auf den Wert aus der Anfrage ist nur Verlass hinter einem Proxy, der den Host setzt; für Canonical und Sitemap deshalb PUBLIC_URL setzen.
 */
export function basisUrl(req, env = process.env) {
  const konfiguriert = String(env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^\s/]+$/i.test(konfiguriert)) return konfiguriert;
  const host = String(req.get?.('host') || '').trim();
  if (/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return `${req.protocol === 'https' ? 'https' : 'http'}://${host}`;
  return 'http://localhost';
}

const pick = (obj, lang) => (obj ? (obj[lang] || obj.de || obj.en || null) : null);

function zahlText(zahl, lang) {
  return Number(zahl).toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { maximumFractionDigits: 6 });
}

function wertText(e, w, lang) {
  if (!w || w.wert === null || w.wert === undefined) return null;
  switch (e.typ) {
    case 'zahl': return `${zahlText(w.wert, lang)}${w.einheit ? ` ${w.einheit}` : ''}`;
    case 'ja_nein': return w.wert ? (lang === 'en' ? 'yes' : 'ja') : (lang === 'en' ? 'no' : 'nein');
    case 'auswahl': return Array.isArray(w.wert) ? w.wert.map(o => pick(o, lang)).filter(Boolean).join(', ') : pick(w.wert, lang);
    default: return String(w.wert);
  }
}

/** Titel, Beschreibung und Zeilen (Eigenschaft, Wert, Vermerk) für ein Material */
export function materialTexte(material, eigenschaften, lang) {
  const name = pick(material.name, lang);
  const kategorie = pick(material.kategorie?.name, lang);
  const zeilen = [];
  for (const e of eigenschaften) {
    const text = wertText(e, material.werte[e.kurzwort], lang);
    if (text) zeilen.push({ name: pick(e.name, lang), wert: text, einheit: material.werte[e.kurzwort].einheit ?? null, roh: material.werte[e.kurzwort].wert, vermerk: pick(material.werte[e.kurzwort].vermerk, lang) });
  }
  const werteText = zeilen.map(z => `${z.name}: ${z.wert}${z.vermerk ? ` (${z.vermerk})` : ''}`).join('; ');
  const wer = [kategorie, material.hersteller].filter(Boolean).join(', ');
  const rest = lang === 'en' ? 'Materials database for the bicycle caravan community.' : 'Materialdatenbank für Fahrradwagen Community.';
  const beschreibung = `${name}${wer ? ` (${wer})` : ''}${werteText ? `: ${werteText}` : ''}. ${rest}`.slice(0, 300);
  return { name, kategorie, zeilen, beschreibung, titel: `${name} – ${TITEL[lang]}`, notiz: pick(material.notiz, lang) };
}

function ersetzeTitel(html, titel) {
  return html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(titel)}</title>`);
}

function kopfAngaben({ lang, titel, beschreibung, kanonisch, alternativen, typ = 'website', extra = '' }) {
  const meta = (k, v) => `<meta ${k} content="${escapeHtml(v)}">`;
  return [
    meta('name="description"', beschreibung),
    `<link rel="canonical" href="${escapeHtml(kanonisch)}">`,
    ...Object.entries(alternativen).map(([l, url]) => `<link rel="alternate" hreflang="${l}" href="${escapeHtml(url)}">`),
    meta('property="og:type"', typ),
    meta('property="og:title"', titel),
    meta('property="og:description"', beschreibung),
    meta('property="og:url"', kanonisch),
    meta('property="og:site_name"', TITEL[lang]),
    meta('property="og:locale"', lang === 'en' ? 'en_GB' : 'de_DE'),
    meta('name="twitter:card"', 'summary'),
    extra
  ].filter(Boolean).join('\n  ');
}

function setzeEin(html, kopf, inhalt, lang) {
  let ergebnis = html.replace('</head>', `  ${kopf}\n</head>`);
  ergebnis = ergebnis.replace(/<html lang="[a-z]{2}"/i, `<html lang="${lang}"`);
  if (inhalt) ergebnis = ergebnis.replace('<div id="app"></div>', `<div id="app"></div>\n<noscript>${inhalt}</noscript>`);
  return ergebnis;
}

/** Startseite: Beschreibung und Vorschau-Angaben in die gebaute index.html einsetzen */
export function baueStartseite(html, { basis, lang }) {
  const titel = TITEL[lang];
  const kopf = kopfAngaben({
    lang, titel, beschreibung: BESCHREIBUNG_START[lang], kanonisch: `${basis}/`,
    alternativen: { de: `${basis}/`, en: `${basis}/?lang=en`, 'x-default': `${basis}/` }
  });
  const inhalt = `<h1>${escapeHtml(titel)}</h1><p>${escapeHtml(BESCHREIBUNG_START[lang])}</p>`;
  return setzeEin(ersetzeTitel(html, titel), kopf, inhalt, lang);
}

/** Seite eines Materials: Titel, Beschreibung, Vorschau, strukturierte Daten und eine Zusammenfassung ohne Skript */
export function baueMaterialSeite(html, { material, eigenschaften, basis, lang }) {
  const t = materialTexte(material, eigenschaften, lang);
  const adresse = `${basis}/material/${material.id}`;
  const kanonisch = lang === 'en' ? `${adresse}?lang=en` : adresse;

  const produkt = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: t.name,
    description: t.beschreibung,
    url: kanonisch,
    inLanguage: lang,
    ...(t.kategorie ? { category: t.kategorie } : {}),
    ...(material.hersteller ? { manufacturer: { '@type': 'Organization', name: material.hersteller } } : {}),
    additionalProperty: t.zeilen.map(z => ({
      '@type': 'PropertyValue', name: z.name,
      ...(typeof z.roh === 'number' ? { value: z.roh, ...(z.einheit ? { unitText: z.einheit } : {}) } : { value: String(z.wert) })
    }))
  };
  const kopf = kopfAngaben({
    lang, titel: t.titel, beschreibung: t.beschreibung, kanonisch, typ: 'article',
    alternativen: { de: adresse, en: `${adresse}?lang=en`, 'x-default': adresse },
    extra: `<script type="application/ld+json">${jsonFuerSkript(produkt)}</script>`
  });
  const zeilen = t.zeilen.map(z => `<tr><th>${escapeHtml(z.name)}</th><td>${escapeHtml(z.wert)}${z.vermerk ? ` (${escapeHtml(z.vermerk)})` : ''}</td></tr>`).join('');
  const inhalt = `<h1>${escapeHtml(t.name)}</h1>`
    + `<p>${escapeHtml([t.kategorie, material.hersteller].filter(Boolean).join(' · '))}</p>`
    + (t.notiz ? `<p>${escapeHtml(t.notiz)}</p>` : '')
    + (zeilen ? `<table>${zeilen}</table>` : '')
    + `<p><a href="${escapeHtml(`${basis}/`)}">${escapeHtml(TITEL[lang])}</a></p>`;
  return setzeEin(ersetzeTitel(html, t.titel), kopf, inhalt, lang);
}

/** Für unbekannte oder nicht veröffentlichte Materialien: normale Seite, aber nicht für Suchmaschinen */
export function markiereNoindex(html) {
  return html.replace('</head>', '  <meta name="robots" content="noindex">\n</head>');
}

export function baueSitemap(basis, materialien) {
  const eintrag = (pfad) => `  <url><loc>${escapeHtml(basis + pfad)}</loc></url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + [eintrag('/'), ...materialien.map(m => eintrag(`/material/${m.id}`)), eintrag('/impressum'), eintrag('/datenschutz')].join('\n')
    + '\n</urlset>\n';
}

export function baueRobots(basis) {
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${basis}/sitemap.xml\n`;
}
