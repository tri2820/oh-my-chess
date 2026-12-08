/**
 * Reads the game out of the GameReviewRequest that chess.com sends over the
 * /v2/game-review socket, and turns it back into PGN.
 *
 * The request carries the moves that are on the board right now.
 * window.chesscom.analysis.pgn is only the PGN the page booted with, so it goes
 * stale when the analysis app loads another game without a full page load.
 * Their decoder also rejects a review whose played-move count differs from the
 * board's, so this module gives us the exact game their client asked about.
 */
import { Chess } from "chess.js";

const STANDARD_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const FILE_LETTERS = "abcdefgh";
const PIECE_LETTERS: ReadonlyArray<string | undefined> = [
  undefined,
  "p",
  "n",
  "b",
  "r",
  "q",
  "k",
];
const PROMOTION_LETTERS: ReadonlyArray<string | undefined> = [
  undefined,
  "n",
  "b",
  "r",
  "q",
];
const RESULTS: Record<number, string> = {
  1: "1-0",
  2: "0-1",
  3: "1/2-1/2",
  4: "*",
};

type ProtoField =
  | { number: number; wire: 0; value: number }
  | { number: number; wire: 1 | 2 | 5; value: Uint8Array };

function readVarint(bytes: Uint8Array, start: number): [number, number] {
  let value = 0;
  let factor = 1;
  let index = start;
  while (index < bytes.length) {
    const byte = bytes[index]!;
    index += 1;
    value += (byte & 0x7f) * factor;
    if ((byte & 0x80) === 0) return [value, index];
    factor *= 0x80;
  }
  throw new Error("truncated varint");
}

function* protoFields(bytes: Uint8Array): Generator<ProtoField> {
  let index = 0;
  while (index < bytes.length) {
    const [tag, afterTag] = readVarint(bytes, index);
    index = afterTag;
    const number = Math.floor(tag / 8);
    const wire = tag & 7;

    if (wire === 0) {
      const [value, afterValue] = readVarint(bytes, index);
      index = afterValue;
      yield { number, wire, value };
      continue;
    }

    if (wire === 2) {
      const [length, afterLength] = readVarint(bytes, index);
      const end = afterLength + length;
      if (!Number.isSafeInteger(length) || !Number.isSafeInteger(end) || end > bytes.length) return;
      yield { number, wire, value: bytes.subarray(afterLength, end) };
      index = end;
      continue;
    }

    if (wire === 1 || wire === 5) {
      const end = index + (wire === 1 ? 8 : 4);
      if (end > bytes.length) return;
      yield { number, wire, value: bytes.subarray(index, end) };
      index = end;
      continue;
    }

    return;
  }
}

function messageField(bytes: Uint8Array, number: number): Uint8Array | null {
  for (const field of protoFields(bytes)) {
    if (field.number === number && field.wire === 2) return field.value;
  }
  return null;
}

function repeatedMessages(bytes: Uint8Array, number: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const field of protoFields(bytes)) {
    if (field.number === number && field.wire === 2) out.push(field.value);
  }
  return out;
}

function varintField(bytes: Uint8Array, number: number): number | null {
  for (const field of protoFields(bytes)) {
    if (field.number === number && field.wire === 0) return field.value;
  }
  return null;
}

function text(bytes: Uint8Array | null): string {
  return bytes ? new TextDecoder().decode(bytes) : "";
}

function squareName(value: number): string | null {
  if (!Number.isInteger(value) || value < 1 || value > 64) return null;
  const file = (value - 1) % 8;
  const rank = Math.floor((value - 1) / 8) + 1;
  return `${FILE_LETTERS[file]!}${rank}`;
}

function castlingRights(position: Uint8Array): string {
  const rights = new Set<string>();
  for (const field of protoFields(position)) {
    if (field.number !== 3 || field.wire !== 2) continue;
    const right = field.value;
    const color = varintField(right, 1);
    const file = varintField(right, 2);
    if ((color !== 1 && color !== 2) || file === null || file < 1 || file > 8) continue;
    const letter = FILE_LETTERS[file - 1]!;
    const symbol = file === 8 ? "K" : file === 1 ? "Q" : letter.toUpperCase();
    rights.add(color === 2 ? symbol.toLowerCase() : symbol);
  }
  return rights.size ? [...rights].join("") : "-";
}

