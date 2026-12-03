/*
 * Purpose: handle login, navigation, and conference setup in the browser.
 */

import { initializeAuthor } from './author.js';
import { initializeReviewer } from './reviewer.js';
import { initializeChair } from './chair.js';
let csrf;
const page = document.body.dataset.page;
const message = document.querySelector('#message');
function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle('success', success);
}
// Shared request helper so the forms use the same token and error handling.
async function api(url, method = 'GET', data) {
  // Let the browser set the upload boundary for FormData. Regular forms use JSON.
  const multipart = data instanceof FormData;
  const response = await fetch(url, {
    method,
    headers: {
      ...(multipart ? {} : { 'Content-Type': 'application/json' }),
      'X-CSRF-Token': csrf || '',
    },
    body: data === undefined ? undefined : multipart ? data : JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) {
    // The session may have expired while this page was open. Send the user back to login.
    if (response.status === 401 && page !== 'login') {
      location.replace('/');
    }
    const error = new Error(result.error || 'Request failed.');
    // Pass field errors along so each form can put them beside the right input.
    error.fields = result.fields;
    throw error;
  }
  return result;
}
function navLink(label, href, active = false) {
  const a = document.createElement('a');
  a.textContent = label;
  a.href = href;
  if (active) {
    a.className = 'active';
    a.setAttribute('aria-current', 'page');
  }
  document.querySelector('#navigation').append(a);
  return a;
}
// Clear the Chair login details when leaving the confirmation. Do not store them in the browser.
function clearCredentials() {
  for (const id of ['chair-username', 'chair-password']) {
    const el = document.getElementById(id);
    if (el) el.textContent = '';
  }
}
window.addEventListener('pagehide', clearCredentials);
// A page restored with the Back button needs a fresh session check.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});

async function initialize() {
  // Ask the server who is signed in before choosing which navigation to show.
  const state = await api('/api/auth/session');
  csrf = state.csrf;
  if (page === 'login') {
    if (state.user)
      return location.replace(
        state.user.roles.includes('Administrator')
          ? '/admin'
          : state.user.roles.includes('Program Chair')
            ? '/chair'
            : state.user.roles.includes('Author')
              ? '/author'
              : state.user.roles.includes('Reviewer')
                ? '/reviewer'
                : '/account',
      );
    navLink('Sign in', '/', true);
    document.querySelector('#login-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = event.target.querySelector('button');
      button.disabled = true;
      try {
        await api('/api/auth/login', 'POST', Object.fromEntries(new FormData(event.target)));
        location.replace('/');
      } catch (error) {
        showMessage(error.message);
      } finally {
        button.disabled = false;
      }
    });
    return;
  }
  if (!state.user) return location.replace('/');
  document.querySelector('#role-label').textContent = state.user.roles.join(' · ');
  // An account can have more than one role, so build each matching set of links.
  if (state.user.roles.includes('Administrator')) {
    navLink('Conferences', '/admin#conferences');
    navLink('Conference setup', '/admin');
  }
  if (state.user.roles.includes('Author')) {
    navLink('My submissions', '/author');
    navLink('New submission', '/author#new');
  }
  if (state.user.roles.includes('Reviewer'))
    navLink('Assigned papers', '/reviewer', page === 'reviewer');
  if (state.user.roles.includes('Program Chair'))
    navLink('Conference papers', '/chair', page === 'chair');
  if (
    !state.user.roles.some((role) =>
      ['Administrator', 'Author', 'Reviewer', 'Program Chair'].includes(role),
    )
  )
    navLink('Your account', '/account', true);
  const logout = document.createElement('button');
  logout.textContent = 'Log out';
  logout.addEventListener('click', async () => {
    try {
      // Finish the server logout before leaving the page so the session is actually removed.
      await api('/api/auth/logout', 'POST');
      clearCredentials();
      location.replace('/');
    } catch (error) {
      showMessage(error.message);
    }
  });
  document.querySelector('#navigation').append(logout);
  if (page === 'author') return initializeAuthor(api, showMessage);
  if (page === 'reviewer') return initializeReviewer(api, showMessage);
  if (page === 'chair') return initializeChair(api, showMessage);
  if (page === 'account') {
    document.querySelector('#welcome').textContent = `Welcome, ${state.user.first_name}.`;
    document.querySelector('#roles').textContent = `Roles: ${state.user.roles.join(', ')}`;
    return;
  }
  const form = document.querySelector('#conference-form');
  document.querySelector('#timezone-note').textContent =
    `Deadlines use your local timezone (${Intl.DateTimeFormat().resolvedOptions().timeZone}). State / province is optional.`;
  async function view() {
    clearCredentials();
    showMessage('');
    // The sidebar switches between the list and setup form without loading a different page.
    const list = location.hash === '#conferences';
    document.querySelector('#setup-panel').hidden = list;
    document.querySelector('#list-panel').hidden = !list;
    document.querySelector('#page-title').textContent = list ? 'Conferences' : 'Conference setup';
    document.querySelector('#receipt').hidden = true;
    form.hidden = false;
    for (const a of document.querySelectorAll('nav a')) {
      const active = a.hash === (list ? '#conferences' : '');
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (!list) return;
    const container = document.querySelector('#conference-list');
    container.replaceChildren();
    try {
      const { conferences } = await api('/api/admin/conferences');
      if (!conferences.length)
        container.textContent = 'No conferences yet. Use Conference setup to create the first one.';
      for (const c of conferences) {
        const card = document.createElement('article');
        card.className = 'card conference-card';
        for (const [tag, text, className] of [
          ['span', `C-${String(c.conference_id).padStart(3, '0')}`, 'badge'],
          ['h2', c.conference_name],
          [
            'p',
            `${c.city}${c.state ? ', ' + c.state : ''}, ${c.country} · ${c.start_date} to ${c.end_date}`,
          ],
          ['p', `Program Chair: ${c.first_name} ${c.last_name} (${c.chair_username})`],
          [
            'p',
            `Submission deadline: ${new Date(c.submission_deadline).toLocaleString()} · Review deadline: ${new Date(c.review_deadline).toLocaleString()}`,
          ],
        ]) {
          // Show saved names as plain text so they cannot become HTML.
          const el = document.createElement(tag);
          el.textContent = text;
          if (className) el.className = className;
          card.append(el);
        }
        container.append(card);
      }
    } catch (error) {
      showMessage(error.message);
    }
  }
  window.addEventListener('hashchange', view);
  await view();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showMessage('');
    for (const el of form.querySelectorAll('.field-error')) el.textContent = '';
    for (const el of form.querySelectorAll('input')) el.removeAttribute('aria-invalid');
    const data = Object.fromEntries(new FormData(form));
    // The form uses local time, but the database expects UTC for both deadlines.
    for (const field of ['submission_deadline', 'review_deadline']) {
      if (data[field] && Number.isFinite(new Date(data[field]).getTime()))
        data[field] = new Date(data[field]).toISOString().replace('.000Z', 'Z');
    }
    // Disable the button while saving so a second click does not create another conference.
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const result = await api('/api/admin/conferences', 'POST', data);
      form.hidden = true;
      form.reset();
      document.querySelector('#receipt').hidden = false;
      document.querySelector('#receipt-summary').textContent =
        `C-${String(result.conference_id).padStart(3, '0')} · ${result.conference_name}`;
      document.querySelector('#chair-username').textContent = result.username;
      document.querySelector('#chair-password').textContent = result.password;
      document.querySelector('#receipt').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      showMessage(error.message);
      // Keep the entered values and show each error beside its field.
      for (const [field, text] of Object.entries(error.fields || {})) {
        const input = form.elements.namedItem(field);
        if (input) {
          input.setAttribute('aria-invalid', 'true');
          document.getElementById(`${field}-error`).textContent = text;
        }
      }
      form.querySelector('[aria-invalid=true]')?.focus();
    } finally {
      button.disabled = false;
    }
  });
  document.querySelector('#new-conference').addEventListener('click', () => {
    clearCredentials();
    document.querySelector('#receipt').hidden = true;
    form.hidden = false;
    form.elements.conference_name.focus();
  });
}
initialize().catch((error) => showMessage(error.message));
