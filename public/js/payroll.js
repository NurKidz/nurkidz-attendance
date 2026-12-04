// ===== PAYROLL AND PAYSLIPS (admin sees everyone, others see only themselves) =====
const P = { month: null };
const hoursText = sec => (sec / 3600).toFixed(2).replace(/\.00$/, '') + ' h';
const dayText = n => String(+Number(n).toFixed(1));

pages.payroll = async root => {
  P.month ??= today().slice(0, 7);
  const { rows, rules } = await api('payroll', { month: P.month });
  const total = rows.reduce((a, r) => a + r.net, 0), monthName = fmt(P.month + '-01', { month: 'long', year: 'numeric' });
  put(root, html`
    <div class="page-bar"><div>${pager(monthName)}</div>
      <div class="actions">${csvBtn('payroll', { month: P.month })}${isAdmin() && rows.length ? html`<button class="btn" id="printAll">${ico('print', 17)} Print all payslips</button>` : ''}</div></div>
    ${isAdmin() ? html`<div class="stats"><div class="stat in"><strong>${rows.length}</strong><span>Team members</span></div>
      <div class="stat"><strong>${money(rows.reduce((a, r) => a + r.basic, 0))}</strong><span>Total basic salary</span></div>
      <div class="stat break"><strong>${money(rows.reduce((a, r) => a + r.ot_pay, 0))}</strong><span>Overtime pay</span></div>
      <div class="stat approved"><strong>${money(total)}</strong><span>Total net pay</span></div></div>` : ''}
    <section class="card">
      <div class="card-head"><div><h2>${isAdmin() ? 'Payroll for ' + monthName : 'Your pay for ' + monthName}</h2><p class="sub">Open a payslip to read it, print it or save it as a PDF.</p></div></div>
      <p class="notice">This is an estimate: basic salary, plus normal work day overtime at ${rules.ot_rate} times (monthly salary ÷ ${rules.days} ÷ ${rules.hours}), minus unpaid leave. EPF, SOCSO, EIS, PCB tax, allowances and bonuses are <strong>not calculated automatically</strong>: ${isAdmin() ? 'add them on the payslip with "Add earning" or "Add deduction", and they are included in the net pay.' : 'if your company adds them, they appear on your payslip.'} Absence without approved leave is not deducted. Check every figure before paying.</p>
      <div class="payroll">${table(['Member', 'Basic salary', 'Worked', 'Overtime', 'Leave (paid / unpaid)', 'OT pay', 'Unpaid deduction', 'Extra lines', 'Net pay', ''],
        rows.map(r => html`<tr><td><div class="who">${avatar(r.name, r.id)}<span>${r.name}<small>${r.staff_code}</small></span></div></td><td>${money(r.basic)}</td><td>${hm(r.worked)}</td>
          <td>${hm(r.ot_normal)}${r.ot_rest ? html`<small>+ ${hm(r.ot_rest)} rest day</small>` : ''}</td><td>${dayText(r.paid_leave)} / ${dayText(r.unpaid_leave)} days</td><td>${money(r.ot_pay)}</td><td>${r.deduction ? '- ' + money(r.deduction) : '-'}</td>
          <td>${r.adj_earn || r.adj_ded ? html`${r.adj_earn ? html`<span class="pos">+ ${money(r.adj_earn)}</span>` : ''}${r.adj_ded ? html`<span class="neg">- ${money(r.adj_ded)}</span>` : ''}` : '-'}</td>
          <td><strong>${money(r.net)}</strong></td><td><button class="btn small" data-slip="${r.id}">${ico('file', 15)} Payslip</button></td></tr>`), 'No payroll data for this month.')}</div>
    </section>`);
  on(root, '[data-nav]', b => { const n = +b.dataset.nav; P.month = n ? addMonths(P.month + '-01', n).slice(0, 7) : today().slice(0, 7); route(); });
  on(root, '[data-slip]', b => attempt(() => openPayslip(+b.dataset.slip, P.month)));
  if ($('#printAll')) $('#printAll').onclick = () => attempt(async () => {
    const { payslips } = await api('payslips', { month: P.month });
    if (!payslips.length) return toast('There is nobody to print for this month.', true);
    printPayslips(payslips);
  });
};

