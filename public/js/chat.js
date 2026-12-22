// Chat drawer (WhatsApp-like, in our dark and red theme) for one offer.
// My messages on the right; the other person's on the left with their round picture.
// Header: the other person's picture, name and role. Time on every message, date lines between days,
// "typing...", and sending / sent / failed (with Retry). Enter sends. Full screen on phones.
// Messages are saved in PostgreSQL first, then sent live with Socket.IO ("message:new").
// Only the request's client and the offer's mechanic can open it (checked on the server).
// All message text is added as plain text (textContent), so nobody can inject HTML.

window.Chat = (function () { // one global chat for the page
  const { el, api, socket, toast, poll, avatar } = window.UI; // shared helpers
  const ROLE_NAMES = { client: 'Car owner', mechanic: 'Mechanic', admin: 'Admin' };
  let openId = null; // offer whose chat is open
  let me = null; // logged-in user id
  let peer = null; // the other person { id, name, role, avatar_v }
  const shownIds = new Set(); // message ids already drawn
  let lastDay = ''; // date of the last drawn message (for date lines)
  let tempN = 0; // numbers for messages still being sent

  // ---------- Build the drawer once ----------
  const backdrop = el('div', { class: 'backdrop' });
  const back = el('button', { class: 'chat-back', type: 'button', 'aria-label': 'Close chat', text: '‹' }); // back arrow
  const headAv = el('span', { class: 'chat-head-av' });
  const headName = el('p', { class: 'chat-name' });
  const headSub = el('p', { class: 'chat-sub' }); // role, or "typing..."
  const close = el('button', { class: 'btn-ghost btn-sm chat-close', type: 'button', text: 'Close' });
  const list = el('div', { class: 'chat-list', 'aria-live': 'polite' });
  const input = el('input', { name: 'body', maxlength: '500', placeholder: 'Write a message', autocomplete: 'off', 'aria-label': 'Message' });
  const send = el('button', { class: 'chat-send', type: 'submit', 'aria-label': 'Send' });
  const NS = 'http://www.w3.org/2000/svg'; // paper-plane icon, built with DOM calls
  const icon = document.createElementNS(NS, 'svg'); icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', 'M3 20l18-8L3 4v6l12 2-12 2z');
  icon.append(path); send.append(icon);
  const form = el('form', { class: 'chat-form' }, input, send);
  const closedNote = el('p', { class: 'chat-closed', hidden: true, text: 'This chat is closed.' });
  const drawer = el('aside', { class: 'chat', 'aria-label': 'Chat', role: 'dialog' },
    el('div', { class: 'chat-head' }, back, headAv, el('div', { class: 'chat-who' }, headName, headSub), close), list, closedNote, form);
  document.body.append(backdrop, drawer);

  // ---------- Small helpers ----------
  const dayKey = (d) => d.toDateString();
  function dayLabel(d) { // "Today", "Yesterday" or "12 Dec 2026"
    const today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
    if (dayKey(d) === dayKey(today)) return 'Today';
    if (dayKey(d) === dayKey(y)) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const timeText = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const atBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 80; // is the user reading the newest messages?
  const toBottom = () => { list.scrollTop = list.scrollHeight; };

  function setHeader() { // picture, name and role of the other person
    headAv.replaceChildren(avatar(peer || { name: '?' }, 40));
    headName.textContent = peer ? peer.name : 'Chat';
    headSub.textContent = peer ? ROLE_NAMES[peer.role] || '' : '';
    headSub.classList.remove('is-typing');
  }

  // One message row. status: 'sent' | 'sending' | 'failed' (only for my messages)
  function row(m, status) {
    const mine = m.sender_id === me;
    const d = new Date(m.created_at || Date.now());
    const meta = el('span', { class: 'meta' }, timeText(d));
    if (mine) meta.append(el('span', { class: 'tick', 'aria-label': status === 'sent' ? 'Sent' : status === 'sending' ? 'Sending' : 'Not sent' }, status === 'sent' ? '✓' : status === 'sending' ? '◷' : '!'));
    const bubble = el('div', { class: 'bubble' + (mine ? ' mine' : '') }, el('span', { class: 'body' }, m.body), meta); // body as plain text
    const r = el('div', { class: 'msg' + (mine ? ' mine' : '') + (status === 'failed' ? ' failed' : '') });
    if (!mine) r.append(avatar({ id: m.sender_id, name: m.sender_name, avatar_v: m.sender_avatar_v }, 30));
    r.append(bubble);
    if (status === 'failed') r.append(el('button', { class: 'retry', type: 'button', text: 'Retry' }));
    if (m.id) r.dataset.id = m.id;
    r.dataset.day = dayKey(d);
    return r;
  }

  // Add a server message (skips ones already drawn); keeps unsent messages at the end
  function addMessage(m) {
    if (shownIds.has(m.id)) return;
    shownIds.add(m.id);
    if (list.querySelector('.state')) list.replaceChildren(); // remove "no messages yet"
    const stick = atBottom() || m.sender_id === me;
    const d = new Date(m.created_at);
    const firstPending = list.querySelector('.msg[data-temp]');
    const put = (node) => list.insertBefore(node, firstPending); // before unsent messages (or at the end)
    if (dayKey(d) !== lastDay) { put(el('div', { class: 'day-line' }, el('span', { text: dayLabel(d) }))); lastDay = dayKey(d); }
    put(row(m, 'sent'));
    if (stick) toBottom();
  }

  function showEmpty() {
    list.replaceChildren(el('div', { class: 'state' }, el('p', { class: 'state-title', text: 'No messages yet' }), el('p', { text: 'Say hello and agree on the price.' })));
  }

  // ---------- Open / load ----------
  async function open(offerId, heading, userId) { // called by the Chat buttons
    openId = offerId; if (userId) me = userId;
    shownIds.clear(); lastDay = ''; peer = null;
    headName.textContent = heading || 'Chat'; headSub.textContent = ''; headAv.replaceChildren(avatar({ name: '?' }, 40));
    drawer.classList.add('open'); backdrop.classList.add('open'); document.body.classList.add('chat-open');
    list.replaceChildren(el('div', { class: 'state' }, el('span', { class: 'spinner' })));
    try {
      await reload(true);
      if (!form.hidden) input.focus();
    } catch (err) {
      list.replaceChildren(el('div', { class: 'state state-error', role: 'alert' }, el('p', { class: 'state-title', text: err.message })));
    }
  }

  async function reload(first) { // load the history (also used when there is no live connection)
    const id = openId;
    const data = await api(`/offers/${id}/messages`);
    if (id !== openId) return; // another chat was opened meanwhile
    if (first || !peer) { peer = data.peer; setHeader(); }
    form.hidden = Boolean(data.closed); closedNote.hidden = !data.closed;
    if (first) { list.replaceChildren(); if (!data.messages.length) showEmpty(); }
    data.messages.forEach(addMessage);
    if (first) toBottom();
  }
  poll(() => (openId ? reload(false) : null), 4000); // no live connection: check the open chat every 4 seconds

  function hide() {
    drawer.classList.remove('open'); backdrop.classList.remove('open'); document.body.classList.remove('chat-open');
    openId = null;
  }
  close.addEventListener('click', hide);
  back.addEventListener('click', hide);
  backdrop.addEventListener('click', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) hide(); });

  // ---------- Send with sending / sent / failed ----------
  function sendBody(body, oldRow) {
    const offerId = openId;
    const temp = { body, sender_id: me, created_at: new Date().toISOString() };
    const r = row(temp, 'sending');
    r.dataset.temp = String(++tempN);
    if (oldRow) oldRow.replaceWith(r); else { if (list.querySelector('.state')) list.replaceChildren(); list.append(r); }
    toBottom();
    api(`/offers/${offerId}/messages`, { method: 'POST', body: { body } }).then(({ message }) => {
      if (shownIds.has(message.id)) { r.remove(); return; } // the live event drew it already
      shownIds.add(message.id);
      const d = new Date(message.created_at);
      if (dayKey(d) !== lastDay) { r.before(el('div', { class: 'day-line' }, el('span', { text: dayLabel(d) }))); lastDay = dayKey(d); }
      const done = row(message, 'sent');
      r.replaceWith(done);
    }).catch((err) => { // failed: keep the text with a Retry button
      const f = row(temp, 'failed');
      f.dataset.temp = r.dataset.temp;
      f.querySelector('.retry').addEventListener('click', () => { if (openId === offerId) sendBody(body, f); });
      f.title = err.message;
      r.replaceWith(f);
      toast(err instanceof TypeError ? 'Message not sent. Check your internet, then tap Retry.' : err.message, 'error'); // TypeError = no internet
    });
  }

  form.addEventListener('submit', (e) => { // Enter or the send button
    e.preventDefault();
    const body = input.value.trim();
    if (!body || !openId) return;
    input.value = '';
    sendBody(body);
    input.focus();
  });

  // "typing..." to the other side (at most every 1.5 s)
  let lastSignal = 0;
  input.addEventListener('input', () => {
    if (!socket || !socket.connected || !openId || Date.now() - lastSignal < 1500) return;
    lastSignal = Date.now();
    socket.emit('chat:typing', { offer_id: openId });
  });
  let typingTimer = null;
  if (socket) socket.on('chat:typing', (t) => {
    if (t.offer_id !== openId) return;
    headSub.textContent = 'typing...'; headSub.classList.add('is-typing');
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => { headSub.textContent = peer ? ROLE_NAMES[peer.role] || '' : ''; headSub.classList.remove('is-typing'); }, 3000);
  });

  // Live messages for any of my offers
  if (socket) socket.on('message:new', (m) => {
    if (m.offer_id === openId) {
      if (m.sender_id === me) { // my own message: the send call above handles it, unless it was sent from another tab
        const pendingSame = [...list.querySelectorAll('.msg[data-temp]')].some((n) => n.querySelector('.body').textContent === m.body);
        if (pendingSame) return;
      } else { headSub.textContent = peer ? ROLE_NAMES[peer.role] || '' : ''; headSub.classList.remove('is-typing'); }
      addMessage(m);
    } else if (m.sender_id !== me) {
      toast(`New message from ${m.sender_name}`, 'info'); // chat closed: small notice
    }
  });

  return { open, setUser: (id) => { me = id; } }; // public functions
})(); // run once
