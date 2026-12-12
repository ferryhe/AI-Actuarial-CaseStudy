const rawNumbers = new WeakMap<object, Map<string, string>>();
const rawJSON = (JSON as JSON & { rawJSON(text: string): object }).rawJSON;
const unpairedSurrogate = /[\uD800-\uDFFF]/u;

function numberText(value: number, source: string): string {
  if (!/[.eE]/.test(source)) return source === "-0" ? "0" : source;
  if (!Number.isFinite(value)) throw new Error("JSON number is outside the finite floating-point range");
  const exponential = value.toExponential();
  const exponentOffset = exponential.indexOf("e") + 1;
  const exponent = Number(exponential.slice(exponentOffset));
  if (exponent >= -4 && exponent < 16) {
    if (Object.is(value, -0)) return "-0.0";
    return Number.isInteger(value) ? value.toString() + ".0" : value.toString();
  }
  return exponential.slice(0, exponentOffset)
    + (exponent < 0 ? "-" : "+") + String(Math.abs(exponent)).padStart(2, "0");
}

export function parseEditorialJson(text: string): unknown {
  // Prefix keys during parsing so JavaScript cannot reorder integer-like keys.
  const prefixed = text.replace(/"(?:[^"\\]|\\.)*"(\s*:)?/gs,
    (token, colon) => colon ? '"_' + token.slice(1) : token);
  return JSON.parse(prefixed, function (
    this: object, key: string, value: unknown, context?: { source?: string },
  ): unknown {
    if (typeof value === "number" && context?.source) {
      const token = numberText(value, context.source);
      if (token !== JSON.stringify(value)) {
        const numbers = rawNumbers.get(this) ?? new Map<string, string>();
        numbers.set(key, token);
        rawNumbers.set(this, numbers);
      }
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) return value;

    const entries = Object.entries(value).map(([name, item]) => [name.slice(1), item] as const);
    const names = entries.map(([name]) => name);
    const record = new Proxy(Object.fromEntries(entries), { ownKeys: () => names });
    const numbers = rawNumbers.get(value);
    if (numbers) rawNumbers.set(record, new Map([...numbers].map(([name, token]) => [name.slice(1), token])));
    return record;
  });
}

export function encodeEditorialJson(value: object): string {
  return JSON.stringify(value, function (this: object, key: string, item: unknown): unknown {
    if (unpairedSurrogate.test(key) || (typeof item === "string" && unpairedSurrogate.test(item))) {
      throw new Error("Invalid Unicode: unpaired UTF-16 surrogate in editorial JSON");
    }
    const token = rawNumbers.get(this)?.get(key);
    return token === undefined ? item : rawJSON(token);
  }, 2) + "\n";
}
