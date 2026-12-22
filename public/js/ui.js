// Shared helpers for all dashboards: API calls, building elements safely, toasts, button feedback,
// loading/empty/error states, the sidebar menu and the live Socket.IO connection.
// User text is always shown with textContent (never innerHTML), so it cannot inject HTML.

window.UI = (function () { // one global helper object
  const PART_LABELS = { engine: 'Engine', battery: 'Battery', ac: 'AC', tyres: 'Tyres', brakes: 'Brakes', paint: 'Paint and body', lights: 'Lights' }; // display names
  const STATUS_LABELS = { open: 'Waiting for offers', accepted: 'Offer accepted', on_the_way: 'Mechanic on the way', in_progress: 'Work in progress', done: 'Finished', cancelled: 'Cancelled' }; // status names
  const socket = window.io ? window.io() : null; // live connection (same site, uses the login cookie); null on Vercel

  // Fallback for hosts without a live connection (Vercel) or while it is broken:
  // run fn every few seconds, but only when the socket is missing or disconnected and the tab is visible.
  function poll(fn, ms = 5000) { // e.g. poll(refreshOffers)
    let busy = false; // skip a round if the last one is still running
    setInterval(async () => { // repeat
      if (busy || document.hidden || (socket && socket.connected)) return; // live connection works: nothing to do
      busy = true; // start one round
      try { await fn(); } catch { /* network hiccup: try again next round */ } finally { busy = false; } // never stop polling on errors
    }, ms); // every ms milliseconds
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b); // true when two answers have the same data

  // Call our JSON API; throws an Error with the server's message when something fails
  async function api(path, { method = 'GET', body } = {}) { // e.g. api("/cars")
    const res = await fetch('/api' + path, { // send the request
      method, // GET, POST or PATCH
      headers: body ? { 'Content-Type': 'application/json' } : {}, // JSON body when we send data
      body: body ? JSON.stringify(body) : undefined, // turn the object into text
    });
    let data = {}; // parsed answer
    try { data = await res.json(); } catch { data = {}; } // some answers may be empty
    if (res.status === 401) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); throw new Error('Please log in'); } // session ended
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.'); // show the server's clear message
    return data; // success
  }

  // Create an element: el('button', { class: 'btn', text: 'Send', onclick: fn }, child1, child2)
  function el(tag, props = {}, ...children) { // safe element builder
    const node = document.createElement(tag); // new element
    for (const [key, value] of Object.entries(props)) { // set each property
      if (value === null || value === undefined || value === false) continue; // skip empty props
      if (key === 'class') node.className = value; // CSS classes
      else if (key === 'text') node.textContent = value; // safe text
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value); // events, e.g. onclick
      else if (key === 'dataset') Object.assign(node.dataset, value); // data-* attributes
      else node.setAttribute(key, value === true ? '' : value); // any other attribute
    }
    for (const child of children.flat()) { // add each child
      if (child === null || child === undefined || child === false) continue; // allow optional children
      node.append(child.nodeType ? child : document.createTextNode(String(child))); // text becomes a safe text node
    }
    return node; // the finished element
  }

  // Small message in the corner that disappears after a few seconds
  function toast(text, kind = 'ok') { // show a message
    let box = document.getElementById('toasts'); // container
    if (!box) { box = el('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' }); document.body.append(box); } // create once
    const t = el('div', { class: 'toast ' + kind, text }); // the message
    box.append(t); // add it
    setTimeout(() => t.remove(), kind === 'error' ? 4500 : 3200); // errors stay a bit longer
  }

  // Run an action from a button with feedback: spinner while waiting, green ring on success, shake + message on error
  async function press(button, action, msgEl) { // button with feedback
    if (button.classList.contains('is-busy')) return; // ignore double clicks
    button.classList.add('is-busy'); // spinner
    if (msgEl) msgEl.textContent = ''; // clear an old error
    try { // run the action
      const result = await action(); // do the work
      button.classList.add('is-done'); // success ring
      setTimeout(() => button.classList.remove('is-done'), 900); // remove the ring later
      return result; // pass the result back
    } catch (err) { // the action failed
      if (msgEl) msgEl.textContent = err.message; else toast(err.message, 'error'); // show the error
      button.classList.add('is-shake'); // shake
      setTimeout(() => button.classList.remove('is-shake'), 400); // stop shaking
      return undefined; // nothing to return
    } finally { // always
      button.classList.remove('is-busy'); // stop the spinner
    }
  }

  // Put a loading, empty or error message inside a box
  function state(box, kind, title, text) { // loading / empty / error box
    box.replaceChildren(el('div', { class: 'state state-' + kind, role: kind === 'error' ? 'alert' : null }, // replace the box content
      kind === 'loading' ? el('span', { class: 'spinner', 'aria-hidden': 'true' }) : null, // spinner only while loading
      el('p', { class: 'state-title', text: title }), // main line
      text ? el('p', { text }) : null)); // second line, if any
  }

  // Show an error under one form field (and clear it when text is empty)
  function fieldError(form, name, text) { // error under a field
    const input = form.querySelector(`[name="${name}"]`); // the field
    if (!input) return; // field not on this form
    const field = input.closest('.field'); // its label wrapper
    field.classList.toggle('invalid', Boolean(text)); // red border
    let span = field.querySelector('.field-error'); // error line
    if (!span) { span = el('span', { class: 'field-error' }); field.append(span); } // create if missing
    span.textContent = text || ''; // the message
  }

  const rs = (n) => 'Rs. ' + Number(n).toLocaleString('en-US'); // 1800 -> "Rs. 1,800"
  const stars = (v) => (Number(v) > 0 ? '★ ' + Number(v).toFixed(1) : 'New'); // rating text
  const about = (km, min) => (km === null || km === undefined ? 'distance unknown' : `about ${km} km away, about ${min} min`); // always "about"

  // "5 min ago" style time
  function ago(ts) { // relative time
    const s = Math.max(1, Math.round((Date.now() - new Date(ts)) / 1000)); // seconds since
    if (s < 60) return 'just now'; // under a minute
    if (s < 3600) return Math.round(s / 60) + ' min ago'; // under an hour
    if (s < 86400) return Math.round(s / 3600) + ' h ago'; // under a day
    return new Date(ts).toLocaleDateString(); // older: show the date
  }

  // ---------- Profile pictures ----------
  // A round picture, or a coloured circle with the initials when there is no picture.
  // person = { id, name, avatar_v }. Every circle carries data-av-user, so a new picture can update them all at once.
  const AV_COLOURS = ['#ff4033', '#4cc38a', '#5b8def', '#e0a43c', '#b06fe0', '#2fb5c2', '#e0679a']; // initials backgrounds
  function initials(name) { const w = String(name || '?').trim().split(/\s+/); return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); }
  function avatar(person, size = 40) {
    const p = person || {};
    const box = el('span', { class: 'av', dataset: { avUser: p.id || '' }, 'aria-hidden': 'true' });
    box.style.setProperty('--av', size + 'px'); // circle size
    fillAvatar(box, p);
    return box;
  }
  function fillAvatar(box, p) {
    if (p.avatar_v) { // a picture exists: load it (the version in the link makes a new picture show at once)
      const img = el('img', { src: `/api/profile/avatar/${encodeURIComponent(p.id)}?v=${encodeURIComponent(p.avatar_v)}`, alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', () => { box.replaceChildren(document.createTextNode(initials(p.name))); box.classList.add('av-initials'); }); // broken: initials
      box.classList.remove('av-initials'); box.style.background = '';
      box.replaceChildren(img);
    } else { // no picture: initials on a colour picked from the user id
      box.classList.add('av-initials');
      box.style.background = AV_COLOURS[(Number(p.id) || 0) % AV_COLOURS.length];
      box.replaceChildren(document.createTextNode(initials(p.name))); // text node: safe
    }
  }
  const me = { id: null, name: '', role: '', avatar_v: null }; // the logged-in user (filled by shell)
  function setMyAvatar(v) { // after upload / remove: redraw every circle of mine on this page
    me.avatar_v = v;
    document.querySelectorAll(`.av[data-av-user="${me.id}"]`).forEach((box) => fillAvatar(box, me));
  }

  // Greeting by time of day with the first name
  function greeting(name) { // Good morning/afternoon/evening
    const h = new Date().getHours(); // 0-23
    const part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; // by the hour
    return `${part}, ${String(name).split(' ')[0]}`; // first name only
  }

  // Load the user, fill the greeting, connect the menu and logout. Returns the user.
  async function shell() { // page setup for dashboards
    const { user } = await api('/auth/me'); // who is logged in
    if (!user) { location.href = '/login'; return null; } // not logged in
    Object.assign(me, user); // remember who I am
    const hello = document.getElementById('hello');
    hello.textContent = greeting(user.name); // "Good evening, Ali"
    try { const p = await api('/profile/me'); me.avatar_v = p.user.avatar_v; me.email = p.user.email; } catch { /* no picture info: initials */ }
    hello.prepend(avatar(me, 34)); // my picture beside the greeting
    document.getElementById('logout').addEventListener('click', async () => { // Log out button
      await fetch('/api/auth/logout', { method: 'POST' }); // end the session
      location.href = '/'; // back to the home page
    });
    const show = () => { // show the view named in the address, e.g. #offers
      const views = [...document.querySelectorAll('.view')]; // all views
      const name = location.hash.slice(1) || views[0].id.replace('view-', ''); // default = first view
      views.forEach((v) => { v.hidden = v.id !== 'view-' + name; }); // hide the others
      document.querySelectorAll('.nav-item[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === name)); // highlight menu
      window.scrollTo(0, 0); // start at the top
    };
    window.addEventListener('hashchange', show); // menu clicks change the hash
    show(); // show the first view
    document.dispatchEvent(new CustomEvent('ui:ready', { detail: me })); // profile.js builds the Profile tile now
    return user; // the logged-in user
  }

  return { api, el, toast, press, state, fieldError, rs, stars, about, ago, socket, poll, same, shell, avatar, setMyAvatar, me, PART_LABELS, STATUS_LABELS }; // public helpers
})(); // run once
