import { compareNumber, LosslessNumber, parse, stringify } from 'lossless-json';

export type JsonPrimitive = string | number | LosslessNumber | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export function parseExactJson(text: string): JsonValue {
  return parse(text, null, raw => {
    // compareNumber normalizes decimal exponents using JS integer arithmetic.
    const exponent = raw.split(/[eE]/)[1];
    if (exponent && Math.abs(Number(exponent)) > 1e12) throw new Error('JSON exponent out of range');
    return new LosslessNumber(raw);
  }) as JsonValue;
}

export function stringifyExactJson(value: unknown, indent?: number): string {
  const result = stringify(value, null, indent);
  if (result === undefined) throw new Error('Invalid JSON value');
  return result;
}

// For integrations such as Ajv which require JS numbers, reject conversions that
// change their value instead of validating a different document.
export function parseNativeJson(text: string): unknown {
  return parse(text, null, raw => {
    const value = Number(raw);
    if (!Number.isFinite(value) || compareNumber(raw, String(value)) !== 0) {
      throw new Error('This operation cannot preserve JSON number precision. Use a string for this value.');
    }
    return value;
  });
}
