import type { ZsatAddressError } from 'zerosats-validator/consensus/browser';
import type { decodeZsatAddress } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from '../node/network';

export type RecipientAddressError =
  | 'ADDRESS_IS_BITCOIN_ADDRESS'
  | 'ADDRESS_WRONG_NETWORK'
  | 'ADDRESS_MIXED_CASE'
  | 'ADDRESS_BAD_CHECKSUM'
  | 'ADDRESS_INVALID';

export type RecipientAddressResult =
  | { valid: true; address: string; decoded: ReturnType<typeof decodeZsatAddress> }
  | { valid: false; error: RecipientAddressError };

export function getValidatedRecipientAddress(
  validation: RecipientAddressResult,
  currentInput: string,
): string | null {
  const normalizedInput = currentInput.trim();

  if (!validation.valid || validation.address !== normalizedInput) {
    return null;
  }

  return validation.address;
}

export async function validateRecipientAddress(
  input: string,
  network: ZsatNetwork,
): Promise<RecipientAddressResult> {
  const address = input.trim();
  const validator = await import('zerosats-validator/consensus/browser');

  try {
    const decoded = validator.decodeZsatAddress(address, network);
    return { valid: true, address, decoded };
  } catch (error) {
    return { valid: false, error: getRecipientAddressError(
      error,
      validator.ADDRESS_ERROR_CODES,
      validator.ZsatAddressError,
    ) };
  }
}

function getRecipientAddressError(
  error: unknown,
  addressErrorCodes: typeof import('zerosats-validator/consensus/browser').ADDRESS_ERROR_CODES,
  ValidatorAddressError: typeof ZsatAddressError,
): RecipientAddressError {
  if (!(error instanceof ValidatorAddressError)) {
    return 'ADDRESS_INVALID';
  }

  if (error.code === addressErrorCodes.BITCOIN_ADDRESS) {
    return 'ADDRESS_IS_BITCOIN_ADDRESS';
  }
  if (error.code === addressErrorCodes.WRONG_NETWORK) {
    return 'ADDRESS_WRONG_NETWORK';
  }
  if (error.code === addressErrorCodes.MIXED_CASE) {
    return 'ADDRESS_MIXED_CASE';
  }
  if (error.code === addressErrorCodes.BAD_CHECKSUM) {
    return 'ADDRESS_BAD_CHECKSUM';
  }
  return 'ADDRESS_INVALID';
}
