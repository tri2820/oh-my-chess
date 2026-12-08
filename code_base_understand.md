# Understanding chess.com's code

What their client actually does, read from their bundles, not inferred. Every
claim below is a quote or a direct consequence of one. Where something is not in
the code we can obtain, it says so instead of guessing.

## What was read

| file | version | size | how |
| --- | --- | --- | --- |
| `r2/client-packages/analysis/2026.12.3/shared.eager.BqawQP8JGo.chunk.js` | 2026.12.3 | 3,578,723 B | fetched, and captured from the live page |
| `r2/client-packages/analysis/2026.12.3/tab-review.js` | 2026.12.1 | 85,880 B | from the review page's HAR |
| `r2/client-packages/play/2026.12.3/play.js` | 2026.12.3 | 173,138 B | fetched, and captured from the game page |
| 11 `play` lazy chunks | 2026.12.3 | 0.9 to 39 KB | captured from a finished game page |
| `play/2026.12.3/live-game-tab.0666a093.BEB1tlfU9H.chunk.js` | 2026.12.3 | 50,354 B | captured from the game page; sidebar slots |
| `play/2026.12.3/client.3abc1a98.DWHRNTMYSO.chunk.js` | 2026.12.3 | 63,274 B | captured; quick analysis client and run conditions |
| `play/2026.12.3/game-over-modal.6d1560ed.BPrfHbOwXb.chunk.js` | 2026.12.3 | 91,440 B | static fetch; the game-end dialog |
| `play/2026.12.3/game-review-upgrade-modal.743c6f26.D22HfhZbdy.chunk.js` | 2026.12.3 | 18,814 B | static fetch; the limit modal |
| `play/2026.12.3/shared.613cf9ad.CAzGviUrCC.chunk.js` | 2026.12.3 | 27,047 B | static fetch; the Review buttons and sidebar quick analysis |
| `play/2026.12.3/shared.0c55ea25.CsioHW3eaX.chunk.js` | 2026.12.3 | 29,978 B | static fetch; review URL, permission check, tally reader |
| `play/2026.12.3/shared.9503a5f0.CdxWdQ-2sk.chunk.js` | 2026.12.3 | 1,662 B | static fetch; the quick analysis store |
| protobuf descriptors | compiled into the bundle | 47 KB extracted | base64 `FileDescriptorProto` blobs, decoded |

Function names are minified and change between builds. The names below are from
2026.12.3; the 2026.12.1 copy uses different ones for the same code. Every bundle
was pretty printed with prettier into `/tmp/omc-pretty/` (analysis bundle as
`se.js`, 130,422 lines) before it was read, so the quotes below are whole
functions, not slices of a single line.

A HAR and a websocket capture from a real reviewed game were used to confirm the
runtime behaviour (request bodies, frame bytes, rendered values).

## The review page is an app, not a page

The review lives in their analysis client package. `/analysis/game/<type>/<id>/review`
loads `shared.eager.*.chunk.js` plus `tab-review.js`, and the review tab is a
component inside that app. The review is not server-rendered HTML: the served
document contains no accuracy and no classifications.

The analysis page needs a game on the board (`YV()`), because the review request
is built from the board's move list, not from the URL.

Which tab is open comes from the query, not the path: `TN().tab` is
`CN() || window.chesscom.analysis.initialTab || null` and `CN()` reads `tab` out
of `window.location.search`. A game URL with no `tab` still lands on Review
(`mP()`), which is why both `/analysis/game/<type>/<id>?tab=review` and
`/analysis/game/<type>/<id>/review` open the same tab.

## Two ways a review arrives

### A. A saved analysis, as JSON over HTTP

The route their client uses:

```js
web_analysis_game_callback_view_all: {
  tokens: [
    [`text`, `/all`],
    [`variable`, `/`, `[^/]++`, `gameId`],
    [`variable`, `/`, `[^/]++`, `type`],
    [`text`, `/callback/analysis/game`],
  ],
}
```

so `GET /callback/analysis/game/<type>/<id>/all`, answered with

```json
{ "data": null, "selfAnalysis": [], "pgn": null, "analysisLogExists": false }
```

for a game they have not reviewed. The handler:

```js
async function oht() {
  let e = MN(), t = Lut();             // e = game identity from the URL
  try {
    let { analysisLogExists: e, data: t, selfAnalysis: a } = await n();
    ((e || t?.analysis) && PI() && (ZJ().uiLocked = !1), i(a), await r(t));
  } catch (e) { console.error(e); }
  async function n() {                 // the /all request
    let { data: t } = await dz.get(
      B.generate(`web_analysis_game_callback_view_all`, { gameId: e.gameId, type: e.gameType }),
    );
    return t;
  }
  async function r(e) { e?.analysis && (await qut(e.analysis, t)); }
}
```

`qut` decodes the document as JSON (`fromJson`, with unknown fields ignored):

```js
async function qut(e, t) {
  let { gameProps, positions, lastBookMoveIndex } = x0e(Tz(KB, e, { ignoreUnknownFields: !0 }));
  ...
}
```

`data.analysis` is the proto3 JSON of `chesscom.ceac.v2.GameReviewResponse`.

### B. A new analysis, as protobuf over a websocket

Only when the client decides a review may be created, it opens

```js
[ProdServerIDLGameReview]: `wss://analysis.chess.com:443/v2/game-review`
```

(rewritten to the page's own host when `window.chesscom.analysis.ceacSocketSameOrigin`).

The run function:

```js
async function Rut(e) {
  let { depth } = e;
  let board = YV();                       // the game on the board
  let { game, consumedNodes } = t0e(...); // built from the board
  if (game.moves.length === 0) return;
  if (consumedNodes.length > 500) return;
  let runId = Fut();
  let request = stt({ chessGameProto: game, depth: Number(depth) });
  let bytes = nA(GB, request);
  let socket = await zut(Ett(Uet()));     // Ett = the ws url
  let teardown = But(socket, consumedNodes, runId);
  socket.send(Wut(bytes));                // ArrayBuffer
}
```

Frames arrive as `ArrayBuffer` and are decoded as `GameReviewResponse`:

```js
socket.onmessage = (event) => {
  if (!(event.data instanceof ArrayBuffer)) return;
  let response = hA(KB, new Uint8Array(event.data));   // protobuf decode
  Hut(response, teardown, consumedNodes, runId);
};
```

`Hut` is the whole protocol:

```js
function Hut(e, t, n, r) {
  switch (e.result.case) {
    case `progress`: { let p = Number(e.result.value.progress) || 0; /* progress bar */ }
    case `heartbeat`: case `waitingForCapacity`: break;
    case `success`: {
      let { gameProps, positions, lastBookMoveIndex } = x0e(e);
      if (positions.length !== n.length) {
        // "Analysis response did not align with the played moves."
        t(); break;
      }
      Vut({ gameProps, positions, consumedNodes: n, bookPly: ..., runId: r, teardown: t });
    }
    case `failure`: /* show reason, teardown */
  }
}
```

Two facts that matter for anything feeding this socket: the document's move
count must equal the game's ply count, and progress frames are just
`GameReviewResponse.progress` floats.

## The gate

The review is created only if this is false:

```js
function eZ() { return !ZJ().canCreate && ZJ().uiLocked }
```

and the run function checks it before it touches the socket:

```js
async function Gvt({ depth, shouldSave, userInitiated } = {}) {
  ...
  if (uP() && !QX.FetchedSavedGameOnLoadGameTypes.includes(i.gameType) && !kL())
    await oht();                       // the /all fetch above
  if (eZ()) return s();
  try { await xht({ depth: a, pgn: r.pgn }); }
  catch (e) { if (eZ() || e?.response?.status === 403) return s(); throw e; }

  function s() {                       // what the user sees
    Wg(CI(), { progress: 0 });
    xI(xN.Tabs.Analysis);              // switch the review page to its analysis tab
    PI() ? iZ(tZ.Types.Upgrade) : II(); // the upgrade modal, or the login one
    window.chesscom.features.includes(`game_review_idl_event_tracking`) && dQ();
  }
}
```

`iZ(tZ.Types.Upgrade)` is a Laravel style controller mount, not a Vue component:
it registers `#modal-upgrade` and lazy loads
`modal-upgrade.84f0e326.JPCPbZ515O.chunk.js`. That is the review page's own
upgrade modal, and it is separate from the play page's
`game-review-upgrade-modal` (next section).

