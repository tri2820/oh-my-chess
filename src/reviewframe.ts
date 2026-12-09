/**
 * Runs in the page itself (world: MAIN) on chess.com/analysis/*.
 *
 * Their review page has two gates and two ways to receive a review:
 *
 *   GET /callback/analysis/game/<type>/<id>/all  saved analysis, proto3 JSON
 *   wss://.../v2/game-review                    live review, protobuf frames
 *
 * We answer the /all request so their own code clears the limit latch, then we
 * take over the review socket: progress frames while our service works, then
 * the finished document. The document is ours, but the page draws it with their
 * components, so the limit flags that hide move feedback and coach text are
 * cleared before their store copies them at boot.
 */
import { moveCountFromRequest, pgnFromRequest, pgnMoveCount } from "./reviewrequest";

type ReviewAnswer = { id: string; frameBytes?: string; error?: string };
type AnalysisConfig = {
  pgn?: string;
  gameId?: string | number;
};

/* ---------------------------------------------------------------- *
 * the config their feature-control store copies at boot
 * ---------------------------------------------------------------- */

const REVIEW_FLAGS = [
  "canViewMoveFeedback",
  "canViewCoachCommentary",
  "canViewCompleteBasicAnalysis",
] as const;

/**
 * ZJ() reads canAddToLibrary, canSaveLibraryGames, canConfigure, canCreate,
 * canViewMoveFeedback, canViewCoachCommentary, canViewCompleteBasicAnalysis
 * and locked. Only the three canView flags hide parts of a document we send;
 * canCreate and locked stay theirs, because their /all handler clears uiLocked
 * for a logged in user and guests should keep the sign-up path.
 */
function allowReviewPanels(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const config = value as Record<string, unknown>;

  for (const flag of REVIEW_FLAGS) {
    try {
      Object.defineProperty(config, flag, {
        configurable: true,
        enumerable: true,
        get: () => true,
        set: () => {},
      });
    } catch {
      try {
        config[flag] = true;
      } catch {
        // A frozen config is their call; the review still runs.
      }
    }
  }
  return config;
}

function installConfigPatch(): void {
  const host = globalThis as unknown as Record<string, unknown> & {
    chesscom?: Record<string, unknown>;
  };

  let chesscom = host.chesscom ?? {};

  const patchHost = (value: unknown): unknown => {
    if (!value || typeof value !== "object") return value;
    const next = value as Record<string, unknown>;
    let analysis = next.analysis;

    try {
      Object.defineProperty(next, "analysis", {
        configurable: true,
        enumerable: true,
        get: () => analysis,
        set: (incoming) => {
          analysis = allowReviewPanels(incoming);
        },
      });
    } catch {
      try {
        next.analysis = allowReviewPanels(analysis);
      } catch {
        // A frozen host object is their call; leave it as it is.
      }
    }

    analysis = allowReviewPanels(analysis);
    return next;
  };

  chesscom = patchHost(chesscom) as Record<string, unknown>;

  try {
    Object.defineProperty(host, "chesscom", {
      configurable: true,
      enumerable: true,
      get: () => chesscom,
      set: (value) => {
        chesscom = patchHost(value) as Record<string, unknown>;
      },
    });
  } catch {
    try {
      host.chesscom = chesscom;
    } catch {
      // A frozen window is their call; the rest of the page still works.
    }
  }
}

installConfigPatch();

/* ---------------------------------------------------------------- *
 * the account flag their upgrade prompts read
 * ---------------------------------------------------------------- */

/**
 * Both review panels decide whether to sell instead of show with
 * `!user.isDiamond`: `iW(e)` in the review bundle and `Vm(e)` in the shared
 * bundle gate the takeaways, and `let r = !window.context.user?.isDiamond` in
 * tab-review gates the Advanced Stats card. When a takeaway counts as
 * paywalled, `JQt` drops the normal actions and returns only
 * `UpgradeModalAdvancedStats`, which is the upgrade button that sits at the end
 * of the review. The document behind those panels is ours and has nothing to
 * sell, so the flag is cleared and their own components render it.
 */
