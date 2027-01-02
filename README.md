# Alcove

An unofficial custom frontend for the [T3 Code](https://t3.codes) desktop app, with the design of [refurnish](https://github.com/maria-rcks/refurnish) by Maria. Your threads, agents and settings stay as they are.

Alcove is based on T3 Code's source code, but it is not affiliated with, endorsed by or maintained by T3 Tools, Inc.

## What Alcove adds

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/alcove-dark.webp">
  <img src="docs/alcove-light.webp" alt="Three chats in one window, each with its own tabs. Under the sidebar, a card shows what is left of each limit for two accounts.">
</picture>

Alcove sits directly on a nightly version of T3 Code. One commit on top of that version holds the design of [refurnish](https://github.com/maria-rcks/refurnish) by Maria, and the changes below come after that. This way Alcove can take new versions of T3 Code without waiting for refurnish, and new design work from refurnish when there is some. Each version is made and tested for the nightly it sits on, so use it with that version of the app. On 2 January 2027 that is `0.1.19-nightly.20270102.7157`. Everything from [About refurnish](#about-refurnish) on is Maria's README, so `main` there means the branch in Maria's repository.

**Tabs**

- Chats, terminals and side panel views open as tabs. Use the **+** button, or **Open > New tab** in a chat's menu.
- Drag tabs to reorder them. Drag a chat from the sidebar onto the tabs to open it there.
- A click on a chat opens it in a preview tab, with its title in italics, and the next chat you click takes its place. Double-click the chat or its tab to keep it. Sending a prompt, answering an approval or a question, pinning, moving or splitting keeps it too.
- Double-clicking a chat in the sidebar no longer renames it. Use F2 or **Rename…** in its menu.
- Settling a chat closes its tab. If it is the chat on screen, the tab closes when you leave it. Pinned tabs stay, and so does a settled chat that you open again.
- **Pin tab** in a tab's menu keeps it first.
- Cmd+T opens the **+** menu of the tabs, also from a terminal or with the side panel open. Press Enter for a new chat.
- Ctrl+1 to Ctrl+9 go to a tab by its place. Hold Ctrl to see the numbers.
- Cmd+W closes the side panel tab, then the chat's tab. Cmd+Shift+T brings it back.

**Up to four chats in one window**

- **Split right** and **Split down** in the same menu put a chat next to the one you are using. Split again for three in a row, one beside two, or a 2x2 grid.
- You can also drag a tab to any edge of a chat to split there, or to the middle of a chat to add it to its tabs.
- The **Focus this chat** button, or Ctrl+0, fills the window with one chat. The others stay as they are behind it, and the same button or key brings them back.
- Each split has its own tabs, side panel, terminal and thread details. A click on a tab changes only its own split. The open tab of a split you are not using is dimmed.
- Drag the line between two chats to resize them, and double-click it to make them equal.
- The sidebar, the shortcuts and your typing go to the split you used last. A chat that is already open is shown in its own split, and its terminals move with it.
- Closing the last tab of a split closes the split. **Close split** hands its tabs to the chat next to it.
- In a narrow split, an open side panel takes the place of the chat until you close it. With only two chats side by side, the second one moves below instead.

**Two side chats at once**

- Drag a side chat's tab to the lower part of the side panel, or right-click it and choose **Move to bottom**. The panel splits into a top and a bottom half, and each half has its own tabs. With three side chats, two share one half.
- Drag a tab to the other half to move it, or use **Move to top** and **Move to bottom**. Drag the line between the halves to resize them, and double-click it to make them equal.
- Typing, paste and shortcuts go to the side chat you used last. The open tab of the other half is dimmed.
- A half closes with its last tab. Each main chat remembers its own split.
- Only side chats go to the bottom. Terminals, diffs, files and browser pages stay in the top half.
- In a low window there is no room for two, so the panel shows one side chat at a time, with all tabs in one row. The split comes back when there is room.

**Usage limits**

- The sidebar shows limits under Settled, in place of the limit warning. With several accounts, the row shows the one with the most left. Hover over it to see what is left and when it resets for every account. If an account is on pace to run out before its reset, the card also shows about when.
- Thread details show Session and Weekly as filled tiles under the provider icon and account name. Click the name to fold them.
- Context in thread details is one row again, as in T3 Code: a bar and the tokens, such as 84k / 200k. Hover over it for the rest. It is always the last row.
- The Usage page has a card for each provider with both windows, and fits the limits, the spend and the chart on one screen.

**Sidebar**

- Working is listed above Idle.
- Snoozed and Settled stay at the bottom of the list while the chats above them scroll. When one is open, its heading stays at the top while you scroll through its chats.
- Section headings stand out: bold, with a line and more room above. Needs you is amber and Working is blue. A folded section is a quiet title without the line.
- Settled chats are grouped by the day you settled them: Today, Yesterday, This week, then by month.

**A chat's menu**

- It is shorter. **Open**, **Copy** and **Move** hold the new tab, splits and pop-out window, the things to copy, and the moves to another project or machine.
- With captains on, it also has **Make captain** and **Move to** a captain. Captains themselves are part of T3 Code, which hides the setting: type `i love slop` in the search box of Settings, then turn on **Labs > T3 Captains**.

**New thread in…**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/alcove-projects-dark.webp">
  <img src="docs/alcove-projects-light.webp" alt="The project list: pinned projects as pills at the top, then the other projects under the name of each machine." width="620">
</picture>

- Pinned projects are pills at the top, up to three to a row, each with its machine's name. Drag a pill to change the order, which is kept on this machine only. Cmd+Shift+P, or the pin on a row, moves a project there or back at once.
- The other projects are grouped by machine, one line each, with the folder on the right. The machine of the open chat is first, then the one you are on. The heading stays at the top while you scroll. Click it to fold that machine's projects, which stay folded until you click again. A search looks in folded machines too.
- Cmd+1 to Cmd+9 follow the order on screen. Type a machine's name to see only its projects, pinned ones included.

**Model menu**

- The clock icon lists the models you used last, from every account. The one in use is first.
- Point at a model to see its effort levels as bars. Click a bar to pick the model at that level. Click the name to pick only the model.

**Chat**

- Tables sit in a frame, with the copy button in the header.
- An approval opens by itself above the message box, with **Decline** and **Approve** ready. An approval from a side chat looks the same, names the chat, and has a button that opens it.
- The box behind **Edit from here** is shorter. Undoing file changes is a checkbox that starts off.

**Colours**

- Switches, main buttons, the send button and focus use the theme's accent, which is blue by default as in T3 Code. Settings keep refurnish's layout without boxes.

**Claude theme**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/alcove-claude-dark.webp">
  <img src="docs/alcove-claude-light.webp" alt="The same window in the Claude theme, with warm greys and a clay accent.">
</picture>

- The [Claude theme](https://t3themes.com/themes/claude) by timvdhoorn is built in, light and dark. Turn it on in **Settings > Appearance**, and pick another theme there to turn it off.
- It changes colours only. If your machine's T3 Code themes folder has its own `claude.json`, that one is used.

**Message box**

- It grows to 40% of the window height, up to 24 rem, before it scrolls. Two chats one above the other keep a smaller limit.
- In a new chat, the message box no longer has a hard line under the text. It shades the same way as in other chats.
- In a side chat, the row under the text shows how full its context is, with a **Compact** button. A side chat has its own context, apart from the main chat's. If the project has a branch, its name comes next.

## Credits

| Project                                                                                                                | What Alcove takes from it                                                     |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [refurnish](https://github.com/maria-rcks/refurnish) by Maria                                                          | The design that everything here is built on                                   |
| [T3 Code](https://github.com/pingdotgg/t3code) by T3 Tools, Inc.                                                       | The app and the web interface that Alcove sits on                             |
| [Keshav's custom frontend](https://github.com/keshav-exe/t3code-custom-frontend)                                       | The settled days, recent models, edit box, table frame and taller message box |
| [Better T3](https://github.com/paolo-auletta/better-t3) and [T3 Usage Card](https://github.com/augiefra/t3-usage-card) | The idea for the run-out time                                                 |
| [Deepusleepy's model picker](https://github.com/Deepusleepy/t3code/tree/feat/model-picker-redesign)                    | The idea for the effort bars                                                  |
| [Claude theme](https://t3themes.com/themes/claude) by timvdhoorn                                                       | The Claude theme                                                              |

[THIRD-PARTY.md](THIRD-PARTY.md) names the code that was adapted, with its licenses.

## Build Alcove

The steps under [Install](#install) install refurnish, without the changes above. To build Alcove, use the Node version in `package.json`, install [pnpm](https://pnpm.io/installation), then run:

```sh
git clone --filter=blob:none https://github.com/dakshayahuja/alcove.git
cd alcove
pnpm install --frozen-lockfile
cd apps/web && pnpm exec vp build
```

Then choose **View > Use Custom Frontend…** in T3 Code and pick `apps/web/dist`. The warning under [Install](#install) applies to this version too.

To update, run this in the clone, then install and build again as above. `git pull` does not work here, because each update puts our changes on top of a new T3 Code and so rewrites `main`. The second command discards your own changes in the clone.

```sh
git fetch origin
git reset --hard origin/main
```

To stop using Alcove, choose **View > Restore Bundled Frontend**.

## About refurnish

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/app-dark.webp">
  <img src="docs/app-light.webp" alt="A thread in refurnish. The sidebar groups threads into Needs you and Working, and a card beside the chat shows the branch, the changes and how much of each limit is left.">
</picture>

<!-- video: when it is ready, drag the mp4 into this file in GitHub's web editor and leave the link it makes alone on this line -->

## What is different

T3 Code's own interface is on the left, refurnish on the right.

**Approvals, questions and secrets wait right above the composer.**

![Left: the approval is a card in the middle of the chat. Right: it sits directly above the composer.](docs/approval.webp)

**Each row in the sidebar says what the thread is waiting for.**

![Left: a row says Approval. Right: the row shows the command that needs approval, and the one below shows the question.](docs/sidebar.webp)

**The details card shows what is left of your session, your week and the context.**

![Left: the card has a row for Finder and one for scripts. Right: Finder is a button, and session, weekly and context limits have rows.](docs/details.webp)

**An error shows up once.**

![Left: the same error is in the chat and in a notice that covers the message. Right: it is only in the chat.](docs/error.webp)

Also:

- Working threads stay in view instead of starting folded away.
- Settings open beside your threads, not over them.
- The side panel lists only what you can open right now, and the button that opens it stays put.

## Install

> [!NOTE]
> These steps install refurnish, not Alcove. To build Alcove, see [Build Alcove](#build-alcove).

> [!WARNING]
> A custom frontend has full access to your T3 Code desktop app. It can read your conversations and projects, use your connected environments and run commands with your permissions. This one is experimental, and every update can change its code. The source is in this repository. Only install it if you trust the person behind it.

You need the Nightly version of [T3 Code](https://t3.codes/download).

1. Download the installer and read it.

   ```sh
   curl -fsSL -o classic-update.sh https://mariasupersecretnewcustomfrontendt3codeexperiment.pages.dev/update.sh
   less classic-update.sh
   ```

2. Run it. It puts everything in `~/.local/share/classic-frontend`.

   ```sh
   bash classic-update.sh
   ```

3. In T3 Code, choose **View > Use Custom Frontend…**, paste `~/.local/share/classic-frontend` and choose **Trust and Use**. On Linux and Windows, Alt shows the menu.

Or give your coding agent this. It asks you before it installs anything.

```text
Set this up for me: https://mariasupersecretnewcustomfrontendt3codeexperiment.pages.dev/llms.txt
```

## Update

> [!NOTE]
> This updates refurnish. Do not run it on a folder that holds Alcove: it replaces the build with refurnish. To update Alcove, see [Build Alcove](#build-alcove).

```sh
bash ~/.local/share/classic-frontend/.classic/update.sh
```

Add `--install-schedule` to check at login and once a day, and `--remove-schedule` to stop. The app reloads by itself after an update.

## Go back

**View > Restore Bundled Frontend** brings T3 Code's own interface back, even if this one is stuck.

The update command above also takes `--rollback` for the previous version and `--uninstall` to remove everything.

## Platforms

|         |                                                                                          |
| ------- | ---------------------------------------------------------------------------------------- |
| macOS   | Supported                                                                                |
| Linux   | Works. The installer can't read your T3 Code version, so check that you have the Nightly |
| Windows | Untested. The installer may run in Git Bash, without the daily check                     |

## Source

`main` is the source of the latest published version, with T3 Code's full history underneath. refurnish lives in [`apps/web`](apps/web). The other folders are T3 Code, and their docs describe T3 Code.

To build your own, install [Vite+](https://viteplus.dev/guide/), then:

```sh
git clone --filter=blob:none https://github.com/maria-rcks/refurnish.git
cd refurnish
vp install
cd apps/web
vp build
```

Choose **View > Use Custom Frontend…** in T3 Code and pick the `apps/web/dist` folder.

If you publish your own version, give it its own name and logo. T3 Code's name and logo belong to T3 Tools, Inc. and are not covered by the MIT license. See the [trademark policy](TRADEMARK.md).

## Report a problem

> [!NOTE]
> These links go to Maria. Use them only for a problem that refurnish has too, not for the changes under [What Alcove adds](#what-alcove-adds).

[Report a bug](https://github.com/maria-rcks/refurnish/issues/new?template=bug.yml) or [share an idea](https://github.com/maria-rcks/refurnish/issues/new?template=idea.yml).

If a bug is still there after **View > Restore Bundled Frontend**, it belongs to [T3 Code](https://github.com/pingdotgg/t3code/issues).

## License

[MIT](LICENSE). [THIRD-PARTY.md](THIRD-PARTY.md) names what comes from others.
