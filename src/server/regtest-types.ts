export type MintRecord = {
  txid: string;
  payloadHex: string;
  keys: Record<string, string>;
  shares: number;
  valueAtomic: string;
  commitment: string;
  ownerId?: string;
};

export type WalletNotes = {
  spendSecret: string;
  viewSecretHex: string;
  ownerPk: string;
  address: string;
};
