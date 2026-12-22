// Client dashboard logic: pick a part, post a request, compare and sort offers, counter, chat,
// accept one offer, see the arrival code and rate the job. Live updates come from Socket.IO.

(async function () { // run at once, inside its own scope
  const { api, el, toast, press, state, fieldError, rs, stars, about, ago, socket, poll, same, shell, PART_LABELS, STATUS_LABELS } = window.UI; // helpers
  const user = await shell(); // greeting, menu, logout
  if (!user) return; // redirected to login
  window.Chat.setUser(user.id); // chat needs to know which messages are mine

  const ACTIVE = ['open', 'accepted', 'on_the_way', 'in_progress']; // requests still running
  let cars = []; // the client's cars
  let requests = []; // the client's requests
  let currentId = null; // request shown on the home view
  let current = null; // its full details (with offers)
  let part = null; // part picked on the car
  let loc = { ...window.Geo.area('Wah Cantt') }; // location used for the request
  const openCounters = new Set(); // offers whose counter box is open (kept open across live refreshes)

  const $ = (id) => document.getElementById(id); // short way to find elements
  const form = $('request-form'); // the request form
  const carSelect = $('car-select'); // car dropdown

  // ---------- Part picker (SVG car + chips) ----------
  const svgParts = [...document.querySelectorAll('.car-part')]; // clickable shapes
  const chips = Object.entries(PART_LABELS).map(([key, label]) => el('button', { class: 'chip', type: 'button', text: label, dataset: { part: key }, onclick: () => pick(key) })); // one pill per part
  $('part-chips').append(...chips); // add the pills under the car

  // Light up the chosen part in red
  function pick(key) { // called by shapes and pills
    part = key; // remember
    form.elements.part.value = key; // hidden field
    svgParts.forEach((n) => n.classList.toggle('on', n.dataset.part === key)); // red glow on the shape
    chips.forEach((c) => c.classList.toggle('on', c.dataset.part === key)); // red pill
    $('picked-name').textContent = PART_LABELS[key]; // "You picked: Engine"
    $('request-msg').textContent = ''; // clear "choose a part" error
  }
  svgParts.forEach((n) => { // each SVG part
    n.addEventListener('click', () => pick(n.dataset.part)); // mouse or touch
    n.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(n.dataset.part); } }); // keyboard
  });
  const fromHome = new URLSearchParams(location.search).get('part'); // ?part=engine from the home page
  if (PART_LABELS[fromHome]) pick(fromHome); // pre-select the part

  // ---------- Location ----------
  const areaSelect = $('area-select'); // area dropdown
  window.Geo.fillAreas(areaSelect); // Wah Cantt, Taxila, ...
  const pickMap = window.LiveMap.create($('pick-map'), loc); // small map with a draggable pin
  const movePin = () => { if (pickMap) { pickMap.setPin('client', loc); pickMap.centre(loc); } }; // show loc on the map
  if (pickMap) pickMap.setPin('client', loc, { draggable: true, title: 'Your car', onDrag: (p) => { // the client drags the pin
    loc = p; // the pin position is now the request location
    $('location-hint').textContent = 'Using the pin position. Type your exact address below.'; // explain what is used
  } }); // end of the pin options
  areaSelect.addEventListener('change', () => { // typed address + chosen area
    loc = { ...window.Geo.area(areaSelect.value) }; // centre of that area
    movePin(); // move the pin there
    $('location-hint').textContent = `Using the centre of ${areaSelect.value}. Drag the pin to your exact place.`; // explain what is used
  });
  $('use-location').addEventListener('click', (e) => press(e.currentTarget, async () => { // Use my location button
    const p = await window.Geo.current(); // ask the browser
    loc = p; // exact position
    movePin(); // move the pin there
    $('location-hint').textContent = 'Using your device location. Add your address below.'; // explain what is used
    toast('Location found'); // success message
  }, $('location-hint'))); // errors go under the buttons

  // ---------- Header ----------
  function renderHead() { // greeting area
    const car = cars.find((c) => String(c.id) === carSelect.value) || cars[0]; // chosen car
    const btn = $('main-btn'); // the main button
    if (!car) { // no car yet: the main job is to add one
      $('head-title').textContent = 'Add your car'; // title
      $('head-sub').textContent = 'Add your car first, then tell us what needs fixing.'; // sub line
      btn.textContent = 'Add a car'; btn.href = '#cars'; // button goes to My cars
      return; // stop here
    }
    $('head-title').textContent = `${car.make} ${car.model} ${car.year}`; // e.g. Toyota Corolla 2018
    const running = requests.filter((r) => ACTIVE.includes(r.status)).length; // running requests
    $('head-sub').textContent = running ? `${running} request${running > 1 ? 's' : ''} in progress` : 'Tap the part that needs work.'; // how many are running
    btn.textContent = 'Post a request'; btn.href = '#home'; // button goes to the form
  }
  $('main-btn').addEventListener('click', () => { if (cars.length) setTimeout(() => form.elements.description.focus(), 50); }); // jump to the form
  carSelect.addEventListener('change', renderHead); // update when the car changes

  // ---------- Cars ----------
  async function loadCars() { // load own cars
    try { // may fail
      cars = (await api('/cars')).cars; // own cars
    } catch (err) { // failed
      state($('car-list'), 'error', 'Could not load your cars', err.message); // error state
      return; // stop
    }
    carSelect.replaceChildren(...cars.map((c) => new Option(`${c.make} ${c.model} ${c.year}`, c.id))); // dropdown
    if (!cars.length) state($('car-list'), 'empty', 'No cars yet', 'Add your first car with the form.'); // empty state
    else $('car-list').replaceChildren(...cars.map((c) => el('div', { class: 'card request-card' }, // one card per car
      el('div', {}, el('p', { class: 'offer-name', text: `${c.make} ${c.model}` }), el('p', { text: `Model year ${c.year}` })), // car name and year
      el('span', { class: 'tag tag-grey', text: 'Saved' })))); // small tag
    $('add-car-btn').hidden = cars.length > 0; // "Add a car" in the Car field only when there is no car
    carSelect.hidden = !cars.length; // empty dropdown is hidden
    renderHead(); // update the header
  }

  // Add-a-car popup: it borrows the same form as My cars (moved in while open, moved back after), so there is one add-car feature
  const carDialog = $('car-dialog'), carForm = $('car-form'), carFormHome = carForm.parentElement;
  function openCarDialog() {
    $('car-dialog-body').append(carForm); // move the form into the popup
    carDialog.showModal(); // modal: Esc closes it, focus stays inside
    carForm.elements.make.focus();
  }
  function closeCarDialog() { if (carDialog.open) carDialog.close(); } // the 'close' event below puts the form back
  carDialog.addEventListener('close', () => { // closed by Cancel, Esc or after saving
    carForm.reset(); ['make', 'model', 'year'].forEach((n) => fieldError(carForm, n, '')); $('car-msg').textContent = ''; // nothing changed, no old errors
    carFormHome.append(carForm); // back to My cars
    $('add-car-btn').focus({ preventScroll: true });
  });
  carDialog.addEventListener('click', (e) => { if (e.target === carDialog) closeCarDialog(); }); // tap outside the box closes it
  $('add-car-btn').addEventListener('click', openCarDialog);
  $('car-cancel').addEventListener('click', closeCarDialog);

  $('car-form').addEventListener('submit', (e) => { // Add a car form
    e.preventDefault(); // stay on the page
    const f = e.currentTarget; // the car form
    const make = f.elements.make.value.trim(), model = f.elements.model.value.trim(), year = Number(f.elements.year.value); // values
    fieldError(f, 'make', make ? '' : 'Enter the make'); // errors beside fields
    fieldError(f, 'model', model ? '' : 'Enter the model'); // model check
    fieldError(f, 'year', year >= 1960 && year <= 2035 ? '' : 'Enter a year from 1960'); // year check
    if (!make || !model || !(year >= 1960 && year <= 2035)) return; // stop on errors
    press($('car-save'), async () => { // save with button feedback
      const { car } = await api('/cars', { method: 'POST', body: { make, model, year } }); // save
      f.reset(); // empty the form
      toast('Car saved'); // success message
      const first = !cars.length; // was this the first car?
      const inPopup = carDialog.open; // saved from the request form's popup?
      await loadCars(); // reload the list
      carSelect.value = car.id; renderHead(); // the new car is chosen in the request form
      fieldError(form, 'car_id', ''); // clear "Add a car first"
      if (inPopup) closeCarDialog(); // back to the request form
      else if (first) location.hash = '#home'; // go on to the request form
    }, $('car-msg')); // errors under the form
  });

  // ---------- New request ----------
  form.addEventListener('submit', (e) => { // request form sent
    e.preventDefault(); // no page reload
    const f = form.elements; // form fields
    const data = { car_id: Number(carSelect.value), part, description: f.description.value.trim(), offer_price: Number(f.offer_price.value), // the request data
      lat: loc.lat, lng: loc.lng, address: f.address.value.trim() }; // what we send
    let ok = true; // client-side checks, errors beside each field
    if (!cars.length) { fieldError(form, 'car_id', 'Add a car first'); ok = false; } else fieldError(form, 'car_id', ''); // a car is needed
    fieldError(form, 'description', data.description.length >= 5 ? '' : 'Describe the problem (at least 5 characters)'); // description check
    fieldError(form, 'offer_price', data.offer_price >= 100 ? '' : 'Offer at least Rs. 100'); // price check
    fieldError(form, 'address', data.address.length >= 3 ? '' : 'Type your address'); // address check
    if (data.description.length < 5 || !(data.offer_price >= 100) || data.address.length < 3) ok = false; // any field wrong
    if (!part) { $('request-msg').textContent = 'Tap the part that needs work on the car.'; ok = false; } // a part is needed
    if (!ok) return; // stop on errors
    press($('request-send'), async () => { // send with button feedback
      const { request } = await api('/requests', { method: 'POST', body: data }); // save
      toast('Request sent. Nearby mechanics can now send offers.'); // success message
      f.description.value = ''; f.offer_price.value = ''; // clear the text fields
      currentId = request.id; // show the new request
      await loadRequests(); // reload everything
    }, $('request-msg')); // errors under the form
  });

  // ---------- Requests ----------
  async function loadRequests() { // load own requests
    try { // may fail
      requests = (await api('/requests/mine')).requests; // all own requests
    } catch (err) { // failed
      state($('request-list'), 'error', 'Could not load requests', err.message); // error state
      state($('offers'), 'error', 'Could not load offers', err.message); // error state
      return; // stop
    }
    if (!requests.some((r) => r.id === currentId)) { // pick the request to show
      const next = requests.find((r) => ACTIVE.includes(r.status)) || requests.find((r) => r.status === 'done' && !r.reviewed); // first running or unrated request
      currentId = next ? next.id : null; // or nothing
    }
    renderRequestList(); // draw the list
    renderHead(); // update the header
    await loadCurrent(); // load the shown request
  }

  function renderRequestList() { // Requests view
    const box = $('request-list'); // the list box
    if (!requests.length) return state(box, 'empty', 'No requests yet', 'Tap a part on the car on the Home page to start.'); // empty state
    box.replaceChildren(...requests.map((r) => el('div', { class: 'card request-card' + (['done', 'cancelled'].includes(r.status) ? ' dim' : '') }, // one card per request
      el('div', {}, // left side
        el('p', { class: 'offer-name', text: `${PART_LABELS[r.part]} · ${r.make} ${r.model}` }), // part and car
        el('p', { text: r.description }), // what is wrong
        el('div', { class: 'meta' }, // small facts
          el('span', { class: 'tag ' + (r.status === 'open' ? 'tag-blue' : r.status === 'cancelled' ? 'tag-grey' : 'tag-green'), text: STATUS_LABELS[r.status] }), // status tag
          el('span', { text: rs(r.final_price || r.offer_price) }), // price
          el('span', { text: `${r.offers_count} offer${r.offers_count === 1 ? '' : 's'}` }), // number of offers
          el('span', { text: ago(r.created_at) }))), // time
      el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Open', onclick: () => { currentId = r.id; location.hash = '#home'; loadCurrent(); } })))); // Open shows it on Home
  }

  // Load the full details of the shown request
  async function loadCurrent() { // details of one request
    if (!currentId) { current = null; renderJob(); renderOffers(); return; } // nothing to show
    try { // may fail
      current = (await api('/requests/' + currentId)).request; // details + offers
    } catch (err) { // failed
      state($('offers'), 'error', 'Could not load this request', err.message); // error state
      return; // stop
    }
    renderJob(); // draw the job tile
    renderOffers(); // draw the offers
    renderMap(); // draw the live map
  }

  // ---------- Live map ----------
  let jobMap = null; // created the first time the map tile is shown
  function renderMap() { // map tile with both positions
    const tile = $('map-tile'); // the tile
    const show = Boolean(current && ['accepted', 'on_the_way', 'in_progress'].includes(current.status)); // only for a running job
    tile.hidden = !show; // show or hide
    $('offers-tile').classList.toggle('span-6', show); // offers take the full row under the map
    if (!show) return; // nothing more to do
    if (!jobMap) jobMap = window.LiveMap.create($('job-map'), current); // first time: create the map
    if (!jobMap) return; // Leaflet failed to load
    jobMap.setPin('client', current, { title: 'Your car' }); // the client's place
    const live = current.status === 'on_the_way' ? current.live : null; // mechanic position only while driving
    if (live) jobMap.setPin('mechanic', live, { title: 'Mechanic' }); else jobMap.removePin('mechanic'); // mechanic pin
    jobMap.refresh(); // re-measure the box (it may have been hidden) and show both pins
    const name = current.mechanic ? current.mechanic.name : 'Your mechanic'; // who is coming
    const text = { // the line above the map
      accepted: `${name} will press "On my way" when he starts driving.`, // not started yet
      on_the_way: live ? `${name} is ${window.Geo.aboutText(live.km)}` : `${name} is on the way. Waiting for his first position...`, // driving
      in_progress: `${name} has arrived and is working on your car.`, // arrived
    }[current.status]; // pick by status
    $('map-eta').textContent = text; // show it
    $('map-tag').textContent = current.status === 'on_the_way' ? 'Live' : STATUS_LABELS[current.status]; // small tag
    $('map-tag').className = 'tag ' + (current.status === 'on_the_way' ? 'tag-green' : 'tag-blue'); // green while live
  }

  // ---------- Current job tile ----------
  function renderJob() { // Current request tile
    const tile = $('job-tile'); // the tile
    const head = (tagText, tagClass) => el('div', { class: 'tile-head' }, el('p', { class: 'tile-title', text: 'Current request' }), tagText ? el('span', { class: 'tag ' + tagClass, text: tagText }) : null); // tile header with a tag
    tile.classList.toggle('glow', Boolean(current && ['accepted', 'on_the_way', 'in_progress'].includes(current.status))); // highlight a running job
    if (!current) { // no request
      tile.replaceChildren(head()); // header only
      const box = el('div'); state(box, 'empty', 'No active request', 'Tap a part on the car, then send your request.'); // empty state
      return tile.append(box); // add it
    }
    const r = current; // short name
    const cancelBtn = el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Cancel request', onclick: (e) => press(e.currentTarget, async () => { // Cancel button
      if (!confirm('Cancel this request?')) return; // ask first
      await api(`/requests/${r.id}/cancel`, { method: 'POST' }); // cancel on the server
      toast('Request cancelled'); // message
      await loadRequests(); // reload
    }) }); // end of the button
    const summary = el('p', { class: 'hint', text: `${PART_LABELS[r.part]} · ${r.car.make} ${r.car.model} · ${r.description}` }); // what it is about

    if (r.status === 'open') { // waiting for offers
      const count = r.offers.filter((o) => o.status !== 'rejected').length; // offers so far
      return tile.replaceChildren(head(STATUS_LABELS.open, 'tag-blue'), // header and status
        el('div', { class: 'row' }, el('span', { class: 'pulse', 'aria-hidden': 'true' }), el('span', { text: count ? `${count} offer${count > 1 ? 's' : ''} so far` : 'Waiting for mechanics nearby' })), // live dot and count
        el('p', { class: 'big-number', text: rs(r.offer_price) }), el('p', { class: 'tile-label', text: 'Your offer' }), summary, // client price
        el('div', { class: 'row', style: 'margin-top:14px' }, cancelBtn)); // cancel button row
    }
    if (['accepted', 'on_the_way', 'in_progress'].includes(r.status)) { // job is running
      const stepIndex = { accepted: 1, on_the_way: 2, in_progress: 3 }[r.status]; // how far along
      const bars = el('div', { class: 'steps-bar' }, ...[0, 1, 2, 3].map((i) => el('span', { class: i < stepIndex ? 'done' : '' }))); // progress bars
      const names = el('div', { class: 'steps-text' }, ...['Accepted', 'On the way', 'Arrived', 'Done'].map((t) => el('span', { text: t }))); // step names
      return tile.replaceChildren(head(STATUS_LABELS[r.status], 'tag-green'), // header and status
        el('p', { class: 'offer-name with-av' }, r.mechanic ? window.UI.avatar(r.mechanic, 32) : null, r.mechanic ? r.mechanic.name : 'Your mechanic'), // mechanic picture and name
        el('dl', { class: 'kv' }, el('dt', { text: 'Price' }), el('dd', { text: rs(r.final_price) + ', cash' }), // price
          el('dt', { text: 'Phone' }), el('dd', { text: (r.mechanic && r.mechanic.phone) || 'Not given' }), el('dt', { text: 'Address' }), el('dd', { text: r.address })), // phone and address
        bars, names, // progress
        r.status !== 'in_progress' ? el('div', {}, el('p', { class: 'tile-label', text: 'Arrival code' }), el('p', { class: 'code', text: r.arrival_code || '----' }), // arrival code until he arrives
          el('p', { class: 'hint', text: 'Give this code to the mechanic when he arrives.' })) : el('p', { class: 'hint', text: 'The mechanic has arrived and is working. Pay cash when the work is finished.' }), // how to use the code
        r.status !== 'in_progress' ? el('div', { class: 'row', style: 'margin-top:12px' }, cancelBtn) : null); // cancel until he arrives
    }
    if (r.status === 'done') { // finished
      if (r.review) return tile.replaceChildren(head('Finished', 'tag-green'), el('p', { class: 'big-number', text: '★'.repeat(r.review.stars) }), el('p', { class: 'hint', text: 'Thank you for rating your mechanic.' }), summary); // already rated
      let chosen = 0; // stars picked
      const starBtns = [1, 2, 3, 4, 5].map((n) => el('button', { type: 'button', text: '★', 'aria-label': `${n} star${n > 1 ? 's' : ''}`, onclick: () => { // five star buttons
        chosen = n; starBtns.forEach((b, i) => b.classList.toggle('on', i < n)); // fill up to the clicked star
      } })); // end of the star buttons
      const comment = el('textarea', { maxlength: '500', placeholder: 'How was the work? (optional)', 'aria-label': 'Comment' }); // optional comment
      const msg = el('p', { class: 'form-msg', role: 'alert' }); // error line
      const send = el('button', { class: 'btn', type: 'button', text: 'Send rating', onclick: (e) => { // Send rating button
        if (!chosen) { msg.textContent = 'Choose 1 to 5 stars'; return; } // stars are required
        press(e.currentTarget, async () => { // send with feedback
          await api(`/requests/${r.id}/review`, { method: 'POST', body: { stars: chosen, comment: comment.value } }); // save the review
          toast('Thanks for your rating!'); // thank-you message
          await loadRequests(); // reload
        }, msg); // errors in msg
      } }); // end of the button
      return tile.replaceChildren(head('Finished', 'tag-green'), el('p', { class: 'offer-name', text: `Rate ${r.mechanic ? r.mechanic.name : 'your mechanic'}` }), // rating form
        el('p', { class: 'hint', text: `Job done for ${rs(r.final_price)}, paid in cash.` }), el('div', { class: 'stars-input' }, starBtns), comment, msg, send); // price summary
    }
    tile.replaceChildren(head(STATUS_LABELS[r.status], 'tag-grey'), summary); // cancelled
  }

  // ---------- Offers tile ----------
  const SORTS = { // compare functions for the sort menu
    best: (a, b) => (b.score || 0) - (a.score || 0), // highest score first
    near: (a, b) => (a.km ?? 999) - (b.km ?? 999), // nearest first
    cheap: (a, b) => a.price - b.price, // cheapest first
    exp: (a, b) => b.experience_years - a.experience_years, // most experienced first
  };
  $('sort').addEventListener('change', renderOffers); // re-sort on change

  function renderOffers() { // Offers tile
    const box = $('offers'); // the list box
    if (!current) return state(box, 'empty', 'No offers yet', 'Offers from nearby mechanics appear here live.'); // no request
    const isOpen = current.status === 'open'; // still bargaining?
    const list = current.offers.filter((o) => (isOpen ? o.status !== 'rejected' : o.status === 'accepted')).sort(SORTS[$('sort').value]); // what to show
    if (!list.length) return state(box, 'empty', isOpen ? 'Waiting for offers' : 'No offer was accepted', isOpen ? 'We told nearby mechanics. Offers appear here the moment they arrive.' : ''); // no offers yet
    box.replaceChildren(...list.map((o) => offerCard(o, isOpen))); // one card per offer
  }

  function offerCard(o, isOpen) { // one offer card
    const counterInput = el('input', { type: 'number', min: '100', step: '50', inputmode: 'numeric', placeholder: 'Your price in Rs.', 'aria-label': 'Counter price' }); // counter price box
    const myTurn = o.last_by === 'mechanic'; // the client may counter only after the mechanic
    const counterBox = isOpen ? el('div', { class: 'counter-box', hidden: !openCounters.has(o.id) }, // hidden until Counter is pressed; no box after accepting
      myTurn ? counterInput : el('p', { class: 'hint', text: 'You sent a counter. Wait for the mechanic to answer or chat with him.' }), // input, or wait message
      myTurn ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Send counter', onclick: (e) => { // Send counter button
        const price = Number(counterInput.value); // typed price
        if (!(price >= 100)) { toast('Enter at least Rs. 100', 'error'); return; } // too low
        press(e.currentTarget, async () => { // send with feedback
          await api(`/offers/${o.id}/counter`, { method: 'POST', body: { price } }); // save the counter
          openCounters.delete(o.id); // close the box
          toast('Counter-offer sent'); // message
          await loadCurrent(); // reload
        });
      } }) : null) : null; // end of the button and of the box
    const actions = el('div', { class: 'actions-col' }, // buttons on the right
      isOpen ? el('button', { class: 'btn btn-sm', type: 'button', text: `Accept ${UI.rs(o.price)}`, onclick: (e) => press(e.currentTarget, async () => { // Accept button
        if (!confirm(`Accept ${o.mechanic_name} for ${rs(o.price)}? Other offers will be closed.`)) return; // ask first
        await api(`/offers/${o.id}/accept`, { method: 'POST' }); // accept on the server
        toast('Offer accepted! Your arrival code is ready.'); // message
        await loadRequests(); // reload
      }) }) : el('span', { class: 'tag tag-green', text: 'Accepted' }), // or an Accepted tag
      isOpen ? el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Counter', onclick: () => { // Counter toggles the box
        counterBox.hidden = !counterBox.hidden; // show or hide the counter box
        if (counterBox.hidden) openCounters.delete(o.id); else { openCounters.add(o.id); counterInput.focus(); } // remember open boxes
      } }) : null, // end of Counter
      el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Chat', onclick: () => window.Chat.open(o.id, `Chat with ${o.mechanic_name}`, user.id) })); // Chat opens the drawer
    return el('div', { class: 'card offer' + (o.best_match ? ' best' : ''), dataset: { offer: o.id } }, // the card
      el('div', {}, el('p', { class: 'price', text: rs(o.price) }), el('p', { class: 'price-label', text: o.last_by === 'client' ? 'Your counter' : 'Mechanic\u2019s price' })), // big price and who set it
      el('div', {}, // middle part
        el('p', { class: 'offer-name with-av' }, window.UI.avatar({ id: o.mechanic_id, name: o.mechanic_name, avatar_v: o.mechanic_avatar_v }, 32), o.mechanic_name, ' ', o.best_match ? el('span', { class: 'tag tag-green', text: 'Best match' }) : null), // name and Best match tag
        el('div', { class: 'meta' }, el('span', { text: stars(o.rating_avg) }), el('span', { text: `${o.experience_years} years experience` }), // stars and experience
          el('span', { text: `${o.jobs_done} jobs` }), el('span', { text: about(o.km, o.minutes) })), // jobs and distance
        o.reason ? el('p', { class: 'reason', text: (o.best_match ? 'Why: ' : '') + o.reason }) : null), // why it is a good match
      actions, counterBox); // buttons and counter box
  }

  // ---------- Live updates ----------
  function flash(id) { const t = $(id); t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); } // replay the bounce
  if (socket) { // only if Socket.IO loaded
    socket.on('offer:new', async (d) => { toast('New offer received', 'info'); if (!currentId) currentId = d.request_id; await loadRequests(); flash('offers-tile'); }); // a mechanic sent an offer
    socket.on('offer:updated', async (d) => { if (d.request_id === currentId) { await loadCurrent(); flash('offers-tile'); } }); // a price changed
    socket.on('job:location', (d) => { // the mechanic moved (already saved on the server)
      if (!current || d.request_id !== current.id || current.status !== 'on_the_way') return; // not the job on screen
      current.live = d; // keep the newest position
      renderMap(); // move his pin and update distance and time
    });
    socket.on('job:status', async (d) => { // job status changed
      if (d.status !== 'accepted') toast(STATUS_LABELS[d.status] || 'Job updated', 'info'); // our own accept already showed a toast
      if (d.request_id === currentId || !currentId) await loadRequests(); flash('job-tile'); // reload the shown request
    });
  }

  // ---------- No live connection (Vercel): check for changes every 5 seconds ----------
  poll(async () => { // runs only while the socket is missing or down
    const fresh = (await api('/requests/mine')).requests; // my requests now
    if (!same(fresh, requests)) { await loadRequests(); flash('job-tile'); return; } // a status or count changed: reload all
    if (!currentId) return; // nothing shown
    const r = (await api('/requests/' + currentId)).request; // the shown request now
    if (same(r, current)) return; // nothing changed: keep the page as it is (typed text stays)
    const newOffer = r.offers.length > current.offers.length; // a mechanic sent a new offer
    current = r; renderJob(); renderOffers(); renderMap(); // redraw with the new data
    if (newOffer) { toast('New offer received', 'info'); flash('offers-tile'); } // same notice as the live version
  });

  // ---------- Start ----------
  state($('offers'), 'loading', 'Loading offers'); // loading state
  state($('request-list'), 'loading', 'Loading requests'); // loading state
  state($('car-list'), 'loading', 'Loading cars'); // loading state
  await loadCars(); // cars first (header needs them)
  await loadRequests(); // then requests and the current one
})(); // run the function
