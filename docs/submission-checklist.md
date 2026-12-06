# Submission checklist

PRP §0 puts the deadline at **Sun Dec 6, 2026, 17:00 UTC (12:00 ET)**. Confirm it on the event
dashboard. Work through the sections in order: the runs in section 2 feed the README, and the
README and video feed the form.

## 1. Confirm on the event dashboard

- [ ] The deadline and its time zone.
- [ ] The demo video's length limit and how to submit it (upload or link). The script aims for
  3:00 or less.
- [ ] The exact name and requirements of the Hedera and ENS prizes. If they differ from PRP §2,
  update the README's prize table.
- [ ] Whether the ENS prize requires ENSv2. This has been open since Phase 0.
- [ ] **Partner prizes:** ETHGlobal's FAQ allows at most 3 per project, and a partner's tracks
  count as one prize. The plan is two: Hedera and ENS. Finalist judging is separate and doesn't
  count toward the limit.
- [ ] **Work before the event.** The FAQ says projects must start from scratch when the hackathon
  begins, with "no coding or design work" before it, and that working before the event rules out
  Finalist. Compare the event's start time with these:
  - your spec's original commit: `b6e6e9e`, 2026-12-04 04:04 UTC, on the local `main` branch;
  - the start of the Claude Code session that wrote the code: 2026-12-04 02:39 UTC;
  - the first commit on `master`: `cd233d7`, 2026-12-04 04:07 UTC;
  - when you first wrote the spec, if that was earlier.
- [ ] **AI involvement.** The FAQ asks you to document where and how AI was used, which the
  README's [AI usage](../README.md#ai-usage) section does. It also says "AI should assist your
  process, not create the entire project", and that submissions relying entirely on AI "may not be
  eligible for partner prizes or finalist consideration". In this repository, Claude Code wrote
  the code and docs, working from your spec. Describe your own part accurately in the README and
  on the form: the game design, the spec, the decisions and reviews, and anything you wrote
  yourself.

## 2. Evidence runs

Run the steps in this order. Each one prints PASS/FAIL and its transaction IDs. Record every ID in
[evidence.md](evidence.md).

- [x] `pnpm run setup`: the accounts (including the sell desk), the DIAM token and the HCS topic.
  Done 2026-12-06.
- [x] `pnpm db:migrate`, then `pnpm db:check`: done 2026-12-06, every check passed.
- [x] `pnpm spike:s1` … `s4` and `s6`, done 2026-12-06:
  - S1, S3 and S4 pass with the sell desk;
  - S2 uses the PRP's fallback (the server unfreezes at lock end);
  - S6 passes.

  The README's Known limitations section records both outcomes.
- [ ] `pnpm spike:s5`: the ENS write path. It needs the Sepolia settings.
- [ ] `pnpm ens:setup`: the Shark's records on Sepolia.
- [x] `pnpm check:core-loop`: a real join, buy and sell. Done 2026-12-06; the join took 2.4 s. It also prints the join latency, which is
  the README's "playing within about 10 s" claim.
- [x] `pnpm e2e`: done 2026-12-06. Every Hedera check passed; only the ENS read-back failed, on the RPC URL's missing token. It ran a full fast round with bots, a lock and its unfreeze, payouts, the cash-out
  window and ENS writes.
- [ ] `pnpm check:llm`: only if the demo or the deployment uses `SHARK_MODE=llm`.
- [x] **README feature map:** every row now has real IDs. Still open:
  - the spike rows, the token and the HCS topic are filled in;
  - after `pnpm e2e`, replace the remaining _pending_ cells (HCS messages, round payouts, the
    full join) with real IDs from [evidence.md](evidence.md). PRP §3 requires this;
  - fill in the Shark's ENS name at the top.

## 3. Deploy

- [ ] `pnpm db:migrate` against the production `DATABASE_URL`.
- [ ] **The server** on Railway, Render or Fly, built from `apps/server/Dockerfile`, with the
  environment listed in the README's Deploy section. Run one instance.
- [ ] **The web app** on Netlify, base directory `apps/web`, with `API_ORIGIN` set to the server's
  origin.
- [ ] **One full 10-minute round on the deployed stack**, with bots (PRP §3 item 2 and Phase 4).
  Record its transaction IDs.
