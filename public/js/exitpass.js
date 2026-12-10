// ===== EXIT PERMISSION =====
// 1. The staff member fills in the request form here and signs it (draw or upload).
// 2. The supervisor approves.   3. HR (or admin) approves.   4. Anyone involved can print the form or save it as a PDF.
const X = { tab: 'pending', q: '', month: '', page: 1, per: 20 };
const EXIT_TABS = [['pending', 'Waiting for approval'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']];
const exitLabel = s => ({ pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected' }[s] || s);
const exitTabs = (name, counts, active, list = EXIT_TABS) => tabs(name, list.map(([k, l]) => [k, html`${l} <span class="count ${k}">${counts[k] ?? 0}</span>`]), active);
const exitQuery = (o) => ({ tab: o.tab, q: o.q || '', month: o.month || '', page: o.page || 1, per: o.per });
const stepLabel = s => ({ pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' }[s] || s);

const EXIT_HEADS = ['Date', 'Name', 'Time', 'Purpose', 'Supervisor', 'HR', 'Status', 'Action'];
function exitRows(items, compact = false) {
  return items.map(e => html`<tr>
    <td style="white-space:nowrap">${fmt(e.exit_date)}</td>
    <td>${e.name}<small>${e.position}</small></td>
    <td style="white-space:nowrap">${e.start_time} to ${e.end_time}</td>
    <td>${e.purpose}${e.has_doctor ? html`<small>With doctor's stamp and signature</small>` : ''}</td>
    <td>${badge(stepLabel(e.sup_status), e.sup_status)}<small>${e.sup_by_name || e.supervisor_now || e.supervisor_name || 'Not set'}</small>${e.sup_note ? html`<small>${e.sup_note}</small>` : ''}</td>
    <td>${badge(stepLabel(e.hr_status), e.hr_status)}${e.hr_by_name ? html`<small>${e.hr_by_name}</small>` : ''}${e.hr_note ? html`<small>${e.hr_note}</small>` : ''}</td>
    <td>${badge(exitLabel(e.status), e.status)}</td>
    <td><div class="btn-row">
      ${e.can_sup ? html`<button class="btn small" data-xapprove="supervisor" data-id="${e.id}">Approve${e.can_hr ? ' (supervisor)' : ''}</button><button class="btn danger small" data-xreject="supervisor" data-id="${e.id}">Reject${e.can_hr ? ' (supervisor)' : ''}</button>` : ''}
      ${e.can_hr ? html`<button class="btn small" data-xapprove="hr" data-id="${e.id}">Approve${e.can_sup ? ' (HR)' : ''}</button><button class="btn danger small" data-xreject="hr" data-id="${e.id}">Reject${e.can_sup ? ' (HR)' : ''}</button>` : ''}
      <button class="btn ghost small" data-xprint="${e.id}">Print / PDF</button>
      ${e.has_image ? html`<button class="btn ghost small" data-xview="${e.id}">View scan</button>` : ''}
      ${e.can_cancel ? html`<button class="btn danger small" data-xcancel="${e.id}">Cancel request</button>` : ''}
      ${isAdmin() && !compact ? html`<button class="btn ghost small" data-xedit="${e.id}">Edit</button><button class="btn danger small" data-xdel="${e.id}">Delete</button>` : ''}
    </div></td></tr>`);
}

// ----- Signature pad: draw with finger or mouse, or upload a picture of the signature -----
const sigHtml = (key, label, required) => html`<div class="wide sigbox"><span class="sigl">${label}${required ? ' *' : ''}</span>
  <canvas class="sigpad" data-sig="${key}" width="560" height="180" aria-label="${label}"></canvas>
  <div class="btn-row"><button type="button" class="btn ghost small" data-sigclear="${key}">Clear</button>
    <label class="btn ghost small sigup">Upload picture of signature<input type="file" accept="image/*" data-sigfile="${key}" hidden></label></div></div>`;
function sigWire(root, key) {
  const cv = $(`[data-sig="${key}"]`, root), g = cv.getContext('2d'); let drawing = false, last = null, dirty = false;
  const reset = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#0b2a55'; dirty = false; };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  reset();
  cv.onpointerdown = e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); drawing = true; last = pos(e); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(last[0] + .1, last[1] + .1); g.stroke(); dirty = true; };
  cv.onpointermove = e => { if (!drawing) return; e.preventDefault(); const p = pos(e); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); last = p; };
  cv.onpointerup = cv.onpointercancel = () => { drawing = false; };
  $(`[data-sigclear="${key}"]`, root).onclick = reset;
  $(`[data-sigfile="${key}"]`, root).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const url = await shrinkImage(f, 700), img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
      reset(); const k = Math.min(cv.width / img.width, cv.height / img.height); g.drawImage(img, (cv.width - img.width * k) / 2, (cv.height - img.height * k) / 2, img.width * k, img.height * k); dirty = true;
    } catch (err) { toast('This picture cannot be read. Please choose a JPG or PNG image.', true); }
    e.target.value = '';
  };
  return { get: () => dirty ? cv.toDataURL('image/png') : '' };
}

// ----- New exit request (staff fill it in; supervisor, HR and admin can also file one for a person) -----
function exitNewForm(d) {
  const me = S.user, pick = d.members.length > 1;
  const m = openModal('New exit request', html`<form id="xForm">
    <p class="notice">Fill in the form and sign it. Your supervisor and HR will approve it, and you get an email at each step. After you send it, use <b>Print / PDF</b> to keep a copy.</p>
    <h3>Application</h3><div class="grid2">
      ${pick ? field({ name: 'user_id', label: 'Staff member', type: 'select', required: true, wide: true, value: me.id, options: d.members.map(x => [x.id, x.full_name]) })
             : html`<label class="wide"><span>Applicant</span><input value="${me.full_name}${me.position ? ' - ' + me.position : ''}" disabled></label>`}
      ${field({ name: 'exit_date', label: 'Date', type: 'date', required: true, value: today() })}
      ${field({ name: 'start_time', label: 'Time out', type: 'time', required: true })}
      ${field({ name: 'end_time', label: 'Time back (end)', type: 'time', required: true })}
      ${field({ name: 'purpose', label: 'Purpose', type: 'textarea', required: true, max: 240, wide: true, hint: 'Short and clear. Maximum 240 characters.' })}
    </div>
    <h3>Signature</h3><div class="grid2">${sigHtml('applicant', pick ? 'Signature of the applicant (if the person is present)' : 'Your signature', !pick)}</div>
    <h3>Doctor's stamp and signature</h3><p class="sub">Only if you are going for treatment. Upload a picture of the doctor's stamp and signature (JPG, PNG or WEBP).</p>
    <div class="grid2">${field({ name: 'doctor', label: 'Picture of the doctor stamp (optional)', type: 'file', wide: true })}
      ${field({ name: 'paper', label: 'Scan or photo of a signed paper form (optional)', type: 'file', wide: true })}
      ${isAdmin() ? field({ name: 'approve_now', label: 'Approve it straight away (supervisor and HR steps)', type: 'checkbox', wide: true }) : ''}</div>
    <p class="error" role="alert"></p><footer><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Send request</button></footer></form>`);
  const pad = sigWire(m, 'applicant');
  $('form', m).onsubmit = async ev => {
    ev.preventDefault(); const btn = $('footer .btn:not(.ghost)', m); btn.disabled = true;
    try {
      const v = readForm(ev.target), sign = pad.get(), self = !pick || +v.user_id === +me.id;
      if (self && !sign) throw new Error('Please sign the form (draw your signature or upload a picture of it)');
      const body = { ...v, applicant_sign: sign };
      const df = $('input[name=doctor]', m).files[0], pf = $('input[name=paper]', m).files[0];
      if (df) body.doctor_image = await shrinkImage(df, 1200); if (pf) body.image = await shrinkImage(pf);
      delete body.doctor; delete body.paper;
      const r = await api('exit_new', {}, body); m.close();
      toast(isAdmin() && v.approve_now ? 'Exit permission recorded and approved' : 'Request sent. Your supervisor and HR have been notified.'); route();
    } catch (err) { $('.error', m).textContent = err.message; }
    btn.disabled = false;
  };
}

// ----- Approve with an optional note and signature -----
function exitApprove(e, stage) {
  const who = stage === 'hr' ? 'HR' : 'supervisor';
  const m = openModal(`Approve as ${who}`, html`<form><p class="notice">${e.name}, ${fmt(e.exit_date)}, ${e.start_time} to ${e.end_time}<br>${e.purpose}</p>
    <div class="grid2">${field({ name: 'note', label: 'Note (optional)', type: 'textarea', max: 300, wide: true })}${sigHtml('approver', 'Your signature (optional, shown on the printed form)', false)}</div>
    <p class="error" role="alert"></p><footer><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Approve</button></footer></form>`);
  const pad = sigWire(m, 'approver');
  $('form', m).onsubmit = async ev => {
    ev.preventDefault(); const btn = $('footer .btn:not(.ghost)', m); btn.disabled = true;
    try { await api('exit_decide', {}, { id: e.id, stage, status: 'approved', note: readForm(ev.target).note, sign: pad.get() }); m.close(); toast('Exit permission approved'); route(); }
    catch (err) { $('.error', m).textContent = err.message; }
    btn.disabled = false;
  };
}

// ----- Printable form (opens a clean A4 page: press Print, then choose "Save as PDF" to keep a file) -----
const escH = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dmy = d => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : escH(d || ''); };
const dmyt = d => d ? `${dmy(d)} ${escH(String(d).slice(11, 16))}` : '';
function exitPrintHtml(e, org, by, logo) {
  const img = (src, h = 60) => src ? `<img src="${src}" style="max-height:${h}px;max-width:100%">` : '';
  const line = (label, val, w) => `<div class="r"><span class="l" style="width:${w}">${label}</span><span class="c">:</span><span class="v">${val || '&nbsp;'}</span></div>`;
  const dec = e.status;   // approved | rejected | pending
  const ok = dec === 'approved' ? '<b>diluluskan</b>' : dec === 'pending' ? 'diluluskan' : '<s>diluluskan</s>';
  const no = dec === 'rejected' ? '<b>tidak diluluskan</b>' : dec === 'pending' ? 'tidak diluluskan' : '<s>tidak diluluskan</s>';
  const ap = (title, status, name, pos, at, note, sign) => `<div class="ap"><div class="at">${title}${status === 'rejected' ? ' (TIDAK LULUS)' : ''}</div>
    <div class="sg">${img(sign, 52) || (status === 'approved' ? '<span class="stamp">DILULUSKAN SECARA ELEKTRONIK</span>' : '')}</div>
    ${line('Tandatangan', '', '78px')}${line('Nama Penuh', escH(name), '78px')}${line('Jawatan', escH(pos), '78px')}${line('Tarikh', at ? dmyt(at) : '', '78px')}</div>`;
  const notes = [e.sup_note && 'Penyelia: ' + e.sup_note, e.hr_note && 'HR/Pentadbir: ' + e.hr_note].filter(Boolean).map(escH).join('<br>');
  return `<!doctype html><html lang="ms"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Borang Pelepasan Keluar - ${escH(e.name)} - ${dmy(e.exit_date)}</title>
<style>@page{size:A4;margin:12mm 14mm}*{box-sizing:border-box}body{font:13px/1.5 Calibri,Carlito,Arial,sans-serif;color:#000;margin:0;background:#eef2f7}
.bar{position:sticky;top:0;background:#0b2a55;color:#fff;padding:10px 16px;display:flex;gap:10px;align-items:center;justify-content:space-between;font-size:13px;z-index:2}.bar button{background:#f59e0b;border:0;color:#111;font-weight:700;padding:8px 16px;border-radius:6px;cursor:pointer}
.pg{width:210mm;min-height:285mm;margin:12px auto;background:#fff;padding:12mm 18mm;box-shadow:0 2px 12px rgba(0,0,0,.15)}
.logo{text-align:center}.logo img{height:19mm}
h1{font:700 14px/1.35 Cambria,Georgia,'Times New Roman',serif;text-align:center;margin:10px 0 18px}
.fill{border-bottom:1px solid #000;padding:0 4px;font-weight:600}.purpose{border-bottom:1px solid #000;min-height:24px;margin:4px 0 0;padding:2px 4px;font-weight:600;white-space:pre-wrap}
.r{display:flex;align-items:flex-end;margin:5px 0}.r .l{flex:none;white-space:nowrap}.r .c{flex:none;width:12px}.r .v{flex:1;display:flex;align-items:flex-end;border-bottom:1px solid #000;min-height:19px;padding:0 4px;font-weight:600}
.hr{border-top:1px solid #000;margin:20px -18mm}
.two{display:flex;gap:18px}.ap{flex:1}.at{font-weight:700;margin-bottom:2px}.sg{height:54px;text-align:center}
.stamp{display:inline-block;margin-top:14px;border:2px solid #0a7d3b;color:#0a7d3b;font-weight:800;font-size:9px;padding:3px 6px;transform:rotate(-4deg);border-radius:4px}
.nota{margin-top:14px}.nota .nl{border-bottom:1px solid #000;min-height:22px;padding:2px 4px}
.doc{width:62mm;border:1px solid #000;margin-top:20px}.doc .dh{text-align:center;padding:6px 8px;border-bottom:1px solid #000;font-size:12px}.doc .db{height:34mm;text-align:center;padding:4px}
.ft{margin-top:18px;font-size:10px;color:#555}
@media print{body{background:#fff}.bar{display:none}.pg{margin:0;box-shadow:none;width:auto;min-height:0;padding:0}.hr{margin:20px 0}}</style></head><body>
<div class="bar"><span>Borang sedia dicetak. Tekan <b>Cetak / Simpan PDF</b>, kemudian pilih "Save as PDF" untuk menyimpan fail.</span><button onclick="window.print()">Cetak / Simpan PDF</button></div>
<div class="pg"><div class="logo">${logo ? `<img src="${logo}" alt="Nurkidz">` : ''}</div>
<h1>Borang Permohonan Kebenaran Pelepasan Keluar<br>Tempat Kerja Dalam Waktu Berkerja</h1>
<div>Saya <span class="fill">&nbsp;${escH(e.name)}&nbsp;</span> memohon kebenaran meninggalkan tempat kerja untuk tujuan:</div>
<div class="purpose">${escH(e.purpose)}</div>
<div class="r" style="margin-top:12px"><span>tempoh yang diperlukan dari</span><span class="v" style="margin:0 6px">${dmy(e.exit_date)} ${escH(e.start_time)}</span><span>hingga</span><span class="v" style="margin-left:6px">${dmy(e.exit_date)} ${escH(e.end_time)}</span></div>
<div style="height:10px"></div>
<div class="r"><span class="l" style="width:128px">Tandatangan pemohon</span><span class="c">:</span><span class="v" style="height:50px;text-align:left">${img(e.applicant_sign, 46)}</span></div>
${line('Nama penuh', escH(e.name), '112px')}${line('Jawatan', escH(e.position), '112px')}${line('Tarikh', dmy((e.created_at || '').slice(0, 10)), '112px')}
<div class="hr"></div>
<p>Permohonan pelepasan waktu bekerja *${ok}/${no}</p>
<p>Tandatangan: Pengurus Besar/ Penyelia staf/ Eksekutif Sumber Manusia</p>
<div class="two">${ap('Penyelia staf', e.sup_status, e.sup_by_name || e.supervisor_now || e.supervisor_name, e.sup_by_name ? e.sup_by_position : e.supervisor_position, e.sup_at, e.sup_note, e.sup_sign)}${ap('Eksekutif Sumber Manusia / Pengurus Besar', e.hr_status, e.hr_by_name, e.hr_by_position, e.hr_at, e.hr_note, e.hr_sign)}</div>
<div class="nota">Nota :<div class="nl">${notes}</div><div class="nl">&nbsp;</div></div>
<div class="doc"><div class="dh">Cop dan Tandatangan Doktor (Jika mendapatkan rawatan)</div><div class="db">${img(e.doctor_image, 120)}</div></div>
<div class="ft">No. rujukan #${e.id} | Dijana oleh Nurkidz Attendance (${escH(by)}) pada ${dmyt(new Date(Date.now() + 8 * 3600e3).toISOString().replace('T', ' '))}. Kelulusan elektronik direkodkan dengan nama, tarikh dan masa pelulus.</div></div></body></html>`;
}
let _logo = null;   // the logo is turned into data once, so the print window never has to load it
async function exitLogo() {
  if (_logo !== null) return _logo;
  try { const b = await (await fetch('images/logo_form.png')).blob(); _logo = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(''); r.readAsDataURL(b); }); } catch (_) { _logo = ''; }
  return _logo;
}
async function exitPrint(id) {
  const w = window.open('', '_blank');   // opened right away so the pop-up blocker allows it
  if (!w) return toast('Please allow pop-ups for this website, then press Print / PDF again.', true);
  w.document.write('<p style="font:14px Arial;padding:24px">Preparing the form...</p>');
  try { const d = await api('exit_get', { id }); w.document.open(); w.document.write(exitPrintHtml(d.item, d.org, d.printed_by, await exitLogo())); w.document.close(); w.focus(); setTimeout(() => { try { w.print(); } catch (_) { } }, 600); }
  catch (e) { w.close(); toast(e.message, true); }
}

// Buttons inside the lists (page and dashboard share this)
function bindExit(root, d, reload = route) {
  on(root, '[data-xapprove]', b => exitApprove(d.items.find(i => i.id == b.dataset.id), b.dataset.xapprove));
  on(root, '[data-xreject]', b => attempt(async () => {
    const note = prompt('Why is it rejected? (optional)'); if (note === null) return;
    await api('exit_decide', {}, { id: +b.dataset.id, stage: b.dataset.xreject, status: 'rejected', note }); toast('Exit permission rejected'); route();
  }));
  on(root, '[data-xprint]', b => exitPrint(+b.dataset.xprint));
  on(root, '[data-xview]', b => openModal('Signed form', html`<img class="thumb" src="api.php?action=exit_file&id=${b.dataset.xview}" alt="Picture of the signed exit permission form">`));
  on(root, '[data-xedit]', b => exitEdit(d.items.find(i => i.id == b.dataset.xedit)));
  on(root, '[data-xcancel]', b => confirmDo('Cancel this exit permission request?', 'exit_cancel', { id: +b.dataset.xcancel }, 'Request cancelled'));
  on(root, '[data-xdel]', b => confirmDo('Delete this exit permission record?', 'exit_delete', { id: +b.dataset.xdel }));
}

// Admin: correct the details of a request (can also start the approvals again)
function exitEdit(e) {
  const f = (name, label, extra = {}) => ({ name, label, value: e?.[name], ...extra });
  formModal('Edit exit permission', [{ title: `${e.name}`, note: 'Admin edit. Tick "Start the approvals again" if the changes need a new approval from the supervisor and HR.', fields: [
    f('exit_date', 'Date', { type: 'date', required: true }), f('start_time', 'Time out', { type: 'time', required: true }), f('end_time', 'Time back (end)', { type: 'time', required: true }),
    f('purpose', 'Purpose', { type: 'textarea', required: true, max: 240, wide: true }),
    { name: 'photo', label: e.has_image ? 'Replace the picture of the signed paper form' : 'Picture of a signed paper form (optional)', type: 'file', wide: true },
    ...(e.has_image ? [{ name: 'remove_image', label: 'Remove the saved picture', type: 'checkbox', wide: true }] : []),
    { name: 'reset', label: 'Start the approvals again', type: 'checkbox', wide: true }] }],
    'Save changes', async v => {
      const file = $('#modal input[type=file]')?.files[0]; if (file) v.image = await shrinkImage(file);
      await api('exit_save', {}, { ...v, id: e.id }); toast('Changes saved'); route();
    });
}

// ----- Page: Exit permission (search, month filter and pages, so a long list stays easy to use) -----
const xPager = d => d.total === 0 ? '' : html`<div class="pager-bar"><span class="sub">Showing ${(d.page - 1) * d.per + 1} to ${Math.min(d.total, d.page * d.per)} of ${d.total}</span>
  <div class="btn-row"><button class="btn ghost small" data-xpg="${d.page - 1}" ${d.page <= 1 ? new Safe('disabled') : ''}>Previous</button>
  <span class="pg-now">Page ${d.page} of ${d.pages}</span>
  <button class="btn ghost small" data-xpg="${d.page + 1}" ${d.page >= d.pages ? new Safe('disabled') : ''}>Next</button></div></div>`;
pages.exitpass = async root => {
  put(root, html`
    <div class="page-bar"><div id="xTabs"></div>
      <div class="actions"><button class="btn" id="xAdd">New exit request</button>${csvBtn('exit')}</div></div>
    <section class="card">
      <p class="notice"><strong>How it works:</strong> 1. The staff member fills in the request form here and signs it. 2. The supervisor approves. 3. HR or admin approves. 4. Press <b>Print / PDF</b> on any request to print the form or save it as a PDF.</p>
      <div class="filters"><input type="search" id="xSearch" placeholder="Search name, purpose or date" aria-label="Search exit permission" value="${X.q}">
        <label class="inline">Month <input type="month" id="xMonth" value="${X.month}"></label>
        <button class="btn ghost small" id="xClear">Clear filters</button></div>
      <div id="xBody"></div><div id="xPager"></div>
    </section>`);
  let members = [], seq = 0;
  const load = async () => {
    const my = ++seq, d = await api('exit_list', exitQuery(X)); if (my !== seq || !$('#xBody')) return;
    members = d.members; X.page = d.page;
    put($('#xTabs'), exitTabs('xp', d.counts, X.tab));
    bindTabs($('#xTabs'), 'xp', t => { X.tab = t; X.page = 1; load(); });
    put($('#xBody'), table(EXIT_HEADS, exitRows(d.items), X.q || X.month ? 'No exit permission matches your search.' : 'No exit permission in this tab.'));
    put($('#xPager'), xPager(d));
    on($('#xPager'), '[data-xpg]', b => { X.page = +b.dataset.xpg; load(); $('#xBody').scrollIntoView({ block: 'start' }); });
    bindExit($('#xBody'), d, load);
  };
  let t0; $('#xSearch').oninput = e => { clearTimeout(t0); t0 = setTimeout(() => { X.q = e.target.value; X.page = 1; attempt(load); }, 300); };
  $('#xMonth').onchange = e => { X.month = e.target.value; X.page = 1; attempt(load); };
  $('#xClear').onclick = () => { X.q = ''; X.month = ''; X.page = 1; $('#xSearch').value = ''; $('#xMonth').value = ''; attempt(load); };
  $('#xAdd').onclick = async () => exitNewForm(await api('exit_list', { per: 5 }));
  await load();
};

// ----- Dashboard card, shown above "Tracked hours" -----
async function drawExit() {
  const card = $('#exitCard'); if (!card) return;
  const d = await api('exit_list', { tab: D.exitTab, per: 6 });
  if (!card.isConnected) return;
  put(card, html`
    <div class="card-head"><div><h2>Exit permission</h2><p class="sub">Staff leaving work during working hours. The supervisor and HR approve each request.</p></div>
      <div class="actions">${exitTabs('exit', d.counts, D.exitTab, EXIT_TABS.filter(t => t[0] !== 'rejected'))}
        <button class="btn small" id="xAddDash">New exit request</button><a class="btn ghost small" href="#exitpass">View all</a></div></div>
    ${table(EXIT_HEADS, exitRows(d.items, true), 'Nothing in this tab.')}`);
  bindTabs(card, 'exit', t => { D.exitTab = t; attempt(drawExit); });
  $('#xAddDash').onclick = () => exitNewForm(d);
  bindExit(card, d);
}
