# Self-assessment links

Open a team member in the personal workspace. Under **Growth → Rating comparison**, choose
**Request self-assessment**, select a quarter and choose **Create link**. The secret appears once.
Copy it before closing. A lost link can be revoked and replaced. The example workspace has no invitations.

An engineer opens the link in a browser without a Span account. Anyone with the link can submit
once within 14 days. Opening it does not use it up. The link does not verify the recipient's identity.
The form shows the quarter and skill rubric. Keep the tab open until submission. Unsubmitted answers
live only in that tab. Leave skills unrated when there is no example.

Select **Rate independently** to enter manager ratings. Save at least one rating with evidence,
then choose **Compare ratings** after the engineer submits. Span imports self-ratings and examples
into the matching quarter and keeps the original manager notes and record links. A quarter with
existing self-ratings cannot receive another submission. If acknowledgment fails after saving, choose
**Finish import** to clear the relay copy without changing the saved comparison.

## Preview on one computer

Start Span normally with `npm run db`, `npm run api` and `npm run dev` in separate terminals.
The API starts a loopback-only preview on port 5190. The API startup script builds the standalone
form. Rebuild it with `npm run build:assessment` after editing the form. Preview links work only
on this computer, so email is disabled. Keep all local Span ports private.

## Invitations across computers

Use one dedicated relay per manager. The relay has a single writer and must run as one process.
Use a separate host with the same [ClickHouse setup](../README.md#run-the-full-app), the Rust
toolchain and Node dependencies. Run commands from the repository root.

1. Generate a random 32-byte key with `openssl rand -hex 32`. Provide it as
   `SPAN_ASSESSMENT_KEY` in the relay and manager API environments. Keep it out of the frontend,
   source control, logs and invitation emails.
2. On the relay host, start ClickHouse and run `npm run assessments`. This runs only the relay
   against the dedicated `span_assessments` database. It uses the password file created by
   `npm run db` and the standalone assets in `backend/target/assessment`.
3. Configure a dedicated HTTPS origin forwarding to the relay at `127.0.0.1:5190`.
   Preserve the Authorization header, disable caching and request body logging, and rate-limit
   public requests. Never forward the workspace API, Vite or ClickHouse. The form reads the
   secret from the URL fragment and presents it as a bearer token.
4. On the manager computer, set `SPAN_ASSESSMENT_URL` to that HTTPS origin without a path
   and restart `npm run api`. Create a new hosted invitation. Old preview links remain local.
5. Enter the recipient address and use **Compose email** to review the draft in a mail app,
   or connect [Gmail](integrations.md#publishing-from-span) and use **Authorize & send**.
   Check Outbox for delivery status if sign-in is interrupted. Never resend uncertain deliveries
   without checking Gmail first.

The relay stores an opaque member reference, quarter, invitation metadata, a hash of the link
secret and submitted answers. The relay operator can read responses. No private workspace notes,
manager ratings or recipient addresses are forwarded to the relay. The local Gmail delivery history
includes the addresses and a message fingerprint. Import acknowledgment hides answers immediately.
ClickHouse removes older versions during background merges. Uncollected responses expire 30 days
after the link deadline. Backups may retain earlier data.

## Verification

Build the UI and release API, start ClickHouse, then run `node tests/assessment-relay.mjs` and
`node tests/assessment-browser.mjs` sequentially. They use a temporary test database and loopback
ports 5188, 5191 and 5289. The browser test uses Brave and simulates Gmail delivery.
