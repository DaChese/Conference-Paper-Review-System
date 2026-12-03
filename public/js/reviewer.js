/*
 * Purpose: show assigned papers and save the Reviewer response.
 */

export async function initializeReviewer(api, showMessage) {
  const list = document.querySelector('#assigned-list'),
    panel = document.querySelector('#review-panel');
  const form = document.querySelector('#review-form'),
    options = document.querySelector('#review-options');
  const button = document.querySelector('#save-review'),
    error = document.querySelector('#recommendation-error');
  let paper,
    generation = 0;
  const code = (id) => `P-${String(id).padStart(4, '0')}`;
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
  const authors = (p) =>
    p.authors.map((a) => `${a.first_name} ${a.last_name} (${a.username})`).join(', ');
  function display(p) {
    paper = p;
    panel.hidden = false;
    document.querySelector('#page-title').textContent = 'Review paper';
    const info = document.querySelector('#review-paper');
    info.replaceChildren();
    info.append(
      element('span', code(p.paper_id), 'badge'),
      element('h2', p.paper_title),
      element('p', p.conference_name),
      element('p', `Authors: ${authors(p)}`),
      element('p', `Review deadline: ${new Date(p.review_deadline).toLocaleString()}`),
      link(`Download ${p.original_filename}`, `/api/reviewer/papers/${p.paper_id}/file`),
    );
    form.reset();
    // Restore the saved response so reopening the paper shows the current choice.
    for (const radio of form.querySelectorAll('input'))
      radio.checked = radio.value === p.recommendation;
    // A locked paper stays readable, but its recommendation controls are disabled.
    options.disabled = !p.can_review;
    button.disabled = !p.can_review;
    button.textContent = p.recommendation ? 'Update recommendation' : 'Save recommendation';
    document.querySelector('#review-note').textContent =
      p.lock_reason ||
      'You can update your recommendation before the review deadline, unless a final decision has been recorded.';
  }
  async function view() {
    // A response for the previous paper should not redraw the one now being viewed.
    const current = ++generation;
    paper = null;
    list.hidden = panel.hidden = true;
    error.textContent = '';
    showMessage('');
    try {
      const match = /^#paper\/([1-9]\d*)$/.exec(location.hash);
      if (match) {
        const result = await api(`/api/reviewer/papers/${match[1]}`);
        if (current === generation) display(result.paper);
      } else {
        const result = await api('/api/reviewer/papers');
        if (current !== generation) return;
        document.querySelector('#page-title').textContent = 'Assigned papers';
        list.replaceChildren();
        list.hidden = false;
        if (!result.papers.length) list.append(element('p', 'No papers are assigned to you yet.'));
        for (const p of result.papers) {
          const card = element('article', '', 'card conference-card');
          card.append(
            element('span', code(p.paper_id), 'badge'),
            element('h2', p.paper_title),
            element('p', authors(p)),
            element('p', `Your recommendation: ${p.recommendation || 'Not submitted'}`),
            element('p', `Review deadline: ${new Date(p.review_deadline).toLocaleString()}`),
          );
          if (p.lock_reason) card.append(element('p', p.lock_reason));
          card.append(link(p.can_review ? 'Review paper' : 'View paper', `#paper/${p.paper_id}`));
          list.append(card);
        }
      }
    } catch (e) {
      if (current === generation) showMessage(e.message);
    }
  }
  // Remove the choice error when the reviewer tries another option.
  form.addEventListener('change', () => {
    error.textContent = '';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!paper?.can_review) return;
    const current = generation;
    // Keep the ID for this save even if the user navigates while the request is running.
    const id = paper.paper_id;
    error.textContent = '';
    showMessage('');
    button.disabled = true;
    try {
      const result = await api(`/api/reviewer/papers/${id}/recommendation`, 'PUT', {
        recommendation: new FormData(form).get('recommendation'),
      });
      if (current !== generation) return;
      // Use the saved response for the confirmation and the next edit.
      display(result.paper);
      showMessage(`Recommendation saved for ${code(id)}: ${result.paper.recommendation}.`, true);
    } catch (e) {
      if (current !== generation) return;
      showMessage(e.message);
      error.textContent = e.fields?.recommendation || '';
      // Check access again in case the deadline or decision changed while this page was open.
      if (!e.fields) {
        try {
          const result = await api(`/api/reviewer/papers/${id}`);
          if (current === generation) display(result.paper);
        } catch {
          /* Keep the original failure visible. */
        }
      }
    } finally {
      // Only restore the button for this view, and leave it disabled if the paper is locked.
      if (current === generation) button.disabled = !paper?.can_review;
    }
  });
  window.addEventListener('hashchange', view);
  await view();
}
