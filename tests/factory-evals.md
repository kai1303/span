# Software Factory prompt evaluations

The active prompt set is `span-factory/v38` in [prompts.rs](../backend/src/factory/prompts.rs).
Span composes the shared rules, stage and mode, enabled permissions, and workspace
preferences at dispatch. Tickets and evidence travel in the turn input. Saved questions use a read-only prompt in the existing thread. On the latest checked Coding visit, a read-only discussion can request an edit via handoff. An explicit `/edit <change>` on that visit skips the discussion turn and resumes the same thread directly in the verified checkout. Ordinary questions and historical visits remain read-only. Existing transcripts without a version stay unversioned.

Factory Profiles save model and effort choices by stage at submission. Testing follows Coding unless pinned. Matching choices share a single turn. Different choices use separate threads, with a read-only Testing agent only for browser checks or diagnosis. Runner checks require no model. Delivery uses its model for follow-up questions. Run `node tests/factory-profiles-browser.mjs` after the production build to exercise each selection in a synthetic workspace. The worker and coordinator must both support protocol 8.

In v38 Custom submissions default to Claude Code Opus for independent Review. Agent settings can select another Claude model or Codex. Each Claude review receives the checked patch, approved scope, and Testing evidence in a fresh read-only process on the executing host. It has no tools or checkout. The host validates the verdict and routes approved repair requests back to the selected Coding model. Questions about a Claude report use a separate read-only Codex discussion. Saved runs keep their reviewer. Use `python3 tests/factory-session.py` with a debug build to exercise the simulated reviewer, disconnection, and failure paths.

Since v37 the default implementation uses a single Astra 6.3 High turn for edits, run_checks, browser evidence and permitted test repairs. Factory checks isolated snapshots and compares the final patch with the checked tree before independent Review. A Review finding starts a new implementation turn. Time is recorded by visit and the combined receipt belongs to Coding.

Saved v36 runs share one GPT-6.3-Astra High thread for Coding, Testing and repairs. Coding writes only to its isolated checkout. Testing receives independent runner evidence, a read-only snapshot and browser permissions. Automatic checks use no model. Review has a separate thread, profile and verdict. Existing runs retain their original thread layout.

In v35, malformed arguments to permitted tools get a correction in the same turn. They consume the call budget. Coding and Review can reference earlier reads even when unchanged lines move. Coding accepts `/guide <workflow hint>` for operational steering. Explicit edits and ambiguous instructions retain file protection. The coordinator checks selected remote skills before creating a branch and returns to the saved approval if discovery fails. Testing scrolls to the asserted content and checks it remains in frame. Run `node --test tests/factory-recording-viewport.mjs` for offline recording checks.

For Autonomous verification, Intake checks explicit task edits against the pinned repository inventory before analysis. One correction may revise the tasks. A persistent conflict reopens a design question without offering approval.

Codex Review has its own range cache and may batch up to five reads. The reviewFocus input links changed paths to approved tasks and requirements, lists changed declarations, identifies passing test labels and summarizes previous findings and later edits. Review checks these hints against the actual diff and Testing evidence. With protected paths, Review identifies proposed repair targets. A conflict or unknown target waits for human input before Coding. The post-edit guard remains active.

New Coding threads receive a bounded map of files inspected in Intake and mentioned in the approved scope. Symbol locations come from the current checkout. Coding’s optional source tool compares requested lines within a turn and supports an explicit refresh. Coding can group up to five independent ranges in one read_file call using also. Each entry has its own range, refresh flag and result. Deferred excerpts stay out of the read history. Native shell output is outside this comparison. Discussions retain their read-only catalog.

Coding works through the approved implementation in a single writable turn when possible. Its final reply starts verification. It resumes its own thread for repairs. For an explicit multiline edit, use `Apply these changes:` or `Request changes:` on a line by itself followed by the request. The Testing rerun button and `/retest` go directly to fresh checks. Questions still use the read-only discussion. These shortcuts require the latest visit and an eligible candidate.

Factory sends the current edit once and retains earlier constraints and protected paths. Intake gets the check plan, initial Coding gets required check IDs, and Testing gets candidate evidence. Knowledge instructions accompany an actual briefing. Parallel failures share one repair request. The original runner details remain in Testing. A pinned build or suite may satisfy a regression check only with current runner proof. Consecutive explicit recording retries may reuse passing commands including standalone typechecks on an identical tree, plan and worker fingerprint. Each copy references its original execution. A missing fingerprint forces fresh execution. Preview builds and recordings stay fresh.
Testing owns browser planning and recording. Its agent inspects the finished UI, then submits
one flow to Playwright. An eligible recording retry can reuse Testing’s steps on the same tree. Review independently checks the patch against the requirements.
Delivery builds notes from the approved evidence without opening another agent session.

Spec Kit assigns test authoring to Coding and separate `[Testing]` checklist items to Testing.
Span passes the approved verification IDs and descriptions to Testing on every candidate.
A pending verification item can leave Coding, but passing requires evidence from the selected checks.

