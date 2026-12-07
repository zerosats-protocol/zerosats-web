import { describe, expect, it } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import * as params from 'zerosats-validator/consensus/params';
import { checkNodeParams, checkNodeProtocolData, checkNodeStatus } from '../src/node/protocol-check';

const serializedParams = nodeParamsView();

describe('node protocol checks', () => {
  it('accepts a matching network field and matching params', () => {
    expect(checkNodeProtocolData({ config: { protocol: { network: 'regtest' } } }, 'regtest'))
      .toEqual({ ok: true });
    expect(checkNodeParams(serializedParams)).toEqual({ ok: true });
  });

  it('rejects a changed parameter and reports its field', () => {
    const changed = { ...serializedParams, ATOMIC_PER_ZSAT: '123' };
    expect(checkNodeParams(changed)).toEqual({
      ok: false,
      code: 'STATUS_VIEW_MISMATCH',
      field: 'params.ATOMIC_PER_ZSAT',
    });
  });

  it('rejects a missing parameter and reports its field', () => {
    const missing = { ...serializedParams };
    delete (missing as Record<string, unknown>).ATOMIC_PER_ZSAT;
    expect(checkNodeParams(missing)).toEqual({
      ok: false,
      code: 'STATUS_VIEW_MISMATCH',
      field: 'params.ATOMIC_PER_ZSAT',
    });
  });

  it('rejects an extra node parameter and reports its field', () => {
    expect(checkNodeParams({ ...serializedParams, EXTRA_PROTOCOL_VALUE: '1' })).toEqual({
      ok: false,
      code: 'STATUS_VIEW_MISMATCH',
      field: 'params.EXTRA_PROTOCOL_VALUE',
    });
  });

  it('compares nested parameter objects independent of key order', () => {
    const values = JSON.parse(JSON.stringify(serializedParams)) as Record<string, unknown>;
    const networkParameters = values.NETWORK_MINT_PARAMETERS as Record<string, Record<string, unknown>>;
    const regtest = networkParameters.regtest;
    networkParameters.regtest = Object.fromEntries(Object.entries(regtest).reverse());
    expect(checkNodeParams(values)).toEqual({ ok: true });
  });

  it('rejects a network mismatch with the validator field name', () => {
    expect(checkNodeProtocolData({ config: { protocol: { network: 'signet' } } }, 'regtest'))
      .toEqual({ ok: false, code: 'STATUS_VIEW_MISMATCH', field: 'config.protocol.network' });
  });
});

describe('node /status protocol check', () => {
  it('accepts the recorded regtest node status', () => {
    expect(checkNodeStatus(recordedStatus, 'regtest')).toEqual({ ok: true });
  });

  it('drops a node whose status names another payout script or proof key', () => {
    const wrongTreasury = structuredClone(recordedStatus);
    wrongTreasury.protocol.treasuryScriptHex = `0014${'66'.repeat(20)}`;
    expect(checkNodeStatus(wrongTreasury, 'regtest')).toMatchObject({ ok: false, code: 'STATUS_VIEW_MISMATCH' });
    const wrongProofKey = structuredClone(recordedStatus);
    wrongProofKey.protocol.proofKeySha256.claimOwner = '0'.repeat(64);
    expect(checkNodeStatus(wrongProofKey, 'regtest')).toMatchObject({ ok: false, code: 'STATUS_VIEW_MISMATCH' });
  });

  it('drops a node that reports another network', () => {
    expect(checkNodeStatus({ ...recordedStatus, network: 'signet' }, 'regtest'))
      .toMatchObject({ ok: false, code: 'STATUS_VIEW_MISMATCH' });
  });
});
