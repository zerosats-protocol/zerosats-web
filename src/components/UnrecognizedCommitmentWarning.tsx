import { unrecognizedCommitmentWarning } from '../wallet/unrecognized-commitment-warning';

// nodesDisagree: a node answered with another note tree root than the scanned one (NOTE_ROOT_NOT_AGREED); the balance
// is withheld until they agree, which is said instead of a failed scan.
export function UnrecognizedCommitmentWarning(props: {
  scanFailed: boolean;
  nodesDisagree?: boolean;
  count: number;
  translate: (key: string) => string;
}) {
  const warning = unrecognizedCommitmentWarning(props.count, props.translate);
  return <>
    {props.nodesDisagree && <p class="inline-result" role="alert">{props.translate('errors.nodesDisagree')}</p>}
    {props.scanFailed && !props.nodesDisagree
      && <p class="inline-result" role="status">{props.translate('errors.noteScanUnavailable')}</p>}
    {warning !== null && <p class="inline-result" role="status">{warning}</p>}
  </>;
}
