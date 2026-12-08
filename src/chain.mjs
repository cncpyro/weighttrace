
import { ApiPromise, HttpProvider } from '@polkadot/api';
import { FINNEY_GENESIS, unsigned, cutoffBlocks } from '../public/diagnostics.mjs';

const PUBLIC_RPC = 'https://bittensor-finney.api.onfinality.io/public';
const FINNEY_RPC = 'https://lite.chain.opentensor.ai/';

class TimedProvider extends HttpProvider {
  #id = 0;

  constructor(endpoint) {
    super(endpoint);
    this.url = endpoint;
  }

  #nextSlot = 0;

  async send(method, params) {
    const start = Math.max(Date.now(), this.#nextSlot);
    this.#nextSlot = start + 225;
    if (start > Date.now()) {
      await new Promise(resolve => setTimeout(resolve, start - Date.now()));
    }

    const id = ++this.#id;
    let response;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, jsonrpc: '2.0', method, params }),
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      const reason = error.cause?.code || error.name;
      throw new Error('Subtensor RPC connection failed (' + reason + ').', { cause: error });
    }
    if (!response.ok) throw new Error('Subtensor RPC returned HTTP ' + response.status + '.');
    const reply = await response.json();
    if (reply.id !== id) throw new Error('Subtensor RPC returned a mismatched response.');
    if (reply.error) throw new Error('Subtensor RPC: ' + reply.error.message);
    if (!Object.hasOwn(reply, 'result')) throw new Error('Subtensor RPC returned no result.');
    return reply.result;
  }
}

function singleReader(endpoint) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Use an HTTPS Subtensor RPC URL with no embedded credentials.');
  }
  let connection;
  function connect() {
    connection ??= ApiPromise.create({
      provider: new TimedProvider(url.href), noInitWarn: true, throwOnConnect: true,
    }).catch(error => {
      connection = undefined;
      throw error;
    });
    return connection;
  }

  return {
    async close() {
      const connected = await connection?.catch(() => undefined);
      await connected?.disconnect();
      connection = undefined;
    },

    async snapshot({ netuid, uid, height }) {
      const api = await connect();
      if (api.genesisHash.toHex() !== FINNEY_GENESIS) throw new Error('RPC is not the Bittensor Finney chain.');

      const headHash = await api.rpc.chain.getFinalizedHead();
      const head = await api.rpc.chain.getHeader(headHash);
      const headHeight = head.number.toNumber();
      if (height !== undefined && height > headHeight) throw new RangeError('Block is above the finalized head.');
      const hash = height === undefined || height === headHeight
        ? headHash
        : await api.rpc.chain.getBlockHash(height);
      const anchorHeight = height ?? headHeight;
      if (hash.isEmpty) throw new Error('No canonical block hash was returned for that height.');

      const at = await api.at(hash);
      const q = at.query.subtensorModule;
      if (!q?.activityCutoffFactorMilli) {
        throw new Error('This runtime does not expose the tempo-relative cutoff.');
      }

      const [exists, count, tempo, factor, last, permits, active, reveal, period, registeredAt,
        identity, timestamp, cooldown, epoch] = await at.queryMulti([
        [q.networksAdded, netuid], [q.subnetworkN, netuid], [q.tempo, netuid],
        [q.activityCutoffFactorMilli, netuid], [q.lastUpdate, netuid], [q.validatorPermit, netuid],
        [q.active, netuid], [q.commitRevealWeightsEnabled, netuid], [q.revealPeriodEpochs, netuid],
        [q.networkRegisteredAt, netuid], [q.subnetIdentitiesV3, netuid], at.query.timestamp.now,
        [q.weightsSetRateLimit, netuid], [q.subnetEpochIndex, netuid],
      ]);
      if (!exists.isTrue) throw new RangeError('Subnet ' + netuid + ' does not exist at this block.');
      const size = count.toNumber();
      if (uid !== undefined && uid >= size) throw new RangeError('UID ' + uid + ' is not registered in this subnet at this block.');
      if (last.length !== size || permits.length !== size || active.length !== size) {
        throw new Error('Subtensor returned inconsistent validator vectors.');
      }

      const selected = [];
      for (let index = 0; index < size; index++) {
        if (permits[index].isTrue || index === uid) selected.push(index);
      }

      const validators = [];
      for (let index = 0; index < selected.length; index += 64) {
        const chunk = selected.slice(index, index + 64);
        const registrations = await at.queryMulti(chunk.flatMap(id => [
          [q.keys, [netuid, id]], [q.blockAtRegistration, [netuid, id]],
        ]));
        for (const [offset, id] of chunk.entries()) {
          const hotkey = registrations[offset * 2];
          const joinedAt = registrations[offset * 2 + 1].toNumber();
          const lastUpdate = last[id].toNumber();
          if (hotkey.isEmpty || joinedAt > anchorHeight || lastUpdate > anchorHeight) {
            throw new Error('Subtensor returned an invalid registration for UID ' + id + '.');
          }
          validators.push({
            uid: id,
            hotkey: hotkey.toString(),
            registeredAt: joinedAt,
            permit: permits[id].isTrue,
            chainActive: active[id].isTrue,
            lastUpdate,
          });
        }
      }

      const tempoValue = tempo.toNumber();
      const factorValue = factor.toNumber();
      const nameHex = identity.toJSON()?.subnetName || '0x';
      const name = Buffer.from(nameHex.slice(2), 'hex').toString('utf8').slice(0, 80).trim();
      return {
        schema: 1,
        anchor: {
          network: 'finney',
          genesis: FINNEY_GENESIS,
          height: anchorHeight,
          hash: hash.toHex(),
          time: new Date(timestamp.toNumber()).toISOString(),
        },
        capturedAt: new Date().toISOString(),
        source: url.hostname,
        subnet: {
          id: netuid,
          name: name || 'Subnet ' + netuid,
          registeredAt: registeredAt.toNumber(),
          tempo: tempoValue,
          factor: factorValue,
          cutoff: cutoffBlocks(tempoValue, factorValue),
          cooldown: cooldown.toNumber(),
          epoch: epoch.toNumber(),
          commitReveal: reveal.isTrue,
          revealPeriod: period.toNumber(),
          size,
        },
        validators,
      };
    },
  };
}

export function makeReader(endpoint = process.env.WEIGHTTRACE_RPC_URL) {
  const primary = singleReader(endpoint || PUBLIC_RPC);
  if (endpoint) return primary;
  const fallback = singleReader(FINNEY_RPC);
  let preferred = primary;

  return {
    async close() {
      await Promise.all([primary.close(), fallback.close()]);
    },

    async snapshot(input) {
      const selected = preferred;
      try {
        return await selected.snapshot(input);
      } catch (error) {
        if (error instanceof RangeError) throw error;
        const alternate = selected === primary ? fallback : primary;
        try {
          const snapshot = await alternate.snapshot(input);
          preferred = alternate;
          return snapshot;
        } catch (secondError) {
          if (secondError instanceof RangeError) throw secondError;
          throw new Error('Both Finney endpoints failed. ' + error.message + ' ' + secondError.message);
        }
      }
    },
  };
}

export function queryInputs(netuid, uid, height) {
  return {
    netuid: unsigned(netuid, 'Subnet', 1, 65535),
    uid: uid === undefined || uid === '' ? undefined : unsigned(uid, 'UID', 0, 65535),
    height: height === undefined || height === '' ? undefined : unsigned(height, 'Block', 1),
  };
}
