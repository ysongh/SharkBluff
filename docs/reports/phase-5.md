# Phase 5 report: submission docs and feature freeze

**Status: the README, the demo video script and the submission checklist are written. No code
changed (feature freeze).** Every testnet, Sepolia, LLM and deployment step is still BLOCKED, so
the README's Hedera feature map has no real transaction IDs yet. PRP §3 item 5 stays unmet until
those runs happen.

## 1. Summary

**README.md, rewritten for judges (PRP §14):**

- **Top:**
  - the pitch and an honest status line;
  - a links table (live demo, video, HCS topic, the Shark's ENS name), all marked _pending_.
- **How to play:** five steps for a judge, then the rules in brief.
- **Architecture:**
  - an ASCII diagram of the browser, the server, Supabase, Hedera testnet, the mirror node and
    Sepolia;
  - notes on the single signer, write-ahead operations, the source of truth, and the Verify
    page's own hash code.
- **Hedera feature map:**
  - the PRP's seven features, plus payouts and custodial accounts;
  - each row gives what the feature does in the game, the files and functions, and the command
    that will produce its testnet example;
  - every example is marked _pending_, and none is invented.
- **The Shark (the agent):** its own account and fees, its tools, validation and clamps,
  commit-before-act, PnL, the rumor filter, and both modes.
- **ENS:** the names, a table of record keys, the write queue, S5's ENSv2 model, and the live
  reads.
- **Prize mapping:** Hedera, ENS and Finalist, with a note to confirm the wording.
- **Known limitations:**
  - added: nothing has run on a live network; no VERIFY item is proven and no fallback was taken;
    one server instance;
  - removed a stale line ("`SHARK_MODE=llm` arrives in Phase 4").
- **AI usage:**
  - follows ETHGlobal's attribution rule;
  - says what Claude Code wrote and what came from the owner;
  - has a placeholder for the owner's own part.
- **Other:**
  - "Built during ETHGlobal Agentic Markets" at the top and at the end;
  - `pnpm build` added to the Commands table.

**docs/demo-script.md:** the ten beats of PRP §14 in 3:00 or less, about 400 words of narration.

- **Each beat:** what is on screen and what to say. Measured values stay as `{placeholders}` to
  read off the screen.
- **Prerequisites:**
  - the testnet runs, ENS and the deployment;
  - recording settings: `CRASH_DROP_PCT=6` and the scripted Shark;
  - what must never be on screen.
- **A round timeline,** worked out from the scripted Shark's code: the first plan at about 0:20,
  2x streaks at about 3:05, the tip at about 3:15–4:30, and then the M lock.
- **What to do when a beat doesn't happen:** record again; never fake it.

**docs/submission-checklist.md:**

- **Confirm on the dashboard:** the deadline, the video limit, the prize wording, the ENSv2
  question, at most 3 partner prizes, pre-event work, and AI involvement.
- **Evidence runs,** in order.
- **Deploy:** includes how rounds start during judging, testnet HBAR for joins, and Sepolia ETH.
- **The public repository:** the default branch, the secret scan, and tracked files.
- **The submission form:** with draft description and "how it's made" text.
- **After submitting.**

**docs/evidence.md:** a Phase 5 entry. Nothing was submitted.

**Checks:**

- `pnpm test`, `pnpm typecheck` and `pnpm build` exit 0, and no test file changed.
- The new docs' references all resolve: 16 links, 4 anchors, 51 cited paths, 7 cited functions
  and 70 `pnpm` commands.
- A secret scan of all 40 commits on every branch found only test fixtures.
- No `.env`, data or certificate file is tracked.

**Three findings for the owner** (also in the checklist):

1. **The repository is public, but its default branch `master` holds only the spec commit.** All
   the work is on `dev`, which `master` can fast-forward to.
2. **ETHGlobal's FAQ on AI:** "AI should assist your process, not create the entire project".
   Submissions relying entirely on AI "may not be eligible for partner prizes or finalist
   consideration". Here, Claude Code wrote the code and docs from the owner's spec.
3. **ETHGlobal's FAQ on timing:** "no coding or design work" before the hackathon begins, and
   working before the event rules out Finalist. The earliest timestamps are:
   - the owner's spec commit, `b6e6e9e`, at 2026-12-04 04:04 UTC;
   - this coding session's start, at 2026-12-04 02:39 UTC.

## 2. Files changed

- `README.md`: rewritten (sections above).
- `docs/demo-script.md`: new.
- `docs/submission-checklist.md`: new.
- `docs/evidence.md`: Phase 5 entry.
- `docs/reports/phase-5.md`: this report.

No code, test, migration or configuration file changed (`git status` in section 3).

## 3. Commands run (actual output, verbatim)

### `pnpm test`

Exit 0. The header, each package's start line and every counter line, verbatim (filtered from the
saved output with `grep -E '^$|^> |^Scope|test\$ |ℹ (tests|suites|pass|fail|cancelled|skipped|todo) |test: Done'`):

