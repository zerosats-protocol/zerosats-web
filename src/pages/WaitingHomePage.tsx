import { HomePage } from './HomePage';
import type { PageProps } from './page-types';
import type { ZsatApi } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import { mintStartHeight } from '../node/network-params';
import { waitingHomeSnapshot, waitingScheduleValues, type WaitingNodes } from '../node/waiting-home';
import { waitingForStartMessage } from '../mint/mint-start';

// The homepage while every node is caught up and waits for the mint start: the real tip and node count, the line saying
// when minting starts and the static mint facts, never the sample snapshot.
export function WaitingHomePage(
  props: Omit<PageProps, 'stage'> & { api: ZsatApi; dataVersion: number; waiting: WaitingNodes },
) {
  const { waiting, snapshot, t, ...rest } = props;
  return <HomePage {...rest} t={t} stage="mint" snapshot={waitingHomeSnapshot(snapshot, waiting)} waiting={{
    line: t(...waitingForStartMessage(waiting.tipHeight, mintStartHeight(ACTIVE_NETWORK))),
    schedule: t('home.waitingSchedule', waitingScheduleValues()),
  }} />;
}