`ZJ()` is a store copied from the server-rendered config at boot:

```js
{ analysis: XJ } = window.chesscom;
ZJ = store(`analysis.feature-control`, () => ({
  canAddToLibrary: !!XJ.canBookmark,
  canSaveLibraryGames: !XJ.libraryLocked,
  canConfigure: !!XJ.canConfigure,
  canCreate: !!XJ.canCreate,
  canViewMoveFeedback: !!XJ.canViewMoveFeedback,
  canViewCoachCommentary: !!XJ.canViewCoachCommentary,
  canViewCompleteBasicAnalysis: !!XJ.canViewCompleteBasicAnalysis,
  uiLocked: !!XJ.locked,
}));
```

`canCreate` is the permission to create a review, `locked`/`uiLocked` is the
limit latch, and `oht` clears `uiLocked` when an analysis already exists and the
user is logged in. `canViewMoveFeedback` is a separate permission; it is not the
review gate.

Server config observed on a limited account:

```
canViewMoveFeedback: false
ceacSocketSameOrigin: false
locked: true
```

## The Game Review button on the play page

The game page has its own review entry point and its own limit check, and it is
not the same code as the review page's `eZ()`. It lives in the play package.

### The URL it points at

```js
function z(e, t) {
  return v.generate(`web_analysis_ceac`, {
    type: F(e),
    gameId: e.getNumericId(),
    tab: t || `report`,
  });
}
function F(e) {
  return e.isDailyGameModel()
    ? e.isVsCoach ? `coach` : e.isVsComputer ? `computer` : e.isLiveGame ? `live` : `daily`
    : `live`;
}
```

`web_analysis_ceac` has only two path variables:

```js
web_analysis_ceac: {
  tokens: [
    [`variable`, `/`, `[^/]++`, `gameId`, !0],
    [`variable`, `/`, `daily|live|master|pgn|computer|coach`, `type`, !0],
    [`text`, `/analysis/game`],
  ],
  ...
}
```

so `tab` is not a path segment. The router puts unused params on the query
string (`if (Object.keys(o).length > 0) { ... s = s + '?' + f.join('&') }`),
which makes the button's href `/analysis/game/<type>/<id>?tab=review`. The path
form `/analysis/game/<type>/<id>/<tab>` is a different route,
`web_analysis_ceac_tab`, and it is the one the analysis app generates for tab
URLs when `analysis_tab_urls` is on:

```js
TP = [`web_analysis_board_editor`, `web_shared_analysis_board_editor`, `web_analysis_ceac`, ...];
... TP.includes(i.replace(`i18n_`, ``)) && (i = `${i}_tab`);
```

Our extension uses the path form. The analysis app accepts either, because the
tab it shows is computed from the query alone and falls back to Review for a
game URL:

```js
// TN(): the page options store
tab: CN() || window.chesscom.analysis.initialTab || null,
// CN() reads `tab` out of window.location.search
function mP() {
  let e = MN(), t = TN();
  return t.autorun ||
    (uP() && (!t.tab || t.tab === xN.Tabs.Review) && e.gameType !== AN.GameTypes.PGN && !fP());
}
function gP() {
  let e = TN();
  return Object.values(xN.Tabs).includes(e.tab)
    ? window.chesscom.features.includes(`analysis_tab_urls`) && !HVe() ? xN.Tabs.Analysis : e.tab
    : mP() ? xN.Tabs.Review : xN.Tabs.Analysis;
}
```

### The button and its click handler

`shared.613cf9ad` holds both halves. The presentational one is
`game-review-buttons`, an anchor with `aria-label="Game Review"`:

```js
G(v, {
  "full-width": ``,
  "is-one-line-text": ``,
  size: `xx-large`,
  variant: `primary`,
  icon: { is: X(me), variant: `glyph` },
  label: e.gameReviewLabel,
  "aria-label": e.gameReviewLabel,
  href: e.gameReviewUrl,
  target: X(t),
  onClick: (r[0] ||= (e) => n.$emit(`click-review`, e)),
})
```

with `t = at() ? '_self' : '_blank'`, where `at` is the same `V()` same-tab check.
The container fills the props and handles the click:

```js
gameReviewLabel() { return _(`Game Review`) },
gameReviewUrl() { return this.gameModel && !A() ? St(this.gameModel, `review`) : void 0 },
...
function r(e) {
  if (A()) {                                   // guest
    Ee({ slide: ze.GUEST_MODAL_SLIDES.analysis });
    return;
  }
  n.gameModel && (qe() || e.preventDefault(), ft(n.gameModel, `sidebar`));
}
```

`St` is `z`, `ft` is the handler below, `A` is the guest check and `qe` is
Safari. On Safari the event is not cancelled and the anchor navigates itself
(`target="_self"` only when the same-tab feature is on, `_blank` otherwise).
Everywhere else the click is cancelled and `ft` decides.

```js
async function et(e, t) {
  (_e(K, { source: t }),                      // "Game Review - Clicked"
    De() ||
      q.check(e).then(({ isActive: t }) => {
        t
          ? (Le(e), Qe())                     // paywall: stay on the page, open the modal
          : !(e.isRealtimeGame() && e.isCompetitionGame()) && V()
            ? tt(e)                           // same tab
            : window.open(z(e, `review`), `_blank`);
      }));
}
async function tt(e) {
  if (e.isRcnGameModel()) {
    let t = [...ce(), ...r().filter((t) => nt(e, t))];
    if (t.length) {
      try { await Promise.all(t.map((e) => me(e.getChallengeId()))); } catch {}
      if ((await b(0), Ce().length)) return;
    }
  }
  window.location.href = z(e, `review`);
}
```

`De` is the Safari test again, so on Safari `et` does nothing and the anchor
handles the click. `V` decides whether a same tab navigation is wanted:

```js
function V() {
  return (
    window.chesscom.features.includes(`web_game_review_same_tab_bypass`) ||
    (window.chesscom.features.includes(`web_game_review_same_tab`) &&
      a(`web_game_review_same_tab_experiment`, `test`))
  );
}
```

### The limit check behind it

The experiment is declared with a `validate` that asks the server:

```js
q = k({
  feature: `play_game_review_upgrade_modal`,
  audience: null,
  experiment: `Leave_player_on_Game_page_while_Paywall`,
  segment: null,
  validate: async (e) =>
    window.context?.user?.isDiamond || window.context?.user?.isStaff
      ? !1
      : (await Ye({ gameId: e.getNumericId(), gameType: F(e) }), !Fe()?.allowed),
});
```

The endpoint is a plain GET, answered `{allowed, quotaType}`:

```js
web_analysis_game_callback_user_allowed_view: {
  tokens: [[`text`, `/callback/analysis/user/allowed`]],
  ...
  methods: [`GET`],
}
```

```js
async function Ye(e) {
  let t = Me(),
    n = v.generate(`web_analysis_game_callback_user_allowed_view`, e),
    { data: r } = await o.get(n);
  t.createAnalysisPermission = { allowed: r.allowed, quotaType: r.quotaType };
}
```

`Me()` is `play.modules.player-properties`, whose state starts as
`createAnalysisPermission: null`, and `Fe()` returns that field. So `quotaType` is
`day` or `week`. The review page never calls this endpoint: it reads
`canCreate` and `locked` from `window.chesscom.analysis` at boot (`ZJ()`), so the
two gates are separate sources for the same permission.

When the experiment is active, the click does not navigate:

