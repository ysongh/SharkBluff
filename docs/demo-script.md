# Demo video script

**Target length:** 3:00 or less, as PRP §14 asks. Check the real limit on the event page first.
The video follows the ten beats in PRP §14, recorded from one live 10-minute round and cut
together afterwards.

Values in `{braces}` are read off the screen on the day. Never fill one in from memory or from
this script.

## Before you record

All of these must be true. Otherwise a beat would show something that hasn't been proven yet.

1. **The testnet runs have passed,** and their results are in [evidence.md](evidence.md):
   - `pnpm run setup`;
   - spikes S1–S6, each a PASS or a documented fallback;
   - `pnpm e2e`.
2. **ENS is ready:** `pnpm ens:setup` has passed, and `/shark` shows the Shark's records.
3. **The stack is deployed** (Netlify and the server), and a judge flow from a fresh browser works.
   Record on the deployed site if you can.
4. **Server settings for the recording round.** Set them in the server's environment, then
   restart the server, because the config is read at boot:
   - `CRASH_DROP_PCT=6`: with the default of 8, the Shark alone tops out at about a 7.8% drop, so
     a crash is unlikely;
   - `SHARK_MODE=scripted`: the timeline below assumes the scripted Shark's timing;
   - `SHARK_TICK_SECONDS=20` (the default).
5. **Screen setup:**
   - a private browser window (no session cookie, so Join starts from scratch);
   - a second tab for Hashscan, and one for the Sepolia ENS app;
   - the terminal for the admin calls stays **off screen**.
6. **Never on screen:**
   - `.env.local`, `ADMIN_TOKEN`, `DATABASE_URL`, or any private key or API key;
   - the secret pages of Supabase, Netlify, Railway/Render/Fly or the LLM console.

   Run the admin calls with `$ADMIN_TOKEN` from an unrecorded terminal.

## Recording timeline (one round)

Record the whole round plus the cash-out window, about 13 minutes, then cut it down to the beats.
The times are from the scripted Shark's timing and vary by a tick or two.

| Round time | What to do | Beat |
|---|---|---|
| Before | Create the bots: `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{"count":8}' <server>/api/admin/bots` | – |
| Before | In the private window, open the site with a visible clock. Type a handle, press **Join**, and wait for the confirmation with the account and its Hashscan link. | 2 |
| 0:00 | Start the round: `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{"seconds":600}' <server>/api/admin/round/start` | – |
| 0:05 | Buy 10 HBAR of DIAM. Open the trade's Hashscan link: it is one transaction with both legs. | 3 |
| 0:20–2:30 | **The Shark's first plan:** a plan commit, dumps, a rumor, then an offer to you (people get offers before bots). Open the sell dialog to show its cost line, then cancel. Decline the offer. If the price falls 6% or more, the crash banner appears. | 4 |
| about 3:05 | Your streak reaches 2x, 30% of the round after your buy. | (5) |
| about 3:15–4:30 | **The Shark's next plan:** when one of its actions runs, the green tip banner appears for you. | 5 |
| Right after the tip | Lock **M** (90 s, 2x). Open the freeze transaction on Hashscan. When the lock ends, open the topic on Hashscan: its `unlock` message has the unfreeze transaction's ID. | 6 |
| Any time | The snapshot chip goes from `(0/3 hit)` to `(1/3 hit)`, and your points jump. Three snapshots fall at random between 0:30 and 9:30. | 7 |
| 10:00 | The round ends. Capture the round-end card, your payout link, then the cash-out window (2 min). Click **Verify this round →**. | 8 |
| A few minutes after the end | Open `/shark`, once the round-end ENS updates are mined: Sepolia sends one transaction per name, one at a time. | 9 |

**If a beat doesn't happen**, record another round rather than fake it:

- **No crash:** raise the odds with `SHARK_TICK_SECONDS=10`, which needs a restart.
- **No tip by 5:00:** the next plan comes about a minute after the current one finishes.
- **No ENS records:** if `/shark` shows no records, skip beat 9. Don't show stale or typed-in
  values.

## The script (about 400 words, about 2:55 at a calm pace)

### 1. Hook (0:00–0:12)

- **On screen:** the Play page mid-round, with the price chart moving, the Shark feed busy and the
  pot growing.
- **Say:** "This is Shark Bluff. Holding a token earns you points every second. An AI Shark wants
  you to sell, and every seller pays a 20% tax into a pot that the holders split."

### 2. Join in about 10 seconds (0:12–0:25)

- **On screen:** a private window. Type a handle, press Join, and show the confirmation with the
  Hedera account, its funding and the Hashscan link. Keep the clock visible.