```
> shark-bluff@ test /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present test && tsx --test scripts/lib/*.test.ts

Scope: 5 of 6 workspace projects
packages/core test$ tsx --test test/*.test.ts
packages/ens test$ tsx --test test/*.test.ts
packages/hedera test$ tsx --test test/*.test.ts
packages/core test: ℹ tests 56
packages/core test: ℹ suites 0
packages/core test: ℹ pass 56
packages/core test: ℹ fail 0
packages/core test: ℹ cancelled 0
packages/core test: ℹ skipped 0
packages/core test: ℹ todo 0
packages/core test: Done
packages/hedera test: ℹ tests 18
packages/hedera test: ℹ suites 0
packages/hedera test: ℹ pass 18
packages/hedera test: ℹ fail 0
packages/hedera test: ℹ cancelled 0
packages/hedera test: ℹ skipped 0
packages/hedera test: ℹ todo 0
packages/hedera test: Done
packages/ens test: ℹ tests 5
packages/ens test: ℹ suites 0
packages/ens test: ℹ pass 5
packages/ens test: ℹ fail 0
packages/ens test: ℹ cancelled 0
packages/ens test: ℹ skipped 0
packages/ens test: ℹ todo 0
packages/ens test: Done
apps/server test$ tsx --test test/*.test.ts
apps/web test$ tsx --test test/*.test.ts
apps/web test: ℹ tests 5
apps/web test: ℹ suites 0
apps/web test: ℹ pass 5
apps/web test: ℹ fail 0
apps/web test: ℹ cancelled 0
apps/web test: ℹ skipped 0
apps/web test: ℹ todo 0
apps/web test: Done
apps/server test: ℹ tests 93
apps/server test: ℹ suites 0
apps/server test: ℹ pass 93
apps/server test: ℹ fail 0
apps/server test: ℹ cancelled 0
apps/server test: ℹ skipped 0
apps/server test: ℹ todo 0
apps/server test: Done
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### `pnpm typecheck`

Exit 0.

```

> shark-bluff@ typecheck /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present typecheck && tsc --noEmit -p tsconfig.json

Scope: 5 of 6 workspace projects
packages/core typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
packages/ens typecheck$ tsc --noEmit -p tsconfig.json
packages/hedera typecheck$ tsc --noEmit -p tsconfig.json
packages/hedera typecheck: Done
packages/core typecheck: Done
packages/ens typecheck: Done
apps/web typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
apps/server typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck: Done
apps/server typecheck: Done
```

### `pnpm build`

Exit 0.

```

> shark-bluff@ build /Users/yousonghou/Desktop/SharkBluff
> pnpm --filter @shark-bluff/web build


> @shark-bluff/web@0.0.0 build /Users/yousonghou/Desktop/SharkBluff/apps/web
> vite build

vite v8.4.0 building client environment for production...
transforming...
[plugin rolldown:vite-resolve] Module "node:worker_threads" has been externalized for browser compatibility, imported by "/Users/yousonghou/Desktop/SharkBluff/node_modules/.pnpm/ox@0.14.67_typescript@7.0.2_zod@4.6.7/node_modules/ox/_esm/tempo/internal/virtualMasterPool.js". See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.
✓ 1391 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                      0.39 kB │ gzip:   0.27 kB
dist/assets/index-DsSzZBYj.css      20.68 kB │ gzip:   4.68 kB
dist/assets/secp256k1-Bcm3F0tD.js    0.05 kB │ gzip:   0.07 kB
dist/assets/ccip-BzkTByfD.js         4.40 kB │ gzip:   1.94 kB
dist/assets/index-CFvZGM3q.js      268.91 kB │ gzip:  82.58 kB
dist/assets/ensClient-umW3UDq9.js  312.17 kB │ gzip: 112.56 kB

