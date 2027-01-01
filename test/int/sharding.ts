import path from "node:path";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import durations from "./durations.json";

// Which integration file runs in which CI part. Vitest splits by number of
// files, and a few files take most of the time: one part took three times as
// long as another. Here each file goes, longest first, to the part with the
// least work so far. Nothing else changes: every file runs in exactly one part.

// Seconds per file in durations.json: medians of six CI runs, brought to the
// speed of a runner in the eastern US (the same file takes up to 1.6 times as
// long from a western one). Only the proportions matter. Update a value when a
// file becomes much slower or faster; a file that is not listed counts as
// UNLISTED_SECONDS.
const UNLISTED_SECONDS = 10;

// The last part also builds a new installation from an empty database
// (ci.yml, `matrix.shard == 3`): that time counts as work it already has.
export const FRESH_INSTALL_SECONDS = 104;

export const DURATIONS: Record<string, number> = durations;

const seconds = (file: string) => DURATIONS[file] ?? UNLISTED_SECONDS;

/** Files (paths from the root, with /) of each part. Same input, same answer on every runner. */
export function splitByDuration(files: string[], count: number): { files: string[]; seconds: number }[] {
  const parts = Array.from({ length: count }, (_, i) => ({
    files: [] as string[],
    seconds: i === count - 1 ? FRESH_INSTALL_SECONDS : 0,
  }));
  const longestFirst = [...files].sort((a, b) => seconds(b) - seconds(a) || (a < b ? -1 : 1));
  for (const file of longestFirst) {
    const lightest = parts.reduce((min, part) => (part.seconds < min.seconds ? part : min));
    lightest.files.push(file);
    lightest.seconds += seconds(file);
  }
  return parts;
}

export default class DurationSequencer extends BaseSequencer {
  async shard(specs: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard, root } = this.ctx.config;
    if (!shard) return specs;
    const name = (spec: TestSpecification) => path.relative(root, spec.moduleId).split(path.sep).join("/");
    const mine = new Set(splitByDuration(specs.map(name), shard.count)[shard.index - 1].files);
    return specs.filter((spec) => mine.has(name(spec)));
  }
}