- **Say:** "No wallet. I type a handle and press Join. The server creates and funds a Hedera
  testnet account for me. Here it is on Hashscan. That took {seconds} seconds."

### 3. Buy, and the streak ticking (0:25–0:42)

- **On screen:**
  - buy 10 HBAR of DIAM;
  - the trade on Hashscan, showing the HBAR and DIAM transfers in one transaction;
  - back in the game, My panel's points ticking and the multiplier.
- **Say:** "I buy DIAM on a bonding curve. It's one atomic Hedera transfer: HBAR in, DIAM out,
  signed by both sides. Now my points tick up every second, and my multiplier grows the longer I
  hold."

### 4. Shark crash, rumor and offer (0:42–1:15)

- **On screen:**
  - the Shark panel: its account, PnL and the dumps in its feed;
  - the price chart dropping, and the crash banner `🌊 Crash! The price fell {n}%`;
  - an `[in-game]` rumor in the feed;
  - the offer card;
  - the sell dialog: `Sell now and lose {points} pts and pay {tax} DIAM tax to the pot.`;
  - cancel, then decline the offer.
- **Say:** "Here comes the Shark. It has its own Hedera account and pays its own fees. It just
  dumped, and the price fell {n} percent: that's a crash. It posts a rumor, which is in-game
  fiction and passes a filter, and offers to buy my DIAM above market. Tempting. But look at the
  cost: I'd lose {points} points and pay {tax} DIAM in tax to the pot. I decline. Anyone who
  holds through the next minute gets a survivor bonus."

### 5. A loyal tip appears (1:15–1:30)

- **On screen:** the green banner `🤫 Loyal-holder tip: …` with its reveal time.
- **Say:** "I've held long enough for a 2x streak, so I get a private tip: this dump is a
  shakeout, and the Shark plans to buy back. It committed this plan's hash to Hedera before it
  acted, so anyone can check later that the tip told the truth."

### 6. Lock: frozen on Hedera, unfrozen at the end (1:30–1:55)

PRP §14 asks for the scheduled unlock on Hashscan. Testnet refuses to schedule an unfreeze (spike
S2), so this beat shows the freeze and the server's unfreeze instead. The lock panel says
`Unfrozen by the server at the end (no schedule)`.

- **On screen:**
  - press M in the lock panel: `Frozen on Hedera for {time}`;
  - the freeze transaction on Hashscan;
  - optional cut: after the lock ends, the `unlock` message on the HCS topic and its unfreeze
    transaction.
- **Say:** "Now I lock for 2x points. Hedera freezes my DIAM, so I really can't sell, and I can't
  panic either. Here's the freeze on Hashscan. When the lock ends, the server unfreezes me and
  logs the unfreeze on Hedera."

### 7. Snapshot hit (1:55–2:05)

- **On screen:**
  - the chip `Next snapshot: hidden — commit {hex}… (1/3 hit)`;
  - my points jumping;
  - optional: the `snapshot_hit` message in the HCS topic.
- **Say:** "Snapshots are hidden, but their times were committed to Hedera at the start of the
  round. One just hit, and every holder got bonus points."

### 8. Round end: payouts and the Verify page (2:05–2:38)

- **On screen:**
  - the round-end card: the pot shared, the Shark's P&L, the payout hash;
  - `Payout on Hashscan`;
  - the cash-out line: `Tax-free cash-out window: {time} left`;
  - then the Verify page with every check passing.
- **Say:** "Round over. The pot is split by points and paid by the pot's own account. Here's my
  payout on Hashscan. Then the exit tax is switched off on the token for a tax-free cash-out
  window. On the Verify page, my browser re-reads the round's Hedera messages from the public
  mirror node and recomputes the hashes: the snapshot times, every Shark plan and the payout
  split. They all match."

### 9. The Shark's ENS profile (2:38–2:52)

- **On screen:**
  - `/shark`, with `Read live from Sepolia ENS just now`, the records list and its link to the
    ENS app;
  - a player's badges.
- **Say:** "The Shark has its own ENS name on Sepolia. Its profile is read live from ENS, never
  hard-coded: its role, its Hedera account, its total profit and the rounds it beat the crowd.
  Players get names and badges too."

### 10. Close (2:52–3:00)

- **On screen:** the title card, the repo URL and the live URL.
- **Say:** "Shark Bluff. The shark bluffs. Hold, and the sellers pay you. Everything you saw is
  on Hedera testnet and Sepolia, and the links are in the README."

## After recording

- Check every `{value}` you said against what was on screen.
- Put the video link at the top of the README, and add any new transaction IDs you showed to
  [evidence.md](evidence.md).
