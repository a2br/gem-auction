// Reading data from outside (requests, messages from other browsers, saved
// JSON) without trusting its shape.

export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** o[key] if o is an object, otherwise undefined. */
export const field = (o: unknown, key: string): unknown => (isRecord(o) ? o[key] : undefined);

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
