import { Zip, ZipDeflate, ZipPassThrough } from "fflate";

export type ZipFile = {
  name: string;
  /** Built only when its turn comes, so one file at a time is in memory as text. */
  content: () => string | Uint8Array;
  /** Already compressed (an image): stored as it is. */
  stored?: boolean;
};

/**
 * The files as a zip, one per read: a streamed response has no size limit on
 * Vercel, a buffered one stops at 4.5 MB.
 */
export function zipStream(files: readonly ZipFile[], now: Date): ReadableStream<Uint8Array> {
  let next = 0;
  let zip: Zip;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error) return controller.error(error);
        if (chunk.length > 0) controller.enqueue(chunk);
        if (final) controller.close();
      });
    },
    pull() {
      const file = files[next++];
      if (!file) return zip.end();
      const entry = file.stored ? new ZipPassThrough(file.name) : new ZipDeflate(file.name);
      entry.mtime = now;
      zip.add(entry);
      const content = file.content();
      entry.push(typeof content === "string" ? new TextEncoder().encode(content) : content, true);
    },
  });
}