// ----- The payslip itself (the same layout is shown on screen and printed on A4) -----
const monthTitle = m => fmt(m + '-01', { month: 'long', year: 'numeric' });
function payslipHtml(p, editable = false) {
  const e = p.employee, c = p.company, att = p.attendance, lines = (list, kind) => list.map(l => html`<tr><td>${l.label}${l.note ? html`<small>${l.note}</small>` : ''}</td>
    <td class="num">${money(l.amount)}${editable && l.extra ? html` <button type="button" class="x no-print" data-delitem="${l.id}" title="Remove this line" aria-label="Remove ${l.label}">✕</button>` : ''}</td></tr>`);
  const pad = (n) => Array.from({ length: Math.max(0, n) }, () => html`<tr class="blank"><td>&nbsp;</td><td></td></tr>`);
  const rowsN = Math.max(p.earnings.length, p.deductions.length, 3);
  const [from, to] = monthRange(p.month + '-01');
  return html`<article class="payslip">
    <header class="ps-head"><div class="ps-co">${logo}<div><h2>${c.name}</h2>${c.registration_no ? html`<span>Reg. no. ${c.registration_no}</span>` : ''}${c.address ? html`<span>${c.address}</span>` : ''}
        <span>${[c.phone, c.email].filter(Boolean).join('  ·  ')}</span></div></div>
      <div class="ps-title"><strong>PAYSLIP</strong><span>${monthTitle(p.month)}</span></div></header>
    <section class="ps-info">
      <dl><div><dt>Employee</dt><dd>${e.name}</dd></div><div><dt>Staff ID</dt><dd>${e.staff_code || '-'}</dd></div><div><dt>Position</dt><dd>${e.position || '-'}</dd></div>
        <div><dt>IC / passport no.</dt><dd>${e.ic_no || '-'}</dd></div></dl>
      <dl><div><dt>Pay period</dt><dd>${fmt(from)} to ${fmt(to)}</dd></div><div><dt>Branch</dt><dd>${e.branch || '-'}</dd></div><div><dt>Join date</dt><dd>${e.join_date ? fmt(e.join_date) : '-'}</dd></div>
        <div><dt>Payslip no.</dt><dd>${p.ref}</dd></div></dl></section>
    <section class="ps-money">
      <table><thead><tr><th>Earnings</th><th class="num">Amount</th></tr></thead><tbody>${lines(p.earnings)}${pad(rowsN - p.earnings.length)}</tbody>
        <tfoot><tr><td>Total earnings</td><td class="num">${money(p.gross)}</td></tr></tfoot></table>
      <table><thead><tr><th>Deductions</th><th class="num">Amount</th></tr></thead><tbody>${p.deductions.length ? lines(p.deductions) : html`<tr><td class="muted">No deductions</td><td></td></tr>`}${pad(rowsN - Math.max(1, p.deductions.length))}</tbody>
        <tfoot><tr><td>Total deductions</td><td class="num">${money(p.total_deductions)}</td></tr></tfoot></table></section>
    <section class="ps-net"><span>NET PAY</span><strong>${money(p.net)}</strong></section>
    <section class="ps-att"><h3>Attendance summary</h3><dl>
      <div><dt>Hours worked</dt><dd>${hoursText(att.worked)}</dd></div><div><dt>Overtime (work day)</dt><dd>${hoursText(att.ot_normal)}</dd></div>
      <div><dt>Rest day / holiday hours</dt><dd>${hoursText(att.ot_rest)}</dd></div><div><dt>Paid leave</dt><dd>${dayText(att.paid_leave)} day(s)</dd></div>
      <div><dt>Unpaid leave</dt><dd>${dayText(att.unpaid_leave)} day(s)</dd></div></dl></section>
    <footer class="ps-foot"><p>This is a computer-generated payslip and does not need a signature. Generated on ${fmt(p.generated.slice(0, 10))} at ${p.generated.slice(11, 16)}.</p>
      <p>Statutory contributions (EPF, SOCSO, EIS, PCB) appear above only when they were added as lines by the company.</p></footer></article>`;
}

async function openPayslip(uid, month) {
  const p = await api('payslip', { month, user_id: uid });
  const m = openModal('Payslip', html`<div class="payslip-wrap">${payslipHtml(p, isAdmin())}</div>
    <footer class="ps-actions">${isAdmin() ? html`<button class="btn ghost" id="addEarn">${ico('plus', 16)} Add earning</button><button class="btn ghost" id="addDed">${ico('plus', 16)} Add deduction</button>` : ''}
      <span class="grow"></span><button class="btn ghost" data-close>Close</button><button class="btn" id="psPrint">${ico('print', 17)} Print or save as PDF</button></footer>`, 'wide');
  $('#psPrint', m).onclick = () => printPayslips([p]);
  const addLine = kind => formModal(kind === 'earning' ? 'Add earning' : 'Add deduction', [{ title: `${p.employee.name} · ${monthTitle(month)}`,
    note: kind === 'earning' ? 'For example: Transport allowance, Bonus, Commission, Claim.' : 'For example: EPF, SOCSO, EIS, PCB, Salary advance.',
    fields: [{ name: 'label', label: 'Name of the line', required: true, wide: true }, { name: 'amount', label: 'Amount (RM)', type: 'number', step: .01, required: true, wide: true }] }], 'Add to payslip', async v => {
    await api('payslip_item_save', {}, { ...v, kind, user_id: uid, month }); toast('Added to the payslip'); setTimeout(() => { openPayslip(uid, month); if (location.hash.startsWith('#payroll')) route(); }, 0);
  });
  if ($('#addEarn', m)) { $('#addEarn', m).onclick = () => addLine('earning'); $('#addDed', m).onclick = () => addLine('deduction'); }
  on(m, '[data-delitem]', b => attempt(async () => {
    if (!confirm('Remove this line from the payslip?')) return;
    await api('payslip_item_delete', {}, { id: +b.dataset.delitem }); toast('Line removed'); openPayslip(uid, month); route();
  }));
}

// Print one or many payslips on A4 (each person on their own page). "Save as PDF" is in the print window.
function printPayslips(list) {
  const area = $('#printarea'), title = document.title;
  put(area, list.map(p => payslipHtml(p, false)));
  document.body.classList.add('printing');
  document.title = list.length === 1 ? `Payslip ${list[0].ref} ${list[0].employee.name}` : `Payslips ${monthTitle(list[0].month)}`;
  const done = () => { document.body.classList.remove('printing'); area.innerHTML = ''; document.title = title; removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  setTimeout(() => print(), 60);
}
