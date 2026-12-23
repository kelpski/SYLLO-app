/** Errors thrown by tool handlers; `messageKey` is surfaced to the student by the executor. */
export class ToolHandlerError extends Error {
  constructor(
    readonly messageKey: string,
    readonly retryable = false,
  ) {
    super(messageKey);
    this.name = "ToolHandlerError";
  }
}

export const notFound = () => new ToolHandlerError("ai.tools.notFound");
