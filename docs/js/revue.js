/* Onglet Revue : navigation des articles + décision. */
window.Revue = (() => {
  const PAGE = 60;
  let rubMap = {};

  function init() {
    const S = App.S;
    const el = id => document.getElementById(id);
    el('revue-q').addEventListener('input', App.debounce(() => { S.revue.q = el('revue-q').value; S.revue.page = 1; render(); }, 200));
    el('revue-rub').addEventListener('change', () => { S.revue.rub = el('revue-rub').value; S.revue.page = 1; render(); });
    buildChips();
    buildRubSelect();
    document.addEventListener('keydown', e => {
      if (App.S.tab !== 'revue' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    });
    document.getElementById('revue-list').addEventListener('click', e => {
      const c = e.target.closest('.card');
      if (c) select(Number(c.dataset.id));
    });
    App.registerTab('revue', render);
  }

  function buildChips() {
    const wrap = document.getElementById('revue-chips');
    wrap.innerHTML = '';
    App.DECISIONS.forEach(d => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.style.setProperty('--chip-color', App.DEC_COLOR[d]);
      b.dataset.on = App.S.revue.dec.has(d) ? '1' : '0';
      b.innerHTML = `<span class="dot"></span><span class="chip-label">${App.esc(d)}</span>`;
      b.addEventListener('click', () => {
        const set = App.S.revue.dec;
        set.has(d) ? set.delete(d) : set.add(d);
        b.dataset.on = set.has(d) ? '1' : '0';
        App.S.revue.page = 1;
        render();
      });
      wrap.appendChild(b);
    });
  }

  function buildRubSelect() {
    const sel = document.getElementById('revue-rub');
    rubMap = {};
    G.cache().Rubriques.forEach(r => rubMap[String(r.id_rubrique)] = r);
    const sorted = [...G.cache().Rubriques].sort((a, b) => String(a.chemin || '').localeCompare(String(b.chemin || '')));
    sel.innerHTML = '<option value="">Toutes les sections</option>' + sorted.map(r =>
      `<option value="${App.esc(r.id_rubrique)}">${'&nbsp;'.repeat(2 * (r.profondeur || 0))}${App.esc(r.chemin || r.titre)}</option>`).join('');
    sel.value = App.S.revue.rub;
  }

  function filtered() {
    const S = App.S.revue;
    const q = App.norm(S.q);
    return G.cache().Articles.filter(a =>
      S.dec.has(a.decision || 'à décider') &&
      (!S.rub || String(a.id_rubrique) === S.rub) &&
      (!q || App.norm(a.titre).includes(q) || App.norm(a.descriptif).includes(q))
    ).sort((a, b) => Number(b.id_article) - Number(a.id_article));
  }

  function render() {
    if (!G.cache().Rubriques) return;
    const list = filtered();
    const S = App.S.revue;
    const slice = list.slice(0, S.page * PAGE);
    const counts = {};
    G.cache().Articles.forEach(a => { const d = a.decision || 'à décider'; counts[d] = (counts[d] || 0) + 1; });
    document.getElementById('revue-count').textContent = `${list.length} article(s)`;
    const wrap = document.getElementById('revue-list');
    wrap.innerHTML = slice.map(card).join('') +
      (list.length > slice.length ? `<div class="more" id="revue-more">Afficher plus (${list.length - slice.length} restants)</div>` : '');
    const more = document.getElementById('revue-more');
    if (more) more.addEventListener('click', () => { S.page++; render(); });
    if (S.sel && !list.some(a => a.id === S.sel) && S.sel != null) { /* garder la sélection même hors filtre */ }
    if (S.sel) renderDetail(S.sel);
    else document.getElementById('revue-detail').innerHTML = '<div class="empty">Sélectionnez un article dans la liste.</div>';
  }

  function card(a) {
    const d = a.decision || 'à décider';
    const rub = rubMap[String(a.id_rubrique)];
    return `<div class="card ${App.S.revue.sel === a.id ? 'sel' : ''}" data-id="${a.id}" style="border-left-color:${App.DEC_COLOR[d]}">
      <h4>${App.esc(a.titre) || '<i>sans titre</i>'}</h4>
      <div class="meta">
        <span class="badge" style="background:${App.DEC_COLOR[d]}">${App.esc(d)}</span>
        ${rub ? `<span>${App.esc(rub.chemin || rub.titre)}</span>` : ''}
        <span>${App.fmtDate(a.date)}</span>
        ${a.nb_documents ? `<span>📎 ${a.nb_documents}</span>` : ''}
        ${a.statut !== 'publie' ? `<span class="badge err">${App.esc(a.statut || '')}</span>` : ''}
      </div>
    </div>`;
  }

  function renderDetail(rowId) {
    const a = G.cache().Articles.find(r => r.id === rowId);
    if (!a) return;
    const d = a.decision || 'à décider';
    const rub = rubMap[String(a.id_rubrique)];
    const liens = G.cache().Documents_Liens.filter(l => l.objet === 'article' && String(l.id_objet) === String(a.id_article));
    const docIds = new Set(liens.map(l => String(l.id_document)));
    const docs = G.cache().Documents.filter(doc => docIds.has(String(doc.id_document)));
    const el = document.getElementById('revue-detail');
    el.innerHTML = `
      <div class="d-head">
        <h2>${App.esc(a.titre) || '<i>sans titre</i>'}</h2>
        <a class="d-src" href="${App.esc(a.url_source || '')}" target="_blank" rel="noopener">source ↗</a>
      </div>
      <div class="d-meta">
        <div><b>Section</b>${App.esc(rub ? (rub.chemin || rub.titre) : a.rubrique_titre || '')}</div>
        <div><b>Date</b>${App.fmtDate(a.date)}</div>
        <div><b>Auteurs</b>${App.esc(a.auteurs || '—')}</div>
        <div><b>Statut SPIP</b>${App.esc(a.statut || '')}${a.visites ? ' · ' + a.visites + ' visites' : ''}</div>
        <div><b>Id</b>article ${App.esc(a.id_article)}</div>
        ${a.decided_at ? `<div><b>Décidé le</b>${App.fmtWhen(a.decided_at)}${a.decided_by ? ' par ' + App.esc(a.decided_by) : ''}</div>` : ''}
      </div>
      <div class="d-decision">
        <div class="btns">
          ${App.DECISIONS.map(v => `<button class="btn dec" data-v="${App.esc(v)}" aria-pressed="${d === v}">${App.esc(v)}</button>`).join('')}
        </div>
        <div class="d-note">
          <textarea id="d-note" placeholder="Note / justification…">${App.esc(a.decision_note || '')}</textarea>
          <button class="btn sm ghost" id="d-note-save">Enregistrer la note</button>
        </div>
      </div>
      <div class="frame-wrap">
        ${a.texte_html
          ? `<iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${App.esc(srcdoc(a.texte_html))}"></iframe>`
          : `<pre class="rawtext">${App.esc((a.texte || '').slice(0, 4000)) || '— pas de contenu —'}
${a.texte ? (a.texte.length > 4000 ? '…' : '') : ''}</pre>`}
      </div>
      ${a.texte_html ? '<label style="font-size:.75rem;color:var(--muted)"><input type="checkbox" id="d-raw"> afficher le balisage SPIP brut</label><pre class="rawtext hidden" id="d-rawpre"></pre>' : ''}
      ${docs.length ? `<div class="d-docs"><b style="font-size:.8rem;color:var(--muted)">DOCUMENTS LIÉS (${docs.length})</b>
        ${docs.map(docLine).join('')}</div>` : ''}
      <div class="d-nav">
        <button class="btn ghost" id="d-prev">← Précédent</button>
        <button class="btn ghost" id="d-next">Suivant →</button>
      </div>`;
    el.querySelectorAll('.btn.dec').forEach(b => b.addEventListener('click', () => decide(a.id, b.dataset.v)));
    el.querySelector('#d-note-save').addEventListener('click', () => decide(a.id, undefined, el.querySelector('#d-note').value));
    el.querySelector('#d-prev').addEventListener('click', () => step(-1));
    el.querySelector('#d-next').addEventListener('click', () => step(1));
    const raw = el.querySelector('#d-raw');
    if (raw) raw.addEventListener('change', () => {
      const pre = el.querySelector('#d-rawpre');
      if (raw.checked) { pre.textContent = a.texte || ''; pre.classList.remove('hidden'); }
      else pre.classList.add('hidden');
    });
    el.querySelectorAll('.docline[data-doc]').forEach(n => n.addEventListener('click', () =>
      DocsTab.openByDocument(n.dataset.doc)));
  }

  function docLine(doc) {
    const dead = doc.statut_download !== 'téléchargé';
    return `<div class="docline" data-doc="${App.esc(doc.id_document)}">
      <span class="ext">${App.esc(doc.extension || '?')}</span>
      <span style="flex:1">${App.esc(doc.titre || doc.fichier)}</span>
      ${dead ? '<span class="badge err">fichier introuvable</span>' : `<a href="${App.esc(doc.url_source || '')}" target="_blank" rel="noopener" onclick="event.stopPropagation()">ouvrir ↗</a>`}
      <span style="color:var(--muted)">${App.fmtSize(doc.taille)}</span>
    </div>`;
  }

  const srcdoc = html => `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank">
    <style>body{font:15px/1.65 system-ui,sans-serif;color:#222;padding:14px;margin:0;overflow-wrap:break-word}
    img{max-width:100%;height:auto}a{color:#005b87}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px}
    blockquote{border-left:3px solid #ccc;margin:8px 0;padding:4px 12px;color:#555}</style></head>
    <body>${html}</body></html>`;

  function select(rowId) {
    App.S.revue.sel = rowId;
    document.querySelectorAll('#revue-list .card').forEach(c => c.classList.toggle('sel', Number(c.dataset.id) === rowId));
    renderDetail(rowId);
  }

  function step(delta) {
    const list = filtered();
    const S = App.S.revue;
    if (!list.length) return;
    let i = list.findIndex(a => a.id === S.sel);
    i = i < 0 ? 0 : Math.min(list.length - 1, Math.max(0, i + delta));
    S.sel = list[i].id;
    if (i >= S.page * PAGE) S.page = Math.floor(i / PAGE) + 1;
    render();
    const selEl = document.querySelector(`#revue-list .card[data-id="${S.sel}"]`);
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });
  }

  async function decide(rowId, decision, note) {
    if (!App.user()) { App.askWho(); return; }
    const a = G.cache().Articles.find(r => r.id === rowId);
    try {
      await G.setDecision('Articles', rowId, decision, note);
      if (decision !== undefined) App.toast(`« ${a.titre ? a.titre.slice(0, 40) : 'article'} » → ${decision}`);
      else App.toast('Note enregistrée');
      render();
    } catch (e) {
      App.banner('Échec d’écriture : ' + (e.message || e) + ' — vérifiez que l’accès complet est autorisé (bouton dans Grist).', true);
    }
  }

  return { init, render, select, step };
})();
