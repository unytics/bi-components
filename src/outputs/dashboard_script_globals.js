// The globals linkedom and its parser read when they load, that QuickJS does not have. The script sees none of them
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const none = () => {};

globalThis.self ??= globalThis;
globalThis.console ??= { log: none, warn: none, error: none };
globalThis.Intl ??= { NumberFormat: class {}, Segmenter: class {}, Collator: class {} };
globalThis.atob ??= (text) => {
  let out = '';
  let bits = 0;
  let count = 0;
  for (const char of text) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) {
      continue;
    }
    bits = (bits << 6) | index;
    count += 6;
    if (count >= 8) {
      count -= 8;
      out += String.fromCharCode((bits >> count) & 255);
    }
  }
  return out;
};