- [ ] **The judge flow from a fresh browser** (and a phone): open the site, join, buy. Time it.
- [ ] **Rounds during judging.** Rounds only start by admin, so a judge who arrives between rounds
  can join but earns no points. Choose a plan:
  - start rounds by hand during the judging window, or
  - start one long round, for example `{"seconds":3600}`. Lock lengths and streak tiers scale with
    the round, so tips and locks take longer to show up.
- [ ] **Testnet HBAR for judges.** OPERATOR funds every join with `START_HBAR` (20 HBAR) plus fees.
  Keep enough for the joins you expect. The join rate limits (`JOIN_LIMIT_*`) cap how fast joins
  can spend it.
- [ ] **Sepolia ETH** in the ENS owner wallet: one transaction per name at join, and one per name
  (players, bots and the Shark) at every round end.

## 4. The public repository

The repository `github.com/ysongh/SharkBluff` is public. Its default branch, `master`, holds only
the spec commit; all the work is on `dev`.

- [ ] Bring `master` up to date with `dev`. `master` is an ancestor of `dev`, so a fast-forward
  merge works. Alternatively, make `dev` the default branch.
- [ ] Optional: push the `main` branch, which holds your unmodified spec (`b6e6e9e`). Judges can
  then see the spec before Claude Code's database edits.
- [ ] No secrets in the history. A scan of every commit on every branch found only test fixtures
  (see the Phase 5 report, section 7). Repeat the scan if you commit anything new.
- [ ] `.env.local`, `certs/` and `data/` are not tracked. They are gitignored; the Phase 5 report
  has the check.
- [ ] **README links:** the live demo, the video, the HCS topic and the Shark's ENS name.
- [ ] Complete the README's AI usage section: your own part, and any other AI tools you used.

## 5. The submission form

- [ ] Name: **Shark Bluff**. Tagline: **The shark bluffs. Hold, and the sellers pay you.**
- [ ] The GitHub URL, the live demo URL and the demo video.
- [ ] Partner prizes: Hedera and ENS.
- [ ] The description and "how it's made" text, from the drafts below. Check the form's length
  limits, and remove any claim the testnet runs didn't confirm.
- [ ] Say how AI was used, as the README does.

**Description (draft):**

> Shark Bluff is a hold-to-earn game on Hedera testnet. You join with just a handle: the server
> creates and funds a testnet account for you. You buy DIAM, and your points grow every second
> you hold. An AI agent, the Shark, has its own Hedera account. It tries to scare you into
> selling with dumps, in-game rumors and offers above market. Every sell pays a 20% exit tax into
> a pot that the holders split at round end.
>
> Lock your DIAM for bigger multipliers: Hedera freezes it until the lock ends. Holders on a long
> streak get tips about the Shark's real plan. Each plan is committed to
> HCS before the Shark acts, and the Verify page re-checks every commitment in your browser. The
> Shark and every player have ENS names on Sepolia, with live reputation records.

**How it's made (draft):**

> A pnpm TypeScript monorepo:
>
> - **Game rules:** a pure core package, with the bonding curve, points, forfeits, locks,
>   commit/reveal and payouts in integer units.
> - **Server:** Fastify. It is the only signer, holds the custodial keys (AES-256-GCM), and
>   streams state over SSE.
> - **Database:** Supabase Postgres, with write-ahead records of every on-chain operation.
> - **Web app:** React and Vite.
>
> On Hedera (`@hiero-ledger/sdk`), the game uses:
>
> - an HTS token whose 20% fractional custom fee is the exit tax. Sells go to a separate desk
>   account, because Hedera exempts the token's treasury from custom fees;
> - TokenFreeze for locks. Testnet won't schedule a TokenUnfreeze, so the server unfreezes at
>   the lock's end and logs it to HCS;
> - fee-schedule updates for the tax-free cash-out window;
> - atomic two-party transfers for every trade;
> - an HCS topic for every game event, with commit/reveal;
> - mirror-node reconciliation.
>
> The Shark runs a scripted strategy, or Claude through tool calling, with every move validated
> and clamped. ENS uses viem on Sepolia's ENSv2: resolver multicalls for the records, and live
> reads in the browser. The code was written by Claude Code (AI) from the project's spec; the
> README says where and how.

## 6. After submitting

- [ ] Once submission closes, stop working on the project until prizes are distributed: no code
  changes and no pushes. The FAQ says this. You can edit the form until the deadline.
- [ ] Keep the deployment running, and OPERATOR funded, through judging.
