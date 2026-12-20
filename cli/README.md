# macnoc

The command line for [Macnoc](https://macnoc.com). It sends push notifications to your
phone and asks you for approvals from your terminal, shell scripts, CI jobs and AI agents,
with [\ping](https://macnoc.com/ping/).

```bash
npx macnoc login
npx macnoc ping "Deploy finished"
npx macnoc ping ask "Run 2 migrations on production?" --wait && npm run migrate
```

`ping ask --wait` exits with 0 only when someone approves. A denial, a timeout or an error
all stop whatever comes after `&&`, so it's safe to put in front of any command.

## Install

You need Node.js 20 or newer. `npx macnoc` runs the CLI without installing anything. To
have `macnoc` on your path, install it globally:

```bash
npm install -g macnoc
```

The package is one readable JavaScript file with no dependencies. The examples below
write `macnoc` for short.

## Signing in

```bash
macnoc login
```

`login` shows a code and opens app.macnoc.com in your browser. Check that the page shows
the same code, sign in and approve. The CLI then has its own session, which you'll find on
the Account page of the dashboard under Signed-in sessions, and can revoke there.

No account yet? The same page makes one. A new team has no channel, so `login` ends by
pointing you at the dashboard's setup (a channel, then your phone), or make a channel here
with `macnoc channels create Deploys`.

| Command | What it does |
| --- | --- |
| `macnoc login` | Signs in through the browser. |
| `macnoc login --no-browser` | Only prints the link, for a machine without a browser. Open it on any other device. |
| `macnoc whoami [--json]` | Shows who the CLI acts for: your email, team and role, or the API key's prefix. |
| `macnoc logout` | Ends this computer's session on the server and forgets it here. |

The session is stored in `auth.json`, readable only by you, in `~/.config/macnoc` on macOS
and Linux (`$XDG_CONFIG_HOME/macnoc` when that's set) and in `%APPDATA%\macnoc` on Windows.

### CI, servers and agents

Set `MACNOC_API_KEY` to an [API key](https://macnoc.com/docs/#api-keys) instead of signing
in. When it's set, it wins over the stored login.

```bash
export MACNOC_API_KEY=mk_live_...
macnoc ping "Nightly backup finished" -c backups
```

| Variable | What it does |
| --- | --- |
| `MACNOC_API_KEY` | The API key to use instead of the login. |
| `MACNOC_CONFIG_DIR` | The folder for `auth.json`, instead of the defaults above. |
| `MACNOC_API_URL` | Another API address, such as a local one. It must use `https://`, or `http://` on localhost. |
| `MACNOC_DEBUG` | When set, an unexpected error prints its stack trace too. |

## ping

```bash
macnoc ping <title> [options]
```

Sends a push to everyone in the channel. Quotes around the title are optional.

| Option | What it does |
| --- | --- |
| `-m`, `--message <text>` | The body under the title. `-` reads it from stdin. |
| `-c`, `--channel <slug>` | The channel. Default: your team's first channel. |
| `-p`, `--priority <level>` | `low`, `normal`, `high` or `critical`. Default `normal`. |
| `--markdown` | The body is Markdown. |
| `--url <url>` | An `http://` or `https://` link, opened when the push is tapped. |
| `--dedupe <key>` | Drops repeats with this key for 10 minutes. |
| `--json` | Prints the sent message as JSON on stdout. |

With `-` as the title, or with text piped in and no title, the text comes from stdin: the
first line becomes the title and the whole text the body. Titles can be up to 250
characters and bodies up to 4,000.

```bash
./backup.sh || macnoc ping "Backup failed" -p high -c backups
tail -20 build.log | macnoc ping "Build failed" -m -
git log -1 --format=%s | macnoc ping
```

A title that starts with a dash goes after `--`, as in `macnoc ping -- "-1 tests failed"`.

## ping ask

```bash
macnoc ping ask <title> [options]
```

Asks the channel's members to approve something. They answer in the Macnoc app or the
dashboard.

| Option | What it does |
| --- | --- |
| `-m`, `--message <text>` | More detail under the question. `-` reads it from stdin. |
| `-c`, `--channel <slug>` | The channel. Default: your team's first channel. |
| `-o`, `--option <id=label>` | A custom answer, given 2 to 4 times. Default: Approve and Deny. |
| `--timeout <duration>` | How long people have to answer, like `90s`, `10m` or `1h30m`, from 30 seconds to 24 hours. Default `10m`. |
| `--on-timeout <id>` | The answer that applies if nobody answers. Default: the `deny` option. |
| `--biometric` | Answering needs Face ID or a fingerprint in the app. |
| `-p`, `--priority <level>` | `low`, `normal`, `high` or `critical`. Default `high`. |
| `--markdown` | The message is Markdown. |
| `--url <url>` | A link shown with the question. |
| `--wait` | Waits for the answer (see below). |
| `--json` | Prints the approval as JSON on stdout. |

An option id uses lowercase letters, digits, `-` and `_`, and its label can be up to 40
characters. `-o later` on its own gets the label "Later". The ids `approve` and `deny` make
an option count as approving or denying; any other id is a neutral answer. With custom
options, `--on-timeout` has to name one of them, and you need it when none of them is
`deny`.

Without `--wait`, the command prints the approval's id on stdout and exits, and you pick
the answer up later with `macnoc ping wait`.

With `--wait`, it blocks until someone answers or the time runs out, says how it ended on
stderr, and exits with 0 only for an approving answer. When stdout isn't a terminal, it
also prints the chosen option's id there, so a script can branch on custom answers:

```bash
macnoc ping ask "Run 2 migrations on production?" --wait && npm run migrate

choice=$(macnoc ping ask "Which release?" -o v2="Ship v2" -o v1="Keep v1" --on-timeout v1 --wait)
```

If the network drops while it waits, it keeps trying until two minutes after the approval
would have timed out. Ctrl-C while waiting withdraws the question, so nobody gets asked
about something no one is waiting for any more.

## ping wait

```bash
macnoc ping wait <approval-id> [--json]
```

Waits for an approval asked earlier with `ping ask`, with the same output and exit codes as
`ask --wait`. Ctrl-C stops waiting and leaves the approval open.

```bash
id=$(macnoc ping ask "Merge the release branch?")
# ... other work ...
macnoc ping wait "$id" && git merge release
```

## channels

```bash
macnoc channels [--json]
macnoc channels create <name> [--slug <slug>] [--private] [--description <text>] [--json]
```

`channels` (or `channels list`) lists the team's channels with their member counts and
marks the default one, which `ping` and `ping ask` use when you leave out `--channel`.

`channels create` makes a channel. The slug comes from the name unless you pass `--slug`:
1 to 40 lowercase letters, digits and dashes. `--private` makes a private channel, whose
pushes say only "New message in \channel", so the text stays off lock screens and you read
it in the app. Creating channels with an API key needs the `ping:manage` scope.

## keys

```bash
macnoc keys [--json]
macnoc keys create <name> [--scope <scope>]... [--test] [--json]
macnoc keys revoke <id or name> [--yes]
```

Lists, creates and revokes API keys. These commands need `macnoc login` as a team owner or
admin, because an API key can't manage keys.

`keys create` prints the new key on stdout, alone on its line and only once, so you can
pipe it straight into a secret store. Repeat `--scope` for each scope you want:
`ping:send`, `ping:approve`, `ping:read` or `ping:manage`. Without it the key gets
`ping:send`, `ping:approve` and `ping:read`. `--test` makes an `mk_test_` key instead of
`mk_live_` (it's only a label: test keys send real notifications too).

`keys revoke` asks before it revokes, unless you add `--yes` (or `-y`). Without a terminal
to ask in, `--yes` is required.

## Output and exit codes

Results that scripts read (an approval id, the chosen option, a new key, `--json` output)
go to stdout. Everything meant for people goes to stderr, so output can be piped.
`macnoc <command> --help` shows a command's help, `macnoc help` the overview and
`macnoc --version` the version.

| Code | Means |
| --- | --- |
| `0` | Done, or the approval got an approving answer. |
| `1` | The approval was denied, got a neutral answer, timed out without approval or was canceled. |
| `2` | The command line was wrong, like an unknown option or a missing title. |
| `3` | It couldn't be done: not signed in, a network problem, or the API refused. |
| `130` | Stopped with Ctrl-C. |

When Macnoc's API is down, our edge holds sends for up to 24 hours. `ping` then exits with
0, because the push still goes out once the API is back. `ping ask` exits with 3, because a
held question has no id yet to print or wait for.

## More

- Full reference: [macnoc.com/docs/cli](https://macnoc.com/docs/cli/)
- From TypeScript or JavaScript: [@macnoc/sdk](https://www.npmjs.com/package/@macnoc/sdk)
- The HTTP API: [macnoc.com/docs/api](https://macnoc.com/docs/api/)
- Questions and bug reports: hello@macnoc.com

Macnoc stores your account, messages and approvals in the EU (Frankfurt). The
[privacy policy](https://macnoc.com/legal/privacy/) has the details.

## License

MIT. `macnoc.mjs` bundles [openapi-fetch](https://openapi-ts.dev), whose MIT license is in
`THIRD-PARTY-NOTICES.txt`.