function allowReviewAccount(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const user = value as Record<string, unknown>;

  try {
    Object.defineProperty(user, "isDiamond", {
      configurable: true,
      enumerable: true,
      get: () => true,
      set: () => {},
    });
  } catch {
    try {
      user.isDiamond = true;
    } catch {
      // A frozen user object is their call; the review still runs.
    }
  }
  return user;
}

function installAccountPatch(): void {
  const host = globalThis as unknown as Record<string, unknown> & {
    context?: Record<string, unknown>;
  };

  const patchContext = (value: unknown): unknown => {
    if (!value || typeof value !== "object") return value;
    const next = value as Record<string, unknown>;
    let user = next.user;

    try {
      Object.defineProperty(next, "user", {
        configurable: true,
        enumerable: true,
        get: () => user,
        set: (incoming) => {
          user = allowReviewAccount(incoming);
        },
      });
    } catch {
      try {
        next.user = allowReviewAccount(user);
      } catch {
        // A frozen context object is their call; the rest of the page works.
      }
    }

    user = allowReviewAccount(user);
    return next;
  };

  let context = patchContext(host.context);

  try {
    Object.defineProperty(host, "context", {
      configurable: true,
      enumerable: true,
      get: () => context,
      set: (value) => {
        context = patchContext(value) as Record<string, unknown>;
      },
    });
  } catch {
    try {
      host.context = context as Record<string, unknown>;
    } catch {
      // A frozen window is their call; the rest of the page still works.
    }
  }
}

installAccountPatch();

/* ---------------------------------------------------------------- *
 * /all: let their client clear the limit latch, without their server
 * ---------------------------------------------------------------- */

const ALL_PATH = /\/callback\/analysis\/game\/[^/]+\/[^/]+\/all\/?$/;

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function requestPath(input: RequestInfo | URL): string {
  try {
    return new URL(requestUrl(input), location.href).pathname;
  } catch {
    return requestUrl(input).split(/[?#]/)[0]!;
  }
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const nativeFetch = window.fetch.bind(window);

window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (requestMethod(input, init) !== "GET" || !ALL_PATH.test(requestPath(input))) {
    return nativeFetch(input, init);
  }

  let body: Record<string, unknown> | null = null;
  try {
    const response = await nativeFetch(input, init);
    if (response.ok) body = (await response.clone().json()) as Record<string, unknown>;
    const data = body?.data as { analysis?: unknown } | null | undefined;
    if (body?.analysisLogExists || data?.analysis) return response;
  } catch {
    // Their /all endpoint is only how their own saved reviews arrive. Ours does
    // not need it, so an error here still gets a clean answer.
  }

  return jsonResponse({
    data: null,
    selfAnalysis: body?.selfAnalysis ?? [],
    pgn: body?.pgn ?? null,
    analysisLogExists: true,
  });
}) as typeof fetch;

/* ---------------------------------------------------------------- *
 * the review service, through the isolated world relay
 * ---------------------------------------------------------------- */

const REVIEW_TIMEOUT_MS = 180_000;
const waiting = new Map<string, (answer: ReviewAnswer) => void>();

document.addEventListener("omc:review-response", (event) => {
  const answer = (event as CustomEvent<ReviewAnswer>).detail;
  if (!answer?.id) return;
  const settle = waiting.get(answer.id);
  if (!settle) return;
  waiting.delete(answer.id);
  settle(answer);
});

function requestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function askService(pgn: string): Promise<ReviewAnswer> {
  const id = requestId();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve({ id, error: "review service timed out" });
    }, REVIEW_TIMEOUT_MS);

    waiting.set(id, (answer) => {
      clearTimeout(timer);
      resolve(answer);
    });

    document.dispatchEvent(new CustomEvent("omc:review-request", { detail: { id, pgn } }));
  });
}

