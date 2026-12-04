// ===== CUSTOM PAGES: admin adds new tabs to the hamburger menu, each with its own columns and records =====
const PG = { icons: ['file', 'people', 'timeoff', 'clock', 'payroll', 'send', 'check', 'bell', 'portal', 'work'] };
const PG_ACCESS = { all: 'Everyone', hr: 'Admin and HR', admin: 'Admin only' };
const colsToText = cols => (cols || []).map(c => c.type === 'text' ? c.label : `${c.label}:${c.type}`).join('\n');

function pageForm(p) {
  formModal(p ? 'Edit page' : 'Add a new page', [{ title: 'Page', fields: [
    { name: 'title', label: 'Menu name', value: p?.title, required: true, wide: true, hint: 'The name shown in the menu, for example "Assets" or "Training".' },
    { name: 'icon', label: 'Menu picture', type: 'select', value: p?.icon || 'file', options: PG.icons.map(i => [i, i]) },
    { name: 'access', label: 'Who can open it', type: 'select', value: p?.access || 'all', options: Object.entries(PG_ACCESS) },
    { name: 'columns', label: 'Columns (one per line)', type: 'textarea', value: colsToText(p?.columns), required: true, wide: true, max: 3000,
      hint: 'Write the column names, one per line. Add :number or :date after a name for numbers and dates. Example: Item / Quantity:number / Bought on:date' }] }],
    p ? 'Save page' : 'Create page', async v => { await api('page_save', {}, { ...v, id: p?.id ?? 0 }); toast('Page saved'); await refreshMenu(); route(); });
}
async function refreshMenu() { const s = await api('session'); S.customPages = s.custom_pages || []; shell(); }

pages.pages = async root => {
  const d = await api('pages_admin');
  put(root, html`<section class="card"><div class="card-head"><div><h2>Manage pages</h2><p class="sub">Add your own tabs to the menu. Each page is a simple list with the columns you choose, for example assets, training records or notices.</p></div>
      <button class="btn small" id="pgAdd">Add page</button></div>
    ${table(['Order', 'Menu name', 'Columns', 'Who can open it', ''], d.pages.map((p, i) => html`<tr>
      <td><div class="btn-row"><button class="btn ghost small" data-mv="-1" data-id="${p.id}" ${i === 0 ? new Safe('disabled') : ''} aria-label="Move up">↑</button><button class="btn ghost small" data-mv="1" data-id="${p.id}" ${i === d.pages.length - 1 ? new Safe('disabled') : ''} aria-label="Move down">↓</button></div></td>
      <td><strong>${p.title}</strong></td><td>${p.columns.map(c => c.label).join(', ')}</td><td>${badge(PG_ACCESS[p.access], p.access === 'all' ? 'approved' : 'pending')}</td>
      <td><div class="btn-row"><a class="btn ghost small" href="#page-${p.id}">Open</a><button class="btn ghost small" data-pe="${p.id}">Edit</button><button class="btn danger small" data-pd="${p.id}">Delete</button></div></td></tr>`), 'No pages yet. Use "Add page".')}</section>`);
  $('#pgAdd', root).onclick = () => pageForm();
  on(root, '[data-pe]', b => pageForm(d.pages.find(p => p.id == b.dataset.pe)));
  on(root, '[data-pd]', b => attempt(async () => { if (!confirm('Delete this page and all its records?')) return; await api('page_delete', {}, { id: +b.dataset.pd }); toast('Deleted'); await refreshMenu(); route(); }));
  on(root, '[data-mv]', b => attempt(async () => { await api('page_move', {}, { id: +b.dataset.id, dir: +b.dataset.mv }); await refreshMenu(); route(); }));
};

// One custom page (opened from the menu as #page-<id>)
async function drawCustomPage(root, id) {
  const d = await api('page_data', { id }), cols = d.page.columns;
  put(root, html`<section class="card"><div class="card-head"><div><h2>${d.page.title}</h2><p class="sub">${d.rows.length} record(s)</p></div>
      <div class="actions"><button class="btn ghost small" id="rowCsv">Export CSV</button>${d.can_edit ? html`<button class="btn small" id="rowAdd">Add record</button>` : ''}</div></div>
    ${table([...cols.map(c => c.label), ...(d.can_edit ? [''] : [])], d.rows.map(r => html`<tr>${cols.map(c => html`<td>${r.data[c.key] ?? ''}</td>`)}
      ${d.can_edit ? html`<td><div class="btn-row"><button class="btn ghost small" data-re="${r.id}">Edit</button><button class="btn danger small" data-rd="${r.id}">Delete</button></div></td>` : ''}</tr>`), 'Nothing here yet.')}</section>`);
  const form = r => formModal(r ? 'Edit record' : 'Add record', [{ title: d.page.title, fields: cols.map(c => ({ name: c.key, label: c.label, type: c.type === 'text' ? 'text' : c.type, step: c.type === 'number' ? 'any' : undefined, value: r?.data[c.key] ?? '', wide: cols.length === 1 })) }], 'Save',
    async v => { await api('page_row_save', {}, { page_id: id, id: r?.id ?? 0, data: v }); toast('Saved'); route(); });
  if ($('#rowAdd', root)) $('#rowAdd', root).onclick = () => form();
  on(root, '[data-re]', b => form(d.rows.find(r => r.id == b.dataset.re)));
  on(root, '[data-rd]', b => confirmDo('Delete this record?', 'page_row_delete', { id: +b.dataset.rd }));
  $('#rowCsv', root).onclick = () => downloadText(`${d.page.title.replace(/\W+/g, '-')}.csv`, [csvLine(cols.map(c => c.label)), ...d.rows.map(r => csvLine(cols.map(c => r.data[c.key] ?? '')))].join('\r\n'));
}
