import type { Plugin } from 'vite';
import { setWalletNetwork } from 'zerosats-validator/wallet-api';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { networkInterfaces } from 'node:os';
import { RegtestRuntime } from './regtest-runtime';
import {
  addressScript,
  mineBlocks,
  newPayoutScript,
  recordMint,
  smallFunding,
  walletContext,
} from './regtest-wallet-service';
import { isAllowedRegtestRequest } from './regtest-public';
import { createVerificationKeyHandler, readBody } from './regtest-utils';
import { stringifyWithBigInt } from '../api/bigint-json';
import { estimateRegtestFeeRate } from './regtest-fees';

export {
  buildRegtestArgs,
  isAllowedRegtestRequest,
  readReferralDemo,
  readReferralDemoOrNull,
  toPublicMarketSnapshot,
  toPublicRegtestStatus,
} from './regtest-public';
export type { PublicStatusInput, ReferralDemo } from './regtest-public';

export function createRegtestPlugin(network: ZsatNetwork): Plugin {
  let runtime: RegtestRuntime | null = null;
  return {
    name: 'zerosats-local-regtest',
    apply: 'serve',
    configureServer(server) {
      if (network !== 'regtest') return;
      setWalletNetwork(network);
      server.httpServer?.once('listening', () => {
        const address = server.httpServer?.address();
        if (!address || typeof address === 'string') return;
        const ips = Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])
          .filter((entry) => !entry.internal && entry.family === 'IPv4')
          .map((entry) => entry.address);
        for (const ip of ips) console.info(`[claim bench] iPhone/Safari: http://${ip}:${address.port}/bench/claim`);
      });
      const handler = createRequestHandler(() => runtime ??= new RegtestRuntime());
      server.middlewares.use('/api/regtest', handler);
      server.middlewares.use('/api/regtest-assets', createVerificationKeyHandler());
    },
    // server.close() (also Vite's SIGTERM handler) awaits this hook before the process exits, so bitcoind stops and
    // its datadir is removed instead of being left behind after an E2E run.
    async buildEnd() {
      const current = runtime;
      runtime = null;
      await current?.stop();
    },
  };
}

function createRequestHandler(getRuntime: () => RegtestRuntime) {
  return async (request: any, response: any) => {
    if (!isAllowedRegtestRequest({ remoteAddress: request.socket.remoteAddress, host: request.headers.host,
      origin: request.headers.origin })) {
      response.statusCode = 403;
      response.end(JSON.stringify({ error: 'loopback requests only' }));
      return;
    }
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    try {
      const runtime = getRuntime();
      const path = request.url?.split('?')[0] ?? '/';
      const data = ['POST'].includes(request.method) ? await readBody(request) : {};
      let result;
      if (request.method === 'GET' && path === '/status') result = await runtime.publicStatus();
      else if (request.method === 'GET' && path === '/debug-log-tail') result = await runtime.debugLogTail();
      else if (request.method === 'GET' && path === '/fees') {
        result = await estimateRegtestFeeRate(runtime.child, runtime.rpc.bind(runtime));
      } else if (request.method === 'GET' && path === '/market') result = await runtime.marketStatus();
      else if (request.method === 'POST' && path === '/connect') result = await runtime.connect();
      else if (request.method === 'GET' && path === '/wallet-context') result = await walletContext(runtime);
      else if (request.method === 'GET' && path === '/node') result = runtime.nodeUrl();
      else if (request.method === 'POST' && path === '/restart-node') result = await runtime.restartNode();
      else if (request.method === 'POST' && path === '/record-mint') {
        result = await recordMint(runtime, data.txid, data.shares, data.ownerId, data.entitlementId);
      } else if (request.method === 'POST' && path === '/small-funding') {
        result = await smallFunding(runtime, data.amountSats);
      } else if (request.method === 'POST' && path === '/mine') {
        result = await mineBlocks(runtime, data.blocks);
      } else if (request.method === 'POST' && path === '/address-script') {
        result = await addressScript(runtime, data.address);
      } else if (request.method === 'POST' && path === '/payout-script') {
        result = await newPayoutScript(runtime);
      }
      else if (request.method === 'POST' && path === '/sign') {
        result = { psbtBase64: await runtime.signPsbt(
          data.psbtBase64,
          data.toSignInputs,
          data.carrierInputIndexes,
        ) };
      } else if (request.method === 'POST' && path === '/stop') {
        await runtime.stop();
        result = { stopped: true };
      } else if (request.method === 'POST' && path === '/mine-to-end') result = await runtime.mineToEnd();
      else throw Object.assign(new Error('unknown regtest API route'), { statusCode: 404 });
      response.statusCode = 200;
      // Validator state holds BigInt amounts (marketParameters.minimumStakeAtomic); the browser revives them.
      response.end(stringifyWithBigInt(result));
    } catch (error) {
      response.statusCode = Number((error as any)?.statusCode) || 400;
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'regtest flow failed' }));
    }
  };
}
