// Admin dashboard logic: load counts, list mechanics with Verify / Reject buttons, and list all jobs.
// The server checks the admin role on every /api/admin route; this file only shows the data.

(async function () { // run at once, inside its own scope
  const { api, el, toast, press, state, rs, stars, ago, shell, PART_LABELS, STATUS_LABELS } = window.UI; // helpers
  const user = await shell(); // greeting, menu, logout
  if (!user) return; // not logged in
  const $ = (id) => document.getElementById(id); // find by id

  // Numbers in the top tiles
  async function loadCounts() { // top tiles
    try { // may fail
      const { counts } = await api('/admin/counts'); // ask the server
      $('c-pending').textContent = counts.pending; // mechanics to check
      $('c-verified').textContent = counts.verified; // verified count
      $('c-clients').textContent = counts.clients; // clients count
      $('c-open').textContent = counts.open_requests; // open requests count
      $('c-done').textContent = counts.done_jobs; // finished jobs count
      $('head-sub').textContent = counts.pending ? `${counts.pending} mechanic${counts.pending > 1 ? 's are' : ' is'} waiting for you.` : 'Nobody is waiting. All mechanics are checked.'; // line under the title
    } catch (err) { toast(err.message, 'error'); } // show the error
  }

  // Mechanic list with actions
  async function loadMechanics() { // mechanic cards
    const box = $('mech-list'); // the list box
    let list; // filled below
    try { list = (await api('/admin/mechanics')).mechanics; } catch (err) { return state(box, 'error', 'Could not load mechanics', err.message); } // load, or show an error
    if (!list.length) return state(box, 'empty', 'No mechanics yet', 'Mechanics appear here after they register.'); // empty state
    box.replaceChildren(...list.map((m) => { // one card per mechanic
      const tagClass = { pending: 'tag-blue', verified: 'tag-green', rejected: 'tag-red' }[m.status]; // status colour
      const setStatus = (status) => (e) => press(e.currentTarget, async () => { // Verify/Reject click handler
        await api(`/admin/mechanics/${m.id}`, { method: 'PATCH', body: { status } }); // save
        toast(status === 'verified' ? `${m.name} is verified` : `${m.name} was rejected`); // success message
        await Promise.all([loadMechanics(), loadCounts()]); // reload list and counts
      });
      const complete = m.skills.length && m.cnic && m.base_rate > 0; // profile filled in?
      return el('div', { class: 'card request-card' + (m.status === 'rejected' ? ' dim' : '') }, // the card
        el('div', {}, // left side
          el('p', { class: 'offer-name with-av' }, window.UI.avatar(m, 32), m.name, ' ', el('span', { class: 'tag ' + tagClass, text: m.status[0].toUpperCase() + m.status.slice(1) })), // name and status tag
          el('div', { class: 'meta' }, el('span', { text: m.email }), el('span', { text: m.phone || 'No phone' }), el('span', { text: `CNIC ${m.cnic || 'not given'}` })), // contact and CNIC (admin only)
          el('div', { class: 'meta' }, el('span', { text: m.skills.length ? m.skills.map((s) => PART_LABELS[s]).join(', ') : 'No skills yet' }), // skills
            el('span', { text: `${m.experience_years} years` }), el('span', { text: m.base_rate ? `from ${rs(m.base_rate)}` : 'No rate' }), // experience and rate
            el('span', { text: m.area || 'No location' }), el('span', { text: `${stars(m.rating_avg)} · ${m.jobs_done} jobs` })), // area and rating
          complete ? null : el('p', { class: 'hint', text: 'Profile not complete yet.' })), // warn if the profile is incomplete
        el('div', { class: 'actions-col' }, // buttons
          m.status !== 'verified' ? el('button', { class: 'btn btn-sm btn-green', type: 'button', text: 'Verify', disabled: !complete, onclick: setStatus('verified') }) : null, // Verify (only when complete)
          m.status !== 'rejected' ? el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Reject', onclick: setStatus('rejected') }) : null)); // Reject
    }));
  }

  // All jobs as a table
  async function loadJobs() { // jobs table
    const box = $('job-list'); // the table box
    let jobs; // filled below
    try { jobs = (await api('/admin/jobs')).jobs; } catch (err) { return state(box, 'error', 'Could not load jobs', err.message); } // load, or show an error
    if (!jobs.length) return state(box, 'empty', 'No jobs yet', 'Requests from clients appear here.'); // empty state
    const head = el('tr', {}, ...['#', 'Part', 'Client', 'Mechanic', 'Price', 'Status', 'Posted'].map((t) => el('th', { text: t }))); // header row
    const rows = jobs.map((j) => el('tr', {}, // one row per job
      el('td', { text: j.id }), el('td', { text: PART_LABELS[j.part] }), el('td', { text: j.client_name }), el('td', { text: j.mechanic_name || '-' }), // id, part, names
      el('td', { text: rs(j.final_price || j.offer_price) }), el('td', {}, el('span', { class: 'tag tag-grey', text: STATUS_LABELS[j.status] })), el('td', { text: ago(j.created_at) }))); // price, status, time
    box.replaceChildren(el('table', { class: 'table' }, el('thead', {}, head), el('tbody', {}, ...rows))); // show the table
  }

  state($('mech-list'), 'loading', 'Loading mechanics'); // loading state
  state($('job-list'), 'loading', 'Loading jobs'); // loading state
  await Promise.all([loadCounts(), loadMechanics(), loadJobs()]); // load everything at once
})(); // run the function
