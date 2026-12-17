import { describe, expect, it } from 'vitest';
import { checkNodeProtocolData } from '../src/node/protocol-check';
import { parseNetwork } from '../src/node/network-config';
import { getMessage, loadLocale, translateMessage } from '../src/i18n';
import { WALLET_ERROR_CODES_WITH_COPY, getWalletErrorMessageKey } from '../src/wallet/error-message-key';
import { nodeStatusMessageKey } from '../src/api/node-status-message';
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

describe('node protocol checks', () => {
  const regtestStatusView = {
    config: {
      protocol: { network: 'regtest' },
      mint: { treasury_script: protocolDestinations('regtest').treasuryScriptHex },
      market: { no_referrer_payout_script: protocolDestinations('regtest').noReferrerPayoutScriptHex },
    },
  };

  it('accepts matching node protocol data', () => {
    expect(checkNodeProtocolData(regtestStatusView, 'regtest')).toEqual({ ok: true });
  });

  it('rejects a mismatched destination and identifies its field', () => {
    const statusView = structuredClone(regtestStatusView);
    statusView.config.mint.treasury_script = '0014' + '66'.repeat(20);
    expect(checkNodeProtocolData(statusView, 'regtest')).toEqual({
      ok: false,
      code: 'STATUS_VIEW_MISMATCH',
      field: 'config.mint.treasury_script',
    });
  });

  it('rejects a network whose protocol destination is unset', () => {
    expect(checkNodeProtocolData({ config: { protocol: { network: 'mainnet' } } }, 'mainnet')).toEqual({
      ok: false,
      code: 'PROTOCOL_VALUE_UNSET',
      field: 'treasuryScriptHex',
    });
  });
});

