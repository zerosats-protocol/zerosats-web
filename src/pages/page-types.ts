import type { NetworkStage, NodeSnapshot } from '../node/snapshot-types';
import type { Locale } from '../i18n';
import type { TransactionSummary } from '../api';
export type Translator = (key: string, values?: Record<string, string | number>) => string;
export interface PageProps {
    locale: Locale;
    t: Translator;
    snapshot: NodeSnapshot;
    stage: NetworkStage;
    nodeSyncing?: boolean;
    onNavigate: (page: string) => void;
    onClear?: () => void;
    onTransaction?: (summary: TransactionSummary, onConfirmed?: () => void) => void;
}
