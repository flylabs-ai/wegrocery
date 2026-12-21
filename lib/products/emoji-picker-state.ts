export function shouldSyncEmojiValue(previousValue: string, value: string): boolean {
  return value !== previousValue && value !== "";
}
