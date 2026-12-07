import type { WalletBrowser } from './wallet-browser-loader';

type BuildParams = Parameters<WalletBrowser['buildTransfer']>[0];
type RelayQuote = Awaited<ReturnType<WalletBrowser['requestRelayQuote']>>;

export async function buildRelayTransferDraft(
  browser: Pick<WalletBrowser, 'buildTransfer'>,
  params: BuildParams & { relayQuote: RelayQuote },
): Promise<Record<string, unknown>> {
  if ('feeMode' in params) {
    throw Object.assign(new Error('node relay cannot use a wallet fee mode'), { code: 'RELAY_DRAFT_INVALID' });
  }
  const built = await browser.buildTransfer(params);
  const relayDraft = (built as typeof built & { relayDraft?: Record<string, unknown> }).relayDraft;
  if (!relayDraft || typeof relayDraft !== 'object' || Array.isArray(relayDraft)) {
    throw Object.assign(new Error('the validator did not return a relay draft'), { code: 'RELAY_DRAFT_INVALID' });
  }
  return relayDraft;
}
