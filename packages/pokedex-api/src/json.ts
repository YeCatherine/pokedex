/**
 * A parsed JSON body from an upstream or a service, before it is checked.
 * Fields are read loosely and every value is coerced (String, Number, ?? null)
 * or validated where it is used, so `any` stops at that boundary.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;
