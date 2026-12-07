export function buildNodeOrigins(env: Record<string, string | undefined>): string[];
export function deployContentSecurityPolicy(policy: string, nodeOrigins: readonly string[]): string;