```js
function Qe() {
  let e = u();
  e.isGameReviewUpgradeModalVisible = !0;
}
function W(e) {                              // Le(e), passed before Qe()
  j();
  let t = v(e);
  if (!t || !f(t)) return;
  (V(t) && r(t, [S.GameReviewNudge]),
    T(t, [S.GameOverModal, S.GameOverRatingChange, S.GameWinCelebration]),
    N());
  let n = a();
  (n.game.themeTakeover && n.game.themeTakeover.clear(), setTimeout(F, 500, e));
}
```

The two helpers it uses are component add and component remove:

```js
function wHt(e, t) {                         // imported as r
  let n = e instanceof jK ? e : RK(e);
  n && t.forEach((e) => { n.hasComponent(e) || (n.components[e] = !0); });
}
function a(e, n) {                           // imported as T
  let r = e instanceof t ? e : i(e);
  r && n.forEach((e) => {
    r.components[e] && (delete r.components[e], (r.removedComponents[e] = !0));
  });
}
```

so `Le` adds the `GameReviewNudge` component when the user is eligible for the
nudge, removes `GameOverModal`, `GameOverRatingChange` and `GameWinCelebration`
(the dialog goes away and the player stays on the board), clears the theme
takeover and re-enables the board 500 ms later. `Qe` then raises
`isGameReviewUpgradeModalVisible`, which `lazy-controllers` renders:

```js
isGameReviewUpgradeModalVisible() { return Pt(); },   // Pt() = store().isGameReviewUpgradeModalVisible
...
q(k).isGameReviewUpgradeModalVisible ? (K(), H(q(D), { key: 8 })) : U(``, !0),
```

### The upgrade modal itself

The chunk is `game-review-upgrade-modal.743c6f26.D22HfhZbdy.chunk.js` (18,814 B).
It picks its copy from the quota the endpoint returned:

```js
quotaType() { return Me()?.quotaType ?? `day` },
upgradeUrl() {
  let e = new URLSearchParams(window.location.search);
  return y.generate(`web_membership`, {
    c: e.get(`referrer`) ?? `game-review`,
    ref_id: e.get(`ref_id`) ?? null,
  });
},
```

```js
let a = V(() => n.quotaType === `week`
  ? l(`Weekly limit reached.`)
  : l(`Daily limit reached.`));
```

and it renders `modal-upgrade-game-review` (`Get Unlimited Game Review!`) unless
the `web_feature_limit_modal_rotation` experiment is on, in which case it renders
the shared `feature-limit-modal` with `feature: 'gameReview'`. Closing it calls
`an()`; upgrading calls `an()` and then records the purchase intent with the game
result. Mounting the modal also reports the feature view: `Re(() => { ye(R.GameReview) })`.

### What this means for us

`reviewgate.ts` listens in the capture phase for a click whose label matches
`/game review/i`, and calls `preventDefault` and `stopPropagation` before the
anchor's own Vue listener runs. So neither `et` nor the `/callback/analysis/user/allowed`
check happens, and neither does the modal: the extension opens the review URL
itself.

There are three review links on the game page and the label match catches all of
them:

| where | element | label | target |
| --- | --- | --- | --- |
| sidebar and coach nudge | `game-review-buttons` (`shared.613cf9ad`), the anchor quoted above | `aria-label="Game Review"` | `_blank`, `_self` when `V()` |
| game over dialog | `game-over-review-button`, a plain button with `href` and `target` | text `Game Review` (`Sign Up` for guests when `web_guest_game_review_redirection` is on) | `_blank`, `_self` when `V()` |
| game over dialog tally | the animated tally anchor, `href = gameReviewUrl` | `aria-label="Game Review"` | always `_blank` |

Only the sidebar one goes through `et`. The dialog button and the tally are plain
anchors, so if the extension did not intercept them the browser would load the
review page itself.

## The document (schema)

Compiled descriptors are embedded in the bundle as base64 `FileDescriptorProto`.
Decoded, the transport is:

```
chesscom.ceac.v2.GameReviewRequest
  1 new_game_req                 3 engine            7 set_coach
  2 run_search_req               4 game_evaluation_options
  8 charm_inf_req                9 game_review_options

chesscom.ceac.v2.GameReviewResponse      (oneof result)
  1 progress -> GameReviewResponseProgress { 1 float progress }
  2 success  -> GameReviewResponseSuccess { 2 game_review }
  3 failure  -> GameReviewResponseFailure { 1 string reason }
  4 heartbeat
  5 waiting_for_capacity
```

The document itself:

```
chesscom.explanation_engine.v1.GameReview
  1 eval_graph   2 highlights   3 review   4 result   5 metadata   6 opening

Highlights
  1 game_summary (string)   3 accuracy {1 float white, 2 float black}
  4 classification_tallies {1 repeated white, 2 repeated black}
    ClassificationTally {1 MoveClassification, 2 int32 tally}
  5 report_card {1 white, 2 black, 3 speech}
  6 takeaways   7 game_summary_coach_emotion   8 game_summary_play

Review
  1 game_summary   2 starting_fen   3 repeated played_moves   4 final_fen

PlayedMove
  1 is_key_moment  2 played_move  3 best_alternative_move  4 moved_color
  5 coach_emotion  6 skills_earned  7 repeated explain_line  8 best_next_move

Move (inside played_move)
  1 move            -> chess.v1.Move { 1 Square from, 2 Square to, 3 PromotionPieceType }
  3 move_classification
  4 score           -> engine.v1.Score { 1 chess.v1.Score, 2 depth, 3 engine, 4 variation }
  5 speech   6 repeated show_moves_buttons   7 board_markings

EvalGraphTick
  1 move_score (engine.v1.Score)   2 move_classification   3 is_key_moment

chess.v1.Score (oneof)
  1 sint32 score_centipawns_white   2 int32 mate_in_white ... 4 stalemate
```

Enums that drive the UI:

```
MoveClassification
  1 BOOK  2 BRILLIANT  3 GREAT_FIND  4 BEST  5 EXCELLENT  6 GOOD
  7 INACCURACY  8 MISTAKE  9 BLUNDER  10 MISSED  11 FORCED  20 TRICKY

Square   A1=1 ... H8=64 by rank-major order      Color   WHITE=1 BLACK=2
PromotionPieceType  KNIGHT=1 BISHOP=2 ROOK=3 QUEEN=4
```

## How the client reads the document

`x0e` in 2026.12.3 (it was `p$e` in 2026.12.1). It also guards the two failure
shapes:

```js
function x0e(e) {
  if (e.result?.case !== `success`) return { gameProps: {}, positions: [], lastBookMoveIndex: -1 };
  let t = e.result.value?.gameReview;
  if (!t) return { gameProps: {}, positions: [], lastBookMoveIndex: -1 };
  let { evalGraph: n, highlights: r, review: i, metadata: a, opening: o } = t,
    s = i?.playedMoves ?? [],
    c = n?.evalGraphTicks ?? [],
    l = s.map((e, t) => h0e(e, c[t])),
    u = b0e(o);
  return {
    gameProps: {
      annotatedPgn: a?.annotatedPgn ?? ``,
      ...(u ? { book: u } : {}),
      CAPS: VXe(r?.accuracy),
      gameSummary: r?.gameSummary ?? i?.gameSummary ?? ``,
      gameSummaryCoachEmotion: l1e(r?.gameSummaryCoachEmotion),
      reportCard: y1e(r?.reportCard),
      startingFen: i?.startingFen ?? ``,
      takeaways: A1e(r?.takeaways),
      tallies: N1e(r?.classificationTallies),
    },
    positions: l,
    lastBookMoveIndex: y0e(s),
  };
}
```

Note what changed since 2026.12.1: `gameSummaryCoachEmotion` is now part of
`gameProps`, and `book` is only added when the opening block converts.

Per move (`h0e`), whole function:

