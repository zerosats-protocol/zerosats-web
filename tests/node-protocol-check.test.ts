import { describe, expect, it } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import btcParams from './fixtures/node-api-regtest/params-btc-10pct.json';
// /params of validator c10d5a6dd, before the MINT referral modes (paramsView of its e2e1/src/consensus-params.mjs).
import c10d5a6ddParams from './fixtures/params-c10d5a6dd.json';
import * as params from 'zerosats-validator/consensus/params';
import { checkNodeParams } from '../src/node/params-check';
import { checkNodeProtocolData, checkNodeStatus } from '../src/node/protocol-check';

const serializedParams = nodeParamsView();

describe('node protocol checks', () => {
  it('accepts a matching network field and matching params', () => {
    expect(checkNodeProtocolData({ config: { protocol: { network: 'regtest' } } }, 'regtest'))
      .toEqual({ ok: true });
    expect(checkNodeParams(serializedParams, 'regtest')).toEqual({ ok: true });
  });

  it('rejects a changed parameter and reports its field', () => {
    const changed = { ...serializedParams, ATOMIC_PER_ZSAT: '123' };
    expect(checkNodeParams(changed, 'regtest')).toEqual({
      ok: false,
      code: 'STATUS_VIEW_MISMATCH',
      field: 'params.ATOMIC_PER_ZSAT',
    });
  });

  it('rejects a missing parameter and reports its field', () => {
    const missing = { ...serializedParams };
    delete (missing as Record<string, unknown>).ATOMIC_PER_ZSAT;
    expect(checkNodeParams(missing, 'regtest')).toEqual({
      ok: false,
      code: 'STATUS_VIEW_MISMATCH',
      field: 'params.ATOMIC_PER_ZSAT',
    });
  });

  it('rejects an extra node parameter and reports its field', () => {
    expect(checkNodeParams({ ...serializedParams, EXTRA_PROTOCOL_VALUE: '1' }, 'regtest')).toEqual({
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
    expect(checkNodeParams(values, 'regtest')).toEqual({ ok: true });
  });

  // A regtest node may run the "btc-10pct" MINT rule (validator 5dad9c4d3), whose /params report its share size;
  // signet runs only the original rule, so the same answer is a mismatch there.
  it('accepts the recorded btc-10pct params on regtest only', () => {
    expect(checkNodeParams(btcParams, 'regtest')).toEqual({ ok: true });
    expect(checkNodeParams(btcParams, 'signet')).toEqual({
      ok: false, code: 'STATUS_VIEW_MISMATCH', field: 'params.ATOMIC_PER_SHARE' });
    expect(checkNodeParams({ ...btcParams, ZSAT_PER_SHARE: params.ZSAT_PER_SHARE.toString() }, 'regtest'))
      .toMatchObject({ ok: false, code: 'STATUS_VIEW_MISMATCH' });
  });

  // MAINNET-CHECKLIST M27: the signet nodes run the MINT referral modes since 12-08, so the transition that accepted
  // their earlier /params (15995b6) is gone and every network compares strictly again.
  it('rejects /params from before the MINT referral modes on every network', () => {
    for (const network of ['signet', 'mainnet', 'regtest'] as const) {
      expect(checkNodeParams(c10d5a6ddParams, network), network).toMatchObject({ ok: false,
        code: 'STATUS_VIEW_MISMATCH' });
    }
    expect(checkNodeParams(c10d5a6ddParams, 'signet')).toEqual({ ok: false, code: 'STATUS_VIEW_MISMATCH',
      field: 'params.BTC_REFERRAL_ZSAT_PER_SHARE' });
    expect(checkNodeParams(serializedParams, 'signet')).toEqual({ ok: true });
  });

  // A validator release that adds a network (653cde6c5: rehearsal) reports one more entry in each per-network table. The
  // recorded /params are from before it, this build's from after it.
  it('compares the tables of every network only at the network in use', () => {
    const values = JSON.parse(JSON.stringify(serializedParams)) as Record<string, Record<string, unknown>>;
    expect(values.ADDRESS_HRP).toHaveProperty('rehearsal');
    const newer = { ...values, ADDRESS_HRP: { ...values.ADDRESS_HRP, futurenet: 'fzsat' } };
    expect(checkNodeParams(newer, 'signet')).toEqual({ ok: true });
    const changed = { ...values, ADDRESS_HRP: { ...values.ADDRESS_HRP, signet: 'other' } };
    expect(checkNodeParams(changed, 'regtest')).toEqual({ ok: true });
    expect(checkNodeParams(changed, 'signet')).toEqual({ ok: false, code: 'STATUS_VIEW_MISMATCH',
      field: 'params.ADDRESS_HRP' });
    const { signet: _signet, ...withoutSignet } = values.NETWORK_MINT_PARAMETERS;
    expect(checkNodeParams({ ...values, NETWORK_MINT_PARAMETERS: { ...withoutSignet, signet: null } }, 'signet'))
      .toEqual({ ok: false, code: 'STATUS_VIEW_MISMATCH', field: 'params.NETWORK_MINT_PARAMETERS' });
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
