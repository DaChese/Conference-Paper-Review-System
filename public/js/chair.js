/*
 * Purpose: show review progress and handle the Chair forms.
 */

export async function initializeChair(api, showMessage) {
  const list = document.querySelector('#chair-list'),
    detail = document.querySelector('#chair-detail');
  const assignment = document.querySelector('#assignment-form'),
    decision = document.querySelector('#decision-form');
  let paper,
    generation = 0;
  const code = (id) => `P-${String(id).padStart(4, '0')}`;
  const el = (tag, text, className) => {
    const n = document.createElement(tag);
    n.textContent = text;
    if (className) n.className = className;
    return n;
  };
  const link = (text, href) => {
    const n = el('a', text);
    n.href = href;
    return n;
  };
  async function display(p, current) {
    paper = p;
    detail.hidden = false;
    assignment.hidden = decision.hidden = true;
    // Clear previous choices before showing a different paper or an updated result.
    assignment.reset();
    decision.reset();
    document.querySelector('#page-title').textContent = 'Paper review progress';
    const info = document.querySelector('#chair-paper');
    info.replaceChildren();
    info.append(
      el('span', code(p.paper_id), 'badge'),
      el('h2', p.paper_title),
      el('p', p.conference_name),
      el('p', `Authors: ${p.authors.map((a) => `${a.first_name} ${a.last_name}`).join(', ')}`),
      el('p', `Review deadline: ${new Date(p.review_deadline).toLocaleString()}`),
      link(`Download ${p.original_filename}`, `/api/chair/papers/${p.paper_id}/file`),
    );
    const progress = document.querySelector('#review-progress');
    progress.replaceChildren(el('p', `${p.completed_reviews} of 3 reviews received`));
    for (const r of p.reviews)
      progress.append(
        el(
          'p',
          `${r.first_name} ${r.last_name} (${r.reviewer_username}): ${r.recommendation || 'Awaiting response'}`,
        ),
      );
    if (!p.reviews.length)
      progress.append(
        el(
          'p',
          p.can_assign
            ? 'Choose three distinct reviewers.'
            : 'No reviewers assigned. The review deadline has passed.',
        ),
      );
    // Keep the system suggestion and the Chair decision visible as separate results.
    const summary = document.querySelector('#recommendation-summary');
    summary.replaceChildren(
      el('p', `System recommendation: ${p.system_recommendation.value}`),
      el('p', p.system_recommendation.reason, 'hint'),
      el('p', `Final decision: ${p.final_decision || 'Not recorded'}`),
    );
    if (p.final_decision)
      summary.append(el('p', `Recorded: ${new Date(p.decided_at).toLocaleString()}`));
    else if (!p.can_decide)
      summary.append(
        el(
          'p',
          'All three reviewers must respond before a final decision can be recorded.',
          'hint',
        ),
      );
    // Use the server response to decide which actions are currently available.
    decision.hidden = !p.can_decide;
    if (p.can_assign) {
      const { reviewers } = await api(`/api/chair/papers/${p.paper_id}/reviewers`);
      if (current !== generation) return;
      // Each dropdown uses the same eligible accounts; the server rejects repeated choices.
      for (const select of assignment.querySelectorAll('select')) {
        select.replaceChildren(new Option('Choose a reviewer', ''));
        for (const r of reviewers)
          select.append(new Option(`${r.first_name} ${r.last_name} (${r.username})`, r.username));
      }
      assignment.hidden = false;
      if (reviewers.length < 3)
        showMessage('At least three existing Reviewer accounts are needed to assign this paper.');
    }
  }
  async function view() {
    // Ignore late responses if the Chair has already opened another paper.
    const current = ++generation;
    paper = null;
    list.hidden = detail.hidden = true;
    showMessage('');
    try {
      const match = /^#paper\/([1-9]\d*)$/.exec(location.hash);
      if (match) {
        const result = await api(`/api/chair/papers/${match[1]}`);
        if (current === generation) await display(result.paper, current);
      } else {
        const { papers } = await api('/api/chair/papers');
        if (current !== generation) return;
        list.replaceChildren();
        list.hidden = false;
        document.querySelector('#page-title').textContent = 'Conference papers';
        if (!papers.length)
          list.append(el('p', 'No papers have been submitted to your conferences yet.'));
        for (const p of papers) {
          const card = el('article', '', 'card conference-card');
          card.append(
            el('span', code(p.paper_id), 'badge'),
            el('h2', p.paper_title),
            el('p', p.conference_name),
            el('p', `${p.completed_reviews} of 3 reviews received`),
            el('p', `System recommendation: ${p.system_recommendation.value}`),
            el('p', `Final decision: ${p.final_decision || 'Not recorded'}`),
            link('Manage paper', `#paper/${p.paper_id}`),
          );
          list.append(card);
        }
      }
    } catch (e) {
      if (current === generation) showMessage(e.message);
    }
  }
  async function save(event, type) {
    event.preventDefault();
    if (!paper) return;
    const current = generation,
      id = paper.paper_id;
    const button = event.target.querySelector('button');
    button.disabled = true;
    showMessage('');
    // Both forms share the save handler, but each sends only the fields it needs.
    const data =
      type === 'assignments'
        ? { reviewers: [...assignment.querySelectorAll('select')].map((s) => s.value) }
        : { decision: new FormData(decision).get('decision') };
    try {
      const result = await api(`/api/chair/papers/${id}/${type}`, 'POST', data);
      if (current !== generation) return;
      // Refresh progress and available actions from the saved result.
      await display(result.paper, current);
      showMessage(
        type === 'assignments'
          ? `Three reviewers assigned to ${code(id)}.`
          : `Final decision recorded for ${code(id)}: ${result.paper.final_decision}.`,
        true,
      );
    } catch (e) {
      if (current === generation) showMessage(e.message);
    } finally {
      button.disabled = false;
    }
  }
  assignment.addEventListener('submit', (e) => save(e, 'assignments'));
  decision.addEventListener('submit', (e) => save(e, 'decision'));
  window.addEventListener('hashchange', view);
  await view();
}
