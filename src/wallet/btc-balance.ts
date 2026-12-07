export type BitcoinBalance = {
  confirmedSats: bigint;
  unconfirmedSats: bigint;
  totalSats: bigint;
};

export function parseProviderBalance(value: {
  confirmed: number;
  unconfirmed: number;
  total: number;
}): BitcoinBalance {
  for (const amount of [value.confirmed, value.unconfirmed, value.total]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new TypeError('Wallet returned an invalid Bitcoin balance.');
    }
  }
  return {
    confirmedSats: BigInt(value.confirmed),
    unconfirmedSats: BigInt(value.unconfirmed),
    totalSats: BigInt(value.total),
  };
}
