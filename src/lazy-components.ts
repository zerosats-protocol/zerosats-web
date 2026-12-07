import { lazy } from 'preact/compat';

export const ClaimPage = lazy(() => import('./pages/ClaimPage')
  .then((module) => ({ default: module.ClaimPage })));
// The proof benchmark reads its verification key from the dev server, so it exists only in dev builds
// (scripts/check-no-regtest-in-build.mjs keeps regtest paths out of build output).
export const ClaimBenchPage = import.meta.env.DEV
  ? lazy(() => import('./pages/ClaimBenchPage').then((module) => ({ default: module.ClaimBenchPage })))
  : null;
export const DocsPage = lazy(() => import('./pages/DocsPage')
  .then((module) => ({ default: module.DocsPage })));
export const HomePage = lazy(() => import('./pages/HomePage')
  .then((module) => ({ default: module.HomePage })));
export const MarketPage = lazy(() => import('./pages/MarketPage')
  .then((module) => ({ default: module.MarketPage })));
export const MintPage = lazy(() => import('./pages/MintPage')
  .then((module) => ({ default: module.MintPage })));
export const NodePage = lazy(() => import('./pages/NodePage')
  .then((module) => ({ default: module.NodePage })));
export const ReferralPage = lazy(() => import('./pages/ReferralPage')
  .then((module) => ({ default: module.ReferralPage })));
export const SettingsPage = lazy(() => import('./pages/SettingsPage')
  .then((module) => ({ default: module.SettingsPage })));
export const StatusPage = lazy(() => import('./pages/StatusPage')
  .then((module) => ({ default: module.StatusPage })));
export const TributePage = lazy(() => import('./pages/TributePage')
  .then((module) => ({ default: module.TributePage })));
export const TransferPage = lazy(() => import('./pages/TransferPage')
  .then((module) => ({ default: module.TransferPage })));
export const VoucherBuyPage = lazy(() => import('./pages/VoucherBuyPage')
  .then((module) => ({ default: module.VoucherBuyPage })));
export const TransactionOverlays = lazy(() => import('./components/TransactionOverlays')
  .then((module) => ({ default: module.TransactionOverlays })));