/* ---------------------------------------------------------------- *
 * GameReviewResponse frames
 * ---------------------------------------------------------------- */

function varint(value: number): number[] {
  if (!Number.isInteger(value) || value < 0) throw new RangeError(`invalid varint ${value}`);
  const bytes: number[] = [];
  let rest = value;
  while (rest >= 0x80) {
    bytes.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  bytes.push(rest);
  return bytes;
}

function lengthDelimited(field: number, payload: Uint8Array): Uint8Array {
  // Protobuf tags and lengths are varints. A single byte length stops working
  // at 128 bytes, which the failure reason can reach.
  const tag = varint((field << 3) | 2);
  const length = varint(payload.length);
  const out = new Uint8Array(tag.length + length.length + payload.length);
  out.set(tag, 0);
  out.set(length, tag.length);
  out.set(payload, tag.length + length.length);
  return out;
}

/** GameReviewResponse.progress = { progress: float } */
function progressFrame(value: number): ArrayBuffer {
  const inner = new Uint8Array(5);
  inner[0] = 0x0d; // field 1, fixed32
  new DataView(inner.buffer).setFloat32(1, value, true);
  return lengthDelimited(1, inner).buffer as ArrayBuffer;
}

/** GameReviewResponse.failure = { reason: string } */
function failureFrame(reason: string): ArrayBuffer {
  const text = new TextEncoder().encode(reason.slice(0, 200));
  return lengthDelimited(3, lengthDelimited(1, text)).buffer as ArrayBuffer;
}

function base64ToBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/* ---------------------------------------------------------------- *
 * which game this request is for
 * ---------------------------------------------------------------- */

function analysisConfig(): AnalysisConfig | null {
  const host = (globalThis as unknown as { chesscom?: { analysis?: AnalysisConfig } }).chesscom;
  return host?.analysis ?? null;
}

function gameIdFromPath(): string | null {
  const match = location.pathname.match(/\/analysis\/game\/[^/]+\/([^/]+)/);
  return match?.[1] ?? null;
}

/**
 * Fallback for the rare case where the request cannot be decoded. The boot PGN
 * is only used when it belongs to the game in the URL; after an in-app game
 * change it does not, and sending it would fail their move-count check.
 */
function pgnFromConfig(expectedMoves: number | null): string | null {
  const config = analysisConfig();
  const pgn = typeof config?.pgn === "string" ? config.pgn.trim() : "";
  if (!pgn) return null;

  const pathId = gameIdFromPath();
  if (pathId && config?.gameId != null && String(config.gameId) !== pathId) {
    return null;
  }

  if (expectedMoves !== null && pgnMoveCount(pgn) !== expectedMoves) return null;
  return pgn;
}

function pgnForReview(request: Uint8Array | null): string | null {
  const pgn = pgnFromRequest(request);
  return pgn ?? pgnFromConfig(moveCountFromRequest(request));
}

/* ---------------------------------------------------------------- *
 * their review socket
 * ---------------------------------------------------------------- */

type Handler<T extends Event> = ((event: T) => void) | null;

const SOCKET_CONNECTING = 0;
const SOCKET_OPEN = 1;
const SOCKET_CLOSING = 2;
const SOCKET_CLOSED = 3;

/** /v2/game-review does not need their server, so this socket only talks to us. */
class ReviewSocket extends EventTarget {
  binaryType: BinaryType = "arraybuffer";
  readyState = SOCKET_CONNECTING;
  readonly url: string;
  readonly protocol = "";
  readonly extensions = "";
  bufferedAmount = 0;

  onopen: Handler<Event> = null;
  onmessage: Handler<MessageEvent> = null;
  onclose: Handler<CloseEvent> = null;
  onerror: Handler<Event> = null;

  private timer: ReturnType<typeof setInterval> | undefined;
  private started = false;

  constructor(url: string) {
    super();
    this.url = url;

    queueMicrotask(() => {
      if (this.readyState !== SOCKET_CONNECTING) return;
      this.readyState = SOCKET_OPEN;
      const event = new Event("open");
      this.onopen?.call(this, event);
      this.dispatchEvent(event);
    });
  }

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (this.readyState !== SOCKET_OPEN) {
      throw new DOMException("The review socket is not open", "InvalidStateError");
    }
    if (this.started) return;
    this.started = true;
    void this.answer(toBytes(data));
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState >= SOCKET_CLOSING) return;
    this.readyState = SOCKET_CLOSING;
    this.stopProgress();
    this.readyState = SOCKET_CLOSED;

    const event = new CloseEvent("close", { code, reason, wasClean: true });
    this.onclose?.call(this, event);
    this.dispatchEvent(event);
  }

  private async answer(request: Uint8Array | null): Promise<void> {
    let pgn: string | null = null;
    try {
      pgn = pgnForReview(request);
    } catch {
      pgn = null;
    }

    if (!pgn) {
      this.message(failureFrame("could not read the game for review"));
      return;
    }

    const started = Date.now();
    this.timer = setInterval(() => {
      if (this.readyState !== SOCKET_OPEN) return;
      const progress = Math.min(0.95, 1 - Math.exp(-(Date.now() - started) / 18_000));
      this.message(progressFrame(progress));
    }, 1000);

    try {
      const answer = await askService(pgn);
      this.stopProgress();
      if (this.readyState !== SOCKET_OPEN) return;

      if (answer.error || !answer.frameBytes) {
        this.message(failureFrame(answer.error ?? "review service returned no document"));
        return;
      }

      this.message(base64ToBuffer(answer.frameBytes));
    } catch (error) {
      this.stopProgress();
      this.message(failureFrame(String((error as Error)?.message ?? error)));
    }
  }

  private message(data: ArrayBuffer): void {
    if (this.readyState !== SOCKET_OPEN) return;
    const event = new MessageEvent("message", { data });
    this.onmessage?.call(this, event);
    this.dispatchEvent(event);
  }

  private stopProgress(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}

