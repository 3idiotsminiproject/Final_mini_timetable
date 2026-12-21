// Generate buttons, generation info and timetable history.
function initTimetableHistory(db, solver, ui) {
  const $ = id => document.getElementById(id);
  const buttons = [$('btn-auto-generate'), $('btn-generate-another')];
  const modal = $('history-modal'), body = $('history-body');
  let records = [];

  async function api(url, method = 'GET', data) {
    const res = await fetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: data && JSON.stringify(data) });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Request failed');
    return json;
  }
  // Push unsaved edits first, so the server works on the same data as the screen.
  async function flush() {
    clearTimeout(db.syncTimeout);
    await api('/api/sync', 'POST', db.data);
  }
  const label = r => `#${r.generationNumber} · ${new Date(r.createdAt).toLocaleString()}`;
  const showInfo = r => { $('generation-info').textContent = r ? `Generation ${label(r)}` : ''; };
  function apply(record) {
    db.data.timetable = record.entries;
    db.saveLocal();
    ui.render();
    showInfo(record);
  }

  async function generate() {
    if (!window.confirm('Generate a new timetable? Fixed classes and free periods are kept.')) return;
    buttons.forEach(b => { b.disabled = true; });
    $('generation-loader').classList.add('active');
    try {
      await new Promise(done => setTimeout(done, 400));
      await flush();
      apply(await api('/api/generate', 'POST'));
      ui.showToast('New timetable generated successfully!', 'success');
    } catch (err) {
      ui.lastError = err.message;
      ui.showToast(err instanceof TypeError ? 'Server offline. Run "node server.js" to generate and save timetables.' : err.message, 'error');
    } finally {
      $('generation-loader').classList.remove('active');
      buttons.forEach(b => { b.disabled = false; });
    }
  }

  async function showHistory() {
    records = await api('/api/history');
    body.innerHTML = records.length ? records.map(r => `
      <div style="display:flex;gap:.75rem;align-items:center;padding:.5rem 0;">
        <input type="checkbox" value="${r.id}" aria-label="Select ${r.generationNumber}">
        <span style="flex:1;">${label(r)} (${r.entries.length} classes)</span>
        <button class="btn btn-secondary" data-action="view" data-id="${r.id}">View</button>
        <button class="btn btn-primary" data-action="restore" data-id="${r.id}">Restore</button>
      </div>`).join('') + '<div id="history-detail"></div>' : '<p>No saved timetables yet.</p>';
    modal.classList.add('active');
  }

  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  function slots(r) {
    const periods = db.getSettings().periods;
    return new Set(r.entries.map(e => {
      const p = periods.find(x => x.id === e.periodId);
      return [db.getBatchById(e.batchId)?.name, e.day, p?.label || p?.name || `Period ${e.periodId}`,
        db.getCourseById(e.courseId)?.code, db.getRoomById(e.roomId)?.name, db.getFacultyById(e.facultyId)?.name].map(esc).join(' | ');
    }));
  }
  const list = (title, items) => `<h4>${title}</h4>` + ([...items].sort().map(x => `<div style="font-size:.8rem;">${x}</div>`).join('') || '<p>None</p>');

  modal.addEventListener('click', async event => {
    const { action, id } = event.target.dataset;
    if (!action) return;
    const record = records.find(r => r.id === Number(id));
    try {
      if (action === 'close') modal.classList.remove('active');
      if (action === 'view') $('history-detail').innerHTML = list(label(record), slots(record));
      if (action === 'restore') {
        await flush();
        apply(await api(`/api/history/${id}/restore`, 'POST'));
        modal.classList.remove('active');
        ui.showToast('Timetable restored', 'success');
      }
      if (action === 'compare') {
        const picked = [...body.querySelectorAll('input:checked')].map(i => records.find(r => r.id === Number(i.value)));
        if (picked.length !== 2) return ui.showToast('Select exactly two timetables to compare.', 'warning');
        const [a, b] = picked.map(slots);
        $('history-detail').innerHTML = list(`Only in ${label(picked[0])}`, [...a].filter(x => !b.has(x)))
          + list(`Only in ${label(picked[1])}`, [...b].filter(x => !a.has(x)));
      }
      if (action === 'delete' && confirm('Delete all timetable history? The current timetable is kept.')) {
        await api('/api/history', 'DELETE');
        showInfo(null);
        await showHistory();
        ui.showToast('History deleted', 'info');
      }
    } catch (err) {
      ui.showToast(err.message, 'error');
    }
  });

  buttons.forEach(b => b.addEventListener('click', generate));
  $('btn-history').addEventListener('click', () => showHistory().catch(() => ui.showToast('History needs the server running.', 'error')));
  api('/api/history').then(h => showInfo(h[0])).catch(() => {});
}
