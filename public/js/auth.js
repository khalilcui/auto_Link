// Login / register screen logic.
// Switches between the two forms, checks fields in the browser (errors beside each field),
// sends JSON to /api/auth/login or /api/auth/register, then opens ?next= or the dashboard.
const params = new URLSearchParams(location.search); // read ?next=...&mode=... from the address
const loginForm = document.getElementById('login-form'); // the login form
const registerForm = document.getElementById('register-form'); // the register form
const tabLogin = document.getElementById('tab-login'); // Log in tab button
const tabRegister = document.getElementById('tab-register'); // Register tab button

// Where to go after login (only same-site paths)
const nextParam = params.get('next'); // page to open after login
const next = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;
const PART_NAMES = { engine: 'engine', battery: 'battery', ac: 'AC', tyres: 'tyres', paint: 'paint', lights: 'lights' }; // words for the note above the form
if (next) { // came from a Fix this link or a protected page
  const part = new URL(next, location.origin).searchParams.get('part'); // which part was chosen, if any
  const note = document.getElementById('next-note'); // the note box
  note.textContent = PART_NAMES[part] // set the note text
    ? `Log in or register to get your ${PART_NAMES[part]} fixed.` // a part was chosen
    : 'Log in to continue.'; // any other page
  note.classList.remove('hidden'); // show the note
}

function showTab(which) { // switch between the two forms
  const isLogin = which === 'login'; // true for the login tab
  loginForm.classList.toggle('hidden', !isLogin); // hide or show the login form
  registerForm.classList.toggle('hidden', isLogin); // hide or show the register form
  tabLogin.classList.toggle('active', isLogin); // highlight the login tab
  tabRegister.classList.toggle('active', !isLogin); // highlight the register tab
}
tabLogin.addEventListener('click', () => showTab('login')); // click = show login
tabRegister.addEventListener('click', () => showTab('register')); // click = show register
if (params.get('mode') === 'register') showTab('register'); // open on the register tab
if (params.get('role') === 'mechanic') registerForm.querySelector('input[value="mechanic"]').checked = true; // pre-select I am a mechanic

// Show an error beside one field
function setFieldError(form, name, text) { // show or clear one field error
  const input = form.querySelector(`[name="${name}"]`); // the input
  const field = input.closest('.field'); // its label wrapper
  field.classList.toggle('invalid', Boolean(text)); // red border
  field.querySelector('.field-error').textContent = text || ''; // error text beside the field
}

function validate(form, data) { // check the form before sending
  const errors = {}; // field name -> message
  if ('name' in data && !data.name.trim()) errors.name = 'Enter your name'; // name required (register only)
  if (!data.email.trim()) errors.email = 'Enter your email'; // email required
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) errors.email = 'Enter a valid email'; // email shape
  if (!data.password) errors.password = 'Enter your password'; // password required
  else if (form === registerForm && data.password.length < 8) errors.password = 'Use at least 8 characters'; // 8+ characters when registering
  for (const name of ['name', 'email', 'phone', 'password']) { // show or clear each field error
    if (form.querySelector(`[name="${name}"]`)) setFieldError(form, name, errors[name]); // only fields this form has
  }
  return Object.keys(errors).length === 0; // true when there are no errors
}

async function submitForm(form, url, msgEl) { // send a form to the server
  const button = form.querySelector('button[type="submit"]'); // the submit button
  const data = Object.fromEntries(new FormData(form)); // form fields as an object
  msgEl.textContent = ''; // clear the old message
  msgEl.className = 'msg'; // normal style
  if (!validate(form, data)) return; // stop if a field is wrong
  button.disabled = true; // no double clicks
  try { // network or server errors
    const res = await fetch(url, { // POST the JSON
      method: 'POST', // send data
      headers: { 'Content-Type': 'application/json' }, // tell the server it is JSON
      body: JSON.stringify(data), // the fields as text
    });
    const body = await res.json(); // read the answer
    if (!res.ok) throw new Error(body.error || 'Something went wrong'); // show the server message
    window.location.href = next || body.redirect; // go to ?next or the dashboard
  } catch (err) { // something failed
    msgEl.textContent = err.message; // show the message
    msgEl.className = 'msg error'; // red style
  } finally { // always
    button.disabled = false; // button works again
  }
}

loginForm.addEventListener('submit', (e) => { // login form sent
  e.preventDefault(); // no page reload
  submitForm(loginForm, '/api/auth/login', document.getElementById('login-msg')); // call the login API
});
registerForm.addEventListener('submit', (e) => { // register form sent
  e.preventDefault(); // no page reload
  submitForm(registerForm, '/api/auth/register', document.getElementById('register-msg')); // call the register API
});
