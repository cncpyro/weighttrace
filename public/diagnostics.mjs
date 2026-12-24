
export const FINNEY_GENESIS = '0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03';
export const DEFAULT_SUBNET = 19;

export function unsigned(value, label, min, max = Number.MAX_SAFE_INTEGER) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
    throw new RangeError(label + ' must be a whole number.');
  }
  const number = Number(value);
  if (number < min || number > max) {
    throw new RangeError(label + ' must be between ' + min + ' and ' + max + '.');
  }
  return number;
}

export function cutoffBlocks(tempo, factor) {
  return Math.floor(unsigned(tempo, 'Tempo', 1, 65535) * unsigned(factor, 'Cutoff factor', 1, 4294967295) / 1000);
}

export function assessment(snapshot, validator) {
  const { height } = snapshot.anchor;
  const { registeredAt, lastUpdate, permit } = validator;
  const postRegistrationUpdate = lastUpdate > registeredAt && lastUpdate <= height;
  const age = postRegistrationUpdate ? height - lastUpdate : null;
  const cutoffAt = postRegistrationUpdate ? lastUpdate + snapshot.subnet.cutoff : null;

  let status = 'within-cutoff';
  if (!permit) status = 'no-permit';
  else if (!postRegistrationUpdate) status = 'awaiting-update';
  else if (height > cutoffAt) status = 'cutoff-exceeded';

  return { status, age, cutoffAt, remaining: cutoffAt === null ? null : cutoffAt - height };
}

export function changes(before, current, uid) {
  if (before.anchor.genesis !== current.anchor.genesis || before.subnet.id !== current.subnet.id) {
    throw new RangeError('Choose two observations of the same subnet.');
  }
  if (before.anchor.height >= current.anchor.height) {
    throw new RangeError('The baseline must be from an earlier finalized block.');
  }
  if (before.subnet.registeredAt !== current.subnet.registeredAt) return ['Subnet registration changed.'];

  const earlier = before.validators.find(validator => validator.uid === uid);
  const later = current.validators.find(validator => validator.uid === uid);
  if (!earlier || !later) return ['This UID was outside the recorded set in one observation.'];
  if (earlier.hotkey !== later.hotkey || earlier.registeredAt !== later.registeredAt) {
    return ['UID assignment changed. These observations belong to different registrations.'];
  }

  const differences = [];
  if (earlier.permit !== later.permit) {
    differences.push(later.permit ? 'Validator permit granted.' : 'Validator permit lost.');
  }
  if (earlier.lastUpdate !== later.lastUpdate) {
    differences.push(later.lastUpdate > earlier.lastUpdate ? 'Recorded update advanced.' : 'Recorded update moved backward.');
  }
  if (before.subnet.cutoff !== current.subnet.cutoff) {
    differences.push('Cutoff changed from ' + before.subnet.cutoff + ' to ' + current.subnet.cutoff + ' blocks.');
  }
  if (before.subnet.commitReveal !== current.subnet.commitReveal) {
    differences.push('The subnet changed its commit-reveal setting.');
  }
  if (assessment(before, earlier).status !== assessment(current, later).status) {
    differences.push('The diagnostic condition changed.');
  }
  return differences.length ? differences : ['Same registration, permit, recorded update and cutoff.'];
}

// These recorded observations tell one specific story. Do not display it if
// either row is missing, belongs to a new registration or no longer fits.
export function permitHistory(earlier, later, uid) {
  const differences = changes(earlier, later, uid);
  const row = earlier.validators.find(v => v.uid === uid);
  const next = later.validators.find(v => v.uid === uid);
  if (earlier.anchor.genesis !== FINNEY_GENESIS || !differences.includes('Validator permit lost.')
    || row?.permit !== true || next?.permit !== false || row.lastUpdate !== next.lastUpdate) {
    throw new Error('The two records do not establish a permit loss for the same registration.');
  }
  const before = assessment(earlier, row);
  const after = assessment(later, next);
  if (before.status !== 'cutoff-exceeded' || after.age === null || after.age <= later.subnet.cutoff) {
    throw new Error('The recorded updates do not exceed both cutoffs.');
  }
  return { uid, before, after, differences };
}

// The default reader returns only current permit holders. A comparison must also
// request the selected UID, whether the second block is historical or latest.
export function comparisonQuery(fields, baseline, selectedUid) {
  const params = new URLSearchParams(fields);
  if (!params.get('uid') && baseline?.subnet.id === Number(params.get('netuid'))
    && Number.isInteger(selectedUid)) {
    params.set('uid', String(selectedUid));
  }
  return params;
}
