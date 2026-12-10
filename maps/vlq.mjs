const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const digitValues = new Map([...alphabet].map((char, index) => [char, index]));
const largestDelta = 0x7fffffff;

export function encodeDelta(value) {
  if (!Number.isSafeInteger(value) || Math.abs(value) > largestDelta) {
    throw new RangeError('source map delta is outside supported range');
  }
  let remaining = Math.abs(value) * 2 + Number(value < 0);
  let encoded = '';
  do {
    const digit = remaining % 32;
    remaining = Math.floor(remaining / 32);
    encoded += alphabet[digit + (remaining > 0 ? 32 : 0)];
  } while (remaining > 0);
  return encoded;
}

export function decodeFields(segment) {
  if (!segment) {
    throw new Error('empty source map segment');
  }
  const fields = [];
  let multiplier = 1;
  let accumulated = 0;
  for (const character of segment) {
    const digit = digitValues.get(character);
    if (digit === undefined) {
      throw new Error('non-base64 character in mapping');
    }
    accumulated += (digit % 32) * multiplier;
    if (accumulated > largestDelta * 2 + 1) {
      throw new RangeError('source map delta overflow');
    }
    if (digit >= 32) {
      multiplier *= 32;
      if (multiplier > 2 ** 32) {
        throw new RangeError('source map continuation overflow');
      }
      continue;
    }
    const magnitude = Math.floor(accumulated / 2);
    if (magnitude === 0 && accumulated % 2) {
      throw new RangeError('reserved signed delta');
    }
    fields.push(accumulated % 2 ? -magnitude : magnitude);
    if (fields.length > 5) {
      throw new Error('too many fields in mapping segment');
    }
    accumulated = 0;
    multiplier = 1;
  }
  if (multiplier !== 1) {
    throw new Error('unfinished mapping delta');
  }
  if (![1, 4, 5].includes(fields.length)) {
    throw new Error('expected a one-, four- or five-field segment');
  }
  return fields;
}
