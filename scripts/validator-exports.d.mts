export const REQUIRED_VALIDATOR_COMMIT: string;
export const REQUIRED_VALIDATOR_EXPORTS: Readonly<Record<string, readonly string[]>>;
export function missingValidatorExports(entry: string, moduleNamespace: Record<string, unknown>): string[];
export function assertValidatorExports(load?: (entry: string) => Promise<Record<string, unknown>>): Promise<void>;
export function assertValidatorCommit(options?: {
  packagePath?: string;
  expectedRef?: string;
  requiredRef?: string;
}): Promise<void>;
