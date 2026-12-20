/**
 * Help text for every command, in one place so it reads as one voice and matches
 * macnoc.com/docs/cli. Plain text, 80 columns, no colours.
 */

import { VERSION } from "./version.ts";

export const HELP: Record<string, string> = {
  main: `macnoc ${VERSION}: push notifications and approvals from your terminal

Usage: npx macnoc <command> [options]

Sign in
  login              Sign in through the browser
  logout             Sign out on this computer
  whoami             Show the account and team the CLI acts for
  team               List your teams, or switch with: team use <slug>

\\ping
  ping <title>       Send a push to your phone
  ping ask <title>   Ask for an approval (add --wait to wait for the answer)
  ping wait <id>     Wait for an approval asked earlier
  channels           List channels, or create one

API keys
  keys               List, create or revoke API keys

Commands that print data take --json for machine-readable output; all take --help.
MACNOC_API_KEY, when set, is used instead of the login (CI, servers).
Docs: https://macnoc.com/docs/cli/`,

  login: `Usage: macnoc login [--no-browser]

Opens app.macnoc.com/device with a code. Sign in there and tap Approve; this
computer gets its own session, which you can see and revoke on the Account
page of the dashboard, under Signed-in sessions.

  --no-browser   Only print the link, for a machine without a browser`,

  logout: `Usage: macnoc logout

Ends this computer's session on the server and forgets it here. An API key in
MACNOC_API_KEY is not affected.`,

  whoami: `Usage: macnoc whoami [--json]

Shows who the CLI acts for: the signed-in account and team, or the API key in
MACNOC_API_KEY.`,

  team: `Usage: macnoc team [--json]
       macnoc team use <slug>

Lists the teams you're in; * marks the one this login acts in. \`team use\`
switches this computer's session to another team, by slug or name. The next
\`macnoc login\` opens in the team you used last. An API key in MACNOC_API_KEY
belongs to one team and can't switch.`,

  ping: `Usage: macnoc ping <title> [options]

Sends a push to everyone in the channel. Quotes around the title are optional.
Use "-" as the title, or pipe text in, to read it from stdin: the first line
becomes the title and the whole text the body.

  -m, --message <text>      Body under the title ("-" reads stdin)
  -c, --channel <slug>      Channel (default: your first channel)
  -p, --priority <level>    low, normal, high or critical (default normal)
      --markdown            The body is Markdown
      --url <url>           Opened when the push is tapped
      --dedupe <key>        Drop repeats with this key for 10 minutes
      --json                Print the sent message as JSON

Examples:
  npx macnoc ping "Deploy finished"
  ./backup.sh || npx macnoc ping "Backup failed" -p high -c backups
  tail -20 build.log | npx macnoc ping "Build failed" -m -`,

  ask: `Usage: macnoc ping ask <title> [options]

Asks the channel's members to approve something. They answer in the app or
the dashboard. With --wait the command blocks until someone answers, prints
the chosen option id on stdout and exits 0 when approved, 1 when not.
Ctrl-C while waiting cancels the approval.

  -m, --message <text>      More detail under the title ("-" reads stdin)
  -c, --channel <slug>      Channel (default: your first channel)
  -o, --option <id=label>   A custom answer, 2 to 4 times. The ids approve and
                            deny give that kind (default: Approve and Deny)
      --timeout <duration>  How long to wait for an answer: 30s to 24h (10m)
      --on-timeout <id>     The answer if nobody answers (default: deny)
      --biometric           Answering needs Face ID or a fingerprint
  -p, --priority <level>    low, normal, high or critical (default high)
      --markdown            The message is Markdown
      --url <url>           A link shown with the question
      --wait                Wait for the answer
      --json                Print the approval as JSON

Exit codes with --wait: 0 approved, 1 denied, timed out or canceled,
2 wrong usage, 3 couldn't ask (login, network or API error).

Examples:
  npx macnoc ping ask "Run 2 migrations on production?" --wait && npm run migrate
  npx macnoc ping ask "Which release?" -o v2="Ship v2" -o v1="Keep v1" --on-timeout v1 --wait`,

  wait: `Usage: macnoc ping wait <approval-id> [--json]

Waits for an approval asked earlier with \`macnoc ping ask\`. Same output and exit
codes as \`ask --wait\`. Ctrl-C stops waiting and leaves the approval open.`,

  channels: `Usage: macnoc channels [--json]
       macnoc channels create <name> [--slug <slug>] [--private] [--json]

Lists the team's channels, or creates one. A private channel's pushes say only
"New message in \\channel", so the text stays off lock screens. You read it in
the app.`,

  keys: `Usage: macnoc keys [--json]
       macnoc keys create <name> [--scope <scope>]... [--test] [--json]
       macnoc keys revoke <id or name> [--yes]

Lists, creates or revokes API keys. Needs \`macnoc login\` (an API key can't
manage keys). A new key is printed once on stdout: store it right away.

Scopes: ping:send, ping:approve, ping:read (the default three) and ping:manage.`,
};
