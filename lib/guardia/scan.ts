import { resolve, relative } from "node:path";
import { assertRelativePath, validateConfig, type GuardiaConfig } from "./config";
import { createRules, type RuleId } from "./rules";

export type SourceEntry = { name: string; directory: boolean; symlink?: boolean };
export type GuardHit = { rule: RuleId; file: string; line: number };
export type ScanOptions = {
  root: string;
  dirs?: readonly string[];
  read: (file: string) => string;
  list: (dir: string) => readonly SourceEntry[];
  config: GuardiaConfig;
};

/** File access is supplied by the caller; failures propagate instead of hiding gaps. */
export function scanSources({ root, dirs, read, list, config }: ScanOptions): GuardHit[] {
  validateConfig(config);
  const uiDirs = dirs ?? config.dirs;
  for (const dir of uiDirs) assertRelativePath(dir);
  const ui = new Set<string>();
  const all = new Set<string>();
  const walk = (dir: string, files: Set<string>) => {
    for (const entry of list(resolve(root, dir))) {
      assertRelativePath(entry.name);
      if (entry.name.includes("/") || entry.symlink) throw new Error("Unsafe source entry");
      const path = `${dir}/${entry.name}`;
      if (entry.directory) walk(path, files);
      else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name)) files.add(path);
    }
  };
  for (const dir of new Set(uiDirs)) walk(dir, ui);
  for (const file of ui) all.add(file);
  const rules = createRules(config).filter((rule) => !Object.hasOwn(config.disabled ?? {}, rule.id));
  if (rules.some((rule) => rule.scope === "all")) for (const dir of new Set(config.libDirs ?? [])) walk(dir, all);
  const contents = new Map<string, string>();
  const source = (file: string): string => {
    if (!contents.has(file)) contents.set(file, read(resolve(root, file)).replace(/\r\n?|\n/g, "\n"));
    return contents.get(file)!;
  };
  const hits: GuardHit[] = [];
  for (const rule of rules) {
    let files: readonly string[];
    if (rule.scope === "layout") {
      if (!config.layoutFiles?.length) throw new Error("font-layout requires layoutFiles");
      files = config.layoutFiles;
    } else if (rule.scope === "package") {
      if (!config.packageFile) throw new Error("ui-dependencies requires packageFile");
      files = [config.packageFile];
    } else if (rule.scope === "tokens") {
      if (!config.tokenFiles.length) throw new Error("CSS checks require tokenFiles");
      files = config.tokenFiles;
    } else files = [...(rule.scope === "all" ? all : ui)].sort();
    for (const file of files) {
      const waived = config.exceptions?.some((entry) => entry.rule === rule.id && (entry.file === file || entry.file.endsWith("/**") && file.startsWith(entry.file.slice(0, -2))));
      if (waived) continue;
      const text = source(file);
      const lines = rule.kind === "line" ? text.split("\n").flatMap((row, index) => rule.test(row, file) ? [index + 1] : []) : rule.check(text, file);
      for (const line of new Set(lines)) hits.push({ rule: rule.id, file: relative(resolve(root), resolve(root, file)).split("\\").join("/"), line });
    }
  }
  return hits.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.rule.localeCompare(b.rule));
}