✓ built in 302ms
```

The `node:worker_threads` notice is the same as in Phase 4. It comes from `ox`, a `viem` dependency.

The exit codes come from a second run of all three commands, with the output written to files.
The first run piped the output through `tail` and `tee`, and its `echo ${PIPESTATUS[0]}` printed
nothing, because `PIPESTATUS` is a bash variable and this shell is zsh. The second run printed:

```
typecheck exit: 0
build exit: 0
test exit: 0
```

### Doc consistency check

This was an ad-hoc Python script in the session scratchpad, not committed. For each doc, it checks
that:

- every relative link and anchor resolves;
- every backticked `apps/`, `packages/`, `scripts/`, `supabase/` or `docs/` path exists;
- every function cited as `` `file.ts` (`fn`) `` is defined in that file;
- every `` `pnpm …` `` command is a `package.json` script or `install`.

The command was
`python3 -I check_docs.py . README.md docs/demo-script.md docs/submission-checklist.md docs/evidence.md`.

First run:

```
checked: links 16, anchors 4, paths 51, functions 7, pnpm 70
spike scripts present: True
problems: 8
 - README.md: unknown pnpm command: pnpm check:core
 - README.md: unknown pnpm command: pnpm check:core
 - README.md: unknown pnpm command: pnpm check:core
 - README.md: unknown pnpm command: pnpm check:core
 - README.md: unknown pnpm command: pnpm check:core
 - README.md: unknown pnpm command: pnpm check:core
 - docs/submission-checklist.md: unknown pnpm command: pnpm check:core
 - docs/evidence.md: unknown pnpm command: pnpm check:core
exit: 1
```

All eight were a bug in the checker, not in the docs. Its command pattern `[a-z0-9:]+` stopped at
the hyphen in `check:core-loop`. With the pattern fixed to `[a-z0-9:-]+`, the second run printed:

```
checked: links 16, anchors 4, paths 51, functions 7, pnpm 70
spike scripts present: True
problems: 0
exit: 0
```

### Feature freeze: `git status --short`

```
 M README.md
 M docs/evidence.md
