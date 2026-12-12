export function hasMergePreviewSelection(
  open: boolean,
  survivorId: string | null | undefined,
  absorbedId: string | null | undefined,
): boolean {
  return open && !!survivorId && !!absorbedId;
}
