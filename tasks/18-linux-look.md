# Task 18: the Linux expert, first level: look and diagnose

Board item: "Linux expert". Design: `docs/09-domains.md`, "The Linux expert", and `docs/12-roadmap-validation.md`,
phase 3. This task builds only the first level, **Look**: read-only diagnosis that changes nothing. It is useful
from the first day. Later tasks add files with undo, then routine repairs.

## 1. The look catalogue

`apps/api/src/system/system-look.ts`: a fixed catalogue of read-only looks. The model chooses a look by id;
it never writes a command. Each look runs one or more exact argument lists with `execFile` (never a shell),
`env` limited to `PATH=/usr/bin:/bin:/usr/sbin:/sbin` and `LANG=C.UTF-8`, a 10 second timeout per command, a
256 KB buffer, and the combined text cut to 12,000 characters with a note when cut.

| Look       | Commands                                                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `overview` | `uname -srm`, `uptime`; plus `/etc/os-release` read with `fs` (NAME, VERSION only)                                                             |
| `disk`     | `df -h --output=source,fstype,size,used,avail,pcent,target -x tmpfs -x devtmpfs -x squashfs -x overlay`, `lsblk -o NAME,SIZE,TYPE,MOUNTPOINTS` |
| `memory`   | `free -h`, `swapon --show`                                                                                                                     |
| `busy`     | `ps -eo pid,comm,%cpu,%mem --sort=-%cpu`, first 15 lines kept in code                                                                          |
| `services` | `systemctl --failed --no-pager --plain`, `systemctl --user --failed --no-pager --plain`                                                        |
| `errors`   | `journalctl -p err -b --no-pager -n 150 -o short-iso`                                                                                          |
| `unit_log` | `journalctl -u <unit> -b --no-pager -n 150 -o short-iso`, and the same with `--user`                                                           |
| `network`  | `ip -br addr`, `ip route`                                                                                                                      |
| `updates`  | `apt list --upgradable` (only when `apt` exists)                                                                                               |
| `boot`     | `systemd-analyze blame`, first 20 lines kept                                                                                                   |

- `unit_log` takes one parameter `unit`, validated with zod against `^[A-Za-z0-9@._-]{1,100}$`; anything else
  is refused before anything runs. No other look takes parameters.
- A missing command gives "not available on this computer", a non-zero exit gives its stderr (cut), a timeout
  says so. One failing command does not fail the whole look.
- Inject the runner (a small interface around `execFile`) so tests never run real commands.
- Add `sudo`, `pkexec`, `su`, `rm`, `dd`, `mkfs`, `fdisk`, `parted`, `mount`, `umount`, `systemctl start|stop|restart|enable|disable|mask`
  to a tested deny list that the catalogue is checked against at load, so a future edit cannot slip one in.

## 2. The chat tool

`apps/api/src/agent/system-tools.ts`, added to the chat tool list with one line, like `schedule-tools.ts`:
`system_look({ look, unit? })`. It returns the text as data, marked as output of this computer. It is
available to the owner's chat only. Each use writes an audit event `system.look` with the look id (and unit),
never the output, and a line in the system log (`apps/api/src/logs/`) the same way other tools do.

In `apps/api/src/agent/assistant-turn.ts`, `ASSISTANT_PROMPT` gets one short paragraph: the clone can look at
this computer with `system_look` (list the looks in a few words); it explains what it finds in plain words; it
changes nothing on the computer yet and says so when asked to repair something, giving the steps for the
owner instead.

## Not to do

- No command that changes anything. No free command text. No new dependency. No web changes. No expert file yet.
- Tests never run the real commands.

## Done when

- Tests show: each look calls exactly its argument lists through the injected runner; `unit_log` refuses
  `ssh;rm -rf /`, `../x`, an empty name, and a 101-character name; output is cut at 12,000 characters with a
  note; a missing command and a timeout are reported per command; the deny list holds for the whole catalogue;
  the tool writes the audit event without the output.
- `docs/09-domains.md`, "The Linux expert": a short "Built" paragraph for the Look level. `docs/15-api-tool-contracts.md`
  lists the tool.
- `pnpm check` passes.
- One commit: `feat(system): look at this computer with a fixed set of read-only checks`.
