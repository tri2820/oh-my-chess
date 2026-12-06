import { expect, test } from "bun:test";
import { encodeMove } from "../src/tcn";

// Two codes read straight off chess.com's board for puzzle ycCo0, so these pin the
// reverse engineered alphabet and index formula to their encoder.
test("encodes moves the way chess.com does", () => {
  expect(encodeMove("c1", "f4")).toBe("cD");
  expect(encodeMove("e2", "h2")).toBe("mp");
  expect(encodeMove("g3", "g2")).toBe("wo");
});

test("every square round trips through the alphabet", () => {
  const files = "abcdefgh";
  for (let rank = 1; rank <= 8; rank++) {
    for (let f = 0; f < 8; f++) {
      const square = `${files[f]}${rank}`;
      const code = encodeMove(square, square);
      expect(code).toHaveLength(2);
      expect(code[0]).toBe(code[1]);
    }
  }
});
