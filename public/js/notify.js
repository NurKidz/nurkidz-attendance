// ===== EMAIL NOTIFICATIONS (admin) =====
// Who receives the emails, the Gmail login that sends them, a test button, and the list of emails sent.

const EVENT_FLOW = [
  ['timeoff', 'Staff applies for leave', 'Supervisor, HR and the list below get "approval needed". The staff member gets "we received your request".'],
  ['clock', 'One approval is done', 'The staff member and the list get "in progress". The person who still has to approve gets "your approval is needed".'],
  ['check', 'Leave approved or rejected', 'The staff member, supervisor, HR and the list get the result, with the reason if it was rejected.'],
  ['exitpass', 'Staff sends an exit permission request', 'The supervisor, HR and the list get "approval needed". The staff member gets "we received your request".'],
  ['send', 'Exit permission approved or rejected', 'After the supervisor step the staff member gets "in progress" and HR gets "approval needed". At the end the staff member, supervisor, HR and the list get the result.'],
];

pages.notifications = async root => {
  if (!isAdmin()) return put(root, html`<section class="card"><h2>Email notifications</h2><p>Only admin can open this page.</p></section>`);
  const d = await api('notify_get'), s = d.settings, ready = s.smtp_pass_set && s.smtp_user;
  const active = d.recipients.filter(r => +r.active).length;
  put(root, html`
    <section class="card hero-card">
      <div class="card-head"><div><h2>Email notifications</h2><p class="sub">Emails are sent automatically when someone clicks a button: apply, in progress, approved or rejected. Each email has a button that opens the approval page.</p></div>
        <div class="actions"><button class="btn ghost" id="testAll">${ico('send', 16)} Send a test email</button></div></div>
      <div class="stats">
        <div class="stat ${ready ? 'approved' : 'pending'}"><strong>${ready ? 'Ready' : 'Not set up'}</strong><span>${ready ? 'Sending as ' + s.smtp_user : 'Add the Gmail App password below'}</span></div>
        <div class="stat"><strong>${active}</strong><span>Receiving every email</span></div>
        <div class="stat ${d.no_email.length ? 'pending' : 'approved'}"><strong>${d.no_email.length}</strong><span>Members without an email</span></div>
      </div>
      ${ready ? '' : html`<p class="notice"><strong>One step left:</strong> emails cannot be sent until the Gmail "App password" is saved. Select <em>Sender settings</em> below and follow the 4 steps.</p>`}
    </section>

    <section class="card"><div class="card-head"><div><h2>Who receives every email</h2><p class="sub">These addresses get a copy of every leave and exit permission email. Add, edit or delete them here.</p></div>
      <button class="btn" id="addRcpt">${ico('plus', 16)} Add email</button></div>
      ${table(['Email', 'Name or note', 'Status', ''], d.recipients.map(r => html`<tr><td><strong>${r.email}</strong></td><td>${r.label || '-'}</td>
        <td>${badge(+r.active ? 'Receiving' : 'Paused', +r.active ? 'approved' : 'pending')}</td>
        <td><div class="btn-row"><button class="btn ghost small" data-testone="${r.email}">Test</button><button class="btn ghost small" data-editr="${r.id}">Edit</button><button class="btn danger small" data-delr="${r.id}">Delete</button></div></td></tr>`),
        'Nobody receives the emails yet. Add an address.')}</section>

    <section class="card"><h2>When an email is sent</h2><p class="sub">Nothing to switch on: it happens by itself when the button is clicked.</p>
      <div class="flow">${EVENT_FLOW.map(([i, t, x], n) => html`<article><span class="flow-ico">${ico(i, 20)}</span><div><strong>${n + 1}. ${t}</strong><small>${x}</small></div></article>`)}</div>
      <p class="note">${s.notify_people === '1' ? 'The staff member, supervisor, HR and admin also receive the emails that concern them, using the email saved for each person in Settings > People.' : 'Only the addresses in the list receive emails. The people involved are not emailed (change this in Sender settings).'}</p></section>

    ${d.no_email.length ? html`<section class="card warn-card"><div class="card-head"><div><h2>${ico('alert', 20)} Members without an email</h2><p class="sub">They cannot get notifications until admin saves their email in <a href="#people">Settings > People</a> (Edit).</p></div></div>
      <div class="chips">${d.no_email.map(m => html`<span class="pill">${m.full_name}</span>`)}</div></section>` : ''}

    <section class="card" id="sender"><div class="card-head"><div><h2>Sender settings</h2><p class="sub">The Gmail account that sends the emails.</p></div><button class="btn small" id="editMail">Edit sender settings</button></div>
      <dl class="info">${[['Sending Gmail', s.smtp_user], ['App password', s.smtp_pass_set ? 'Saved (hidden)' : 'Not saved yet'], ['Mail server', `${s.smtp_host}:${s.smtp_port} (${s.smtp_secure.toUpperCase()})`],
        ['Name shown on emails', s.mail_from_name], ['Website address in email links', s.public_url || (d.detected_url ? d.detected_url + ' (automatic)' : 'Automatic')], ['Also email the people involved', s.notify_people === '1' ? 'Yes' : 'No']]
        .map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || 'Not filled in'}</dd></div>`)}</dl>
      <details class="how"><summary>How to get the Gmail App password (4 steps, once)</summary>
        <ol class="plain"><li>Sign in to the Gmail account <strong>${s.smtp_user || 'nurkidz201@gmail.com'}</strong> and open <strong>Google Account &gt; Security</strong>.</li>
          <li>Turn on <strong>2-Step Verification</strong> (Google requires this for App passwords).</li>
          <li>Search for <strong>App passwords</strong>, create one named "Nurkidz", and copy the 16 letters.</li>
          <li>Press <em>Edit sender settings</em> above, paste the 16 letters in <em>App password</em> and save. Then press <em>Send a test email</em>.</li></ol>
        <p class="note">An App password is not your normal Gmail password. It can only send mail and you can delete it any time in your Google Account.</p></details></section>

    <section class="card"><div class="card-head"><div><h2>Recent emails</h2><p class="sub">The last ${d.log.length} messages the system tried to send.</p></div></div>
      ${table(['Time', 'Type', 'To', 'Subject', 'Result'], d.log.map(l => html`<tr><td>${fmt(l.at.slice(0, 10), { day: 'numeric', month: 'short' })} ${l.at.slice(11, 16)}</td><td>${l.event.replace(/_/g, ' ')}</td>
        <td class="wrap">${l.recipients}</td><td class="wrap">${l.subject}</td><td>${+l.ok ? badge('Sent', 'approved') : badge('Failed', 'rejected')}${l.error ? html`<small class="warn">${l.error}</small>` : ''}</td></tr>`), 'No email has been sent yet.')}</section>`);

  const send = (email, btn) => attempt(async () => {
    btn.disabled = true; toast('Sending test email…');
    try {
      const r = await api('notify_test', {}, { email });
      if (r.ok) toast('Test email sent to ' + r.to.join(', ')); else openModal('The test email was not sent', html`<p class="error">${r.error}</p><p class="note">Fix the sender settings and try again.</p><footer><button class="btn" data-close>OK</button></footer>`);
    } finally { btn.disabled = false; route(); }
  });
  $('#testAll').onclick = e => send('', e.currentTarget);
  on(root, '[data-testone]', b => send(b.dataset.testone, b));
  const rcptForm = r => formModal(r ? 'Edit email' : 'Add email', [{ title: 'Receiving address', fields: [
    { name: 'email', label: 'Email address', type: 'email', value: r?.email, required: true, wide: true, auto: 'email' },
    { name: 'label', label: 'Name or note', value: r?.label, wide: true, hint: 'For example: Owner, Principal, HR inbox.' },
    { name: 'active', label: 'Receive the emails (untick to pause without deleting)', type: 'checkbox', wide: true, value: r ? +r.active : 1 }] }],
    'Save', async v => { await api('recipient_save', {}, { ...v, id: r?.id ?? 0 }); toast('Saved'); route(); });
  $('#addRcpt').onclick = () => rcptForm();
  on(root, '[data-editr]', b => rcptForm(d.recipients.find(r => r.id == b.dataset.editr)));
  on(root, '[data-delr]', b => confirmDo('Delete this email from the list? It will stop receiving notifications.', 'recipient_delete', { id: +b.dataset.delr }, 'Email removed'));
  $('#editMail').onclick = () => formModal('Sender settings', [
    { title: 'Gmail that sends the emails', note: 'Use the Gmail account and an App password (see the 4 steps on the page).', fields: [
      { name: 'smtp_user', label: 'Sending Gmail address', type: 'email', value: s.smtp_user, wide: true },
      { name: 'smtp_pass', label: 'App password', type: 'password', wide: true, auto: 'new-password', hint: s.smtp_pass_set ? 'A password is saved. Leave empty to keep it, or paste a new one to replace it.' : 'Paste the 16 letters from Google. Spaces are fine.' },
      ...(s.smtp_pass_set ? [{ name: 'clear_pass', label: 'Remove the saved password', type: 'checkbox', wide: true }] : []),
      { name: 'mail_from_name', label: 'Name shown on the emails', value: s.mail_from_name, wide: true },
      { name: 'notify_people', label: 'Also email the staff member, supervisor, HR and admin involved', type: 'checkbox', wide: true, value: s.notify_people === '1' ? 1 : 0 }] },
    { title: 'Links inside the emails', fields: [{ name: 'public_url', label: 'Website address', value: s.public_url, wide: true, hint: 'Leave empty to detect it automatically. If emails show a wrong link (for example localhost), type the real address, such as https://attendance.nurkidz.my/website/public' }] },
    { title: 'Mail server (normally no change needed for Gmail)', fields: [{ name: 'smtp_host', label: 'Mail server', value: s.smtp_host, required: true },
      { name: 'smtp_port', label: 'Port', type: 'number', value: s.smtp_port, required: true }, { name: 'smtp_secure', label: 'Connection', type: 'select', value: s.smtp_secure, options: [['tls', 'TLS (port 587)'], ['ssl', 'SSL (port 465)'], ['none', 'None']] },
      { name: 'smtp_insecure', label: 'Skip the certificate check (only if XAMPP shows a certificate error)', type: 'checkbox', wide: true, value: s.smtp_insecure === '1' ? 1 : 0 }] }],
    'Save settings', async v => { await api('notify_settings_save', {}, v); toast('Sender settings saved'); route(); });
};