describe('network configuration and wallet error copy', () => {
  it('maps NODE_SYNCING to the syncing status copy', () => {
    expect(nodeStatusMessageKey('NODE_SYNCING')).toBe('network.nodeSyncing');
  });

  it('keeps test-only mint controls and numeric mint start defaults out of source', async () => {
    const sourceFiles = await listSourceFiles('src');
    for (const filePath of sourceFiles) {
      const source = await readFile(filePath, 'utf8');
      expect(source, filePath).not.toMatch(/mintStartHeight\s*\?\?\s*-?\d+(?:\.\d+)?/);
      expect(source, filePath).not.toMatch(/\b(?:testMintStartHeight|replayMintBlocksWithTestConfiguration)\b/);
    }
  });

  it('defaults to regtest and rejects unsupported build values', () => {
    expect(parseNetwork(undefined)).toBe('regtest');
    expect(parseNetwork('signet')).toBe('signet');
    expect(() => parseNetwork('testnet')).toThrow('Invalid VITE_ZSAT_NETWORK: testnet');
  });

  it('rejects production builds when VITE_ZSAT_NETWORK is missing', () => {
    const result = spawnSync(process.execPath, ['scripts/build.mjs', 'dist-missing-network'], {
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? '', NODE_OPTIONS: process.env.NODE_OPTIONS ?? '' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Production build requires VITE_ZSAT_NETWORK (mainnet, signet, regtest or rehearsal).',
    );
  });

  it('maps every required error code to English and Simplified Chinese copy', async () => {
    await loadLocale('zh-CN');
    for (const code of WALLET_ERROR_CODES_WITH_COPY) {
      const messageKey = getWalletErrorMessageKey(code);
      expect(messageKey, code).toBeDefined();
      expect(getMessage('en', messageKey!), code).not.toBe(messageKey);
      expect(getMessage('zh-CN', messageKey!), code).not.toBe(messageKey);
    }
    const cancelMessages = {
      CANCEL_ANCHOR_NOT_OWNED: [
        "This listing's anchor is not controlled by this wallet.", '这个挂单的锚点不属于当前钱包。',
      ],
      CANCEL_LISTING_NOT_FOUND: ['The listing was not found on the node.', '节点上找不到这个挂单。'],
      CANCEL_LOT_NOT_OPEN: ['This lot is no longer open.', '这个份额已经不在挂单中。'],
      CANCEL_LOT_TRADING: [
        'This lot has a pending transaction. Wait for confirmation and refresh before canceling.',
        '这一包有待确认交易。请等待确认并刷新后再撤销。',
      ],
      CANCEL_ANCHOR_DATA_INVALID: [
        "The node's listing data is invalid; try another node.", '节点的挂单数据无效，请换一个节点。',
      ],
      CANCEL_ANCHOR_KEY_REQUIRED: [
        'The wallet key for this cancel is missing; reconnect the wallet.', '撤单缺少钱包公钥，请重新连接钱包。',
      ],
    };
    for (const [code, [english, chinese]] of Object.entries(cancelMessages)) {
      const messageKey = getWalletErrorMessageKey(code)!;
      expect(getMessage('en', messageKey), code).toBe(english);
      expect(getMessage('zh-CN', messageKey), code).toBe(chinese);
    }
    const walletMessages = {
      BUY_REFERRAL_REFERRER_UNREGISTERED: [
        "This referrer has not registered a payout address yet, "
          + "so this code can't be used now. Clear it to buy without a referral code.",
        '该引荐人尚未登记收款地址，暂时不能使用这个引荐码；可以清空后不带码购买。',
      ],
      STAKE_AMOUNT_BELOW_MINIMUM: [
        "The stake amount is below this network's minimum.",
        '质押金额低于当前网络的最低值。',
      ],
      WALLET_DISCONNECTED: [
        'Your wallet is locked or disconnected. Unlock it and reconnect.',
        '钱包已锁定或已断开，请解锁并重新连接',
      ],
      WALLET_ACCOUNT_CHANGED: [
        'Your wallet switched to another account. Switch back or reconnect.',
        '钱包切到了别的账户，请切回或重新连接',
      ],
      WALLET_LOCKED: [
        'Your wallet is locked. Unlock it first.', '钱包已锁定，请先解锁。',
      ],
      WALLET_UTXOS_UNAVAILABLE: [
        "Your wallet cannot read your Bitcoin balance. Check your wallet's connection or try again later.",
        '钱包读不到比特币余额，请检查钱包能否联网，或稍后再试',
      ],
      FUNDING_OUTPUTS_EMPTY: [
        'Your wallet shows no usable Bitcoin outputs. Check it is unlocked, or try again shortly.',
        '钱包没有可用的比特币输出。请确认钱包已解锁，或稍后再试。',
      ],
    };
    for (const [code, [english, chinese]] of Object.entries(walletMessages)) {
      const messageKey = getWalletErrorMessageKey(code)!;
      expect(getMessage('en', messageKey), code).toBe(english);
      expect(getMessage('zh-CN', messageKey), code).toBe(chinese);
    }
    expect(WALLET_ERROR_CODES_WITH_COPY).toEqual([
      'BUY_REFERRAL_INVALID_FORMAT',
      'BUY_REFERRAL_ADDRESS_NOT_CODE',
      'BUY_REFERRAL_NOT_ELIGIBLE',
      'BUY_REFERRAL_REFERRER_UNREGISTERED',
      'BUY_REFERRAL_OWN_CODE',
      'BUY_REFERRAL_BOUND_TO_OTHER',
      'BUY_REFERRAL_UNVERIFIED',
      'REFERRER_PAYOUT_CHANGE_TOO_SOON',
      'REFERRER_PAYOUT_NOT_TAPROOT',
      'REFERRER_REGISTRATION_NOT_RECORDED',
      'REFERRER_OWNER_CHANGED',
      'REFERRER_PAYOUT_UNCHANGED',
      'REFERRER_PAYOUT_IS_STAKE_SCRIPT',
      'STAKE_PAYOUT_IS_REFERRER_SCRIPT',
      'PHASE_TWO_NOT_OPEN',
      'WALLET_SIGNATURE_FAILED',
      'WALLET_REQUEST_REJECTED',
      'LIST_LOT_BELOW_MINIMUM',
      'LIST_RULE_VERSION_UNAVAILABLE',
      'LIST_RULE_VERSION_UNSUPPORTED',
      'UNOFFICIAL_ORIGIN',
      'SIGNATURE_BYTES_INVALID',
      'WALLET_SIGNATURE_NOT_DETERMINISTIC',
      'WALLET_PUBLIC_KEY_UNAVAILABLE',
      'WALLET_PUBLIC_KEY_NOT_FOR_ADDRESS',
      'WALLET_SIGNATURE_NOT_BY_ACCOUNT',
      'STATUS_VIEW_MISMATCH',
      'BUY_DATA_UNVERIFIED',
      'BUY_DATA_RETRY_LATER',
      'BUY_PROOF_INCOMPLETE',
      'BUY_LOT_UNAVAILABLE',
      'PROTOCOL_VALUE_UNSET',
      'PAYOUT_SCRIPT_IN_USE_BY_STAKE',
      'INVALID_PAYOUT_SCRIPT',
      'PAYOUT_ROLES_UNAVAILABLE',
      'RELAY_QUOTE_REQUIRED',
      'RELAY_NODE_NOT_VALID',
      'RELAY_NODE_NO_DIGEST',
      'RELAY_NODE_DIGEST_STALE',
      'RELAY_NODE_UNCHECKED',
      'RELAY_NODE_NOT_STAKED',
      'RELAY_DISABLED',
      'INSUFFICIENT_NODE_FUNDS',
      'RELAY_ADVANCE_LIMIT',
      'QUOTE_LIMIT',
      'RATE_LIMITED',
      'QUOTE_EXPIRED',
      'RELAY_DRAFT_INVALID',
      'RELAY_RESPONSE_INVALID',
      'RELAY_QUOTE_INVALID',
      'RELAY_RETRY_FAILED',
      'RELAY_CANCEL_FAILED',
      'QUOTE_NOT_CANCELLABLE',
      'QUOTE_IN_PROGRESS',
      'RELAY_SUBMIT_FAILED',
      'PROOF_ARTIFACT_MISMATCH',
      'REFERRER_PAYOUT_SEQ_UNCONFIRMED',
      'REFERRER_PAYOUT_SEQ_MISMATCH',
      'NODE_STATE_ROOT_MISMATCH',
      'NODE_DISAGREEMENT',
      'NOTE_ROOT_NOT_AGREED',
      'NOTE_SPENT_UNCHECKED',
      'NOTE_ALREADY_SPENT', 'NULLIFIER_ALREADY_SPENT',
      'MINT_SCAN_UNCONFIRMED',
      'SINGLE_NODE_SPEND_BLOCKED',
      'NODE_SYNCING',
      'SITE_MODULE_UNAVAILABLE',
      'UPGRADE_QUIET_PERIOD',
      'NODE_UPGRADE_REQUIRED',
      'RULE_VERSION_DISAGREEMENT',
      'RULE_VERSION_UNSUPPORTED',
      'RULE_VERSION_UNAVAILABLE',
      'NODE_OUTDATED',
      'NODE_NOT_CURRENT',
      'STATUS_RULE_VERSION_MISSING',
      'STATUS_UPGRADE_MISSING',
      'RULE_VERSION_MISMATCH',
      'SINGLE_NODE_COMPARED',
      'NODE_AGREEMENT_NOT_TRADEABLE',
      'STAKE_MINIMUM_UNKNOWN',
      'WALLET_NOT_CONNECTED',
      'WALLET_DISCONNECTED',
      'WALLET_ACCOUNT_CHANGED',
      'WALLET_LOCKED',
      'WALLET_UTXOS_UNAVAILABLE',
      'FUNDING_OUTPUTS_NEEDED',
      'FUNDING_SPLIT_REQUIRED',
      'INSUFFICIENT_FUNDS',
      'INSUFFICIENT_REGISTRATION_FUNDS',
      'FUNDING_OUTPUTS_EMPTY',
      'TRANSACTION_NOT_SENT',
      'TRANSACTION_SUMMARY_INVALID',
      'TRANSACTION_BUILD_INVALID',
      'NODE_CONFIG_INCOMPLETE',
      'BROADCAST_TXID_INVALID',
      'FUNDING_OUTPUT_TOO_SMALL',
      'CLAIM_RECORDS_CHANGED',
      'CLAIM_TERMS_CHANGED',
      'MINT_TERMS_CHANGED',
      'MINT_KEY_INDEX_USED',
      'MINT_KEY_INDEX_DRAFTED',
      'MINT_KEY_INDEX_NOT_HELD',
      'MINT_KEY_INDEX_ALREADY_SIGNING',
      'MINT_REFERRAL_UNCONFIRMED',
      'MINT_REFERRAL_FACTS_MISMATCH',
      'MINT_REFERRAL_MISMATCH',
      'MINT_REFERRAL_MODE_MISMATCH',
      'MINT_REFERRAL_CHANGED',
      'MINT_WITHOUT_REFERRAL_UNSUPPORTED',
      'MINT_REFERRAL_CHANGED_AFTER_SIGNING',
      'MINT_REFERRAL_IN_FLIGHT',
      'MINT_CHANGE_IS_REFERRER_SCRIPT',
      'FEE_RATES_DISAGREE',
      'NETWORK_FEE_CHANGED',
      'CLAIM_TOO_MANY_OWNERS',
      'MINT_NOT_STARTED',
      'MINT_ENDED',
      'TRANSFER_NOTES_CHANGED',
      'TRANSFER_VOUCHERS_INSUFFICIENT',
      'INSUFFICIENT_CREDITS',
      'NOTES_PENDING_CONFIRMATION',
      'TRANSFER_MERGE_REQUIRED',
      'TRANSFER_AMOUNT_INVALID',
      'VOUCHER_BUY_INVALID_COUNT',
      'VOUCHER_BUY_TERMS_CHANGED',
      'ANCHOR_PRESIGNS_UNAVAILABLE',
      'BUY_LOT_DUPLICATE',
      'BUY_LOT_TAKEN',
      'BUY_TERMS_CHANGED',
      'BUY_LOT_UPGRADE_EXPIRED',
      'CANCEL_NOT_OWNED',
      'CANCEL_ANCHOR_NOT_OWNED',
      'CANCEL_LISTING_NOT_FOUND',
      'CANCEL_LOT_NOT_OPEN',
      'CANCEL_LOT_TRADING',
      'CANCEL_ANCHOR_DATA_INVALID',
      'CANCEL_ANCHOR_KEY_REQUIRED',
      'MARKET_PAYMENT_MODE_REQUIRED',
      'MARKET_CLOSED',
      'PRICE_CHANGED',
      'LIST_REF_HEIGHTS_MISSING',
      'LIST_REF_HEIGHT_UNAVAILABLE',
      'STAKE_NOTES_CHANGED',
      'STAKE_AMOUNT_BELOW_MINIMUM',
      'STAKE_PAYOUT_UTXOS_EMPTY',
      'STAKE_PAYOUT_SCRIPT_INVALID',
      'STAKE_PAYOUT_SCRIPT_MISMATCH',
      'CARRIER_CONFIRMATION_HEIGHT_REQUIRED',
      'CARRIER_INPUT_INVALID',
      'STAKE_PAYOUT_ADDRESS_INVALID',
      'STAKE_NODE_PUBLIC_KEY_INVALID',
      'UNSTAKE_SIGNATURE_INVALID',
      'NODE_UNSTAKE_SIGNATURE_INVALID',
      'UNSTAKE_NOT_OWNED',
      'UNSTAKE_TERMS_CHANGED',
      'ADDRESS_TYPE_NOT_ALLOWED',
      'SCAN_CACHE_CLEAR_FAILED',
    ]);
    expect(getWalletErrorMessageKey('SCAN_CACHE_CLEAR_FAILED')).toBe('errors.scanCacheClearFailed');
    expect(getMessage('en', 'errors.scanCacheClearFailed'))
      .toBe('Wallet cache could not be cleared. Reload and retry.');
    expect(getWalletErrorMessageKey('BUY_LOT_DUPLICATE')).toBe('errors.buyLotDuplicate');
    const duplicateLotCopy = {
      en: 'A market lot was selected more than once. Remove duplicates and try again.',
      ja: '同じマーケットロットが複数回選択されています。重複を削除して、もう一度お試しください。',
      ko: '같은 마켓 로트가 여러 번 선택되었습니다. 중복 항목을 제거한 후 다시 시도하세요.',
      vi: 'Một lô thị trường đã được chọn nhiều lần. Hãy xóa mục trùng lặp rồi thử lại.',
      'zh-CN': '同一个市场包被重复选择。请移除重复项后重试。',
      'zh-TW': '同一個市場包被重複選取。請移除重複項目後重試。',
    } as const;
    for (const locale of Object.keys(duplicateLotCopy) as (keyof typeof duplicateLotCopy)[]) {
      await loadLocale(locale);
      expect(getMessage(locale, 'errors.buyLotDuplicate'), locale).toBe(duplicateLotCopy[locale]);
    }
    await loadLocale('zh-CN');
    // Every node disagreement reads the same, whichever check found it.
    for (const code of ['REFERRER_PAYOUT_SEQ_MISMATCH', 'NODE_STATE_ROOT_MISMATCH', 'NODE_DISAGREEMENT',
      'NOTE_ROOT_NOT_AGREED']) {
      expect(getMessage('en', getWalletErrorMessageKey(code)!), code)
        .toBe('Nodes disagree on the chain state. Signing waits until they agree. '
          + 'Reloading the page scans your wallet again.');
    }
    for (const code of ['LIST_REF_HEIGHTS_MISSING', 'LIST_REF_HEIGHT_UNAVAILABLE']) {
      expect(getMessage('en', getWalletErrorMessageKey(code)!))
        .toBe('Market prices are not ready yet. Try again in a minute.');
      expect(getMessage('zh-CN', getWalletErrorMessageKey(code)!))
        .toBe('市场价格还没准备好，请一分钟后再试。');
    }
  });

  it('distinguishes output splitting from a true funding shortfall', async () => {
    await loadLocale('zh-CN');
    const splitKey = getWalletErrorMessageKey('FUNDING_SPLIT_REQUIRED')!;
    const shortfallKey = getWalletErrorMessageKey('INSUFFICIENT_FUNDS')!;
    expect(getMessage('en', splitKey)).toBe(
      "Your balance is enough, but it is held in outputs that cannot form this transaction. Send yourself a payment to split them, then try again.",
    );
    expect(getMessage('zh-CN', splitKey)).toBe('余额够，但钱包输出无法组成这笔交易。请给自己转一笔拆分输出后再试。');
    expect(getMessage('en', shortfallKey)).toBe(
      'Your Bitcoin balance is not enough to pay for this transaction and the network fee. Add funds to your wallet first.',
    );
    expect(getMessage('zh-CN', shortfallKey)).toBe('比特币余额不足以支付这笔交易和网络费，请先向钱包充值。');
    const shortfallWithAmountKey = 'errors.insufficientFundsShort';
    expect(translateMessage('zh-CN', shortfallWithAmountKey, { shortfallSats: '586' })).toBe(
      '比特币余额不足以支付这笔交易和网络费，请先向钱包充值，大约还差 586 sats。');
  });
});

async function listSourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = join(directory, entry.name);
    return entry.isDirectory() ? listSourceFiles(entryPath) : [entryPath];
  }));
  return nested.flat();
}
