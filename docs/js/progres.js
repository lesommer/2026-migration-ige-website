/* Onglet Progrès : vue d'ensemble, graphiques SVG maison. */
window.Progres = (() => {

  function counts(rows) {
    const c = { 'à décider': 0, 'ne pas migrer': 0, 'ok pour migration': 0, 'migré': 0 };
    rows.forEach(r => { const d = r.decision || 'à décider'; c[d] = (c[d] || 0) + 1; });
    return c;
  }

  function donut(c) {
    const total = Object.values(c).reduce((a, b) => a + b, 0) || 1;
    const R = 15.915;   /* circonférence = 100 */
    let off = 25;
    const segs = App.DECISIONS.filter(v => c[v] > 0).map(v => {
      const pct = c[v] / total * 100;
      const s = `<circle r="${R}" cx="21" cy="21" fill="transparent" stroke="${App.DEC_COLOR[v]}"
        stroke-width="5.5" stroke-dasharray="${pct.toFixed(2)} ${(100 - pct).toFixed(2)}" stroke-dashoffset="${off}"></circle>`;
      off -= pct;
      return s;
    }).join('');
    return `<svg viewBox="0 0 42 42" width="100%" style="max-width:120px">${segs}
      <text x="21" y="20" text-anchor="middle" font-size="7" font-weight="700" fill="#1d2733">${total}</text>
      <text x="21" y="26" text-anchor="middle" font-size="3.4" fill="#6b7787">total</text></svg>`;
  }

  function legend(c) {
    const total = Object.values(c).reduce((a, b) => a + b, 0) || 1;
    return `<div class="legend">${App.DECISIONS.map(v =>
      `<div class="l"><span class="sw" style="background:${App.DEC_COLOR[v]}"></span>${App.esc(v)}
       <span class="n">${c[v]} · ${(c[v] / total * 100).toFixed(0)}%</span></div>`).join('')}</div>`;
  }

  function render() {
    const cache = G.cache();
    const arts = cache.Articles, docs = cache.Documents;
    const ca = counts(arts), cd = counts(docs);
    const totalA = arts.length || 1;
    const decided = totalA - ca['à décider'];
    const dlv = docs.filter(d => d.statut_download === 'téléchargé').length;
    const dead = docs.length - dlv;

    const rubMap = {};
    cache.Rubriques.forEach(r => rubMap[String(r.id_rubrique)] = r);
    const byRoot = {};
    arts.forEach(a => {
      const root = rubMap[String(a.id_secteur)] || rubMap[String(a.id_rubrique)];
      const key = root ? (root.titre || 'Sans section') : 'Sans section';
      byRoot[key] = byRoot[key] || { 'à décider': 0, 'ne pas migrer': 0, 'ok pour migration': 0, 'migré': 0 };
      const d = a.decision || 'à décider';
      byRoot[key][d]++;
    });
    const roots = Object.entries(byRoot).sort((a, b) =>
      Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0));

    const recent = [...arts, ...docs.map(d => ({ ...d, _t: d.titre || d.fichier }))]
      .filter(r => r.decided_at)
      .sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)))
      .slice(0, 25);

    document.getElementById('progres-root').innerHTML = `
      <div class="kpis">
        <div class="kpi">
          <h3>Articles — décision</h3>
          <div style="display:flex;align-items:center;gap:14px">${donut(ca)}${legend(ca)}</div>
        </div>
        <div class="kpi">
          <h3>Avancement</h3>
          <div class="big">${Math.round(decided / totalA * 100)}%</div>
          <div style="color:var(--muted);font-size:.8rem">${decided} / ${totalA} articles avec décision ≠ « à décider »</div>
          <div class="legend"><div class="l"><span class="sw" style="background:var(--dec-ok)"></span>ok pour migration <span class="n">${ca['ok pour migration']}</span></div>
          <div class="l"><span class="sw" style="background:var(--dec-mi)"></span>migré <span class="n">${ca['migré']}</span></div></div>
        </div>
        <div class="kpi">
          <h3>Documents — décision</h3>
          <div style="display:flex;align-items:center;gap:14px">${donut(cd)}${legend(cd)}</div>
        </div>
        <div class="kpi">
          <h3>Santé des fichiers serveur</h3>
          <div class="big">${dlv}<span style="font-size:.9rem;color:var(--muted)">/${docs.length}</span></div>
          <div class="sbar" style="padding:0;box-shadow:none;background:none"><div class="track" style="margin:6px 0">
            <div class="seg" style="width:${dlv / (docs.length || 1) * 100}%;background:var(--dec-ok)"></div>
            <div class="seg" style="width:${dead / (docs.length || 1) * 100}%;background:var(--dec-nm)"></div>
          </div></div>
          <div style="font-size:.78rem;color:var(--muted)">${dlv} en ligne · ${dead} introuvables (404)</div>
        </div>
      </div>

      <h3 style="margin:4px 0 10px;font-size:.95rem">Progrès par section racine</h3>
      <div class="section-bars">
        ${roots.map(([name, c]) => {
          const tot = Object.values(c).reduce((a, b) => a + b, 0);
          return `<div class="sbar">
            <div class="top"><b>${App.esc(name)}</b><span style="color:var(--muted)">${tot} article(s)</span></div>
            <div class="track">${App.DECISIONS.filter(v => c[v] > 0).map(v =>
              `<div class="seg" style="width:${c[v] / tot * 100}%;background:${App.DEC_COLOR[v]}" title="${App.esc(v)}: ${c[v]}"></div>`).join('')}
            </div>
          </div>`;
        }).join('')}
      </div>

      <h3 style="margin:18px 0 8px;font-size:.95rem">Dernières décisions</h3>
      <table class="recent">
        <thead><tr><th>Quand</th><th>Qui</th><th>Décision</th><th>Contenu</th></tr></thead>
        <tbody>${recent.map(r => {
          const isArt = 'id_article' in r;
          return `<tr>
            <td style="white-space:nowrap">${App.fmtWhen(r.decided_at)}</td>
            <td>${App.esc(r.decided_by || '—')}</td>
            <td><span class="badge" style="background:${App.DEC_COLOR[r.decision || 'à décider']}">${App.esc(r.decision || '')}</span></td>
            <td>${isArt ? '📄 ' : '📎 '}${App.esc(String(r.titre || r.fichier || '(sans titre)').slice(0, 70))}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="4" style="color:var(--muted)">Aucune décision prise pour l’instant.</td></tr>'}</tbody>
      </table>`;
  }

  App.registerTab('progres', render);
  return { render };
})();
