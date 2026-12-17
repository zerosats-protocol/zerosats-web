import type { ComponentType } from 'preact';
import { lazy } from 'preact/compat';
import { isPhaseTwoOpen } from './node/launch-phase';
import { ACTIVE_NETWORK } from './node/network';
import type { PageProps } from './pages/page-types';
import type { PhaseTwoPageName } from './pages/PhaseTwoClosedPage';

const PhaseTwoClosedPage = lazy(() => import('./pages/PhaseTwoClosedPage')
  .then((module) => ({ default: module.PhaseTwoClosedPage })));

// A page whose transactions wait for phase two of the launch: until then it says so, and its own file is not fetched.
function inPhaseTwo<P extends PageProps>(page: PhaseTwoPageName, Page: ComponentType<P>) {
  return (props: P) => isPhaseTwoOpen(ACTIVE_NETWORK, props.snapshot.launchPhase)
    ? <Page {...props} /> : <PhaseTwoClosedPage {...props} page={page} />;
}

export const ClaimPage = inPhaseTwo('claim', lazy(() => import('./pages/ClaimPage')
  .then((module) => ({ default: module.ClaimPage }))));
// The proof benchmark reads its verification key from the dev server, so it exists only in dev builds
// (scripts/check-no-regtest-in-build.mjs keeps regtest paths out of build output).
export const ClaimBenchPage = import.meta.env.DEV
  ? lazy(() => import('./pages/ClaimBenchPage').then((module) => ({ default: module.ClaimBenchPage })))
  : null;
export const DocsPage = lazy(() => import('./pages/DocsPage')
  .then((module) => ({ default: module.DocsPage })));
export const HomePage = lazy(() => import('./pages/HomePage')
  .then((module) => ({ default: module.HomePage })));
export const MarketPage = inPhaseTwo('market', lazy(() => import('./pages/MarketPage')
  .then((module) => ({ default: module.MarketPage }))));
export const MintPage = lazy(() => import('./pages/MintPage')
  .then((module) => ({ default: module.MintPage })));
export const NodePage = inPhaseTwo('node', lazy(() => import('./pages/NodePage')
  .then((module) => ({ default: module.NodePage }))));
export const ReferralPage = lazy(() => import('./pages/ReferralPage')
  .then((module) => ({ default: module.ReferralPage })));
export const SettingsPage = lazy(() => import('./pages/SettingsPage')
  .then((module) => ({ default: module.SettingsPage })));
export const StatusPage = lazy(() => import('./pages/StatusPage')
  .then((module) => ({ default: module.StatusPage })));
export const TributePage = lazy(() => import('./pages/TributePage')
  .then((module) => ({ default: module.TributePage })));
export const TransferPage = inPhaseTwo('transfer', lazy(() => import('./pages/TransferPage')
  .then((module) => ({ default: module.TransferPage }))));
export const VoucherBuyPage = inPhaseTwo('vouchers', lazy(() => import('./pages/VoucherBuyPage')
  .then((module) => ({ default: module.VoucherBuyPage }))));
export const TransactionOverlays = lazy(() => import('./components/TransactionOverlays')
  .then((module) => ({ default: module.TransactionOverlays })));
