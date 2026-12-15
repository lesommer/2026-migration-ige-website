/* Couche d'accès Grist : init, lecture des tables, écritures, identité. */
window.G = (() => {
  const TABLES = ['Articles', 'Rubriques', 'Documents', 'Documents_Liens'];
  const cache = {};
  let writeOk = null;   // null=inconnu, true, false
  let pushCb = null;

  async function init(onPush) {
    pushCb = onPush;
    grist.ready({ requiredAccess: 'full' });
    grist.onRecords(debounce(async () => {
      await loadTable('Articles');
      if (pushCb) pushCb('Articles');
    }, 300));
    await Promise.all(TABLES.map(loadTable));
    return cache;
  }

  async function loadTable(t) {
    const rows = await grist.fetchTable(t);
    cache[t] = rows.map(r => Object.assign({}, r));
    return cache[t];
  }

  async function refreshAll() {
    await Promise.all(TABLES.map(loadTable));
    return cache;
  }

  async function setDecision(table, rowId, decision, note) {
    if (writeOk === false) throw new Error('Édition non autorisée (consultation seule)');
    const cols = { decided_at: [nowISO()], decided_by: [App.user() || ''] };
    if (decision !== undefined) cols.decision = [decision];
    if (note !== undefined) cols.decision_note = [note];
    try {
      await grist.applyUserActions([['BulkUpdateRecord', table, [rowId], cols]]);
      writeOk = true;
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
