/* Application : état, helpers, onglets, identité, démarrage. */
window.App = (() => {
  /* Le widget vit dans une iframe sandboxée par Grist (sans
     allow-same-origin) : localStorage y lève une SecurityError qui
     tuait le module entier. Shim : essayer localStorage, sinon
     stockage en mémoire (l'identité ne survit alors pas au rechargement). */
  const store = (() => {
    try {
      const k = '__ige_probe__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return window.localStorage;
    } catch (e) {
      const m = {};
      return {
        getItem: k => (k in m ? m[k] : null),
        setItem: (k, v) => { m[k] = String(v); },
        removeItem: k => { delete m[k]; },
      };
    }
  })();
  const S = {
    user: store.getItem('ige-mig-user') || '',
    tab: 'revue',
    revue: { q: '', rub: '', dec: new Set(['à décider', 'ne pas migrer', 'ok pour migration', 'migré']), sel: null, page: 1 },
    docs: { q: '', ext: '', dl: '', dec: '', rub: '', sel: null },
  };
  const DECISIONS = ['à décider', 'ne pas migrer', 'ok pour migration', 'migré'];
  const DEC_COLOR = { 'à décider': 'var(--dec-ad)', 'ne pas migrer': 'var(--dec-nm)', 'ok pour migration': 'var(--dec-ok)', 'migré': 'var(--dec-mi)' };

  /* ---------- helpers ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  /* Date robuste : epoch secondes (convention grist-core, livrée par le
     build ancien), epoch millisecondes, ISO ou "AAAA-MM-JJ HH:MM:SS". */
  function toDate(v) {
    if (v == null || v === '' || v === 0) return null;
    if (typeof v === 'number') return new Date(v > 1e11 ? v : v * 1000);
    const s = String(v);
    if (/^\d{10,13}$/.test(s)) { const n = Number(s); return new Date(n > 1e11 ? n : n * 1000); }
    return new Date(s.replace(' ', 'T'));
  }
  function fmtDate(v) {
    if (!v) return '';
    const d = toDate(v);
    if (!d || isNaN(d)) return String(v);
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtWhen(v) {
    if (!v) return '';
    const d = toDate(v);
    if (!d || isNaN(d)) return String(v);
    return d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  const fmtSize = n => {
    n = Number(n) || 0;
    if (n > 1e6) return (n / 1e6).toFixed(1) + ' Mo';
    if (n > 1e3) return Math.round(n / 1e3) + ' ko';
    return n + ' o';
  };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
  }
  function banner(msg, isErr) {
    const el = document.getElementById('banner');
    if (!msg) { el.classList.add('hidden'); return; }
    el.textContent = msg;
    el.className = 'banner' + (isErr ? ' error' : '');
  }

  /* ---------- identité ---------- */
  function askWho() {
    document.getElementById('modal-who').classList.remove('hidden');
    const inp = document.getElementById('who-input');
    inp.value = S.user;
    inp.focus();
  }
  function saveWho() {
    const v = document.getElementById('who-input').value.trim();
    if (!v) { toast('Indiquez votre nom pour signer vos décisions.'); return; }
    S.user = v;
    store.setItem('ige-mig-user', v);
    document.getElementById('modal-who').classList.add('hidden');
    document.getElementById('who-name').textContent = v;
  }

  /* ---------- onglets ---------- */
  const renderers = {};
  function registerTab(name, fn) { renderers[name] = fn; }
  function safeRender(name) {
    try {
      renderers[name]();
    } catch (e) {
      banner('Erreur d’affichage (onglet ' + name + ') : ' + (e && e.message ? e.message : String(e)) + ' — ouvrez « Données brutes (debug) » en bas de page pour le diagnostic.', true);
      if (window.console) console.error(e);
    }
  }
  function setTab(name) {
    S.tab = name;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
    safeRender(name);
  }

  /* ---------- démarrage (protégé : un crash se voit dans le bandeau) ---------- */
  async function boot() {
    try {
      await bootInner();
    } catch (e) {
      banner('Erreur au démarrage du tableau de bord : ' + (e && e.message ? e.message : String(e)) +
        ' — ouvrez « Données brutes (debug) » en bas de page.', true);
      if (window.console) console.error(e);
    }
  }

  async function bootInner() {
    document.getElementById('who-name').textContent = S.user;
    document.getElementById('who-btn').addEventListener('click', askWho);
    document.getElementById('who-save').addEventListener('click', saveWho);
    document.getElementById('who-input').addEventListener('keydown', e => { if (e.key === 'Enter') saveWho(); });
    document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

    banner('Connexion à la base Grist…');
    try {
      await G.init(async (changed) => {
        if (S.tab === 'revue') safeRender('revue');
        if (S.tab === 'documents') safeRender('documents');
        if (S.tab === 'progres') safeRender('progres');
      });
      banner('');
    } catch (e) {
      banner('Impossible de charger les données Grist depuis cette page. Ouvrez ce widget depuis le document Grist « spip-drupal-staging ». (' + esc(String(e.message || e)) + ')', true);
      return;
    }
    if (!S.user) askWho();
    if (typeof Revue !== 'undefined') Revue.init();
    if (typeof DocsTab !== 'undefined') DocsTab.init();
    setTab('revue');
  }

  return { S, DECISIONS, DEC_COLOR, esc, norm, fmtDate, fmtWhen, fmtSize, debounce, toast, banner, askWho, saveWho, registerTab, setTab, boot, user: () => S.user };
})();

document.addEventListener('DOMContentLoaded', App.boot);
