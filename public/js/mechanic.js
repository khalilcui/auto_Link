// Mechanic dashboard logic: profile and verification, online switch, live requests, offers and counters,
// the active job (On my way, arrival code, Work finished) and history. Live updates come from Socket.IO.

(async function () { // run at once, inside its own scope
  const { api, el, toast, press, state, fieldError, rs, stars, about, ago, socket, poll, same, shell, PART_LABELS, STATUS_LABELS } = window.UI; // helpers
  const user = await shell(); // greeting, menu, logout
  if (!user) return; // not logged in
  window.Chat.setUser(user.id); // for chat bubbles

  const ACTIVE = ['accepted', 'on_the_way', 'in_progress']; // a running job
  const $ = (id) => document.getElementById(id); // find by id
  let profile = null; // profile from the server
  let offers = []; // my offers and jobs
  let skills = new Set(); // skills chosen in the form
  let loc = null; // workshop location chosen in the form
  const openCounters = new Set(); // offers whose counter box is open
  let openList = null; // last list of open requests (for the no-socket check)
  let lastReview = null; // time of the newest review shown (for the no-socket check)

  // ---------- Profile, header, stats ----------
  async function loadProfile() { // profile, stats and reviews
    let data; // filled below
    try { data = await api('/mechanics/me'); } catch (err) { toast(err.message, 'error'); return; } // could not load
    profile = data.profile; // keep the profile
    $('head-title').textContent = profile.name; // workshop / mechanic name
    const statusText = { verified: 'Verified mechanic', pending: 'Waiting for admin verification', rejected: 'Profile rejected' }[profile.status]; // status in words
    $('head-sub').textContent = profile.status === 'verified' ? `${statusText} · ${profile.area || 'location set'}` : statusText; // line under the title
    const sw = $('online'); // online switch
    sw.classList.toggle('on', profile.is_online); // switch look
    sw.setAttribute('aria-checked', String(profile.is_online)); // switch state for screen readers
    sw.disabled = profile.status !== 'verified'; // only verified mechanics can go online
    $('online-text').textContent = profile.is_online ? 'Online' : 'Offline'; // switch text
    $('earnings').textContent = rs(data.stats.earnings); // money earned
    $('completed').textContent = data.stats.completed; // finished jobs on Auto Link
    $('jobs-hint').textContent = `${profile.jobs_done} jobs in total`; // total jobs
    $('rating').textContent = stars(profile.rating_avg); // average stars
    $('rating-hint').textContent = data.reviews.length ? `Latest: ${'★'.repeat(data.reviews[0].stars)}` : 'No reviews yet'; // latest review stars
    renderNotice(); // top notice
    renderReviews(data.reviews); // History view
    lastReview = data.reviews[0] ? data.reviews[0].created_at : ''; // remember the newest review (for the no-socket check)
    fillForm(); // Profile form
  }

  // Top notice explaining what to do next
  function renderNotice() { // what to do next
    const n = $('notice'); // the notice tile
    let title = '', text = '', button = null; // empty by default
    if (!profile.complete) { title = 'Complete your profile'; text = 'Add your skills, base rate, workshop location and CNIC so an admin can verify you.'; button = el('a', { class: 'btn btn-sm', href: '#profile', text: 'Complete profile' }); } // profile not filled in
    else if (profile.status === 'pending') { title = 'Waiting for verification'; text = 'An admin will check your details soon. You can see and answer requests after that.'; } // waiting for the admin
    else if (profile.status === 'rejected') { title = 'Your profile was rejected'; text = 'Check your details and save the profile again to ask for a new check.'; button = el('a', { class: 'btn btn-sm', href: '#profile', text: 'Update profile' }); } // admin rejected it
    else if (!profile.is_online) { title = 'You are offline'; text = 'Switch Online at the top to see new requests near you.'; } // verified but offline
    n.hidden = !title; // hide when nothing to say
    if (title) n.replaceChildren(el('div', { class: 'tile-head' }, el('p', { class: 'tile-title', text: title }), button), el('p', { class: 'hint', text })); // show title, button and text
  }

  // Online / offline switch
  $('online').addEventListener('click', (e) => press(e.currentTarget, async () => { // Online switch click
    const next = !profile.is_online; // flip
    await api('/mechanics/me', { method: 'PATCH', body: { is_online: next } }); // save the switch
    toast(next ? 'You are online. New requests will appear live.' : 'You are offline.'); // message
    await loadProfile(); // reload profile
    await loadOpen(); // reload requests
  }));

  // ---------- Profile form ----------
  const form = $('profile-form'); // the profile form
  const skillChips = Object.entries(PART_LABELS).map(([key, label]) => el('button', { class: 'chip', type: 'button', text: label, 'aria-pressed': 'false', onclick: (e) => { // one pill per skill
    if (skills.has(key)) skills.delete(key); else skills.add(key); // toggle
    e.currentTarget.classList.toggle('on', skills.has(key)); // pill look
    e.currentTarget.setAttribute('aria-pressed', String(skills.has(key))); // pill state for screen readers
  }, dataset: { skill: key } })); // remember the skill key
  $('skill-chips').append(...skillChips); // add the pills
  const areaSelect = $('area-select'); // area dropdown
  window.Geo.fillAreas(areaSelect); // fill the areas
  areaSelect.addEventListener('change', () => { const a = window.Geo.area(areaSelect.value); loc = { lat: a.lat, lng: a.lng, area: a.name }; $('location-hint').textContent = `Workshop area: ${a.name}`; }); // chosen area becomes the location
  $('use-location').addEventListener('click', (e) => press(e.currentTarget, async () => { // Use my location button
    const p = await window.Geo.current(); // ask the browser
    loc = { ...p, area: areaSelect.value }; // exact position, area name for display
    $('location-hint').textContent = 'Using your device location.'; // explain what is used
  }, $('location-hint'))); // errors under the buttons

  // Put the saved profile into the form
  function fillForm() { // saved values into the form
    skills = new Set(profile.skills); // saved skills
    skillChips.forEach((c) => { c.classList.toggle('on', skills.has(c.dataset.skill)); c.setAttribute('aria-pressed', String(skills.has(c.dataset.skill))); }); // light the saved skills
    form.elements.experience_years.value = profile.experience_years || ''; // experience
    form.elements.base_rate.value = profile.base_rate || ''; // base rate
    form.elements.bio.value = profile.bio || ''; // about text
    form.elements.cnic.value = profile.cnic || ''; // CNIC
    if (profile.lat !== null) { // location saved?
      loc = { lat: profile.lat, lng: profile.lng, area: profile.area }; // use it
      $('location-hint').textContent = `Saved: ${profile.area || 'your location'}`; // show it
      if (window.Geo.AREAS.some((a) => a.name === profile.area)) areaSelect.value = profile.area; // select the saved area
    } else $('location-hint').textContent = 'Choose your area or use your location.'; // nothing saved yet
    const tag = $('status-tag'); // status tag
    tag.textContent = { verified: 'Verified', pending: 'Pending check', rejected: 'Rejected' }[profile.status]; // tag text
    tag.className = 'tag ' + { verified: 'tag-green', pending: 'tag-blue', rejected: 'tag-red' }[profile.status]; // tag colour
  }

  form.addEventListener('submit', (e) => { // profile form sent
    e.preventDefault(); // no page reload
    const f = form.elements; // form fields
    const body = { skills: [...skills], experience_years: Number(f.experience_years.value), base_rate: Number(f.base_rate.value), bio: f.bio.value, // data to send
      cnic: f.cnic.value.trim(), lat: loc && loc.lat, lng: loc && loc.lng, area: (loc && loc.area) || areaSelect.value }; // what we send
    $('skills-error').textContent = body.skills.length ? '' : 'Choose at least one skill'; // errors beside fields
    fieldError(form, 'experience_years', f.experience_years.value !== '' && body.experience_years >= 0 && body.experience_years <= 60 ? '' : 'Enter 0 to 60 years'); // experience check
    fieldError(form, 'base_rate', body.base_rate >= 100 ? '' : 'Enter at least Rs. 100'); // rate check
    fieldError(form, 'cnic', /^\d{5}-\d{7}-\d$/.test(body.cnic) ? '' : 'Use the format 00000-0000000-0'); // CNIC format check
    if (!loc) { const a = window.Geo.area(areaSelect.value); loc = { lat: a.lat, lng: a.lng, area: a.name }; body.lat = a.lat; body.lng = a.lng; body.area = a.name; } // default: chosen area
    if (form.querySelector('.field.invalid') || !body.skills.length) return; // stop on errors
    press($('profile-save'), async () => { // save with button feedback
      await api('/mechanics/me', { method: 'PATCH', body }); // save on the server
      toast('Profile saved'); // message
      await loadProfile(); // reload profile
      await loadOpen(); // reload requests
    }, $('profile-msg')); // errors under the form
  });

  // ---------- Live requests ----------
  async function loadOpen() { // Live requests tile
    const box = $('open-list'); // the list box
    if (!profile || profile.status !== 'verified') return state(box, 'empty', 'Requests appear after verification', 'Complete your profile and wait for an admin to verify you.'); // not verified yet
    if (!profile.is_online) return state(box, 'empty', 'You are offline', 'Switch Online at the top to see requests near you.'); // offline
    let list; // filled below
    try { list = (await api('/requests/open')).requests; } catch (err) { return state(box, 'error', 'Could not load requests', err.message); } // load, or show an error
    openList = list; // remember for the no-socket check
    if (!list.length) return state(box, 'empty', 'No open requests right now', 'New requests that match your skills appear here live.'); // empty state
    box.replaceChildren(...list.map(requestCard)); // one card per request
  }

  function requestCard(r) { // one request card
    const input = el('input', { type: 'number', min: '100', step: '50', inputmode: 'numeric', placeholder: `Your price, e.g. ${profile.base_rate || 1500}`, 'aria-label': 'Your price' }); // price box
    const msg = el('p', { class: 'form-msg', role: 'alert' }); // error line
    const send = el('button', { class: 'btn btn-sm', type: 'button', text: 'Send offer', onclick: (e) => { // Send offer button
      const price = Number(input.value); // typed price
      if (!(price >= 100)) { msg.textContent = 'Enter at least Rs. 100'; return; } // too low
      press(e.currentTarget, async () => { // send with feedback
        await api(`/requests/${r.id}/offers`, { method: 'POST', body: { price } }); // save the offer
        toast('Offer sent to the client'); // message
        await Promise.all([loadOpen(), loadOffers()]); // reload both lists
      }, msg); // errors in msg
    } }); // end of the button
    return el('div', { class: 'card' }, // the card
      el('div', { class: 'tile-head' }, el('span', { class: 'tag tag-red', text: PART_LABELS[r.part] }), el('span', { class: 'tile-label', text: ago(r.created_at) })), // part tag and time
      el('div', { class: 'offer' }, // price and details
        el('div', {}, el('p', { class: 'price', text: rs(r.offer_price) }), el('p', { class: 'price-label', text: 'Client\u2019s price' })), // client price
        el('div', {}, el('p', { class: 'offer-name', text: `${r.make} ${r.model} ${r.year}` }), el('p', { class: 'hint', text: r.description }), // car and problem
          el('div', { class: 'meta' }, el('span', { text: about(r.km, r.minutes) }), el('span', { text: 'Exact address after the client accepts' })))), // distance only, no address
      r.my_offer_id // already offered?
        ? el('div', { class: 'row', style: 'margin-top:12px' }, el('span', { class: 'tag tag-green', text: `Offer sent: ${rs(r.my_price)}` }), // offer sent tag
          el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Chat', onclick: () => window.Chat.open(r.my_offer_id, `Chat about ${PART_LABELS[r.part]}`, user.id) })) // Chat button
        : el('div', { style: 'margin-top:12px' }, el('div', { class: 'row' }, input, send), msg)); // or the price box
  }

  // ---------- My offers and the active job ----------
  async function loadOffers() { // my offers and jobs
    try { offers = (await api('/offers/mine')).offers; } catch (err) { return state($('offer-list'), 'error', 'Could not load your offers', err.message); } // load, or show an error
    renderOffers(); // My offers
    renderHistory(); // History
    await renderJob(); // Active job
  }

  function renderOffers() { // My offers tile
    const box = $('offer-list'); // the list box
    const pending = offers.filter((o) => o.status === 'pending' && o.request_status === 'open'); // still bargaining
    const closed = offers.filter((o) => o.status === 'rejected').slice(0, 3); // a few recent closed ones
    if (!pending.length && !closed.length) return state(box, 'empty', 'No offers yet', 'Send a price on a live request to start bargaining.'); // empty state
    box.replaceChildren(...pending.map(offerCard), ...closed.map((o) => el('div', { class: 'card dim request-card' }, // pending cards, then closed ones
      el('div', {}, el('p', { class: 'offer-name', text: `${PART_LABELS[o.part]} · ${o.make} ${o.model}` }), el('p', { text: `Your last price ${rs(o.price)}` })), // closed offer text
      el('span', { class: 'tag tag-grey', text: 'Closed' })))); // Closed tag
  }

  function offerCard(o) { // one offer card
    const clientTurn = o.last_by === 'mechanic'; // waiting for the client
    const input = el('input', { type: 'number', min: '100', step: '50', inputmode: 'numeric', placeholder: 'New price in Rs.', 'aria-label': 'Counter price' }); // counter price box
    const counter = (price, button) => press(button, async () => { // send a price (agree or counter)
      await api(`/offers/${o.id}/counter`, { method: 'POST', body: { price } }); // save it
      openCounters.delete(o.id); // close the box
      toast(price === o.price ? 'You agreed to the client\u2019s price' : 'Counter-offer sent'); // message
      await loadOffers(); // reload
    });
    const box = el('div', { class: 'counter-box', hidden: !openCounters.has(o.id) }, input, el('button', { class: 'btn btn-sm', type: 'button', text: 'Send counter', onclick: (e) => { // counter box with its button
      const price = Number(input.value); // typed price
      if (!(price >= 100)) { toast('Enter at least Rs. 100', 'error'); return; } // too low
      counter(price, e.currentTarget); // send it
    } })); // end of the box
    return el('div', { class: 'card offer' + (clientTurn ? '' : ' best') }, // the card
      el('div', {}, el('p', { class: 'price', text: rs(o.price) }), el('p', { class: 'price-label', text: clientTurn ? 'Your price' : 'Client\u2019s counter' })), // big price and who set it
      el('div', {}, el('p', { class: 'offer-name with-av' }, window.UI.avatar({ id: o.client_id, name: o.client_name, avatar_v: o.client_avatar_v }, 32), `${o.client_name} · ${PART_LABELS[o.part]}`), // client picture, name and part
        el('div', { class: 'meta' }, el('span', { text: `${o.make} ${o.model} ${o.year}` }), el('span', { text: `Client first offered ${rs(o.offer_price)}` }), el('span', { text: about(o.km, o.minutes) })), // car, first offer, distance
        el('p', { class: clientTurn ? 'hint' : 'reason', text: clientTurn ? 'Waiting for the client to answer.' : 'Your turn: agree or send a new price.' })), // whose turn it is
      el('div', { class: 'actions-col' }, // buttons
        clientTurn ? null : el('button', { class: 'btn btn-sm btn-green', type: 'button', text: `Agree to ${rs(o.price)}`, onclick: (e) => counter(o.price, e.currentTarget) }), // Agree button
        clientTurn ? null : el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Counter', onclick: () => { box.hidden = !box.hidden; if (box.hidden) openCounters.delete(o.id); else { openCounters.add(o.id); input.focus(); } } }), // Counter button
        el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Chat', onclick: () => window.Chat.open(o.id, `Chat with ${o.client_name}`, user.id) })), // Chat button
      box); // counter box
  }

  async function renderJob() { // Active job tile
    const tile = $('job-tile'); // the tile
    const job = offers.find((o) => o.is_my_job && ACTIVE.includes(o.request_status)); // running job, if any
    tile.classList.toggle('glow', Boolean(job)); // glow while a job runs
    const head = (tag) => el('div', { class: 'tile-head' }, el('p', { class: 'tile-title', text: 'Active job' }), tag ? el('span', { class: 'tag tag-green', text: tag }) : null); // tile header
    if (!job) { // no job
      const box = el('div'); state(box, 'empty', 'No active job', 'When a client accepts your offer, the job appears here with the exact address.'); // empty state
      renderMap(null); // hide the map and stop sharing
      return tile.replaceChildren(head(), box); // show it
    }
    let r; // filled below
    try { r = (await api('/requests/' + job.request_id)).request; } catch (err) { const box = el('div'); state(box, 'error', 'Could not load the job', err.message); return tile.replaceChildren(head(), box); } // job details with address
    const msg = el('p', { class: 'form-msg', role: 'alert' }); // error line
    const step = (path, okText) => (e) => press(e.currentTarget, async () => { // one job step button
      await api(`/requests/${r.id}/${path}`, { method: 'POST', body: path === 'arrive' ? { code: codeInput.value.trim() } : undefined }); // call start, arrive or finish
      toast(okText); // message
      await Promise.all([loadOffers(), loadProfile()]); // reload
    }, msg); // errors in msg
    const codeInput = el('input', { inputmode: 'numeric', maxlength: '4', placeholder: '4-digit code', 'aria-label': 'Arrival code', autocomplete: 'off' }); // arrival code box
    const stepIndex = { accepted: 1, on_the_way: 2, in_progress: 3 }[r.status]; // how far along
    const controls = []; // buttons for this status
    if (r.status === 'accepted') controls.push(el('button', { class: 'btn', type: 'button', text: 'On my way', onclick: step('start', 'The client knows you are on the way') })); // On my way
    if (['accepted', 'on_the_way'].includes(r.status)) controls.push(el('p', { class: 'tile-label', text: 'At the car? Ask the client for the code.' }), // code box until arrival
      el('div', { class: 'row' }, codeInput, el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'I have arrived', onclick: step('arrive', 'Code correct. You can start the work.') }))); // code input and button
    if (r.status === 'in_progress') controls.push(el('button', { class: 'btn btn-green', type: 'button', text: 'Work finished, cash received', onclick: step('finish', 'Job finished. Well done!') })); // finish button
    tile.replaceChildren(head(STATUS_LABELS[r.status]), // draw the tile
      el('p', { class: 'big-number', text: rs(r.final_price) }), el('p', { class: 'tile-label', text: 'Agreed price, paid in cash' }), // agreed price
      el('dl', { class: 'kv', style: 'margin-top:12px' }, // job facts
        el('dt', { text: 'Client' }), el('dd', { class: 'with-av' }, window.UI.avatar(r.client, 24), r.client.name), el('dt', { text: 'Phone' }), el('dd', { text: r.client.phone || 'Not given' }), // client and phone
        el('dt', { text: 'Address' }), el('dd', { text: r.address }), el('dt', { text: 'Car' }), el('dd', { text: `${r.car.make} ${r.car.model} ${r.car.year}` }), // address and car
        el('dt', { text: 'Problem' }), el('dd', { text: `${PART_LABELS[r.part]}: ${r.description}` })), // the problem
      el('div', { class: 'steps-bar' }, ...[0, 1, 2, 3].map((i) => el('span', { class: i < stepIndex ? 'done' : '' }))), // progress bars
      el('div', { class: 'steps-text' }, ...['Accepted', 'On the way', 'Arrived', 'Done'].map((t) => el('span', { text: t }))), // step names
      el('div', { class: 'list', style: 'margin-top:14px' }, ...controls), msg); // the buttons
    renderMap(r); // map with both positions
  }

  // ---------- Live map and "On my way" location sharing ----------
  let jobMap = null; // Leaflet map, created the first time it is shown
  let mapJob = null; // the running job shown on the map
  let tracking = null; // { id, stop, timer, lastSent, latest } while sharing the location
  let myPos = null; // my newest position

  function renderMap(r) { // called after every job refresh
    const tile = $('map-tile'); // the tile
    mapJob = r; // remember the job
    tile.hidden = !r; // only while a job runs
    if (!r) { stopTracking(); return; } // no job: stop sharing
    if (!jobMap) jobMap = window.LiveMap.create($('job-map'), r); // first time: create the map
    if (r.status === 'on_the_way') startTracking(r); else stopTracking(); // share only while driving
    if (!myPos) myPos = r.live || (profile.lat !== null ? { lat: profile.lat, lng: profile.lng } : null); // start at my last live point or my workshop
    if (jobMap) { // the map loaded
      jobMap.setPin('client', r, { title: 'Client\u2019s car' }); // the client's exact place
      if (r.status === 'in_progress') jobMap.removePin('mechanic'); // arrived: one pin is enough
      else if (myPos) jobMap.setPin('mechanic', myPos, { draggable: true, title: 'You', onDrag: onPinDrag }); // my pin (can be dragged)
      jobMap.refresh(); // re-measure and show both pins
    }
    showEta(); // the line above the map
  }

  // Line above the map, e.g. "Sharing your location. The client is about 3.2 km away, about 8 min"
  function showEta(note) { // note = optional extra message (for example a location error)
    if (!mapJob) return; // no job
    const dist = myPos ? window.Geo.aboutText(window.Geo.roadKm(myPos, mapJob)) : ''; // distance to the client
    const text = { // by status
      accepted: `Press "On my way" to share your live location. The client is ${dist || 'waiting'}.`, // not driving yet
      on_the_way: `Sharing your location. The client is ${dist || 'nearby'}.`, // driving
      in_progress: 'You have arrived. Location sharing is off.', // arrived
    }[mapJob.status] || ''; // other statuses: nothing
    const extra = note || (tracking && tracking.note) || ''; // a given note, or the saved location problem
    $('map-eta').textContent = extra ? `${text} ${extra}` : text; // show it
    const live = mapJob.status === 'on_the_way'; // sharing now?
    $('map-tag').textContent = live ? 'Sharing live' : 'Not sharing'; // small tag
    $('map-tag').className = 'tag ' + (live ? 'tag-green' : 'tag-grey'); // green while sharing
  }

  // Start following the device position for this job
  function startTracking(r) { // after "On my way"
    if (tracking && tracking.id === r.id) return; // already sharing this job
    stopTracking(); // stop any old job first
    tracking = { id: r.id, stop: null, timer: null, lastSent: 0, latest: null, note: '' }; // fresh state (note = location problem text)
    tracking.stop = window.Geo.watch( // follow the device position
      (p) => { tracking.note = ''; myPos = p; if (jobMap) jobMap.setPin('mechanic', p, { draggable: true, title: 'You', onDrag: onPinDrag }); queueSend(p); showEta(); }, // new position: move pin, send, update text
      (message) => { tracking.note = message; if (myPos) queueSend(myPos); showEta(); } // no GPS: send the pin position, explain the drag fallback
    );
  }

  // Stop sharing (arrived, job finished or cancelled, or the page closes)
  function stopTracking() { // safe to call many times
    if (!tracking) return; // not sharing
    if (tracking.stop) tracking.stop(); // stop watching the device position
    clearTimeout(tracking.timer); // cancel a waiting send
    tracking = null; // forget it
  }
  window.addEventListener('pagehide', stopTracking); // page closed or left

  // The mechanic dragged his pin (useful when location is off)
  function onPinDrag(p) { // p = { lat, lng }
    myPos = p; // new position
    if (tracking) queueSend(p); // share it while driving
    showEta(tracking ? '' : 'Press "On my way" first to share your position.'); // update the text
  }

  // Send the newest position, at most once every 10 seconds
  function queueSend(p) { // called on every move
    if (!tracking) return; // not sharing
    tracking.latest = p; // keep only the newest position
    if (tracking.timer) return; // a send is already waiting
    const wait = Math.max(0, 10000 - (Date.now() - tracking.lastSent)); // time left until 10 s since the last send
    const t = tracking; // this sharing session
    t.timer = setTimeout(async () => { // send later (or now)
      t.timer = null; // ready for the next one
      if (tracking !== t) return; // sharing stopped meanwhile
      t.lastSent = Date.now(); // remember when we sent
      try { await api(`/requests/${t.id}/location`, { method: 'POST', body: t.latest }); } // save on the server, which tells the client
      catch (err) { showEta(err.message); } // show the problem but keep trying
    }, wait); // wait time
  }

  // ---------- History ----------
  function renderHistory() { // History view
    const done = offers.filter((o) => o.is_my_job && o.request_status === 'done'); // finished jobs
    if (!done.length) return state($('done-list'), 'empty', 'No finished jobs yet', 'Jobs you finish appear here with the price.'); // empty state
    $('done-list').replaceChildren(...done.map((o) => el('div', { class: 'card request-card' }, // one card per finished job
      el('div', {}, el('p', { class: 'offer-name', text: `${PART_LABELS[o.part]} · ${o.make} ${o.model}` }), el('p', { text: `${o.client_name} · ${ago(o.request_updated)}` })), // part, car, client, time
      el('p', { class: 'price', text: rs(o.final_price) })))); // price
  }

  function renderReviews(reviews) { // reviews list
    if (!reviews.length) return state($('review-list'), 'empty', 'No reviews yet', 'Clients rate you after each finished job.'); // empty state
    $('review-list').replaceChildren(...reviews.map((v) => el('div', { class: 'card' }, // one card per review
      el('p', { class: 'offer-name', text: '★'.repeat(v.stars) + '☆'.repeat(5 - v.stars) }), v.comment ? el('p', { class: 'hint', text: `\u201C${v.comment}\u201D` }) : null, // stars and comment
      el('p', { class: 'tile-label', text: `${v.client_name} · ${ago(v.created_at)}` })))); // client and time
  }

  // ---------- Live updates ----------
  function flash(id) { const t = $(id); t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); } // bounce a tile
  if (socket) { // only if Socket.IO loaded
    socket.on('request:new', async (d) => { if (profile && profile.is_online) { toast(`New ${d.part} request nearby`, 'info'); await loadOpen(); flash('requests-tile'); } }); // new request for my skills
    socket.on('offer:updated', async (d) => { // an offer changed
      if (d.accepted) toast('Your offer was accepted! See the active job.', 'info'); // I won the job
      await Promise.all([loadOffers(), loadOpen()]); // reload lists
      flash(d.accepted ? 'job-tile' : 'offers-tile'); // bounce the right tile
    });
    socket.on('job:status', async (d) => { if (d.status === 'cancelled') toast('A client cancelled a request', 'info'); await Promise.all([loadOffers(), loadOpen()]); }); // job status changed
    socket.on('review:new', async (d) => { toast(`New ${d.stars}-star review`, 'info'); await loadProfile(); }); // new review
    socket.on('profile:status', async (d) => { toast(d.status === 'verified' ? 'You are verified! Go online to get requests.' : 'Your profile was rejected.', 'info'); await loadProfile(); await loadOpen(); }); // admin changed my status
  }

  // ---------- No live connection (Vercel): check for changes every 5 seconds ----------
  poll(async () => { // runs only while the socket is missing or down
    if (!profile) return; // not loaded yet
    const data = await api('/mechanics/me'); // my profile and reviews now
    const me = data.profile; // my profile now
    const newest = data.reviews[0] ? data.reviews[0].created_at : ''; // time of my newest review
    if (lastReview !== null && newest !== lastReview) { toast(`New ${data.reviews[0].stars}-star review`, 'info'); await loadProfile(); return; } // a client rated me
    if (me.status !== profile.status) { toast(me.status === 'verified' ? 'You are verified! Go online to get requests.' : 'Your profile status changed.', 'info'); await loadProfile(); await loadOpen(); return; } // admin changed my status
    const mine = (await api('/offers/mine')).offers; // my offers and jobs now
    if (!same(mine, offers)) { // something changed
      const won = mine.some((o) => o.is_my_job && o.request_status === 'accepted' && !offers.some((x) => x.id === o.id && x.is_my_job)); // a client just accepted me
      if (won) toast('Your offer was accepted! See the active job.', 'info'); // same notice as the live version
      await Promise.all([loadOffers(), loadProfile()]); flash(won ? 'job-tile' : 'offers-tile'); // redraw
    }
    if (profile.status === 'verified' && profile.is_online) { // I can see requests
      const open = (await api('/requests/open')).requests; // open requests now
      if (!same(open, openList)) { await loadOpen(); flash('requests-tile'); } // new or changed requests
    }
  });

  // ---------- Start ----------
  state($('open-list'), 'loading', 'Loading requests'); // loading state
  state($('offer-list'), 'loading', 'Loading offers'); // loading state
  state($('done-list'), 'loading', 'Loading jobs'); // loading state
  await loadProfile(); // profile first
  await Promise.all([loadOpen(), loadOffers()]); // then the lists
})(); // run the function