?? docs/demo-script.md
?? docs/submission-checklist.md
```

(Before this report was written.)

### Secret scan of the whole history

This scan lists file names only and never prints the matched text:

```
$ revs=$(git rev-list --all) && echo "revisions scanned: $(echo "$revs" | wc -l | tr -d ' ')" && for name in 'der-ed25519-private:302e020100300506032b657004220420' 'der-ecdsa-private:3030020100300706052b8104000a04220420' 'pem-private:-----BEGIN [A-Z ]*PRIVATE KEY-----' 'anthropic-key:sk-ant-[A-Za-z0-9_-]{10,}' 'openai-key:sk-(proj-)?[A-Za-z0-9]{20,}' 'supabase-secret:sb_secret_[A-Za-z0-9_-]{8,}' 'jwt:eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}' 'pg-url-with-password:postgres(ql)?://[^:[:space:]/]+:[^<@[:space:]][^@[:space:]]*@' 'key-assignment:(PRIVATE_KEY|OPERATOR_KEY|HOUSE_KEY|POT_KEY|SHARK_KEY|ENCRYPTION_KEY|ADMIN_TOKEN|API_KEY)=[^[:space:]<]{16,}'; do label=${name%%:*}; pat=${name#*:}; hits=$(echo "$revs" | xargs git grep -l -E -e "$pat" 2>/dev/null | sed 's/^[0-9a-f]*://' | sort -u); echo "$label: $( [ -z "$hits" ] && echo 'no matches' || echo "$hits" | tr '\n' ' ')"; done
revisions scanned: 40
der-ed25519-private: docs/reports/phase-0.md docs/reports/phase-1.md docs/reports/phase-2.md docs/reports/phase-3.md docs/reports/phase-4.md scripts/lib/env.test.ts 
der-ecdsa-private: no matches
pem-private: no matches
anthropic-key: no matches
openai-key: no matches
supabase-secret: no matches
jwt: no matches
pg-url-with-password: apps/server/test/config.test.ts apps/server/test/db.test.ts apps/server/test/llm.test.ts apps/server/test/support/db.ts docs/reports/phase-1.md docs/reports/phase-2.md docs/reports/phase-3.md docs/reports/phase-4.md 
key-assignment: no matches
```

The two patterns that matched were classified with the values redacted. The command piped the
matches into an inline Python classifier, shortened here to `<classifier>`, that prints only
lengths and masked values:

```
$ git rev-list --all | xargs git grep -h -o -E -e '302e020100300506032b657004220420[0-9a-fA-F]*' -e 'postgres(ql)?://[^:[:space:]/]+:[^<@[:space:]][^@[:space:]]*@[^/[:space:]"'"'"'`]*' 2>/dev/null | sort -u | python3 -I -c "<classifier>"
DER-ED25519 prefix, then 0 hex chars; distinct hex digits in tail: 0 ; tail looks like (nothing)
DER-ED25519 prefix, then 4 hex chars; distinct hex digits in tail: 4 ; tail looks like ab..cd
PG URL: user=postgres.abcdefghijklmnop password=<10 chars> host=aws-0-eu-central-1.pooler.supabase.com:5432
PG URL: user=postgres password=<10 chars> host=127.0.0.1:5433
PG URL: user=postgres password=<8 chars> host=127.0.0.1:${port}
PG URL: user=postgres password=<8 chars> host=127.0.0.1:5432
```

None of them is a secret:

- **The DER prefix:** it appears alone, or followed by 4 hex characters. An ED25519 key needs 64.
  The bare prefix is the pattern used in earlier reports' search commands, and the 4-character
  case is a fixture in `scripts/lib/env.test.ts`.
- **The Supabase-looking URL:** it is the fixture in `apps/server/test/config.test.ts`, with the
  placeholder project ref `abcdefghijklmnop`. Its password constant contains URL-special
  characters on purpose, to test encoding (checked with the value masked:
  `length 16 ; has URL-special chars (tests encoding): True`).
- **The `127.0.0.1` URLs:** local test databases.

### Tracked files that must never be committed

```
$ echo "tracked forbidden paths (all branches):"; for b in $(git for-each-ref --format='%(refname:short)' refs/heads refs/remotes); do git ls-tree -r --name-only "$b" | grep -E '(^|/)\.env|(^|/)data/|\.db(-|$)|^certs/|\.pem$|\.key$' | grep -v '^\.env\.example$' | sed "s#^#$b: #"; done; echo "(end of list)"; ls -a | grep -E '^\.env' ; git check-ignore -v .env.local certs/x.crt data/x 2>&1 | head -5
tracked forbidden paths (all branches):
(end of list)
.env.example
.gitignore:8:.env*	.env.local
.gitignore:13:certs/	certs/x.crt
.gitignore:10:data/	data/x
```

The `ls -a` line also shows that `.env.local` does not exist on this machine, so every testnet
step stays BLOCKED.

### The public repository

```
$ git remote -v
origin	https://github.com/ysongh/SharkBluff.git (fetch)
origin	https://github.com/ysongh/SharkBluff.git (push)
$ git rev-list --left-right --count origin/dev...dev
0	0
$ curl -s https://api.github.com/repos/ysongh/SharkBluff | python3 -I -c "import json,sys; d=json.load(sys.stdin); print({k:d.get(k) for k in ('visibility','private','default_branch','pushed_at','license')})"
{'visibility': 'public', 'private': False, 'default_branch': 'master', 'pushed_at': '2026-12-05T22:56:33Z', 'license': None}
$ git log master --oneline -1
cd233d7 docs: add AGENTS.md and PRP-shark-bluff.md
$ git merge-base --is-ancestor master dev && echo 'master is an ancestor of dev (fast-forward possible)'
master is an ancestor of dev (fast-forward possible)
```

### Testnet, Sepolia, LLM and deployment commands

None of them ran. They are BLOCKED: there is no `.env.local` (see above), no LLM key and no
deployment account.

## 4. Testnet evidence

None. Nothing was submitted to Hedera testnet or Sepolia in this phase. The same entry is in
`docs/evidence.md`.

## 5. Schema changes

None. No new file in `supabase/migrations/`:

```
$ git status --short supabase/migrations
(exit 0)
```

## 6. Deviations

1. **The feature map has no real transaction IDs.** PRP §3 item 5 and §14 ask for them, but the
   runs are BLOCKED. Each row says _pending_ and names the command that will print its ID. No ID
   was invented.
2. **Additions beyond the README sections in PRP §14:**
   - a links table;
   - "The Shark (the agent)";
   - "AI usage", which ETHGlobal's rules require;
   - two extra feature-map rows (payouts, custodial accounts);
   - `pnpm build` in the Commands table.
3. **The demo's recording round uses `CRASH_DROP_PCT=6`, not the default 8.** This is an
   environment setting, not a code change. With the PRP defaults the Shark alone reaches about
   7.8%, as recorded in Phase 2.
4. **The checklist goes beyond PRP §14:** it adds draft text for the submission form and the
   eligibility checks from ETHGlobal's FAQ.
5. **Phase 4's deployed round is still not done.** "Run one full fast round on the deployed stack"
   is BLOCKED, and Phase 5 went ahead on the owner's "go". It is item 3 of the checklist.

## 7. Search receipts

**The AI usage section's facts.** These come from this project's local Claude Code session log
and from git. The first five lines are the output of `ls *.jsonl | wc -l` and an inline Python
script (not committed), both run in `~/.claude/projects/-Users-yousonghou-Desktop-SharkBluff/`.
The script reads the session log and prints only counts, model names and timestamps:

```
session files: 1
assistant messages by model: {'claude-opus-5-5': 1322}
first user message (UTC): 2026-12-04T02:39:35
AGENTS.md: 7 edits, 2026-12-04T03:23:27 to 2026-12-04T03:23:38 UTC
PRP-shark-bluff.md: 10 edits, 2026-12-04T03:24:04 to 2026-12-04T03:24:22 UTC
$ git log --format='%h %ad %s' --date=iso -- PRP-shark-bluff.md AGENTS.md
cd233d7 2026-12-03 23:07:45 -0500 docs: add AGENTS.md and PRP-shark-bluff.md
$ git log main --format='%h %ad %an %s' --date=iso
b6e6e9e 2026-12-03 23:04:36 -0500 You Song Hou initial: owner spec docs (unmodified)
$ git merge-base main dev || echo 'no common ancestor'
no common ancestor
$ git diff --stat b6e6e9e cd233d7 -- PRP-shark-bluff.md AGENTS.md
 AGENTS.md          | 17 ++++++++++++-----
 PRP-shark-bluff.md | 30 +++++++++++++++++++-----------
 2 files changed, 31 insertions(+), 16 deletions(-)
$ git log --format='%an' | sort | uniq -c
  29 You Song Hou
```

The `b6e6e9e`→`cd233d7` diff changes only database-related text and the rules that go with it:
Supabase Postgres in place of SQLite, migrations, database URL and password rules, and "never drop
a database". That matches the README's description of Claude Code's spec edits.

**"The repository has no images, audio or video":**

```
$ git ls-files | grep -E -i '\.(png|jpe?g|gif|svg|webp|ico|mp3|wav|ogg|mp4|webm|mov)$'
(exit 1)
```

**"The scripted Shark and the bots use no AI":**

```
$ rg -n -i "anthropic|openai|llm" apps/server/src/shark/scripted.ts apps/server/src/bots/
(exit 1)
```

**"The browser imports only types from packages/core":**

```
$ rg -n "from '@shark-bluff/core'" apps/web/src | grep -v 'import type'
(exit 1)
```

The secret scan, the tracked-file check and the migrations check are in sections 3 and 5.

## 8. Risks, open questions, next steps

**Time:** the deadline is Sun Dec 6, 17:00 UTC (PRP §0; confirm it on the dashboard). Phase 5 is
the PRP's last phase. Everything left is runs, deployment, the video and the form, not code.

**Risks:**

1. **ETHGlobal's AI involvement rule.** Claude Code wrote this repository's code and docs. Per the
   FAQ, that may affect eligibility for partner prizes and Finalist. Only you can describe your own
   part: the game design, the spec, the decisions and reviews, and anything you wrote yourself.
   The README has a placeholder for it.
2. **Pre-event work.** Compare the event's start time with the spec commit (`b6e6e9e`, 04:04 UTC
   Dec 4) and the session start (02:39 UTC Dec 4), and with when you first drafted the spec.
3. **No live evidence yet.** None of PRP §3 items 1–5 is proven. The README's feature map is the
   visible gap.
4. **Judges see an almost empty default branch.** `master` holds only the spec until `dev` is
   merged.
5. **Rounds start only by admin.** A judge between rounds earns no points. The checklist offers
   manual rounds or one long round.
6. **Carried over:** the ENSv2 write permission (S5), Sepolia gas, testnet HBAR for joins (20 HBAR
   each), and SSE through Netlify's proxy.

**Open questions:**

1. Scripted or LLM Shark for the demo? The script assumes scripted.
2. How should rounds run during judging?
3. Carried over:
   - which ENSv2 subname model if S5 fails;
   - bots' ENS names;
   - `PAYOUT_TO_BOTS`;
   - `CRASH_DROP_PCT=6` beyond the demo;
   - the Shark's top-up;
   - whether the ENS prize requires ENSv2;
   - OPERATOR funding players;
   - refusing a sell after a price move.

**Next steps** (the checklist has the full list):

1. Fill `.env.local` locally. Then I can run, in order:
   - `pnpm run setup`;
   - `pnpm db:migrate` and `pnpm db:check`;
   - spikes S1–S6;
   - `pnpm ens:setup`;
   - `pnpm check:core-loop`;
   - `pnpm e2e`.

   None of them prints a key.
2. Put the real IDs into `docs/evidence.md` and the README's feature map, and record any VERIFY
   fallback.
3. Deploy, run one full round on the deployed stack, and test the judge flow.
4. Merge `dev` into `master`, record the video, fill in the AI usage section, and submit.
