
import { assessment, changes, comparisonQuery, FINNEY_GENESIS, permitHistory } from './diagnostics.mjs';

const get = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US');
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const statuses = {
  'within-cutoff': 'Within cutoff',
  'cutoff-exceeded': 'Past cutoff',
  'awaiting-update': 'Awaiting update',
  'no-permit': 'No permit',
};

let snapshot;
let baseline;
let currentUid;
let evidenceMode;

function badge(status) {
  const label = document.createElement('span');
  label.className = 'badge ' + status;
  label.textContent = statuses[status];
  return label;
}

function blockLink(height) {
  const link = document.createElement('a');
  link.href = 'https://taostats.io/block/' + height;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = '#' + number.format(height);
  return link;
}

function field(label, value) {
  const item = document.createElement('div');
  const name = document.createElement('dt');
  const data = document.createElement('dd');
  name.textContent = label;
  if (value instanceof Node) data.append(value);
  else data.textContent = value;
  item.append(name, data);
  return item;
}

function comparison() {
  if (!baseline || currentUid === undefined) return [];
  if (baseline.anchor.height === snapshot.anchor.height && baseline.subnet.id === snapshot.subnet.id) {
    return ['Read a later finalized block to compare with this baseline.'];
  }
  try {
    return changes(baseline, snapshot, currentUid);
  } catch (error) {
    return [error.message];
  }
}

function renderDetails() {
  const validator = snapshot.validators.find(row => row.uid === currentUid);
  const tip = get('detail-message');
  get('details').hidden = !validator;
  if (!validator) return;
  const result = assessment(snapshot, validator);
  get('detail-title').textContent = 'UID ' + validator.uid;
  get('detail-subtitle').textContent = validator.hotkey;
  get('condition').replaceChildren(badge(result.status));
  const messages = {
    'within-cutoff': 'The recorded update is inside the subnet’s activity window.',
    'cutoff-exceeded': 'The validator still has its permit. The recorded update is past the activity cutoff.',
    'awaiting-update': 'The chain has no distinct recorded update after this UID’s current registration block.',
    'no-permit': 'The current registration has no validator permit at this finalized block.',
  };
  tip.textContent = messages[result.status];
  get('age-gauge').hidden = result.age === null;
  if (result.age !== null) {
    get('age-value').textContent = number.format(result.age) + ' / ' + number.format(snapshot.subnet.cutoff);
    get('age-meter').max = snapshot.subnet.cutoff;
    get('age-meter').value = Math.min(snapshot.subnet.cutoff, result.age);
    get('age-meter').classList.toggle('full', result.remaining < 0);
  }

  const fields = [
    field('Registration block', blockLink(validator.registeredAt)),
    field('Recorded update', result.age === null ? 'No post-registration update' : blockLink(validator.lastUpdate)),
    field('Validator permit', validator.permit ? 'Held' : 'Absent'),
    field('Chain activity flag', validator.chainActive ? 'Active' : 'Inactive'),
    field('Last block in window', result.cutoffAt === null ? 'Unavailable' : blockLink(result.cutoffAt)),
  ];
  get('evidence-fields').replaceChildren(...fields);

  const differences = comparison();
  get('comparison').hidden = differences.length === 0;
  get('changes').replaceChildren(...differences.map(line => {
    const item = document.createElement('li');
    item.textContent = line;
    return item;
  }));
}

function select(uid) {
  currentUid = uid;
  for (const button of get('validators').querySelectorAll('button[data-uid]')) {
    const selected = Number(button.dataset.uid) === uid;
    button.setAttribute('aria-pressed', String(selected));
    button.closest('tr').classList.toggle('selected', selected);
  }
  renderDetails();
}

function render(preferred) {
  const { subnet, validators, anchor } = snapshot;
  get('report').hidden = false;
  get('mode').textContent = evidenceMode;
  get('subnet-title').textContent = subnet.name + ' · Subnet ' + subnet.id;
  const stamp = document.createElement('span');
  stamp.textContent = 'Finalized ' + date.format(new Date(anchor.time));
  const hash = document.createElement('span');
  hash.textContent = anchor.hash.slice(0, 12) + '…' + anchor.hash.slice(-8);
  hash.title = anchor.hash;
  get('anchor').replaceChildren(blockLink(anchor.height), stamp, hash);

  const rows = validators.map(validator => ({ validator, result: assessment(snapshot, validator) }));
  const order = ['cutoff-exceeded', 'awaiting-update', 'within-cutoff', 'no-permit'];
  rows.sort((a, b) => order.indexOf(a.result.status) - order.indexOf(b.result.status)
    || (b.result.age ?? -1) - (a.result.age ?? -1) || a.validator.uid - b.validator.uid);
  get('permit-count').textContent = number.format(validators.filter(row => row.permit).length);
  get('overdue-count').textContent = number.format(rows.filter(row => row.result.status === 'cutoff-exceeded').length);
  get('cutoff').textContent = number.format(subnet.cutoff) + ' blocks';
  get('update-mode').textContent = subnet.commitReveal ? 'Commit–reveal' : 'Direct submission';
  get('read-note').textContent = 'Cutoff uses the subnet’s ' + number.format(subnet.tempo)
    + '-block tempo and ' + number.format(subnet.factor) + ' per-mille factor. '
    + (subnet.commitReveal
      ? 'In commit–reveal mode a recorded update can be a commitment. Reveal status needs separate evidence.'
      : 'The chain activity flag and cutoff calculation are shown independently.');
  get('baseline').textContent = baseline ? 'Clear baseline' : 'Pin as baseline';

  const body = get('validators');
  body.replaceChildren();
  for (const { validator, result } of rows) {
    const row = body.insertRow();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'uid';
    button.dataset.uid = String(validator.uid);
    button.textContent = validator.uid;
    button.setAttribute('aria-label', 'Show evidence for UID ' + validator.uid);
    button.addEventListener('click', () => select(validator.uid));
    row.insertCell().append(button);
    row.insertCell().append(badge(result.status));
    row.insertCell().textContent = result.age === null ? '—' : number.format(result.age) + ' blocks';
  }

  const wanted = preferred !== '' && preferred !== undefined ? Number(preferred) : currentUid;
  select(validators.some(row => row.uid === wanted) ? wanted : rows[0]?.validator.uid);
  if (rows.length === 0) {
    const blank = body.insertRow().insertCell();
    blank.colSpan = 3;
    blank.textContent = 'No permitted validators at this block. Enter a UID to inspect a registration.';
  }
}

