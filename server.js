import express from 'express';
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { listKategorien, listEigenschaften, listMaterialien, getMaterial } from './lib/daten.js';
import { Speicher } from './lib/speicher.js';
import { Git } from './lib/git.js';
import { registerAdminRoutes } from './lib/admin-routes.js';
import { registerMeldungRoutes } from './lib/meldungen-routes.js';
import { adminPfad } from './lib/pfade.js';
import { pruefeAlleLinks } from './lib/linkpruefung.js';
import { sicherheitsHeader, fehlerAntwort } from './lib/sicherheit.js';
import { basisUrl, sprache, baueStartseite, baueMaterialSeite, markiereNoindex, baueSitemap, baueRobots } from './lib/seo.js';
import { Begrenzung } from './lib/spam.js';
import { ladeUnterstuetzung, ladePoweredBy, ladeHauptseite, oeffentlicheAngaben, verarbeiteWebhook, uebernehmeLokaleUnterstuetzer } from './lib/unterstuetzung.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Umgebungsvariablen aus .env laden (z. B. ADMIN_PASSWORD_HASH). Bestehende Variablen bleiben unverändert.
const ENV_PATH = join(__dirname, '.env');
if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);

const app = express();
const PORT = process.env.PORT || 3456;
const PRODUCTION = process.env.NODE_ENV === 'production';
const ADMIN_PFAD = adminPfad();

// Hinter Caddy: die Adresse des Besuchers kommt aus X-Forwarded-For (nur die erste Station wird vertraut).
// Der Container veröffentlicht keinen Port, erreichbar ist er nur über Caddy.
app.set('trust proxy', 1);
app.disable('x-powered-by');
// Einfacher Parser für Adressparameter (Node-eigen statt "qs"): die Anwendung braucht keine verschachtelten Parameter
app.set('query parser', 'simple');
app.use(sicherheitsHeader);
app.use(express.json({ limit: '50kb' }));

// Gebaute Oberfläche (nur im Betrieb; in der Entwicklung liefert Vite sie aus)
if (PRODUCTION) {
  // Der Admin-Bereich liegt unter eigenem Pfad (ADMIN_PFAD); die Adresse /admin gibt es nicht
  app.use((req, res, next) => {
    if (['/admin', '/admin/', '/admin.html'].includes(req.path)) return res.status(404).type('text/plain').send('Not found');
    next();
  });
  // index: false, damit die Startseite unten mit Beschreibung und Vorschau-Angaben ausgeliefert wird
  app.use(express.static(join(__dirname, 'dist'), { index: false }));
}

// --- Daten: Dateien im Git-Verzeichnis (siehe lib/speicher.js) ---
const DATEN_DIR = process.env.DATEN_DIR || join(__dirname, 'data', 'repo');
const LOKAL_DIR = process.env.LOKAL_DIR || join(__dirname, 'data', 'lokal');

let git = null;
try {
  git = new Git({
    verzeichnis: DATEN_DIR,
    remote: process.env.DATEN_REPO,
    zweig: process.env.DATEN_ZWEIG || 'main',
    schluessel: process.env.DATEN_SCHLUESSEL,
    bekannteHosts: process.env.DATEN_KNOWN_HOSTS,
    autor: { name: process.env.GIT_AUTOR_NAME, email: process.env.GIT_AUTOR_EMAIL }
  });
  git.bereitstellen();
} catch (e) {
  if (process.env.DATEN_REPO) {
    console.error('Das Daten-Repository konnte nicht eingerichtet werden:', e.message);
    process.exit(1);
  }
  console.warn('git ist nicht verfügbar, die Daten werden ohne Versionsverwaltung gespeichert:', e.message);
  git = null;
}

