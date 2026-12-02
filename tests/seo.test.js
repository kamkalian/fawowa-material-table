import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basisUrl, baueStartseite, baueMaterialSeite, baueSitemap, baueRobots, markiereNoindex, escapeHtml, sprache } from '../lib/seo.js';

const HTML = '<!DOCTYPE html>\n<html lang="de" data-theme="dark">\n<head>\n<title>Alt</title>\n</head>\n<body>\n<div id="app"></div>\n</body>\n</html>';
const EIGENSCHAFTEN = [
  { kurzwort: 'staerke', name: { de: 'Stärke', en: 'Thickness' }, typ: 'zahl' },
  { kurzwort: 'gewicht', name: { de: 'Flächengewicht', en: 'Area weight' }, typ: 'zahl' },
  { kurzwort: 'material', name: { de: 'Material', en: 'Material' }, typ: 'auswahl' }
];
const MATERIAL = {
  id: 12, name: { de: 'Böse <Platte> "x"', en: 'Evil sheet' }, hersteller: 'Firma & Co',
  kategorie: { slug: 'holz', name: { de: 'Holz', en: 'Wood' } }, notiz: { de: 'Eine </script> Notiz', en: null },
  werte: {
    staerke: { einheit: 'mm', vermerk: null, wert: 10 },
    gewicht: { einheit: 'kg/m²', vermerk: { de: 'ungeprüft', en: 'unverified' }, wert: 0.6 },
    material: { einheit: null, vermerk: null, wert: [{ de: 'PE (Polyethylen)', en: null }], optionIds: [1] }
  },
  links: []
};

test('Material-Seite: Titel, Beschreibung, Canonical und Vorschau stehen im Kopf, Werte in der Zusammenfassung', () => {
  const html = baueMaterialSeite(HTML, { material: MATERIAL, eigenschaften: EIGENSCHAFTEN, basis: 'https://x.example', lang: 'de' });
  assert.match(html, /<title>Böse &lt;Platte&gt; &quot;x&quot; – Materialdatenbank für Fahrradwagen Community<\/title>/);
  assert.match(html, /rel="canonical" href="https:\/\/x\.example\/material\/12"/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /Flächengewicht: 0,6 kg\/m² \(ungeprüft\)/);
  assert.match(html, /<noscript><h1>Böse/);
  assert.match(html, /hreflang="en" href="https:\/\/x\.example\/material\/12\?lang=en"/);
});

test('Material-Seite: nichts aus den Daten kann das HTML oder den JSON-Block aufbrechen', () => {
  const html = baueMaterialSeite(HTML, { material: MATERIAL, eigenschaften: EIGENSCHAFTEN, basis: 'https://x.example', lang: 'de' });
  assert.ok(!html.includes('<Platte>'));
  assert.ok(!html.includes('"x"</'));
  const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(block);
  assert.ok(!block[1].includes('<'));
  const json = JSON.parse(block[1]);
  assert.equal(json['@type'], 'Product');
  assert.equal(json.additionalProperty.find(p => p.name === 'Flächengewicht').value, 0.6);
  assert.equal(json.additionalProperty.find(p => p.name === 'Flächengewicht').unitText, 'kg/m²');
  assert.equal((html.match(/<\/script>/g) || []).length, 1); // nur der eigene Block
});

test('Material-Seite: englische Fassung und Sprache', () => {
  const html = baueMaterialSeite(HTML, { material: MATERIAL, eigenschaften: EIGENSCHAFTEN, basis: 'https://x.example', lang: 'en' });
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<title>Evil sheet – Materials database/);
  assert.match(html, /Area weight: 0\.6 kg\/m² \(unverified\)/);
  assert.match(html, /rel="canonical" href="https:\/\/x\.example\/material\/12\?lang=en"/);
  assert.equal(sprache('en'), 'en');
  assert.equal(sprache('fr'), 'de');
  assert.equal(sprache(['en']), 'de');
});

test('Startseite, Sitemap, robots.txt und noindex', () => {
  const start = baueStartseite(HTML, { basis: 'https://x.example', lang: 'de' });
  assert.match(start, /name="description"/);
  assert.match(start, /rel="canonical" href="https:\/\/x\.example\/"/);

  const sitemap = baueSitemap('https://x.example', [{ id: 3 }, { id: 12 }]);
  assert.match(sitemap, /<loc>https:\/\/x\.example\/material\/3<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/x\.example\/material\/12<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/x\.example\/<\/loc>/);

  const robots = baueRobots('https://x.example');
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Sitemap: https:\/\/x\.example\/sitemap\.xml/);

  assert.match(markiereNoindex(HTML), /name="robots" content="noindex"/);
  assert.equal(escapeHtml(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
});

test('Basis-Adresse: PUBLIC_URL hat Vorrang, ungültige Angaben und Hosts werden verworfen', () => {
  const req = (host, protocol = 'https') => ({ protocol, get: () => host });
  assert.equal(basisUrl(req('a.example'), { PUBLIC_URL: 'https://materials.example/' }), 'https://materials.example');
  assert.equal(basisUrl(req('a.example'), { PUBLIC_URL: 'javascript:alert(1)' }), 'https://a.example');
  assert.equal(basisUrl(req('a.example"><script>'), {}), 'http://localhost');
});