function notice(message, error = false) {
  get('notice').textContent = message;
  get('notice').classList.toggle('error', error);
}

async function load(url, mode, requestedUid) {
  get('inspect').disabled = true;
  get('example').disabled = true;
  notice(mode === 'Saved mainnet example' ? 'Loading the saved observation…' : 'Reading a finalized block…');
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(25_000) });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Live queries require the local WeightTrace server.');
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The snapshot could not be loaded.');
    if (result.schema !== 1 || result.anchor?.genesis !== FINNEY_GENESIS
      || !Array.isArray(result.validators)) throw new Error('The response did not contain a WeightTrace snapshot.');
    if (requestedUid != null && requestedUid !== '' && !result.validators.some(v => v.uid === Number(requestedUid))) {
      throw new Error('The response omitted the requested UID ' + requestedUid + '.');
    }
    snapshot = result;
    evidenceMode = mode;
    render(requestedUid);
    notice('');
  } catch (error) {
    const detail = error.message || 'The provider did not respond.';
    notice(detail + (snapshot ? ' Still showing block #' + number.format(snapshot.anchor.height) + '.' : ''), true);
    if (snapshot && evidenceMode !== 'Saved mainnet example') {
      evidenceMode = 'Previous mainnet read';
      get('mode').textContent = evidenceMode;
    }
  } finally {
    get('inspect').disabled = false;
    get('example').disabled = false;
  }
}

function loadExample() {
  get('lookup').reset();
  return load('./demo.json', 'Saved mainnet example');
}
get('example').addEventListener('click', loadExample);
get('lookup').addEventListener('submit', event => {
  event.preventDefault();
  const params = comparisonQuery(new FormData(event.currentTarget), baseline, currentUid);
  load('api/snapshot?' + params, 'Finalized mainnet read', params.get('uid'));
});
get('baseline').addEventListener('click', () => {
  baseline = baseline ? undefined : snapshot;
  get('baseline').textContent = baseline ? 'Clear baseline' : 'Pin as baseline';
  notice(baseline ? 'Baseline pinned at block #' + number.format(baseline.anchor.height) + '.' : '');
  renderDetails();
});
function downloadJson(report, filename) {
  const blob = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' });
  const handle = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = handle;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(handle), 5000);
}
get('download').addEventListener('click', () => {
  const validator = snapshot.validators.find(row => row.uid === currentUid);
  const report = { snapshot, baseline, diagnosis: validator ? { uid: currentUid, ...assessment(snapshot, validator) } : null };
  downloadJson(report, 'weighttrace-subnet-' + snapshot.subnet.id + '-block-' + snapshot.anchor.height + '.json');
});

// The recorded comparison never replaces a live read or an operator's pinned baseline.
let readingCase = false;
get('permit-replay').addEventListener('toggle', async event => {
  if (!event.target.open || !get('case-body').hidden || readingCase) return;
  readingCase = true;
  const note = get('case-note');
  note.textContent = 'Loading two finalized records…';
  try {
    const [earlier, later] = await Promise.all(['demo.json', 'permit-case.json'].map(async file => {
      const response = await fetch('./' + file, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Recorded data unavailable.');
      return response.json();
    }));
    const comparison = permitHistory(earlier, later, 173);
    const cards = [earlier, later].map((record, i) => {
      const row = record.validators.find(v => v.uid === comparison.uid);
      const result = i ? comparison.after : comparison.before;
      const card = document.createElement('div');
      const when = document.createElement('strong');
      when.textContent = record.anchor.time.slice(0, 10) + ' UTC · ';
      when.append(blockLink(record.anchor.height));
      const detail = document.createElement('p');
      detail.textContent = (row.permit ? 'Permit held' : 'Permit absent') + ' · ' +
        number.format(result.age) + ' blocks since update';
      card.append(when, badge(result.status), detail);
      return card;
    });
    get('case-rows').replaceChildren(...cards);
    note.textContent = 'Finney · Subnet 19 · Same hotkey and registration · 7,200-block cutoff';
    get('case-download').onclick = () => downloadJson({
      source: 'Recorded Finney snapshots. UID 173 only.',
      observations: [earlier, later].map(s => ({...s, validators: s.validators.filter(v => v.uid === comparison.uid)})),
      comparison,
    }, 'weighttrace-uid-173.json');
    get('case-body').hidden = false;
  } catch {
    note.textContent = 'Could not verify both saved records. Close and reopen this case to retry.';
  } finally {
    readingCase = false;
  }
});

loadExample();