const speicher = new Speicher({ verzeichnis: DATEN_DIR, git, lokal: LOKAL_DIR });
const geladen = speicher.laden();
if (geladen.fehler.length) {
  console.error(`Beim Laden der Daten gab es ${geladen.fehler.length} Fehler (betroffene Dateien werden übersprungen):`);
  for (const f of geladen.fehler) console.error(`  ${f.datei}: ${f.text}`);
}
console.log(`Daten geladen: ${speicher.materialien.length} Materialien aus ${DATEN_DIR}`);
// Unterstützer lagen früher nur lokal: einmalig ins Daten-Repo übernehmen (die Beträge bleiben lokal)
try {
  const uebernommen = uebernehmeLokaleUnterstuetzer(speicher);
  if (uebernommen) console.log(`${uebernommen} Unterstützer ins Daten-Repo übernommen`);
} catch (e) {
  console.error('Unterstützer konnten nicht ins Daten-Repo übernommen werden:', e.message);
}
git?.sendenPlanen(5000); // Änderungen, die noch nicht im Repo sind, werden nach dem Start gesendet

// --- Öffentliche API (nur lesend, veröffentlichte Daten) ---

app.get('/api/v2/kategorien', (req, res) => {
  try { res.json(listKategorien(speicher)); }
  catch (e) { res.status(500).json({ error: 'Failed to read categories' }); }
});

app.get('/api/v2/eigenschaften', (req, res) => {
  try { res.json(listEigenschaften(speicher)); }
  catch (e) { res.status(500).json({ error: 'Failed to read properties' }); }
});

app.get('/api/v2/materialien', (req, res) => {
  try { res.json(listMaterialien(speicher)); }
  catch (e) { res.status(500).json({ error: 'Failed to read materials' }); }
});

app.get('/api/v2/materialien/:id', (req, res) => {
  try {
    const m = getMaterial(speicher, req.params.id);
    if (!m) return res.status(404).json({ error: 'Not found' });
    res.json(m);
  } catch (e) { res.status(500).json({ error: 'Failed to read material' }); }
});

// Einstellungen, die die Oberfläche braucht (Adresse des Admin-Bereichs für den dezenten Link)
const UNTERSTUETZUNG = ladeUnterstuetzung();
const POWERED_BY = ladePoweredBy();
const HAUPTSEITE_URL = ladeHauptseite();
// Angaben zum Betreiber für die Datenschutzerklärung; in der .env steht \n für einen Zeilenumbruch
const BETREIBER = (process.env.OPERATOR || '').replace(/\\n/g, '\n').trim().slice(0, 800) || null;
// Name der verantwortlichen Person (Impressum, § 18 Abs. 2 MStV); ohne Angabe wird sie aus den Angaben zum Betreiber abgeleitet
const BETREIBER_PERSON = (process.env.OPERATOR_PERSON || '').trim().slice(0, 200) || null;

// Gesundheitsprüfung für die Hauptseite und den Docker-Healthcheck (jedes Tool bietet GET /api/health, siehe design_rules.md der Hauptseite)
app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true });
});

app.get('/api/v2/einstellungen', (req, res) => {
  res.json({ hauptseiteUrl: HAUPTSEITE_URL, adminPfad: ADMIN_PFAD, unterstuetzung: oeffentlicheAngaben(speicher, UNTERSTUETZUNG), poweredBy: POWERED_BY, betreiber: BETREIBER, betreiberPerson: BETREIBER_PERSON });
});

// Ko-fi meldet hier neue Zuwendungen (nur mit KOFI_VERIFICATION_TOKEN in der .env). Gespeichert wird nur der Betrag.
const kofiBegrenzung = new Begrenzung({ max: 120, fensterMs: 60 * 60 * 1000 }); // großzügig: Ko-fi sendet selten, Ausfälle werden wiederholt
app.post('/api/v2/kofi', express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
  if (!UNTERSTUETZUNG.webhook) return res.status(404).json({ error: 'Not found' });
  if (!kofiBegrenzung.erlaubt(req.ip)) return res.status(429).json({ error: 'Too many requests' });
  kofiBegrenzung.zaehle(req.ip);
  const ergebnis = verarbeiteWebhook(speicher, req.body, { token: process.env.KOFI_VERIFICATION_TOKEN?.trim(), waehrung: UNTERSTUETZUNG.waehrung, wiederkehrendMonate: UNTERSTUETZUNG.wiederkehrendMonate });
  // Nur das Ergebnis wird protokolliert, keine Daten der Spender
  console.log(`Ko-fi-Meldung: ${ergebnis}`);
  if (ergebnis === 'ungueltig') return res.status(403).json({ error: 'Forbidden' });
  res.json({ ok: true });
});