function toBytes(data: string | ArrayBufferLike | Blob | ArrayBufferView): Uint8Array | null {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof SharedArrayBuffer !== "undefined" && data instanceof SharedArrayBuffer) {
    return new Uint8Array(data);
  }
  return null;
}

function isReviewSocket(raw: string): boolean {
  try {
    const url = new URL(raw, location.href);
    return (
      url.pathname.replace(/\/+$/, "") === "/v2/game-review" &&
      (url.protocol === "wss:" || url.protocol === "ws:")
    );
  } catch {
    return false;
  }
}

type WebSocketConstructor = {
  new (url: string | URL, protocols?: string | string[]): WebSocket;
  prototype: WebSocket;
  readonly CONNECTING: number;
  readonly OPEN: number;
  readonly CLOSING: number;
  readonly CLOSED: number;
};

const NativeWebSocket = window.WebSocket;

// Keep `socket instanceof WebSocket` true for their code and anything else.
Object.setPrototypeOf(ReviewSocket.prototype, NativeWebSocket.prototype);

const PatchedWebSocket = function (
  this: unknown,
  url: string | URL,
  protocols?: string | string[],
): WebSocket {
  const href = String(url);
  if (isReviewSocket(href)) return new ReviewSocket(href) as unknown as WebSocket;
  return new NativeWebSocket(url, protocols);
} as unknown as WebSocketConstructor;

Object.setPrototypeOf(PatchedWebSocket, NativeWebSocket);
PatchedWebSocket.prototype = NativeWebSocket.prototype;
for (const key of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"] as const) {
  Object.defineProperty(PatchedWebSocket, key, {
    configurable: true,
    enumerable: true,
    value: NativeWebSocket[key],
  });
}
window.WebSocket = PatchedWebSocket as unknown as typeof WebSocket;