```js
function h0e(e, t) {
  let n = m0e(f0e(e)),                                    // explain line -> variationThemes
    r = gU(e.playedMove, n[0]?.moves),                   // move, score, speech
    i = !!(e.isKeyMoment ?? t?.isKeyMoment),
    a = i0e(e.playedMove?.moveClassification),
    o = m0e(p0e(e)),                                     // best alternative line
    s = e.bestAlternativeMove
      ? { ...gU(e.bestAlternativeMove, o[0]?.moves), variationThemes: o }
      : void 0,
    c = s ?? aM.move,
    l = e.playedMove?.boardMarkings,
    u = e.skillsEarned,
    d = u?.skills && u.skills.length
      ? { ply: u.ply ?? 0, skills: u.skills, validationHash: u.validationHash ?? `` }
      : void 0;
  return {
    analysisTypes: oM,
    color: uU(e.movedColor),
    suggestedMove: c,
    bestAlternativeMove: s,
    playedMove: {
      ...r,
      coachEmotion: l1e(e.coachEmotion),
      variationThemes: n,
      ...(l ? { contextualArrows: l0e(l) } : {}),
      ...(d ? { skillsEarned: d } : {}),
    },
    classificationName: a,
    isCriticalPosition: !1,
    isKeyMoment: i,
    scenarios: { isKeyMoment: i, ...(a === `book` ? { book: 1 } : {}) },
    difference: a0e(e),
  };
}
```

### A move inside a position (`gU`)

```js
function gU(e, t = []) {
  if (!e) return aM.move;
  let { cp: n, mateIn: r } = sU(e.score),
    i = e.score?.depth ?? 0;
  return {
    depth: i,
    mateIn: r,
    moveLan: hU(e.move),
    score: n,
    speech: u0e(e.speech),
    variationThemes: [],
    eval: { cp: n, depth: i, pv: [...t] },
  };
}
function hU(e) {
  return !e || mU(e.from) || mU(e.to) ? `` : `${pU(e.from)}${pU(e.to)}${u1e(e.promotionPieceType)}`;
}
```

`hU` is `from` square + `to` square + `q|r|b|n`, so a move is a LAN string like
`g1f3` (squares are the proto `Square` enum, `pU` maps them back to file/rank).

Units and signs (`sU`), unchanged in meaning from the 2026.12.1 `jU`:

```js
function sU(e) {
  let t = e?.score?.score;
  switch (t?.case) {
    case `scoreCentipawnsWhite`: return { cp: t.value / f1e, mateIn: null };  // f1e = 100
    case `mateInWhite`:         return { cp: d1e, mateIn: t.value };         // d1e = 1000
    case `mateInBlack`:         return { cp: -1e3, mateIn: t.value };
    default:                    return { cp: 0, mateIn: null };
  }
}
function a0e(e) {                                    // the `difference` in the UI
  if (!e.bestAlternativeMove) return 0;
  let t = sU(e.playedMove?.score).cp,
    n = sU(e.bestAlternativeMove.score).cp;
  return uU(e.movedColor) === G.ColorsAsWords.White ? n - t : t - n;
}
```

So `scoreCentipawnsWhite` is centipawns from White's side, the client divides by
100, mate is clamped to `+/-1000`, and the per move difference is inverted for
Black. Without `best_alternative_move` the difference is exactly `0`.

### Coach speech (`u0e`)

Speech lives on the `Move` (`Move.speech`, field 5), not on the played move
wrapper:

```js
function u0e(e) {
  let t = e?.sentences;
  return !Array.isArray(t) || t.length === 0
    ? aM.move.speech
    : t.map((e) => {
        let t = e?.sentenceFragments ?? [],
          n = t.map((e) => String(e?.fragment ?? ``)),
          r = t.findIndex((e) => e?.arrowsAndSquares),
          i = r >= 0 ? t[r]?.arrowsAndSquares : void 0,
          a = (i?.arrows ?? []).map(o0e).filter(Boolean),
          o = (i?.squares ?? []).map(s0e).filter(Boolean);
        return {
          arrows: a,
          arrowsSquaresStringIndex: r,
          audioUrlHash: e?.audioUrlHash,
          sentence: n,
          squares: o,
        };
      });
}
```

So each speech sentence is `{sentence: string[], audioUrlHash, arrows: lan[],
squares: squareName[], arrowsSquaresStringIndex}`, where
`arrowsSquaresStringIndex` is the fragment index the arrows belong to (the coach
points at a piece while saying that part of the sentence). Speech audio is
looked up by `audioUrlHash`, and the explain walk collects them per step:

```js
function JZt(e, t) {                       // explain steps -> speech and eval per step
  let n = {}, r = {}, i = {};
  e.forEach((e, a) => {
    let o = a + t;
    n[o] = sm(e.speech);
    let s = e.speech.map((e) => e.audioUrlHash).filter((e) => !!e);
    (s.length && (r[o] = s),
      typeof e.score == `number` && (i[o] = { score: e.score, mateIn: e.mateIn ?? null }));
  });
  return { speechByStep: n, audioHashesByStep: r, evalByStep: i };
}
```

### Board markings (`l0e`)

`Move.board_markings` (field 7) is normalized into `contextualArrows`:

```js
function l0e(e) {
  return {
    arrows: (e.arrows ?? []).flatMap((e) => {
      let t = o0e(e.arrow), n = c0e(e.color);
      return t && n ? [{ lan: t, color: n }] : [];
    }),
    squares: (e.squares ?? []).flatMap((e) => {
      let t = s0e(e.square), n = c0e(e.color);
      return t && n ? [{ square: t, color: n }] : [];
    }),
  };
}
function c0e(e) {
  switch (e) {
    case 1: case `MARKING_COLOR_RED`: return `red`;
    case 2: case `MARKING_COLOR_BLUE`: return `blue`;
    case 3: case `MARKING_COLOR_GREEN`: return `green`;
    case 4: case `MARKING_COLOR_ORANGE`: return `orange`;
    default: return;
  }
}
```

Only the review tab draws them, and only when the user's explanation setting is
`coach` or `both`:

```js
function xLt() {
  let e = B1()?.playedMove.contextualArrows;
  return e
    ? [
        ...e.arrows.map((e) => ({
          data: { ...Lf(e.lan), color: gLt(e.color) },
          tags: [n8.ContextualKey],
          type: `arrow`,
        })),
        ...e.squares.map((e) => ({
          data: { square: e.square, color: gLt(e.color) },
          tags: [n8.ContextualKey],
          type: `highlight`,
        })),
      ]
    : [];
}
```

`gLt` maps `red|green|orange|blue` to the board's arrow colours, `n8.ContextualKey`
is `analysis-contextual-arrows`, and `Lf(lan)` turns `g1f3` into `{from, to}`.

### Explain line -> `variationThemes`

```js
function f0e(e) {                          // PlayedMove.explain_line, played move first
  let t = e.explainLine ?? [],
    n = t.map((e) => _U(e.playedMove)),
    r = t[0]?.movedColor;
  return n.length > 0 &&
    (r && r !== `COLOR_UNSPECIFIED`
      ? uU(r) !== uU(e.movedColor)
      : n[0]?.move !== hU(e.playedMove?.move))
    ? [_U(e.playedMove), ...n]
    : n;
}
function p0e(e) {                          // best alternative line
  return e.bestAlternativeExplainLine?.length
    ? e.bestAlternativeExplainLine.map((e) => _U(e.playedMove))
    : (e.bestAlternativeMove?.showMovesButtons?.[0]?.movesToShow ?? []).map((t, n) =>
        n === 0 ? _U(e.bestAlternativeMove) : { move: hU(t), speech: aM.move.speech },
      );
}
function m0e(e) {
  let t = e.map((e) => e.move);
  return t.length > 0 && t.every((e) => e.length > 0)
    ? [{ moves: t, show: ``, hide: ``, explain: e }]
    : [];
}
```

A `variationTheme` is `{moves: lan[], show, hide, explain: [{move, speech, score,
mateIn, depth, eval}]}`. `m0e` returns `[]` if any move is empty, so a document
whose `explain_line` moves do not decode gives no theme, and the "Show Moves"
button that the theme drives disappears. The walk reads them here:

