/**
 * chess.com's compact TCN encoding: two characters per move, one per square.
 *
 * From their bundle (chess-web `encodeTCN`):
 *   i = alphabet.indexOf(fromFile) + (fromRank - 1) * 8
 *   j = alphabet.indexOf(toFile) + (toRank - 1) * 8
 *   code = alphabet[i] + alphabet[j]
 *
 * Verified against a live position: Bc1-f4 -> "cD", Re2-h2 -> "mp".
 */
const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/";

function squareIndex(square: string) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square.charAt(1)) - 1;
  return rank * 8 + file;
}

/** Two character code for a normal move. Promotions use a different scheme and are not encoded. */
export function encodeMove(from: string, to: string) {
  const a = ALPHABET[squareIndex(from)];
  const b = ALPHABET[squareIndex(to)];
  if (!a || !b) throw new Error(`bad squares ${from}${to}`);
  return a + b;
}
