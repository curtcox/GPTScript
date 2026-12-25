/** A number of things in words, such as "1 tool" or "2 tools". */
export const count = (number, thing) => `${number} ${thing}${number === 1 ? '' : 's'}`;