```js
let { playedMove: t } = e,
  n = t.variationThemes[0],
  r = n?.moves;
if (!r?.length || !n?.explain?.length) return;
...
let { speechByStep: c, audioHashesByStep: l, evalByStep: u } = JZt(n.explain, s),
  d = a ? void 0 : t.speech;
```

### Report card (`y1e`)

```js
function y1e(e) {
  return e ? { white: v1e(e.white), black: v1e(e.black), speech: e.speech ?? `` } : b1e;
}
function v1e(e) {
  if (!e) return fU;
  let { data: t, glyphs: n } = g1e(e.reportsByPhase),
    r = _1e(e.reportsByCategory),
    i = e.effectiveRating ?? 0,
    { gameRatingV2: a } = e;
  return t.length === 0 && r.length === 0 && i === 0 && a === void 0
    ? fU
    : { effectiveElo: i, gameRatingV2: a, data: t, glyphs: n, categories: r };
}
// defaults
fU = { effectiveElo: 0, data: [], glyphs: {}, categories: [] };
b1e = { white: fU, black: fU, speech: `` };
```

`data` entries are `{gamePhase: gp0|gp1|gp2, glyph, rating}` and `categories`
entries are `{category: Opening|Tactics|Strategy|Endgame, performance,
newRating, ratingChange}`. `glyphs` is the same phase/category map flattened to
icon names. The report card component reads only the ratings:

```js
function gp(e) { return Ee() && e?.gameRatingV2 !== void 0; }
function _p(e) { return gp(e) ? e?.gameRatingV2 || void 0 : e?.effectiveElo; }
function vp(e) {
  let t = (e) => gp(e) || !!e?.effectiveElo;
  return t(e?.white) && t(e?.black);
}
function yp(e) {
  if (gp(e) && e?.gameRatingV2 === 0)
    return A(`There were not enough moves to rate this game.`);
  if (en() && e?.effectiveElo)
    return gp(e) ? `Old Game Rating: ...` : `This is the old rating.`;
}
```

so `reportCard.{white,black}.{effectiveElo,gameRatingV2}` are what the "Game
Rating" row shows, and `reportCard.speech` is carried but has no reader in the
captured review tab (the `game review options` flag `reportCardEntitled` decides
whether the server fills the block at all).

### Takeaways (`A1e`)

```js
function A1e(e) {
  return !e || !Array.isArray(e.takeaways) || e.takeaways.length === 0
    ? { white: [], black: [] }
    : { white: e.takeaways.map(k1e), black: e.takeaways.map(k1e) };
}
function k1e(e) {
  let t = e.example?.ply,
    n = O1e(e.trainItemType);
  return {
    category: T1e(e.category),
    classification: E1e(e.classification),
    speech: String(e.speech ?? ``),
    performance: D1e(e.performance),
    ...(e.trainSpeech ? { trainSpeech: e.trainSpeech } : {}),
    ...(n ? { trainItemType: n } : {}),
    ...(typeof t == `number` ? { ply: t } : {}),
  };
}
```

Both colours get the same list (the document has one takeaways block). Readers:

- `takeaway.category` picks the icon and the label (`ADVANCED_STAT_TYPE_*_CATEGORY`).
- `takeaway.speech` is typed out in the bubble, no fragments, so arrows and audio
  do not apply here.
- `takeaway.trainSpeech` replaces it when the train call to action is offered,
  which needs `performance === 'TAKEAWAY_PERFORMANCE_BAD'` and train access.
- `takeaway.ply` is where `trainItemType` jumps to (`example.ply` in the proto).

### Tallies (`N1e`)

```js
function N1e(e) { return { white: M1e(e?.white), black: M1e(e?.black) }; }
function M1e(e) {
  let t = { ...iM.tallies };
  if (!Array.isArray(e)) return t;
  for (let n of e) {
    let e = Jp(lU(n.moveClassification));
    e !== `unknown` && (t[e] = n.tally ?? 0);
  }
  return t;
}
```

`iM.tallies` starts with every key the UI knows: `best, excellent, good,
inaccuracy, mistake, blunder, forced, book, missedMate, fasterMate,
winningToLosing, missedWin, greatFind, tricky, miss, critical, brilliant` plus
`blunderGP0..2` and `missedWinGP0..2`. The review tab rows come from the enum
(`MOVE_CLASSIFICATION_MISSED` -> `missedWin`), the play page's own counters use
`miss` and rename it, which is the one naming trap between the two.

### Book and book ply (`b0e`, `y0e`)

```js
function b0e(e) {
  if (e?.url)
    return { code: e.ecoCode ?? ``, depth: 0, moves: e.tcnMoves ?? ``, name: e.openingName ?? ``,
             score: 0, sdiff: 0, url: e.url };
}
function y0e(e) {
  let t = -1;
  e.forEach((e, n) => { v0e(e?.playedMove?.moveClassification) && (t = n); });
  return t;
}
function v0e(e) { return e === `MOVE_CLASSIFICATION_BOOK` || e === 1; }
```

`book` is only present when `Opening.url` is set, and the index is the last move
whose classification is BOOK. The socket path then turns that index into a ply:
`bookPly: o >= 0 ? (n[o]?.ply ?? 0) : 0`, where `n` is the consumed node list.

### Accuracy (`VXe`)

```js
function VXe(e) {
  return { white: { ...iM.CAPS, all: e?.white ?? 0 }, black: { ...iM.CAPS, all: e?.black ?? 0 } };
}
```

`iM.CAPS` is `{all: 0, B: 0, K: 0, N: 0, P: 0, Q: 0, R: 0}`; only `all` is read
by the accuracy row (`accuracies.white.all`).

### Colour, classification, emotion

```js
function uU(e) { return cU(e, ej) === `COLOR_BLACK` ? G.ColorsAsWords.Black : G.ColorsAsWords.White; }
function i0e(e) { let t = Jp(lU(e)); return t === `unknown` ? g0e : t; }   // g0e = `book`
function l1e(e) {
  let t = cU(e, xZe);
  return i1e(t ? t.replace(/^COACH_EMOTION_/, ``).toLowerCase() : void 0);
}
function i1e(e) { return e && r1e(e) ? e : `idle`; }
// xl (the accepted set)
[`idle`, `surprised`, `happy`, `sad`, `impressed`, `shocked`, `thinking`, `concerned`, `greeting`]
```

An unknown or missing classification becomes `book`, which is why a truncated
document labels moves as openings instead of failing.

### What the game state keeps, and who reads it

`qut` (saved JSON) and `Vut` (socket success) both patch the same store, in this
shape (`fromSaved` only on the saved path):

```js
Wg(CI(), {
  ...gameProps,                        // annotatedPgn, book, CAPS, gameSummary,
                                       // gameSummaryCoachEmotion, reportCard,
                                       // startingFen, takeaways, tallies
  bookPly: s,
  coachAssetConfig: l ? { text_id: l.textId, locale: l.locale } : null,
  ...(c ? { gameSummaryAudioUrlHash: c } : {}),
  fromSaved: !0,
  progress: 1,
});
```

and each position is merged onto the board's node list with `tH` -> `CI().positions.update`.
`gameSummaryAudioUrlHash` is a second request (`zXe` -> `wl(text)`) that turns the
`gameSummary` string into a speech audio hash. The request that makes all of this
conditional is built in `stt`:

```js
gameReviewOptions: Tk(pYe, {
  reportCardEntitled: l,
  includeTrainTakeaways: u,
  canAccessLockedTakeaways: u && !iW(1),
}),
...(o ? { setCoach: Tk(XZe, { textId: o.textId, locale: o.locale }) } : {}),
```

so a document with `report_card` or `takeaways` only appears when those options
were sent, and a missing block is normal rather than an error.

## What our extension does, in their terms

