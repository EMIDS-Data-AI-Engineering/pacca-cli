export type Json =
  | boolean
  | number
  | string
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

export interface EnvelopeError {
  readonly code: string;
  readonly message: string;
  readonly fix: string;
}

type Errors = readonly [EnvelopeError, ...EnvelopeError[]];

export type Envelope<Result extends Json> =
  | {
      readonly schemaVersion: 1;
      readonly command: string | null;
      readonly ok: true;
      readonly result: Result;
    }
  | {
      readonly schemaVersion: 1;
      readonly command: string | null;
      readonly ok: false;
      readonly errors: Errors;
      readonly result?: Result;
    };

export const succeeded = <Result extends Json>(
  name: string | null,
  result: Result
) =>
  ({
    schemaVersion: 1,
    command: name,
    ok: true,
    result,
  }) satisfies Envelope<Result>;

export const failed = <Result extends Json = never>(
  name: string | null,
  errors: Errors,
  result?: Result
) => {
  const envelope = {
    schemaVersion: 1,
    command: name,
    ok: false,
    errors,
  } satisfies Envelope<Result>;

  return result === undefined
    ? envelope
    : ({ ...envelope, result } satisfies Envelope<Result>);
};

export const renderEnvelope = <Result extends Json>(
  envelope: Envelope<Result>
) => `${JSON.stringify(envelope)}\n`;
