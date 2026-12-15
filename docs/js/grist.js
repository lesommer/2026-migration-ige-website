/* Couche d'accès Grist : init, lecture des tables, écritures, identité.
   Durcissements :
   - formes d'enregistrements livrées par l'hôte (port du correctif DRAKKAR) :
     pick()/refOf()/numOr()/toModel()
   - chemin de données adaptatif : ce build ancien de l'hôte n'expose pas
     fetchTable/applyUserActions au niveau racine ; ils vivent dans
     grist.docApi (stub RPC GristDocAPI). Ordre de repli :
       lecture  : docApi.fetchTable -> grist.fetchTable -> REST (jeton)
       écriture : docApi.applyUserActions -> grist.applyUserActions -> getTable().updateRecords
   - démarrage étagé (statut live par table dans le bandeau debug),
     sonde d'accès getAccessToken, chien de garde 15 s
*/
window.G = (() => {
  const TABLES = ['Articles', 'Rubriques', 'Documents', 'Documents_Liens'];
  const DOCID_FALLBACK = 'iQ462oGK2Dkw3YGnd7ZF1u';  /* widget mono-document */
  const cache = {};
  const rawCache = {};
  const status = {};
  const readPathByTable = {};
  let writeOk = null;
  let pushCb = null;

  /* ---------- durcissement (port DRAKKAR) ---------- */
  const nrm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  function pick(row, key) {
    if (row == null) return null;
    if (key in row) return row[key];
    if (row.fields && key in row.fields) return row.fields[key];
    const want = nrm(key);
    const candidates = [];
    if (typeof row === 'object') {
      Object.keys(row).forEach(k => { if (k !== 'fields' && k !== 'id') candidates.push([k, row[k]]); });
      if (row.fields) Object.keys(row.fields).forEach(k => candidates.push([k, row.fields[k]]));
    }
    for (const [k, v] of candidates) if (nrm(k) === want) return v;
    return null;
  }
  function refOf(v, depth) {
    depth = depth || 0;
    if (depth > 6 || v == null || v === '' || v === 0) return 0;
    if (typeof v === 'number') return v > 0 ? Math.floor(v) : 0;
    if (typeof v === 'string') { const m = v.match(/\d+/); return m ? Math.floor(Number(m[0])) : 0; }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) if (typeof v[i] === 'number' && v[i] > 0) return Math.floor(v[i]);
      for (let j = 0; j < v.length; j++) { const r = refOf(v[j], depth + 1); if (r > 0) return r; }
      return 0;
    }
    if (typeof v === 'object') {
      if (v.id != null) return refOf(v.id, depth + 1);
      if (v.rowId != null) return refOf(v.rowId, depth + 1);
      return 0;
    }
    return 0;
  }
  const numOr = (v, fb) => { const n = Number(v); return isNaN(n) ? fb : n; };
  const strOr = (v, fb = '') => (v == null ? fb : String(v));
  const msg = e => (e && e.message ? e.message : String(e));

  /* DateTime : ce build ancien livre les dates en epoch SECONDES (format
     interne grist-core) via docApi.fetchTable. Normalisation vers ISO :
     - nombre / chaîne numérique 10-13 chiffres -> epoch s ou ms -> ISO
     - "AAAA-MM-JJ HH:MM:SS" -> "AAAA-MM-JJTHH:MM:SS"
     - ISO -> tel quel ; toute autre forme -> inchangée (jamais inventer) */
  const dtOr = v => {
    if (v == null || v === '' || v === 0) return '';
    if (typeof v === 'number') {
      const ms = v > 1e11 ? v : v * 1000;
      const d = new Date(ms);
      return isNaN(d.getTime()) ? String(v) : d.toISOString().slice(0, 19);
    }
    const s = String(v);
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s);
      const ms = n > 1e11 ? n : n * 1000;
      const d = new Date(ms);
      return isNaN(d.getTime()) ? s : d.toISOString().slice(0, 19);
    }
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s.replace(' ', 'T');
    return s;
  };

  /* colonnes consommées par les onglets, par table */
  const COLS = {
    Articles: {
      ids: ['id', 'id_article', 'id_rubrique', 'id_secteur'],
      nums: ['visites', 'nb_documents'],
      dts: ['date', 'date_modif', 'decided_at'],
      strs: ['titre', 'descriptif', 'texte', 'texte_html', 'statut',
             'rubrique_titre', 'lang', 'auteurs', 'nom_site', 'url_site', 'virtuel', 'url_source',
             'statut_migration', 'decision', 'decision_note', 'decided_by'],
    },
    Rubriques: {
      ids: ['id', 'id_rubrique', 'id_parent'],
      nums: ['profondeur', 'nb_articles', 'nb_publies'],
      dts: ['date'],
      strs: ['titre', 'descriptif', 'texte', 'statut', 'chemin', 'lang'],
    },
    Documents: {
      ids: ['id', 'id_document'],
      nums: ['taille', 'largeur', 'hauteur', 'nb_usages'],
      dts: ['date', 'decided_at'],
      strs: ['extension', 'titre', 'descriptif', 'fichier', 'mode', 'media', 'distant',
             'statut', 'credits', 'alt', 'url_source', 'chemin_local', 'statut_download',
             'decision', 'decision_note', 'decided_by'],
    },
    Documents_Liens: {
      ids: ['id', 'id_document', 'id_objet'],
      nums: [],
      strs: ['objet'],
    },
  };

  function toModel(table, r) {
    const spec = COLS[table];
    const m = {};
    for (const k of spec.ids) m[k] = refOf(pick(r, k));
    for (const k of spec.nums) m[k] = numOr(pick(r, k), null);
    for (const k of (spec.dts || [])) m[k] = dtOr(pick(r, k));
    for (const k of spec.strs) m[k] = strOr(pick(r, k));
    return m;
  }

  /* ---------- normalisation des formes livrées ---------- */
  function normalizeRows(rows) {
    if (!rows) return [];
    if (!Array.isArray(rows) && typeof rows === 'object') {
      if (rows.records && Array.isArray(rows.records)) return rows.records;
      /* format colonnes : {id: [..], col: [..]} */
      const first = rows.id || Object.values(rows)[0];
      if (Array.isArray(first)) {
        const keys = Object.keys(rows);
        const n = first.length;
        const out = [];
        for (let i = 0; i < n; i++) {
          const r = {};
          for (const k of keys) r[k] = rows[k][i];
          out.push(r);
        }
        return out;
      }
      return [rows];
    }
    return Array.isArray(rows) ? rows : [rows];
  }

  /* ---------- lecture : docApi (build ancien) -> fetchTable -> REST ---------- */
  async function fetchRows(t) {
    const errors = [];
    if (grist.docApi && typeof grist.docApi.fetchTable === 'function') {
      try {
        return { rows: normalizeRows(await grist.docApi.fetchTable(t)), path: 'docApi' };
      } catch (e) { errors.push('docApi: ' + msg(e)); }
    }
    if (typeof grist.fetchTable === 'function') {
      try {
        return { rows: normalizeRows(await grist.fetchTable(t)), path: 'fetchTable' };
      } catch (e) { errors.push('fetchTable: ' + msg(e)); }
    }
    try {
      const tok = await grist.getAccessToken();
      const at = (tok && (tok.accessToken || tok.token)) || '';
      const baseUrl = (tok && tok.baseUrl) || 'https://grist.numerique.gouv.fr/api';
      const docId = (tok && tok.docId) || DOCID_FALLBACK;
      const res = await fetch(baseUrl + '/docs/' + docId + '/tables/' + t + '/data',
        { headers: { Authorization: 'Bearer ' + at } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return { rows: normalizeRows(await res.json()), path: 'REST' };
    } catch (e) { errors.push('REST: ' + msg(e)); }
    throw new Error(errors.join(' | '));
  }

  /* ---------- écriture : docApi -> applyUserActions -> updateRecords ---------- */
  async function writeActions(actions, table, rowId, cols) {
    const errors = [];
    if (grist.docApi && typeof grist.docApi.applyUserActions === 'function') {
      try {
        const r = await grist.docApi.applyUserActions(actions);
        status.__write = 'ok via docApi';
        return r;
      } catch (e) { errors.push('docApi: ' + msg(e)); }
    }
    if (typeof grist.applyUserActions === 'function') {
      try {
        const r = await grist.applyUserActions(actions);
        status.__write = 'ok via applyUserActions';
        return r;
      } catch (e) { errors.push('applyUserActions: ' + msg(e)); }
    }
    try {
      const tb = grist.getTable(table);
      if (tb && typeof tb.updateRecords === 'function') {
        const r = await tb.updateRecords(cols, [rowId]);
        status.__write = 'ok via getTable().updateRecords';
        return r;
      }
      errors.push('getTable: pas de updateRecords');
    } catch (e) { errors.push('getTable: ' + msg(e)); }
    throw new Error(errors.join(' | '));
  }

  /* ---------- vue debug : statut live + donnees brutes ---------- */
  function setTableStatus(t, s) { status[t] = s; renderDebug(); }
  function renderDebug() {
    const pre = document.getElementById('dbg-pre');
    if (!pre) return;
    const lines = ['— État de chargement —'];
    for (const t of TABLES) lines.push(t + ' : ' + (status[t] || 'non démarré'));
    lines.push('accès complet : ' + (status.__access || 'inconnu'));
    lines.push('écriture : ' + (status.__write || 'pas encore testée'));
    for (const t of TABLES) {
      const raw = rawCache[t];
      if (!raw) { lines.push('', t + ' : aucune donnée reçue'); continue; }
      if (!raw.length) { lines.push('', t + ' : 0 ligne'); continue; }
      const first = raw[0];
      const keys = (first && typeof first === 'object') ? Object.keys(first).join(', ') : '?';
      const fields = first && first.fields ? '\n  fields: ' + Object.keys(first.fields).join(', ') : '';
      let snippet = JSON.stringify(raw.slice(0, 3), null, 1);
      if (snippet.length > 1100) snippet = snippet.slice(0, 1100) + '…';
      lines.push('', t + ' (' + raw.length + ' lignes, via ' + (readPathByTable[t] || '?') + ') — clés de la 1re ligne: ' + keys + fields, snippet);
    }
    pre.textContent = lines.join('\n');
  }

  /* ---------- cycle de vie ---------- */
  async function init(onPush) {
    pushCb = onPush;
    TABLES.forEach(t => { cache[t] = cache[t] || []; rawCache[t] = rawCache[t] || []; status[t] = 'en attente…'; });
    renderDebug();
    grist.ready({ requiredAccess: 'full' });
    grist.onRecords(debounce(async () => {
      try {
        await loadTable('Articles');
        setTableStatus('Articles', cache.Articles.length + ' ligne(s) ✓ (maj temps réel via ' + (readPathByTable.Articles || '?') + ')');
        if (pushCb) pushCb('Articles');
      } catch (e) {
        App.banner('Mise à jour Grist en échec : ' + msg(e), true);
      }
    }, 300));
    try {
      const tok = await grist.getAccessToken();
      status.__access = (tok && (tok.accessToken || tok.token)) ? 'accordé ✓ (token obtenu)' : 'réponse sans token';
    } catch (e) {
      status.__access = 'EN ÉCHEC — ' + msg(e);
    }
    renderDebug();
    const watchdog = setTimeout(() => {
      const pending = TABLES.filter(t => String(status[t] || '').indexOf('✓') < 0);
      if (pending.length) {
        App.banner('Canal de données Grist sans réponse pour : ' + pending.join(', ') +
          '. Si une demande d’accès complet apparaît en haut du widget, cliquez « Autoriser » ; sinon ouvrez « Données brutes (debug) » en bas de page.', true);
      }
    }, 15000);
    await Promise.all(TABLES.map(async t => {
      setTableStatus(t, 'chargement…');
      try {
        await loadTable(t);
        setTableStatus(t, cache[t].length + ' ligne(s) ✓ via ' + (readPathByTable[t] || '?'));
      } catch (e) {
        setTableStatus(t, 'ERREUR — ' + msg(e));
      }
      if (pushCb) pushCb(t);
    }));
    clearTimeout(watchdog);
    const failed = TABLES.filter(t => String(status[t] || '').indexOf('ERREUR') === 0);
    if (failed.length) {
      App.banner('Tables en échec : ' + failed.join(', ') + ' — détail dans « Données brutes (debug) ».', true);
    }
    renderDebug();
    return cache;
  }

  async function loadTable(t) {
    const { rows, path } = await fetchRows(t);
    readPathByTable[t] = path;
    rawCache[t] = rows;
    cache[t] = rows.map(r => toModel(t, r));
    return cache[t];
  }

  async function refreshAll() {
    await Promise.all(TABLES.map(loadTable));
    renderDebug();
    return cache;
  }

  async function setDecision(table, rowId, decision, note) {
    if (writeOk === false) throw new Error('Édition non autorisée (consultation seule)');
    const cols = { decided_at: [nowISO()], decided_by: [App.user() || ''] };
    if (decision !== undefined) cols.decision = [decision];
    if (note !== undefined) cols.decision_note = [note];
    const actions = [['BulkUpdateRecord', table, [rowId], cols]];
    try {
      await writeActions(actions, table, rowId, cols);
      writeOk = true;
      renderDebug();
      const rec = cache[table].find(r => r.id === rowId);
      if (rec) {
        if (decision !== undefined) rec.decision = decision;
        rec.decided_at = cols.decided_at[0]; rec.decided_by = cols.decided_by[0];
        if (note !== undefined) rec.decision_note = note;
      }
    } catch (e) {
      writeOk = false;
      throw e;
    }
  }

  const nowISO = () => new Date().toISOString().slice(0, 19);

  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  return { init, loadTable, refreshAll, setDecision, cache: () => cache };
})();