| their code | what we do |
| --- | --- |
| `web_analysis_game_callback_view_all` returns `analysisLogExists: false` | a `fetch` patch answers `analysisLogExists: true, data: null` |
| `oht` sees the flag, clears `uiLocked`, so `eZ()` is false | their own logic lets the review run, no flag forging of `canCreate` |
| `Rut` opens `wss://analysis.chess.com/v2/game-review` and sends a `GameReviewRequest` | a `WebSocket` patch answers that socket |
| `But` decodes each `ArrayBuffer` as `GameReviewResponse` | we send progress frames while our service works, then one `success` frame |
| `Hut` checks `positions.length !== consumedNodes.length` | our document is generated for the exact game, so counts match |
| the play page's `et` asks `/callback/analysis/user/allowed` and opens the upgrade modal when `allowed` is false | `reviewgate.ts` answers the click first, so that check never runs |

The document we send is built by `modal/frame.py` and serialised with their
descriptors by `modal/proto.py`. Verified two ways: re-encoding their own frame
produced byte-identical output, and a frame with edited accuracy rendered
91.2 / 12.5 in their UI.

## The puzzles page

From the puzzle client's side (`src/main.ts` answers these):

- The free tier gate is `window.chesscom.puzzles.reachedLimits`, with keys
  `rated`, `rush`, `learning`, `battle`, `daily`. The value is assigned by an
  inline script that runs after the content script, so the extension intercepts
  the property assignment and clears the keys.
- The page loads puzzles over gRPC-web style calls whose paths end in
  `GetNextRated`, `SubmitRatedSolution`, `SubmitUnratedSolution`, and punish
  moves. The extension replaces `window.fetch` and answers those with its own
  dataset.
- Analysis links are opened by a form post (not by URL), so the extension
  patches `HTMLFormElement.prototype.submit` and `window.open`.

## The game-end dialog and its counts

This is in the play package, not the analysis package. `play.js` (173 KB) has no
review code itself, but its import map lists 105 lazy chunks; these hold the
dialog and its data:

| chunk | what it holds |
| --- | --- |
| `live-game-tab.0666a093.BEB1tlfU9H.chunk.js` | sidebar and dialog shell, `game-review-emphasis-component`, `coach-nudge-game-review-*` |
| `client.3abc1a98.DWHRNTMYSO.chunk.js` | the quick analysis client, `ci`, `Vr`, `wa`, the run conditions |
| `game-over-modal.6d1560ed.BPrfHbOwXb.chunk.js` | the dialog, the coach slot, the animated tally |
| `shared.613cf9ad.CAzGviUrCC.chunk.js` | `game-review-buttons` and the sidebar quick analysis |
| `shared.0c55ea25.CsioHW3eaX.chunk.js` | `Dt` (the result the UI reads), `Tt` (the tally rows), `ht`, `_t` |
| `shared.9503a5f0.CdxWdQ-2sk.chunk.js` | the store itself |
| `shared.715961fd.D8x5L10l3K.chunk.js` | `play.modules.player-properties` |
| `game-review-upgrade-modal.743c6f26.D22HfhZbdy.chunk.js` | the limit modal described above |

### The store

```js
c = t(`extension.quick-analysis`, () => ({
  resultsMap: a(new Map()),
  engine: null,
  evaluationEngines: [],
  cee: null,
  preloadAssetsPromise: null,
  pendingBrilliantVerifications: a(new Map()),
  verifiedBrilliantCounts: a(new Map()),
}));
function u(e) { return c().resultsMap.get(e) || null; }     // exported as the getter
```

One entry per game id, created by `ci()` before anything is computed:

```js
function ci() {
  return {
    arc: ``,
    arcPlayerScenario: !1,
    moveClassifications: [],
    gameSummary: null,
    gameSummaryCoachEmotion: `idle`,
    gameSummaryPlay: null,
    progress: 0,
    playingAs: v.ColorsAsWords.White,
    tallies: {
      white: { best: 0, blunder: 0, book: 0, brilliant: 0, excellent: 0, good: 0,
               greatFind: 0, tricky: 0, inaccuracy: 0, miss: 0, mistake: 0 },
      black: { best: 0, blunder: 0, book: 0, brilliant: 0, excellent: 0, good: 0,
               greatFind: 0, tricky: 0, inaccuracy: 0, miss: 0, mistake: 0 },
    },
  };
}
```

### Who writes it

Two producers, and they are not the same shape. The CEE one uses `wa`:

```js
function wa({ evalGraph: e, highlights: t }) {
  let { tallies: n } = ci();
  return {
    moveClassifications: (e?.evalGraphTicks ?? []).map(
      ({ moveClassification: e }) => Sa[e] ?? null,
    ),
    gameSummary: Ea(t?.gameSummary),
    gameSummaryCoachEmotion: zr(t?.gameSummaryCoachEmotion),
    gameSummaryPlay: Ea(t?.gameSummaryPlay),
    tallies: {
      white: Ta(n.white, t?.classificationTallies?.white),
      black: Ta(n.black, t?.classificationTallies?.black),
    },
  };
}
function Ta(e, t = []) {
  for (let { moveClassification: n, tally: r } of t) {
    let t = Sa[n];
    t && (e[t] = r);
  }
  return e;
}
function Ea(e) { return e || null; }
function zr(e) { return e === void 0 ? `idle` : Rr(Dt[e]?.toLowerCase()); }
function Rr(e) { return e && Lr(e) ? e : `idle`; }
function Lr(e) { return rr.includes(e); }
```

`Sa` maps the classification enum to the tally key, `rr` is the accepted emotion
set (`idle, surprised, happy, sad, impressed, shocked, thinking, concerned,
greeting`), and `zr` lowercases the enum name (for example
`COACH_EMOTION_HAPPY` -> `happy`).

The other producer is the engine/uci path, and it goes through `Vr`. This is the
whole function in 2026.12.3:

```js
function Vr(e, t) {
  let n = z().resultsMap.get(e);
  n &&
    ((n.arc = t.arc),
    (n.moveClassifications = (t.positions ?? [])
      .slice(1)
      .map((e) => e.classificationName)),
    (n.gameSummary = t.gameSummary),
    (n.gameSummaryCoachEmotion = Rr(t.gameSummaryCoachEmotion)),
    (n.gameSummaryPlay = t.gameSummaryPlay),
    (n.progress = 1),
    (n.tallies = t.tallies));
}
```

Differences from the CEE path worth knowing: `Vr` takes `moveClassifications`
from `positions` (dropping index 0), takes the emotion as a plain lowercase
string (no enum mapping), does not touch `arcPlayerScenario`, `playingAs` or
`moveClassifications`' source, and silently does nothing when the id is not in
`resultsMap`. So the mock only lands if `ci()` ran first, which `fi`/`ja` do.

### When it runs

```js
init() {
  (Ye.on(nn.Open, this.onGameOpen),
    Ye.on(nn.End, this.onGameEnd),
    Ye.on(nn.Close, this.onGameClose),
    !qt() && As() && Dr({ includeEvaluationEngines: !lr() }));
},
...
function xr(e, t = 2) {
  return (e.isRealtimeGame() && e.isArenaGame()) ||
    (e.isRcnGameModel() && e.shouldUseSimplifiedUi())
    ? !1
    : !!(e.isOver() && !e.isAborted() && e.getMovesAmount() >= t &&
         [`chess`, `chess960`].includes(e.getGameType()));
}
```

`xr` only gates the `GameReviewButton` component. The quick analysis component
itself is gated by `Ms(e)`, and the run goes through a queue with a 10 second cap
(`Un(e, { task: ..., priority: 1, maxDuration: 1e4 })`).

### The mock hook

The engine path (`fi`) and the binary path (`ri`) both check it:

```js
if (window.chesscom.mockQuickAnalysisResponse !== void 0) {
  let t = window.chesscom.mockQuickAnalysisResponse;
  (Vr(e, await Promise.resolve(t)), q());
  return;
}
```

