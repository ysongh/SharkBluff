# Demo video script

**Target length:** 3:00 or less (PRP §14; check the real limit on the event page). The video
follows the ten beats of PRP §14. Record one live 10-minute round, then cut it to the beats.

Values in `{braces}` are read off the screen while recording. Never fill one in from memory.

## Before you record

1. **Settings in `.env.local`:** `CRASH_DROP_PCT=6`, `SHARK_MODE=scripted`, `START_HBAR=10`.
   Restart the server after any change; the config is read at boot.
2. **One server only:** either `pnpm dev` (local) or the deployed server, never both.
3. **Bots:** they trade on their own during a round. The 4 from `pnpm e2e` are enough, and every
   new bot costs about 11 testnet HBAR.
4. **Screen:**
   - a private browser window on the site (http://localhost:5173 or the deployed URL), so Join
     starts fresh;
   - a second tab for Hashscan;
   - the terminal for the round-start command stays **off screen**.
5. **Never on screen:** `.env.local`, `ADMIN_TOKEN`, `DATABASE_URL`, any key, or any dashboard
   page that shows secrets.

The round-start command, run from the repo root off screen. It reads the token from `.env.local`
without printing it:

```
ADMIN_TOKEN=$(grep '^ADMIN_TOKEN=' .env.local | cut -d= -f2-)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{"seconds":600}' http://127.0.0.1:8787/api/admin/round/start
```

For the deployed server, use its https origin instead of `http://127.0.0.1:8787`.

## Recording timeline (one 10-minute round)

Record the whole round plus the 2-minute cash-out window (about 13 minutes). The times follow the
scripted Shark and vary by a tick or two.

| Round time | What to do | Beat |
|---|---|---|
| Before | In the private window, type a handle and press **Join**. Keep a clock visible. | 2 |
| 0:00 | Start the round (the command above). | – |
| 0:05 | Buy 5 HBAR of DIAM. Open the trade's Hashscan link: one transaction carries both legs. | 3 |
| 0:20–2:30 | **The Shark's first plan:** a plan commit, dumps, an `[in-game]` rumor, then an offer to you (people get offers before bots). Open the sell dialog to show its cost line, cancel, and decline the offer. A 6% drop opens the crash banner. | 4 |
| about 3:05 | Your streak reaches 2x (30% of the round after your buy). | (5) |
| about 3:15–4:30 | **The Shark's next plan:** when one of its actions runs, the green tip banner appears. | 5 |
| Right after the tip | Lock **M** (90 s, 2x). Open the freeze on Hashscan. When the lock ends, the topic's `unlock` message carries the unfreeze transaction. | 6 |
| Any time | The snapshot chip goes from `(0/3 hit)` to `(1/3 hit)`, and your points jump. Three snapshots fall at random between 0:30 and 9:30. | 7 |
| 10:00 | The round ends. Capture the round-end card, your payout, and the cash-out window. Click **Verify this round →**. | 8 |
| Any time | The Shark panel: its account, its live PnL and its feed of actions, each linked to Hashscan; the HCS topic on Hashscan. | 9 |

**If a beat doesn't happen**, record another round rather than fake it:

- **No crash:** set `SHARK_TICK_SECONDS=10` and restart the server.
- **No tip by 5:00:** the next plan starts about a minute after the current one finishes.

## The script (about 400 words, about 2:55 at a calm pace)

### 1. Hook (0:00–0:12)

- **On screen:** the Play page mid-round: the chart moving, the Shark feed busy, the pot growing.
- **Say:** "This is Shark Bluff. Holding a token earns you points every second. An AI Shark wants
  you to sell, and every seller pays a 20% tax into a pot that the holders split."

### 2. Join in seconds (0:12–0:25)

- **On screen:** type a handle, press Join, and show the confirmation with the Hedera account, its
  funding and the Hashscan link. Keep the clock visible.
- **Say:** "No wallet. I type a handle and press Join. The server creates and funds a Hedera
  testnet account for me. Here it is on Hashscan. That took {seconds} seconds."

### 3. Buy, and the streak ticking (0:25–0:42)

- **On screen:**
  - buy;
  - the trade on Hashscan, with the HBAR and DIAM transfers in one transaction;
  - My panel: the points ticking up, and the multiplier.
- **Say:** "I buy DIAM on a bonding curve. It's one atomic Hedera transfer: HBAR in, DIAM out,
  signed by both sides. Now my points tick up every second, and my multiplier grows the longer I
  hold."

### 4. Shark crash, rumor and offer (0:42–1:15)

- **On screen:**
  - the Shark's dumps in its feed;
  - the chart dropping, and `🌊 Crash! The price fell {n}%`;
  - an `[in-game]` rumor;
  - the offer card;
  - the sell dialog: `Sell now and lose {points} pts and pay {tax} DIAM tax to the pot.`;
  - cancel, then decline the offer.
- **Say:** "Here comes the Shark. It has its own Hedera account and pays its own fees. It just
  dumped, and the price fell {n} percent: that's a crash. It posts a rumor, which is in-game
  fiction and passes a filter, and offers to buy my DIAM above market. Tempting. But look at the
  cost: I'd lose {points} points and pay {tax} DIAM in tax to the pot. I decline. Anyone who holds
  through the next minute gets a survivor bonus."

### 5. A loyal tip appears (1:15–1:30)

- **On screen:** the green banner `🤫 Loyal-holder tip: …` with its reveal time.
- **Say:** "I've held long enough for a 2x streak, so I get a private tip: this dump is a
  shakeout, and the Shark plans to buy back. It committed this plan's hash to Hedera before it
  acted, so anyone can check later that the tip told the truth."

### 6. Lock: frozen on Hedera (1:30–1:55)

- **On screen:**
  - press M: `Frozen on Hedera for {time}`;
  - the freeze transaction on Hashscan;
  - optional cut: after the lock ends, the `unlock` message on the topic.
- **Say:** "Now I lock for 2x points. Hedera freezes my DIAM, so I really can't sell, and I can't
  panic either. Here's the freeze on Hashscan. When the lock ends, the server unfreezes me and
  logs it on Hedera."

### 7. Snapshot hit (1:55–2:05)

- **On screen:** the chip `Next snapshot: hidden — commit {hex}… (1/3 hit)`, and the points
  jumping.
- **Say:** "Snapshots are hidden, but their times were committed to Hedera at the start of the
  round. One just hit, and every holder got bonus points."

### 8. Round end: payouts and the Verify page (2:05–2:35)

- **On screen:**
  - the round-end card: the pot shared, the Shark's P&L, the payout hash;
  - `Payout on Hashscan`;
  - `Tax-free cash-out window: {time} left`;
  - the Verify page with every check passing.
- **Say:** "Round over. The pot is split by points and paid by the pot's own account. Here's my
  payout on Hashscan. Then the exit tax is switched off on the token for a tax-free cash-out
  window. On the Verify page, my browser re-reads the round's Hedera messages from the public
  mirror node and recomputes the hashes: the snapshot times, every Shark plan and the payout
  split. They all match."

### 9. The Shark as an agent (2:35–2:50)

- **On screen:**
  - the Shark panel: its account, its PnL and its action feed;
  - the HCS topic on Hashscan, with its plan commits, actions and reveals.
- **Say:** "The Shark is a real agent on Hedera. It trades from its own account, pays its own
  fees, and logs every decision to the consensus service: here's its trail on Hashscan. This
  round it made {pnl} HBAR."

If ENS is configured, show `/shark` instead: its ENS name and records, read live from Sepolia.

### 10. Close (2:50–3:00)

- **On screen:** the title card, the repo URL and the live URL.
- **Say:** "Shark Bluff. The shark bluffs. Hold, and the sellers pay you. Everything you saw is on
  Hedera testnet, and the links are in the README."

## After recording

- Check every `{value}` you said against what was on screen. The Shark's PnL can be negative;
  say it as it is.
- Put the video link at the top of the README, and add any new transaction IDs you showed to
  [evidence.md](evidence.md).
