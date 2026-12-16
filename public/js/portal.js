// ===== PORTAL TAB =====
// Shows the Nurkidz Staff Portal (portal.php) inside the website. Everyone uses the same login as the rest of the website.
// Admin can add, edit, order and remove the portal links with the "Manage links" button.
const PT = { manage: false };
const ACCESS_LABEL = { all: 'Everyone', hr: 'Admin and HR', admin: 'Admin only' };

function portalLinkForm(d, l) {
  const f = (name, label, extra = {}) => ({ name, label, value: l?.[name], ...extra });
  formModal(l ? 'Edit portal link' : 'Add portal link', [{ title: 'Link details', fields: [
    f('title', 'Name', { required: true, wide: true, hint: 'Shown on the card, for example "Pendaftaran".' }),
    f('description', 'Short description', { wide: true, hint: 'One line under the name (optional).' }),
    f('url', 'Website address', { type: 'url', required: true, wide: true, hint: 'Starts with https://' }),
    f('icon', 'Picture', { type: 'select', options: d.icons.map(i => [i, i]), value: l?.icon || 'link' }),
    f('access', 'Who can see it', { type: 'select', options: Object.entries(ACCESS_LABEL), value: l?.access || 'all' })] },
    ...(d.departments?.length ? [{ title: 'Departments that can see it', note: 'Tick the departments that should see this link. If you tick none, everyone allowed by "Who can see it" sees it (this is how all your existing links work now). Admin always sees every link.',
      fields: [f('dept_ids', 'Departments', { type: 'checks', value: l?.dept_ids || [], options: d.departments.map(x => [x.id, x.name, x.group_name]) })] }] : [])],
    'Save link', async v => { await api('portal_link_save', {}, { ...v, id: l?.id ?? 0 }); toast('Link saved'); route(); });
}

async function portalManage(root) {
  const d = await api('portal_links');
  put(root, html`<section class="card"><div class="card-head"><div><h2>Manage links</h2><p class="sub">${d.links.length} links. People only receive the links they are allowed to see.</p></div>
      <div class="actions"><button class="btn small" id="plAdd">Add link</button></div></div>
    ${table(['Order', 'Name', 'Address', 'Who can see it', ...(d.departments?.length ? ['Departments'] : []), 'Action'], d.links.map((l, i) => html`<tr>
      <td><div class="btn-row"><button class="btn ghost small" data-plmove="-1" data-id="${l.id}" aria-label="Move up" ${i === 0 ? new Safe('disabled') : ''}>↑</button><button class="btn ghost small" data-plmove="1" data-id="${l.id}" aria-label="Move down" ${i === d.links.length - 1 ? new Safe('disabled') : ''}>↓</button></div></td>
      <td>${l.title}<small>${l.description}</small></td><td><a href="${l.url}" target="_blank" rel="noopener">${l.url}</a></td><td>${badge(ACCESS_LABEL[l.access], l.access === 'all' ? 'approved' : 'pending')}</td>${d.departments?.length ? html`<td>${l.depts?.length ? l.depts.map(n => badge(n, 'dept')) : html`<small>All departments</small>`}</td>` : ''}
      <td><div class="btn-row"><button class="btn ghost small" data-pledit="${l.id}">Edit</button><button class="btn danger small" data-pldel="${l.id}">Delete</button></div></td></tr>`), 'No links yet. Use "Add link".')}</section>`);
  $('#plAdd', root).onclick = () => portalLinkForm(d);
  on(root, '[data-pledit]', b => portalLinkForm(d, d.links.find(x => x.id == b.dataset.pledit)));
  on(root, '[data-pldel]', b => confirmDo('Delete this link from the portal?', 'portal_link_delete', { id: +b.dataset.pldel }));
  on(root, '[data-plmove]', b => attempt(async () => { await api('portal_link_move', {}, { id: +b.dataset.id, dir: +b.dataset.plmove }); portalManage(root); reloadPortalFrame(); }));
}
const reloadPortalFrame = () => { const f = $('#portalFrame'); if (f) f.contentWindow.location.reload(); };

pages.portal = async root => {
  put(root, html`
    <div class="page-bar"><p class="sub">Daily operations, pictures and team updates in one place.</p>
      <div class="actions"><a class="btn ghost" href="portal.php" target="_blank" rel="noopener">Open in a new tab</a>
        ${isAdmin() ? html`<button class="btn ${PT.manage ? '' : 'ghost'}" id="plManage">${PT.manage ? 'Hide links' : 'Manage links'}</button>` : ''}</div></div>
    <div id="plBox"></div>
    <div class="portal-wrap"><iframe id="portalFrame" src="portal.php" title="Nurkidz Staff Portal" allow="fullscreen"></iframe></div>`);
  if (isAdmin()) {
    $('#plManage').onclick = () => { PT.manage = !PT.manage; route(); };
    if (PT.manage) await portalManage($('#plBox'));
  }
};
