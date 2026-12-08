import { parseArgs } from 'node:util';
import { makeReader, queryInputs } from './chain.mjs';
import { DEFAULT_SUBNET } from '../public/diagnostics.mjs';

let reader;
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      uid: { type: 'string' },
      height: { type: 'string' },
    },
  });
  if (values.help) {
    console.log('Usage: npm run inspect -- [subnet] [--uid <UID>] [--height <finalized block>]');
  } else {
    if (positionals.length > 3) throw new RangeError('Expected a subnet, an optional UID and an optional block.');
    const [netuid = DEFAULT_SUBNET, uid, height] = positionals;
    const input = queryInputs(netuid, values.uid ?? uid, values.height ?? height);
    reader = makeReader();
    const snapshot = await reader.snapshot(input);
    console.log(JSON.stringify(snapshot, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await reader?.close();
}