// Fehlermeldungen und Vorschläge von Besuchern (ohne Konto, mit Spam-Schutz)
registerMeldungRoutes(app, speicher);

// --- Admin-Bereich: Login und Bearbeiten ---
registerAdminRoutes(app, speicher, { unterstuetzung: UNTERSTUETZUNG });

// Admin-Oberfläche: im Betrieb unter ADMIN_PFAD, in der Entwicklung liefert Vite sie unter demselben Pfad aus
app.get(ADMIN_PFAD, (req, res, next) => {
  if (!PRODUCTION) return next();
  res.sendFile(join(__dirname, 'dist', 'admin.html'));
});

// Unbekannte Adressen unter /api sind ein Fehler, keine Seite
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Suchmaschinen: robots.txt und Sitemap
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(baueRobots(basisUrl(req)));
});
app.get('/sitemap.xml', (req, res) => {
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(baueSitemap(basisUrl(req), listMaterialien(speicher)));
});

// Die gebaute index.html wird einmal gelesen; für jede Adresse werden Titel, Beschreibung und Vorschau-Angaben eingesetzt
let indexHtml = null;
const holeIndex = () => (indexHtml ??= readFileSync(join(__dirname, 'dist', 'index.html'), 'utf8'));

// Eigene Adresse je Material (/material/12) zum Teilen; alte Links (/?m=12) bekommen dieselben Angaben
function materialAusAnfrage(req) {
  const treffer = /^\/material\/(\d{1,9})\/?$/.exec(req.path);
  const id = treffer ? treffer[1] : (req.path === '/' && /^\d{1,9}$/.test(req.query.m ?? '') ? req.query.m : null);
  return { id, istMaterialAdresse: !!treffer };
}

// Startseite für alle übrigen Adressen
app.get('*', (req, res) => {
  if (!PRODUCTION) return res.json({ message: 'Use Vite dev server at http://localhost:5173' });
  const lang = sprache(req.query.lang);
  const basis = basisUrl(req);
  const { id, istMaterialAdresse } = materialAusAnfrage(req);
  res.set('Cache-Control', 'no-cache');
  if (id) {
    const material = getMaterial(speicher, id);
    if (material) return res.type('html').send(baueMaterialSeite(holeIndex(), { material, eigenschaften: listEigenschaften(speicher), basis, lang }));
    // Unbekanntes oder nicht veröffentlichtes Material: die Seite lädt, zeigt aber nichts an und soll nicht gelistet werden
    return res.status(istMaterialAdresse ? 404 : 200).type('html').send(markiereNoindex(holeIndex()));
  }
  if (req.path === '/') return res.type('html').send(baueStartseite(holeIndex(), { basis, lang }));
  res.type('html').send(holeIndex());
});

// Fehler als JSON, ohne Interna
app.use(fehlerAntwort);

const server = app.listen(PORT, () => {
  console.log(`API server running on http://localhost:${PORT} (Admin-Bereich: ${ADMIN_PFAD})`);
});

// Im Betrieb prüft der Server die Links täglich (erste Prüfung kurz nach dem Start)
if (PRODUCTION) {
  const pruefen = () => pruefeAlleLinks(speicher).catch(e => console.error('Link-Prüfung fehlgeschlagen:', e.message));
  setTimeout(pruefen, 60 * 1000).unref();
  setInterval(pruefen, 24 * 60 * 60 * 1000).unref();
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} ist schon belegt. Läuft noch eine ältere Instanz dieser Anwendung? Bitte beenden und neu starten.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
