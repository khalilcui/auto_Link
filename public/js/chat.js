// Chat drawer: opens beside the page for one offer, loads the history and shows new messages live.
// Messages arrive through Socket.IO ("message:new"); they are saved in PostgreSQL before they are sent.

window.Chat = (function () { // one global chat for the page
  const { el, api, press, ago, socket, toast, poll } = window.UI; // shared helpers
  let openId = null; // offer whose chat is open
  let me = null; // logged-in user id
  const backdrop = el('div', { class: 'backdrop' }); // dark layer
  const title = el('p', { class: 'tile-title' }); // chat title
  const list = el('div', { class: 'chat-list', 'aria-live': 'polite' }); // messages
  const input = el('input', { name: 'body', maxlength: '500', placeholder: 'Write a message', autocomplete: 'off', 'aria-label': 'Message' }); // text box
  const send = el('button', { class: 'btn btn-sm', type: 'submit', text: 'Send' }); // send button
  const form = el('form', { class: 'chat-form' }, input, send); // input row
  const close = el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Close' }); // close button
  const drawer = el('aside', { class: 'chat', 'aria-label': 'Chat', role: 'dialog' }, el('div', { class: 'chat-head' }, title, close), list, form); // the panel
  document.body.append(backdrop, drawer); // add once to the page

  // Draw one message bubble
  function bubble(m) { // one message
    return el('div', { class: 'bubble' + (m.sender_id === me ? ' mine' : '') }, m.body, el('small', { text: (m.sender_id === me ? 'You' : m.sender_name) + ' · ' + ago(m.created_at) })); // mine on the right, theirs on the left
  }

  // Open the chat for an offer
  async function open(offerId, heading, userId) { // called by Chat buttons
    openId = offerId; me = userId; shown = -1; // remember, and redraw from scratch
    title.textContent = heading; // e.g. "Chat with Usman Auto Works"
    drawer.classList.add('open'); backdrop.classList.add('open'); // slide in
    list.replaceChildren(el('div', { class: 'state' }, el('span', { class: 'spinner' }))); // loading
    try { // load the history
      await reload(); // draw the messages
      input.focus(); // ready to type
    } catch (err) { // loading failed
      list.replaceChildren(el('div', { class: 'state state-error' }, el('p', { class: 'state-title', text: err.message }))); // show the error
    }
  }

  // Load and draw all messages of the open chat (also used by the no-socket fallback)
  let shown = -1; // how many messages are drawn
  async function reload() { // fetch the history
    const id = openId; // the chat being loaded
    const { messages } = await api(`/offers/${id}/messages`); // history
    if (id !== openId || messages.length === shown) return; // chat changed or nothing new
    shown = messages.length; // remember the count
    list.replaceChildren(...(messages.length ? messages.map(bubble) : [el('div', { class: 'state' }, el('p', { class: 'state-title', text: 'No messages yet' }), el('p', { text: 'Say hello and agree on the price.' }))])); // bubbles, or a friendly empty state
    list.scrollTop = list.scrollHeight; // newest at the bottom
  }
  poll(() => (openId ? reload() : null), 4000); // no live connection: check the open chat every 4 seconds

  // Close the drawer
  function hide() { drawer.classList.remove('open'); backdrop.classList.remove('open'); openId = null; } // slide out
  close.addEventListener('click', hide); // Close button
  backdrop.addEventListener('click', hide); // click outside
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }); // Esc closes

  // Send a message
  form.addEventListener('submit', (e) => { // message form
    e.preventDefault(); // stay on the page
    const body = input.value.trim(); // typed text
    if (!body) return; // nothing to send
    press(send, async () => { // send with button feedback
      await api(`/offers/${openId}/messages`, { method: 'POST', body: { body } }); // save; the socket event draws it
      input.value = ''; // clear the box
      if (!socket || !socket.connected) await reload(); // no live event will come: draw it now
    });
  });

  // Live messages for any of my offers
  if (socket) socket.on('message:new', (m) => { // live message
    if (m.offer_id === openId) { // chat is open: add the bubble
      if (list.querySelector('.state')) list.replaceChildren(); // remove "no messages"
      list.append(bubble(m)); shown += 1; // add it
      list.scrollTop = list.scrollHeight; // scroll down
    } else if (m.sender_id !== me) { // chat closed and not my message
      toast(`New message from ${m.sender_name}`, 'info'); // chat closed: small notice
    }
  });

  return { open, setUser: (id) => { me = id; } }; // public functions
})(); // run once
