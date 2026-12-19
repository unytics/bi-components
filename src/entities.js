// The entities of HTML in the value of an attribute. Pure module.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

// The value of an attribute as the browser gives it to the component: "a &gt; 1" -> "a > 1"
export function decodeEntities(value) {
  if (!value.includes('&')) {
    return value;
  }
  return value.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, decimal, hexadecimal, named) => {
    if (named) {
      return ENTITIES[named.toLowerCase()] ?? whole;
    }
    const code = decimal ? parseInt(decimal, 10) : parseInt(hexadecimal, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}
