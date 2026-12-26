/** The message of a thrown value, for logs and error reports (`Error.message`, else `String(value)`). */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
