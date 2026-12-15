/* Onglet Documents : revue des 872 fichiers. */
window.DocsTab = (() => {
  let artMap = {};   // id_article (string) -> article
  let rubMap = {};

  function init() {
    const el = id => document.getElementById(id);
    el('doc-q').addEventListener('input', App.debounce(() => { App.S.docs.q = el('doc-q').value; render(); }, 200));
    ['doc-ext', 'doc-dl', 'doc-dec', 'doc-rub'].forEach(id => el(id).addEventListener('change', () => {
      const map = { 'doc-ext': 'ext', 'doc-dl': 'dl', 'doc-dec': 'dec', 'doc-rub': 'rub' };
      App.S.docs[map[id]] = el(id).value;
      render();
    }));
    buildSelects();
    App.registerTab('documents', render);
  }

  function buildSelects() {
    const cache = G.cache();
    artMap = {};
    cache.Articles.forEach(a => artMap[String(a.id_article)] = a);
    rubMap = {};
    cache.Rubriques.forEach(r => rubMap[String(r.id_rubrique)] = r);
    const exts = [...new Set(cache.Documents.map(d => d.extension).filter(Boolean))].sort();
    document.getElementById('doc-ext').innerHTML = '<option value="">Toutes extensions</option>' +
      exts.map(e => `<option${App.S.docs.ext === e ? ' selected' : ''}>${App.esc(e)}</option>`).join('');
    document.getElementById('doc-dec').innerHTML = '<option value="">Décision : toutes</option>' +
      App.DECISIONS.map(v => `<option${App.S.docs.dec === v ? ' selected' : ''}>${App.esc(v)}</option>`).join('');
    const rubs = [...new Set(cache.Documents_Liens.filter(l => l.objet === 'article').map(l => {
      const a = artMap[String(l.id_objet)];
      return a ? String(a.id_rubrique) : null;
    }).filter(Boolean))];
    const rubOpts = rubs.map(id => rubMap[id]).filter(Boolean)
      .sort((a, b) => String(a.chemin).localeCompare(String(b.chemin)));
    document.getElementById('doc-rub').innerHTML = '<option value="">Toutes sections</option>' +
      rubOpts.map(r => `<option value="${App.esc(r.id_rubrique)}"${App.S.docs.rub == String(r.id_rubrique) ? ' selected' : ''}>${App.esc(r.chemin || r.titre)}</option>`).join('');
  }

  function usage(d) {
    return G.cache().Documents_Liens.filter(l => String(l.id_document) === String(d.id_document) && l.objet === 'article')
      .map(l => artMap[String(l.id_objet)]).filter(Boolean);
  }

  function filtered() {
    const S = App.S.docs;
    const q = App.norm(S.q);
    return G.cache().Documents.filter(d => {
      if (S.ext && d.extension !== S.ext) return false;
      if (S.dl && (d.statut_download || '') !== S.dl) return false;
      if (S.dec && (d.decision || 'à décider') !== S.dec) return false;
      if (S.rub) {
        const us = usage(d);
        if (!us.some(a => String(a.id_rubrique) === S.rub)) return false;
      }
      if (q && !(App.norm(d.fichier).includes(q) || App.norm(d.titre).includes(q) || App.norm(d.alt).includes(q))) return false;
      return true;
    }).sort((a, b) => Number(b.id_document) - Number(a.id_document));
  }

  function render() {
    buildSelects();
    const list = filtered();
    document.getElementById('doc-count').textContent = `${list.length} document(s)`;
    const tb = document.getElementById('doc-tbody');
    tb.innerHTML = list.map(row).join('');
    tb.querySelectorAll('tr.row').forEach(tr => tr.addEventListener('click', () => selectRow(tr.dataset.id)));
    tb.querySelectorAll('.mini').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      decide(b.dataset.id, b.dataset.v);
    }));
    renderDetail(App.S.docs.sel);
  }

  function row(d) {
    const dead = d.statut_download !== 'téléchargé';
    const dec = d.decision || 'à décider';
    const us = usage(d);
    return `<tr class="row ${String(App.S.docs.sel) === String(d.id) ? 'sel' : ''}" data-id="${d.id}">
      <td class="w-ext"><span class="ext">${App.esc(d.extension || '?')}</span></td>
      <td>${App.esc(d.fichier)}${d.decision_note ? ' <span title="note">📝</span>' : ''}</td>
      <td>${App.esc(d.titre || '')}</td>
      <td style="color:var(--muted)">${App.fmtSize(d.taille)}</td>
      <td>${dead ? '<span class="badge err">introuvable</span>' : '<span class="badge ok">en ligne</span>'}</td>
      <td>${us.length ? us.length : '—'}</td>
      <td><div class="dec-inline">${App.DECISIONS.map(v =>
        `<button class="mini" data-id="${d.id}" data-v="${App.esc(v)}" aria-pressed="${dec === v}" title="${App.esc(v)}"></button>`).join('')}
      </div></td>
    </tr>`;
  }

  function selectRow(idDocument) {
    App.S.docs.sel = String(idDocument);
    render();
  }

  function openByDocument(idDocument) {
    App.S.docs.sel = String(idDocument);
    App.S.docs.q = '';
    App.S.docs.ext = ''; App.S.docs.dl = ''; App.S.docs.dec = ''; App.S.docs.rub = '';
    document.getElementById('doc-q').value = '';
    App.setTab('documents');
  }

  function renderDetail(idDocument) {
    const el = document.getElementById('doc-detail');
    if (!idDocument) { el.innerHTML = ''; return; }
    const d = G.cache().Documents.find(x => String(x.id_document) === String(idDocument));
    if (!d) { el.innerHTML = ''; return; }
    const us = usage(d);
    const dead = d.statut_download !== 'téléchargé';
    const dec = d.decision || 'à décider';
    el.innerHTML = `
      <div class="inner">
        <div><b>Fichier</b> ${App.esc(d.fichier)}</div>
        <div><b>Extension / mode</b> ${App.esc(d.extension || '?')} · ${App.esc(d.mode || '')}</div>
        <div><b>Titre</b> ${App.esc(d.titre || '—')}</div>
        <div><b>Texte alternatif</b> ${App.esc(d.alt || '—')}</div>
        <div><b>Taille</b> ${App.fmtSize(d.taille)}${d.largeur ? ` · ${d.largeur}×${d.hauteur}px` : ''}</div>
        <div><b>Date</b> ${App.fmtDate(d.date)}</div>
        <div><b>Serveur</b> ${dead ? 'fichier introuvable (404)' : 'en ligne'}</div>
        ${d.decided_at ? `<div><b>Décidé le</b> ${App.fmtWhen(d.decided_at)}${d.decided_by ? ' par ' + App.esc(d.decided_by) : ''}</div>` : ''}
      </div>
      <div class="d-decision" style="margin-top:10px">
        <div class="btns">
          ${App.DECISIONS.map(v => `<button class="btn dec" data-v="${App.esc(v)}" aria-pressed="${dec === v}">${App.esc(v)}</button>`).join('')}
        </div>
        <div class="d-note">
          <textarea id="doc-note" placeholder="Note / justification…">${App.esc(d.decision_note || '')}</textarea>
          <button class="btn sm ghost" id="doc-note-save">Enregistrer la note</button>
        </div>
      </div>
      <div class="d-docs"><b style="font-size:.8rem;color:var(--muted)">UTILISÉ PAR (${us.length} article(s))</b>
        ${us.map(a => `<div class="docline" data-art="${App.esc(a.id_article)}">
          <span style="flex:1">${App.esc(a.titre || '(sans titre)')}</span>
          <span style="color:var(--muted)">${App.esc(rubMap[String(a.id_rubrique)]?.chemin || '')}</span>
        </div>`).join('') || '<div class="docline" style="color:var(--muted)">Aucun article lié (document isolé).</div>'}
      </div>
      ${!dead ? `<a href="${App.esc(d.url_source || '')}" target="_blank" rel="noopener">Ouvrir le fichier sur l’intranet ↗</a>` : ''}`;
    el.querySelectorAll('.btn.dec').forEach(b => b.addEventListener('click', () => decide(d.id, b.dataset.v)));
    el.querySelector('#doc-note-save').addEventListener('click', () => decide(d.id, undefined, el.querySelector('#doc-note').value));
    el.querySelectorAll('.docline[data-art]').forEach(n => n.addEventListener('click', () => {
      const a = artMap[n.dataset.art];
      if (!a) return;
      App.S.revue.sel = a.id;
      App.setTab('revue');
      Revue.render();
    }));
  }

  async function decide(rowId, decision, note) {
    if (!App.user()) { App.askWho(); return; }
    try {
      await G.setDecision('Documents', rowId, decision, note);
      App.toast('Décision enregistrée');
      render();
    } catch (e) {
      App.banner('Échec d’écriture : ' + (e.message || e), true);
    }
  }

  return { init, render, openByDocument };
})();
