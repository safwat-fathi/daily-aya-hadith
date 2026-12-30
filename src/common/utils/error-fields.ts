export interface ErrorFields {
  error: string;
  /** Machine-readable code when the error has one, e.g. Prisma `P2002` or Node `ECONNREFUSED`. */
  errorCode?: string;
  stack?: string;
  cause?: ErrorFields;
}

/**
 * What to log about a caught error: `logger.error({ event: '…', ...errorFields(error) })`.
 *
 * Never hand the error object itself to the logger. Pino prints every property of one, and an SDK
 * error can carry the request it made, including a `Bearer` token.
 */
export function errorFields(error: unknown): ErrorFields {
  if (!(error instanceof Error)) {
    return { error: String(error) };
  }

  const code = (error as { code?: unknown }).code;

  return {
    error: error.message || error.name,
    ...(typeof code === 'string' && { errorCode: code }),
    stack: error.stack,
    // `fetch` reports every network problem as "fetch failed"; the real reason is its cause.
    ...(error.cause !== undefined && { cause: errorFields(error.cause) }),
  };
}
