import '../style.css';
import { mount } from 'svelte';
import App from './App.svelte';
import Datenschutz from './Datenschutz.svelte';
import Impressum from './Impressum.svelte';

const savedTheme = (() => {
  try { return localStorage.getItem('theme'); } catch { return null; }
})();
document.documentElement.dataset.theme = savedTheme === 'light' ? 'light' : 'dark';

// Datenschutzerklärung und Impressum sind eigene, kleine Seiten ohne Daten aus der Datenbank
const pfad = location.pathname.replace(/\/+$/, '');

// Eigene Adresse eines Materials (/material/12): die Tabelle öffnet das Detailfenster über ?m=12
const materialAdresse = /^\/material\/(\d{1,9})$/.exec(pfad);
if (materialAdresse) {
  const lang = new URLSearchParams(location.search).get('lang');
  history.replaceState(null, '', `/?m=${materialAdresse[1]}${lang ? `&lang=${encodeURIComponent(lang)}` : ''}`);
}
const seite = pfad === '/datenschutz' ? Datenschutz : pfad === '/impressum' ? Impressum : App;
mount(seite, { target: document.getElementById('app') });
