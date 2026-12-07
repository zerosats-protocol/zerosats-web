import { useEffect } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { payoutAddressTypes } from '../wallet/stake-address';
import { ACTIVE_NETWORK } from '../node/network';
import { payoutRoleCheckMessageKey, usePayoutRoleCheck, type PayoutRoleCheck } from '../wallet/payout-role-check';

// Checks the stake payout address before any proof. The wallet's own address is the default only while it does
// not already receive referral payouts; otherwise the field opens empty for another address.
export function useStakePayoutRole(input: {
  payoutAddress: string;
  edited: boolean;
  onClear: () => void;
}): PayoutRoleCheck {
  const check = usePayoutRoleCheck(input.payoutAddress, 'stake');
  const { edited, onClear } = input;
  useEffect(() => {
    if (!edited && check.state === 'refused' && check.code === 'STAKE_PAYOUT_IS_REFERRER_SCRIPT') {
      onClear();
    }
  }, [check, edited, onClear]);
  return check;
}

export function NodePayoutAddressField(props: {
  payoutAddress: string;
  editing: boolean;
  roleCheck: PayoutRoleCheck;
  locale: string;
  t: Translator;
  onEdit: () => void;
  onInput: (address: string) => void;
}) {
  const { payoutAddress, editing, roleCheck, locale, t } = props;
  const roleMessageKey = payoutRoleCheckMessageKey(roleCheck);
  return <div class="node-field">
    <span class="field-label">{t('node.payoutAddress')}</span>
    {!editing && <div class="node-payout-preview">
      <code title={payoutAddress}>{formatSensitiveIdentifier(payoutAddress)}</code>
      <button class="button button-quiet" type="button" onClick={props.onEdit}>
        {t('node.changePayoutAddress')}
      </button>
    </div>}
    {editing && <input class="text-field mono" id="stake-payout-address"
      aria-label={t('node.payoutAddress')} value={payoutAddress}
      onInput={(event) => props.onInput(event.currentTarget.value)} />}
    {roleMessageKey
      ? <p role="status">{t(roleMessageKey)}</p>
      : <p>{t('node.payoutAddressHelp', {
        hint: t('node.payoutAddressTypes', { types: payoutAddressTypes(ACTIVE_NETWORK) }),
      })}</p>}
  </div>;
}
