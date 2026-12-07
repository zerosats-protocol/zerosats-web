export function closeWalletPanelOnOutsidePointer(
  target: EventTarget | null,
  control: Pick<HTMLElement, 'contains'>,
  close: () => void,
): void {
  if (!target || control.contains(target as Node)) return;
  const element = target as Node & { closest?: (selector: string) => Element | null };
  if (element.closest?.('[role="dialog"], .modal-backdrop, .transaction-toast')) return;
  close();
}

export function closeWalletPanelOnEscape(key: string, close: () => void): void {
  if (key === 'Escape') close();
}