```js
if (window.chesscom.mockQuickAnalysisResponse !== void 0) {
  (n.resultsMap.set(e, ci()), await ri(e, t));
  return;
}
```

The `await Promise.resolve(...)` means the hook accepts a value or a promise. The
caller then tears the engines down (`q()` closes the engine, the evaluation
engines and the CEE client) and the run finishes with `progress === 1`, so
`handleQuickAnalysis` records the outcome as `ok`.

### The exact shape of `mockQuickAnalysisResponse`

Fields `Vr` actually reads, and nothing else:

| field | type | what happens to it |
| --- | --- | --- |
| `positions` | array, index 0 dropped | `classificationName` of each becomes `moveClassifications[i]` |
| `tallies` | `{white, black}`, each an object of the 11 keys | assigned as is, replacing the `ci()` objects |
| `gameSummaryCoachEmotion` | string, lowercase, one of the 9 | anything else becomes `idle` |
| `gameSummaryPlay` | string or null | the coach's spoken summary |
| `gameSummary` | string or null | stored, no reader in the play chunks |
| `arc` | string | stored, no reader in the play chunks |

Fields a mock cannot set through this hook: `arcPlayerScenario` (stays `false`),
`playingAs` (stays `White`), `progress` (forced to 1) and
`verifiedBrilliantCounts` (a separate map, written by the brilliant
verification).

Tally keys are the `ci()` keys: `best, blunder, book, brilliant, excellent, good,
greatFind, tricky, inaccuracy, miss, mistake`. Note `miss`, not `missedWin`; the
reader renames it. A partial tally object is accepted and the missing keys are
simply read as `undefined`, which the UI shows as an empty circle.

### Every reader

Naming note: `game-over-modal` imports `Dt` as `ei`, `Tt` as `Rr`, `ht` as `Vr`,
`_t` as `ti` and the default object `L` as `Qr`; the sidebar (`quick-analysis`
and `shared.613cf9ad`) imports `Dt` as `jt`, `ht` as `_t` and `L` as `kt`.

The dialog reads four things from the store:

```js
quickAnalysisProgress() { return this.gameModel ? ht(this.gameModel.id) : 0 },
quickAnalysisResults() { return this.gameModel ? ei(this.gameModel) : Qr },
brilliantVerificationPending() { return this.gameModel ? ti(this.gameModel.id) : !1 },
coachEmotion() {
  return this.hasAnimatedTallyLoaderRemoved
    ? (this.quickAnalysisResults?.gameSummaryCoachEmotion ?? `idle`)
    : `thinking`;
},
```

with

```js
function ht(e) { return M(e)?.progress ?? 0; }
function _t(e) { return Re().pendingBrilliantVerifications.has(e); }
function Dt(e) {                        // ei
  let t = M(e.id);
  if (!t) return L;
  let n = He(e) === 1 ? `black` : `white`,
    { miss: r, ...i } = t.tallies[n],
    a = { ...i, missedWin: r };
  return {
    arc: t.arc,
    arcPlayerScenario: t.arcPlayerScenario,
    gameSummary: t.gameSummary,
    gameSummaryCoachEmotion: t.gameSummaryCoachEmotion,
    gameSummaryPlay: t.gameSummaryPlay,
    tally: a,
  };
}
```

So the dialog sees exactly one side's tally (`He(model) === 1` means the user is
Black), renamed `miss` -> `missedWin`, plus the five pass through fields. When
there is no result it gets `L`, the all zero default object.

The animated tally turns that into rows with `Tt` (titles abbreviated here with
`...`, each is a plural `{0} Best|{1} Best|]1,Inf] Best` style string):

```js
function Tt(e) {
  return [
    { count: e.tally.brilliant, tooltip: l(`May change during Game Review.`),
      icon: E.Brilliant, key: `brilliant`, title: p(`{0} Brilliant|...`, e.tally.brilliant, {}) },
    { count: e.tally.greatFind, icon: E.GreatFind, key: `greatFind`, ... },
    { count: e.tally.tricky, icon: E.Tricky, key: `tricky`, ... },
    { count: e.tally.best, icon: E.BestMove, key: `best`, ... },
    { count: e.tally.excellent, icon: E.Excellent, key: `excellent`, ... },
    { count: e.tally.missedWin, icon: E.Miss, key: `missedWin`, ... },
    { count: e.tally.blunder, icon: E.Blunder, key: `blunder`, ... },
    { count: e.tally.mistake, icon: E.Mistake, key: `mistake`, ... },
    { count: e.tally.good, icon: E.Good, key: `good`, ... },
    { count: e.tally.book, icon: E.Book, key: `book`, ... },
    { count: e.tally.inaccuracy, icon: E.Inaccuracy, key: `inaccuracy`, ... },
  ].filter(({ key: e }) => Ct(e));
}
```

The component keeps at most three (`Zf`/`Yf`), filters to the positive set
(`['brilliant', 'greatFind', 'best', 'excellent', 'good']`) when the positive
classification experiment is on, and animates a count from `0` to `count` over
600 ms. It also triggers a Rive sparkle for `brilliant`, `greatFind` and `tricky`.
Every row links to `gameReviewUrl`, so the whole tally is a review link.

The coach speech:

```js
coachSpeechPhrase() {
  if (ji()) {
    if (this.shouldRedirectToGameReview) return w(`It's time for your first Game Review!`);
    if (this.finishVsCoachUrl) return w(`Too bad your opponent left. Want to finish the game with me?`);
    let e = Ki(),
      t = qi(this.gameModel);
    return this.hasAnimatedTallyLoaderRemoved && t ? t : e;
  }
  return null;
},
```

and `qi(model)` is `Dt(model).gameSummaryPlay` (with the `L` default when there is
no result), while `Ki()` returns the store's `coachLoadingPhrase`
(`function s() { return a().coachLoadingPhrase }`), the rotating "Reviewing the
game..." line. So `gameSummaryPlay` is the sentence the coach says once the tally
animation is removed, and it is null in a mock that omits it, which falls back to
the loading phrase.

The emotion string is fed straight into the coach avatar, which is the reader that
actually renders `gameSummaryCoachEmotion`:

```js
let { triggerCoachEmotion: n } = x({
  autoIdle: () => t.autoReturnCoachEmotionToIdle,
  lipsync: !1,
  event: { interface: `game_over_modal` },
});
Z(
  () => [t.coachEmotion, t.isPlaying],
  ([e, t]) => {
    t && n(e);
  },
  { immediate: !0 },
);
```

so it has to be one of the nine names the coach component knows; anything else
was already replaced with `idle` by `Rr` (mock) or `l1e` (server document).

The sidebar (`quick-analysis` in `shared.613cf9ad`) reads the same three getters:

```js
quickAnalysisProgress() { return this.gameModel ? _t(this.gameModel.id) : 0 },
brilliantVerificationPending() { return this.gameModel ? Mt(this.gameModel.id) : !1 },
quickAnalysisResults() { return this.gameModel ? jt(this.gameModel) : kt },
```

and renders the tally only when `results && progress === 1`, otherwise a loader.

One more reader writes back into the store: the brilliant verification counts the
brilliant entries in `moveClassifications` and overwrites one tally key:

```js
let a = (e.playerIndex === 0 ? i : !i) ? 0 : 1,
  o = n.moveClassifications.flatMap((e, t) => (e === `brilliant` && t % 2 === a ? [t] : []));