function fenFromPosition(position: Uint8Array): string | null {
  const board: string[][] = Array.from({ length: 8 }, () => Array<string>(8).fill(""));
  let hasPiece = false;

  for (const field of protoFields(position)) {
    if (field.number !== 1 || field.wire !== 2) continue;
    const placement = field.value;
    const piece = messageField(placement, 1);
    const square = varintField(placement, 2);
    if (!piece || square === null) continue;

    const color = varintField(piece, 1);
    const type = varintField(piece, 2);
    const letter = type === null ? undefined : PIECE_LETTERS[type];
    const name = squareName(square);
    if (!letter || !name) continue;

    const file = name.charCodeAt(0) - 97;
    const rank = Number(name[1]) - 1;
    board[rank]![file] = color === 2 ? letter : letter.toUpperCase();
    hasPiece = true;
  }

  if (!hasPiece) return null;

  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank -= 1) {
    let row = "";
    let empty = 0;
    for (let file = 0; file < 8; file += 1) {
      const piece = board[rank]![file]!;
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty > 0) {
        row += String(empty);
        empty = 0;
      }
      row += piece;
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }

  const active = varintField(position, 2) === 2 ? "b" : "w";
  const enPassantSquare = varintField(position, 4);
  const enPassant = enPassantSquare === null ? "-" : (squareName(enPassantSquare) ?? "-");
  const halfmove = varintField(position, 5) ?? 0;
  const fullmove = varintField(position, 6) ?? 1;

  return `${rows.join("/")} ${active} ${castlingRights(position)} ${enPassant} ${halfmove} ${fullmove}`;
}

function addPlayer(headers: Record<string, string>, player: Uint8Array): void {
  const color = varintField(player, 1);
  if (color !== 1 && color !== 2) return;

  const prefix = color === 1 ? "White" : "Black";
  const name = text(messageField(player, 4)).trim();
  if (name) headers[prefix] = name;

  const ratings = repeatedMessages(player, 2);
  const rating = ratings[0] ? varintField(ratings[0], 1) : null;
  if (rating) headers[`${prefix}Elo`] = String(rating);
}

function headersFromMetadata(metadata: Uint8Array | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!metadata) return headers;

  for (const field of protoFields(metadata)) {
    if (field.number === 1 && field.wire === 2) {
      addPlayer(headers, field.value);
      continue;
    }

    if (field.number === 4 && field.wire === 2) {
      const result = varintField(field.value, 1);
      const name = result === null ? undefined : RESULTS[result];
      if (name) headers.Result = name;
      continue;
    }

    if (field.number === 5 && field.wire === 2) {
      if (varintField(field.value, 1)) headers.Variant = "Chess960";
      continue;
    }

    if (field.number === 7 && field.wire === 2) {
      const entry = field.value;
      const key = text(messageField(entry, 1)).trim();
      if (key) headers[key] = text(messageField(entry, 2));
      continue;
    }

    if (field.number === 8 && field.wire === 2) {
      const link = text(field.value).trim();
      if (link) headers.Link = link;
    }
  }

  return headers;
}

function pgnFromGame(game: Uint8Array): string | null {
  const moves = repeatedMessages(game, 2);
  if (moves.length === 0) return null;

  const starting = messageField(game, 1);
  const fen = starting ? fenFromPosition(starting) : STANDARD_FEN;
  if (!fen) return null;

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  for (const wrapper of moves) {
    const move = messageField(wrapper, 1);
    if (!move) return null;

    const from = varintField(move, 1);
    const to = varintField(move, 2);
    if (from === null || to === null) return null;

    const fromName = squareName(from);
    const toName = squareName(to);
    if (!fromName || !toName) return null;

    const promotionValue = varintField(move, 3);
    const promotion = promotionValue === null ? undefined : PROMOTION_LETTERS[promotionValue];

    try {
      const applied = chess.move({ from: fromName, to: toName, ...(promotion ? { promotion } : {}) });
      if (!applied) return null;
    } catch {
      return null;
    }
  }

  const headers = headersFromMetadata(messageField(game, 3));
  if (fen !== STANDARD_FEN) {
    headers.SetUp = "1";
    headers.FEN = fen;
  }
  if (!headers.Result) headers.Result = "*";
  for (const [key, value] of Object.entries(headers)) chess.setHeader(key, value);

  return chess.pgn();
}

/** GameReviewRequest.new_game_req.new_game.game */
function gameFromRequest(request: Uint8Array): Uint8Array | null {
  const newGameRequest = messageField(request, 1);
  if (!newGameRequest) return null;
  const newGame = messageField(newGameRequest, 1);
  if (!newGame) return null;
  return messageField(newGame, 1);
}

/** How many plies the socket request carries, whether or not they can be rebuilt as PGN. */
export function moveCountFromRequest(
  request: Uint8Array | ArrayBuffer | null | undefined,
): number | null {
  if (!request) return null;
  const bytes = request instanceof Uint8Array ? request : new Uint8Array(request);
  try {
    const game = gameFromRequest(bytes);
    return game ? repeatedMessages(game, 2).length : null;
  } catch {
    return null;
  }
}

/** Mainline plies in a PGN, or null when chess.js cannot read it. */
export function pgnMoveCount(pgn: string): number | null {
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    return chess.history().length;
  } catch {
    return null;
  }
}

export function pgnFromRequest(request: Uint8Array | ArrayBuffer | null | undefined): string | null {
  if (!request) return null;
  const bytes = request instanceof Uint8Array ? request : new Uint8Array(request);

  try {
    const game = gameFromRequest(bytes);
    return game ? pgnFromGame(game) : null;
  } catch {
    return null;
  }
}