Testing and Review receive the original ticket, the user's Coding edits and live directions.
Each repair must quote a requirement from the pinned ticket or approved specification.
After a user edit, automatic repairs cannot change the affected files or tests.
A manual continuation can update a protected file for the specific edit requested by the user.
The file stays protected from subsequent automatic repairs. The browser
fixture retries verification after a restart, simulates an attempted rollback, checks that
approval is blocked, then resumes Coding and verifies an explicit replacement.

The Intake conversation uses Codex tool calls. Discussion and committed-source discovery leave the board unchanged.
Every validated draft or task turn publishes its own short explanation in the conversation.
The displayed reply stays with its completion time across reloads. It is excluded from implementation documents.
Agreement on a conversational proposal can prepare the design and checklist in one visible turn.
The simulated App Server checks the exact native skill input and catalog permissions.
New designs run Specify and Clarify before Plan. An unresolved choice saves the specification
without a technical plan. Checklist evaluates requirements. After agreement,
Tasks and Analyze run separately. Only a consistent result can unlock task review.
An exact answer to the sole open question resumes at Clarify. A settled revision
can skip Clarify. A task-only revision requires agreement, unchanged research
and specification, an existing plan and no open questions to reuse that plan.
Analyze still checks the regenerated tasks.
Agreement on an existing draft appends tasks and analysis while retaining its design version.
Open questions defer tasks. Only explicit execution approval can start the parallel agents.
Run `SPAN_QA_INTAKE_AGREEMENT=1 node tests/factory-browser.mjs` for the focused simulated
proposal, follow-up, acceptance, revision and reload scenario. It stops at task review.

The Spec Kit fixture holds both simulated sessions open until the browser observes both dots.
It checks both completion orders, cancellation during planning, separate working directories,
and reuse of the original test plan after test and review repairs. The active time metric sums
individual turns, including overlapping work.

## Repeat a baseline

Run from the repository root with the local test ClickHouse server and Brave available.
The browser suite uses a disposable Git checkout, isolated test databases and a simulated
Codex App Server. Leave ports 5188 and 5378 free. Run samples sequentially.

```sh
cargo test --manifest-path backend/Cargo.toml factory::
node --test tests/factory-evals.test.mjs
cargo build --release --manifest-path backend/Cargo.toml
npm run build
results=$(mktemp -d)
for sample in 1 2 3; do
  mkdir "$results/$sample"
  SPAN_QA_DIR="$results/$sample" node tests/factory-browser.mjs || exit 1
done
printf '%s\n' "$results"
```

Set `SPAN_QA_VIDEO` to an absolute WebM filename to record the main Factory page from start to finish.
The Testing turn calls the real `run_playwright` driver on a synthetic static checklist. The driver starts
a private offline Chromium context (Brave fallback) with Playwright video capture. It uses the local
Playwright FFmpeg binary. If needed, run `npx playwright install chromium ffmpeg` in the Span checkout.
The fixture first uses an incompatible value assertion on a button. It corrects that assertion and
checks that the complete 19-step replay passes before copying the recording to `SPAN_QA_DIR/testing.webm`.
Delivery runs locally from approved evidence. Provider retry scenarios apply only to earlier versions.
During regular use, the tool result gives the path to the WebM in the system temporary directory.
The OS may remove it. Copy evidence you want to retain. Server-rendered apps and services are unsupported.

Each sample writes `factory-evaluations.json` and screenshots. Compare with the same
fixtures and tool settings. Keep changes to one instruction or tool at a time. Bump
the version in the prompt module, contract tests and scorer when changing the
agreements. Retain earlier results separately.

Testing reports runner results directly in chat for initial checks and reruns. Check that the reply gives the observed outcome, available counts and coverage. A patch-only run must say that runtime tests did not run. Failures should explain the first actionable problem. Output and recordings stay attached to the corresponding reply.

## What a pass means

- An ambiguous ticket stops for clarification before Coding.
- An approved revision goes through the native checklist, a failing test, a review
  finding, two repairs that fork the preceding Coding thread, and human-approved local delivery.
- A direct patch-only run reaches Review. After an API restart the browser reopens the same Coding thread, asks a question, requests an edit and steers the live turn. The changed patch returns through the same Testing and Review threads. A missing thread leaves the checked patch intact.

The Rust tests also exercise disabled tools, conflicting decisions, stale evidence,
environment failures and the shared repair limit. The scorer checks version, terminal
state, branch creation, expected files, repair path, clarification and completed turns.
The browser assertions check the actual patch, branch contents and original checkout.

Time is the sum of recorded turn durations, excluding time waiting for approval.
Tool counts include recorded host checks. Human requests count clarification rounds
and explicit requests for help. Cumulative tokens are counted once per thread at its latest recorded turn. Missing usage there yields `null`. Browser fixture token counts are synthetic.

These results verify orchestration and the instructions sent to the adapter.
They do not measure live model judgment, speed or cost.