...
((n.tallies[r].brilliant = p), t.verifiedBrilliantCounts.set(e.gameId, p));
```

so `moveClassifications` has to be the per move list with index 0 being White's
first move, which is what `positions.slice(1)` gives.

### The analytics copy

The dialog also submits the counts, and that is the second place the tally shape
is read:

```js
function es({ gameUuid: e, result: t, playerIndex: n, ... }) {
  let s = n === 1,
    c = ve(),
    l = t.tallies[s ? `black` : `white`],
    u = Object.values(B)
      .filter((e) => l[e] > 0)
      .map((e) => M(Fe, { moveClassification: Ko[e], tally: l[e] }));
  ...
}
```

`B` is the key list (`best, blunder, book, brilliant, excellent, good, greatFind,
tricky, inaccuracy, miss, mistake`), so `miss` is sent as
`MOVE_CLASSIFICATION_MISSED` and everything else by its own enum.

This is also why an unreviewed game shows counts while the server review is
limited: the counts come from that local quick analysis, which the daily limit
does not gate.

## The eval graph

The graph is Highcharts, in `charts.2fc7fd46.Cbj0aMQTO9.chunk.js` (analysis
2026.12.1; 2026.12.3 returns 404 for that hash). It is a `type: column` chart and
each point is built from one review position:

```js
function Ot(position) {
  if (!position) return {};
  let cls = CLASSIFICATIONS[position.classification];
  let color = position.color;
  let value = clamp(position.difference, LIMITS.BestMove);
  return {
    className: `analysis-${cls.className}-bg`,
    color,
    move: `${moveNumber}.`,
    tooltipMarkup: icon(cls.icon),
    val: value >= 0 ? value : null,
    y: color === White ? value : -value,
  };
}
```

`position.difference` is the number computed by `a0e` (the per move score gap in
centipawns, signed for the side that moved), so the graph depends on
`best_alternative_move` carrying a real score. Positions without it give
`difference = 0`, which is a flat graph; that matches our own run, where most
moves were labelled best.

## The HTTP client behind `/all`

`oht`'s `n()` is `dz.get(route)`. `dz` is their instrumented wrapper around
**ky**, not axios and not XHR:

```js
oz = yWe.extend({
  retry: { limit: 1, methods: [] },
  headers: { Accept: `application/json, text/plain, */*` },
  hooks: { beforeRequest: [jWe, wWe, FWe], afterResponse: [QWe, uGe, WHe] },
});
dz = OGe(EGe(lUe(oz)));
function EGe(e) { return Vm() ? CGe(e) : Nhe() ? _Ge(e) : e; }
function Vm() { return !!Wm.er?.runtime; }        // Wm = window
function Nhe() { return !!(Wm.er && !Wm.er.runtime); }
```

`lUe` is the hook wrapper, `OGe` adds `isHTTPError`/`isAbortError`, and `EGe`
only chooses a response cache (the `CGe`/`_Ge` pair) when the page boots with a
`window.er` config. It is the same ky either way, and the cache one is disabled
once the client is hydrated (`if (dGe()) { e.fastPath = !0; return; }`).

ky resolves the fetch function when a request is constructed, from the global,
not at module init:

```js
fetch: n.fetch ?? globalThis.fetch.bind(globalThis),
```

`n` there is the per call option object. Nothing in either bundle passes a
`fetch` option or saves the global into a variable. The other network calls agree:
the retry hook calls bare `fetch(e)` (`return (await zWe(), e.headers.set(...), fetch(e))`),
the small JSON helper is `xr = { get: (e) => fetch(e, { method: 'GET' }).then((e) => e.json()) }`,
and the gRPC transport reads `e.fetch ?? globalThis.fetch` per call. So a page world
patch installed before the request is always the function their client calls, and
none of their code replaces `window.fetch` (no `window.fetch =` or
`globalThis.fetch =` anywhere in `shared.eager`, `tab-review.js` or `play.js`).

### How the play page reaches the review

The review URL is built once (`z`, quoted above) and used in these ways, all of
them full document navigations:

```js
href: e.gameReviewUrl,                       // the anchor, target _blank or _self on Safari
window.open(z(e, `review`), `_blank`);        // et, the normal click
tt(e) { ... window.location.href = z(e, `review`) }   // same tab feature
window.location.href = t.gameReviewUrl;      // game-review-redirect, the 3-2-1 auto redirect
```

The auto redirect is a component inside the game over dialog that counts down
from 3 and then navigates; it is only used for the
`play_redirect_to_game_review` audience (`shouldRedirectToGameReview`). None of
these is a soft navigation, and none of them prefetches anything. There is no
prefetch, prerender or speculative preload of the review URL in any play chunk:
no `prefetch`, `prerender`, `speculationrules`, `rel=preload` for the review page,
and no `fetch`/`XHR` of `/analysis/game/...`. The only request the game page makes
toward the review is `GET /callback/analysis/user/allowed` from `/game/...` (the
permission check above), which is a different URL from the `/all` one. So on
every path the review document is loaded fresh by the browser.

### What that means for our content script

`manifest.json` matches `https://www.chess.com/analysis/*` with
`run_at: document_start` and `world: MAIN`, so `reviewframe.ts` runs in the page
before any chess.com script does, on both URL forms (`?tab=review` and
`/review`). From the code read here, a same tab navigation is therefore not a
reason for the `/all` patch to be skipped: it is a new document with the content
script injected, and ky looks up `globalThis.fetch` when it builds the request.

The earlier observation was that a `/all` request in a tab that had just been on
the game page was not seen by the patch, while a fresh tab was. Nothing in the
play or analysis bundles explains that: there is no code path that avoids a page
`fetch`, no early request, and no prerender. What remains possible is that the
document making the request did not have `reviewframe.js` in it at all, or had
its patch replaced before the call, and neither can be decided from the static
files. It would settle with the `__omc.calls` array (or the `[omc]` console
lines) from a failing tab.

## Not established

- Which document issued the `/all` request in the observed same tab bypass. The
  transport question itself is answered above: their client is ky over
  `fetch`, reading `globalThis.fetch` per request, and every navigation to the
  review is a full page load that our `document_start` content script covers.
  The extension still opens the review in a fresh tab, because that is the path
  that was measured to work.

## Corrections to earlier notes

- This document previously said the game-end dialog code was not in any
  obtainable bundle. That was wrong: it is in the play package's lazy chunks,
  which are listed in `play.js`'s import map. The section above is that code.
- `docs/game-review-wire.md` listed the tally enum as 9 Miss and 10 Blunder. The
  descriptor says 9 `BLUNDER`, 10 `MISSED`.
- The socket path is `/v2/game-review`, not `/v3/game-review`.
- `canViewMoveFeedback` is not the review creation gate. `canCreate` and
  `uiLocked` are, checked by `eZ()` in `Gvt`.
- The 2026.12.1 helper names in the previous version of this document map to
  2026.12.3 as follows: `p$e` -> `x0e`, `s$e` -> `h0e`, `zU` -> `gU`, `jU` ->
  `sU`, `ZQe` -> `a0e`, `eQe` -> `uU`, `XQe` -> `i0e`, `dQe` -> `y1e`, `SQe` ->
  `A1e`, `f$e` -> `b0e`, `o$e` -> `f0e`, `TQe` -> `N1e`, `MJe` -> `VXe`, `d$e`
  -> `y0e`.
- The previous version listed `arc` and `arcPlayerScenario` among the fields a
  quick analysis mock must carry. `Vr` writes `arc` but no reader in the play
  chunks reads either one, and `Vr` never writes `arcPlayerScenario`.
- The previous `Vr` quote showed `r.tallies = result.tallies` and nothing else.
  The real function also writes `arc`, `gameSummaryCoachEmotion` (through the
  emotion filter) and `gameSummaryPlay`, and it returns early when the id is not
  in `resultsMap`.
- The previous `wa` quote showed `CLASS[...]` and `merge(...)`. The real code is
  `Sa[...]` and `Ta(defaults, tallies)` over a `ci()` copy, and it also fills
  `gameSummary`, `gameSummaryCoachEmotion` and `gameSummaryPlay`.
- The play page's Game Review link is `/analysis/game/<type>/<id>?tab=review`,
  because `web_analysis_ceac` has no `tab` path token. The `/review` path form
  belongs to `web_analysis_ceac_tab`, which the analysis app uses when
  `analysis_tab_urls` is on. Our extension uses the path form and it works, but
  it is not the URL their own button builds.
