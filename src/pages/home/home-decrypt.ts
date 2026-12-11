import { ADDRESS_HRP } from 'zerosats-validator/consensus/params';
import { ACTIVE_NETWORK } from '../../node/network';

// The "hold to decrypt" illustration: one made-up transfer whose sender, amount and recipient show as noise until
// held open. Every value here is a fixed illustration, never read from a wallet or the chain; the recipient is cut
// short with an ellipsis so it is not a usable address, and its prefix follows the network the site runs on.
export type DecryptField = 'sender' | 'amount' | 'recipient';

export type DecryptPart = { kind: 'text'; text: string } | { kind: 'field'; field: DecryptField };

const FIELD_PATTERN = /\{(sender|amount|recipient)\}/g;

// The sentence template (home.decryptSentence) split into its plain words and its three hidden fields.
export function splitDecryptSentence(template: string): DecryptPart[] {
  const parts: DecryptPart[] = [];
  let index = 0;
  for (const match of template.matchAll(FIELD_PATTERN)) {
    if (match.index > index) parts.push({ kind: 'text', text: template.slice(index, match.index) });
    parts.push({ kind: 'field', field: match[1] as DecryptField });
    index = match.index + match[0].length;
  }
  if (index < template.length) parts.push({ kind: 'text', text: template.slice(index) });
  return parts;
}

const ILLUSTRATION_AMOUNT = 1_250;
const ILLUSTRATION_ADDRESS_START = '1q8f';
// The Korean sentence writes the particle for an address ending in 4 (사, a vowel: 로); change both together.
const ILLUSTRATION_ADDRESS_END = 'm2k4';

export function decryptValues(locale: string, you: string): Record<DecryptField, string> {
  return {
    sender: you,
    amount: `${ILLUSTRATION_AMOUNT.toLocaleString(locale)} ZSAT`,
    recipient: `${ADDRESS_HRP[ACTIVE_NETWORK]}${ILLUSTRATION_ADDRESS_START}…${ILLUSTRATION_ADDRESS_END}`,
  };
}

const NOISE = '▓▒░█▚▞';
// A short word such as "你" still hides behind a few blocks: its length is not a hint.
const MIN_NOISE_LENGTH = 4;

export function noiseLength(text: string): number {
  return Math.max(MIN_NOISE_LENGTH, [...text].length);
}

export function noiseText(length: number, random: () => number = Math.random): string {
  let text = '';
  for (let index = 0; index < length; index += 1) text += NOISE[Math.floor(random() * NOISE.length)];
  return text;
}
