// Synthetic test-only wallet material; never used by the application.
export const auditPassphrase = 'audit-preview-only';
export const auditCursorNote = {
  commitment: '123',
  ownerPk: '456',
  nullifier: '789',
  valueAtomic: '100',
  credits: '2',
  spent: false as const,
  rho: 'test-rho',
  s: 'test-secret',
  nested: { seedHex: 'test-nested-secret' },
};
