import { RULE_IDS, type RuleId } from "./rules";

export type GuardiaConfig = {
  /** UI directories relative to root. Only legacy-classes also scans libDirs. */
  dirs: readonly string[];
  libDirs?: readonly string[];
  tokenFiles: readonly string[];
  layoutFiles?: readonly string[];
  packageFile?: string;
  minTextPx?: number;
  disabled?: Partial<Record<RuleId, string>>;
  /** Exact file, or a directory ending in /**. Each waiver applies to one rule. */
  exceptions?: readonly { rule: RuleId; file: string; reason: string }[];
  translations?: Readonly<Record<string, unknown>>;
  labelArguments?: readonly unknown[];
  contrastRatio?: (foreground: string, background: string) => number;
};

export function assertRelativePath(path: string): void {
  if (!path || path.startsWith("/") || path.includes("\\") || path.includes(":") || path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Expected a relative path without traversal");
  }
}

export function validateConfig(config: GuardiaConfig): void {
  if (!config.dirs.length) throw new Error("At least one UI directory is required");
  const minimum = config.minTextPx ?? 12;
  if (!Number.isFinite(minimum) || minimum <= 0) throw new Error("Invalid minimum text size");
  for (const path of [...config.dirs, ...(config.libDirs ?? []), ...config.tokenFiles, ...(config.layoutFiles ?? []), ...(config.packageFile ? [config.packageFile] : [])]) assertRelativePath(path);
  const validateRule = (rule: string, reason: string) => {
    if (!(RULE_IDS as readonly string[]).includes(rule)) throw new Error("Unknown guard rule");
    if (typeof reason !== "string" || !reason.trim()) throw new Error("A non-blank reason is required");
  };
  for (const [rule, reason] of Object.entries(config.disabled ?? {})) validateRule(rule, reason);
  for (const exception of config.exceptions ?? []) {
    validateRule(exception.rule, exception.reason);
    const path = exception.file.endsWith("/**") ? exception.file.slice(0, -3) : exception.file;
    assertRelativePath(path);
    if (path.includes("*")) throw new Error("Only a directory suffix /** is supported");
  }
}
