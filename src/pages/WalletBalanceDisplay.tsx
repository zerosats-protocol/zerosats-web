type WalletBalanceDisplayProps = {
  visible: boolean;
  displayBalance: string;
};

export function WalletBalanceDisplay({ visible, displayBalance }: WalletBalanceDisplayProps) {
  return <div class="balance-value" data-testid="available-zsat-balance">
    {visible
      ? <>{displayBalance}{' '}<small>ZSAT</small></>
      : <span class="masked">••••••</span>}
  </div>;
}
