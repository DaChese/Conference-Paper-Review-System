/*
 * Purpose: show submissions and handle the Author forms.
 */

export async function initializeAuthor(api, showMessage) {
  const list = document.querySelector('#paper-list');
  const detail = document.querySelector('#paper-detail');
  const form = document.querySelector('#paper-form');
  const conference = form.elements.conference_id;
  const heading = document.querySelector('#page-title');
  const save = document.querySelector('#save-paper');
  // Add the P- label for display only. Requests still use the numeric paper ID.
  const code = (id) => `P-${String(id).padStart(4, '0')}`;
  let editing,
    conferences = [],
    generation = 0;
  // Build saved titles and names as text so they cannot turn into page markup.
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const link = (text, href) => {
    const node = element('a', text);
    node.href = href;
    return node;
  };
  const authors = (paper) =>
    paper.authors.map((a) => `${a.first_name} ${a.last_name} (${a.username})`).join(', ');
  // Reuse the details panel for both viewing a paper and confirming a successful submission.
  function display(paper, receipt = false) {
    detail.replaceChildren();
    detail.hidden = false;
    heading.textContent = receipt ? 'Submission received' : 'Submission details';
    detail.append(
      element('span', code(paper.paper_id), 'badge'),
      element('h2', paper.paper_title),
      element('p', `Conference: ${paper.conference_name}`),
      element('p', `Authors: ${authors(paper)}`),
      element('p', paper.status, 'badge'),
      element('p', `Submission deadline: ${new Date(paper.submission_deadline).toLocaleString()}`),
      link(`Download ${paper.original_filename}`, `/api/author/papers/${paper.paper_id}/file`),
    );
    const actions = element('div', '', 'actions');
    actions.append(link('My submissions', '/author'));
    if (paper.can_edit) actions.append(link('Edit submission', `#edit/${paper.paper_id}`));
    detail.append(actions);
  }
  function deadline() {
    const selected = conferences.find((c) => String(c.conference_id) === conference.value);
    document.querySelector('#deadline-note').textContent = selected
      ? `Submission deadline: ${new Date(selected.submission_deadline).toLocaleString()}. Only the submitting author may edit before this deadline.`
      : 'Choose an open conference.';
  }
  conference.addEventListener('change', deadline);
  function clearErrors() {
    for (const field of form.querySelectorAll('.field-error')) field.textContent = '';
    for (const field of form.querySelectorAll('[aria-invalid]'))
      field.removeAttribute('aria-invalid');
  }
  // Clear just the field being corrected, leaving the other errors visible.
  form.addEventListener('input', (event) => {
    const input = event.target;
    input.removeAttribute('aria-invalid');
    const error = document.getElementById(`${input.name}-error`);
    if (error) error.textContent = '';
  });
  async function view() {
    // Each navigation gets a number, so an older response cannot replace the newer view.
    const current = ++generation;
    showMessage('');
    list.hidden = detail.hidden = form.hidden = true;
    editing = null;
    clearErrors();
    form.reset();
    const match = /^#(edit|view)\/([1-9]\d*)$/.exec(location.hash);
    for (const a of document.querySelectorAll('nav a')) {
      const active =
        a.pathname === '/author' && a.hash === (location.hash === '#new' ? '#new' : '');
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    try {
      if (match || location.hash === '#new') {
        const paper = match ? (await api(`/api/author/papers/${match[2]}`)).paper : null;
        if (current !== generation) return;
        if (match && (match[1] === 'view' || !paper.can_edit)) return display(paper);
        conferences = (await api('/api/author/conferences')).conferences;
        if (current !== generation) return;
        editing = paper;
        conference.replaceChildren();
        // An edit keeps its original conference. The server checks this rule too.
        conference.disabled = !!paper;
        conference.append(new Option('Choose a conference', ''));
        for (const c of conferences.filter(
          (c) => c.open || c.conference_id === paper?.conference_id,
        ))
          conference.append(new Option(c.conference_name, c.conference_id));
        heading.textContent = paper ? `Edit ${code(paper.paper_id)}` : 'New submission';
        save.textContent = paper ? 'Save changes' : 'Submit paper';
        if (paper) {
          conference.value = paper.conference_id;
          form.elements.paper_title.value = paper.paper_title;
          form.elements.coauthors.value = paper.authors
            .filter((a) => a.author_kind === 'Co-author')
            .map((a) => a.username)
            .join(', ');
        }
        document.querySelector('#current-file').textContent = paper
          ? `Current file: ${paper.original_filename}. Leave the file field empty to keep it, or choose a replacement.`
          : '';
        deadline();
        form.hidden = false;
        if (!paper && !conferences.some((c) => c.open))
          showMessage('No conferences are currently open for submissions.');
      } else {
        heading.textContent = 'My submissions';
        const { papers } = await api('/api/author/papers');
        if (current !== generation) return;
        list.replaceChildren();
        list.hidden = false;
        if (!papers.length)
          list.append(
            element('p', 'No submissions yet. Choose New submission to submit your first paper.'),
          );
        for (const p of papers) {
          const card = element('article', '', 'card conference-card');
          card.append(
            element('span', code(p.paper_id), 'badge'),
            element('h2', p.paper_title),
            element('p', p.conference_name),
            element('p', authors(p)),
            element('span', p.status, 'badge'),
          );
          const actions = element('div', '', 'actions');
          actions.append(link('View paper', `#view/${p.paper_id}`));
          if (p.can_edit) actions.append(link('Edit submission', `#edit/${p.paper_id}`));
          card.append(actions);
          list.append(card);
        }
      }
    } catch (error) {
      if (current === generation) showMessage(error.message);
    }
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    showMessage('');
    save.disabled = true;
    const current = generation;
    const data = new FormData(form);
    // Disabled inputs are left out of FormData, so include the fixed conference ourselves.
    data.set('conference_id', conference.value);
    // No replacement file means keep the PDF already attached to this paper.
    if (!form.elements.paper.files.length) data.delete('paper');
    try {
      const { paper } = await api(
        editing ? `/api/author/papers/${editing.paper_id}` : '/api/author/papers',
        editing ? 'PUT' : 'POST',
        data,
      );
      if (current !== generation) return;
      showMessage(editing ? 'Changes saved.' : 'Your paper was submitted successfully.', true);
      // Update the address to the saved paper without triggering another view request.
      history.replaceState(null, '', `#view/${paper.paper_id}`);
      for (const a of document.querySelectorAll('nav a')) {
        const active = a.pathname === '/author' && !a.hash;
        a.classList.toggle('active', active);
        if (active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
      form.hidden = true;
      display(paper, !editing);
    } catch (error) {
      if (current !== generation) return;
      showMessage(error.message);
      for (const [name, text] of Object.entries(error.fields || {})) {
        const field = form.elements.namedItem(name);
        const note = document.getElementById(`${name}-error`);
        if (field && note) {
          field.setAttribute('aria-invalid', 'true');
          note.textContent = text;
        }
      }
      form.querySelector('[aria-invalid=true]')?.focus();
    } finally {
      save.disabled = false;
    }
  });
  window.addEventListener('hashchange', view);
  await view();
}
