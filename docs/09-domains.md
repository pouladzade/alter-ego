# Life areas and experts

Specification established 2026-12-12; rewritten 2026-12-17 for installable experts. This is the
list of what the clone will do. How experts work is in [27](27-expert-platform.md), and their
contract in [28](28-expert-specification.md). Details of one expert belong in its own file, not here.

## What changed

A domain used to be reviewed application code. By owner decision of 2026-12-17 a skill is an
**expert installed from a file**. A domain is now only a life area: work, housing, taxes, health.
It groups goals, cases, and documents. Experts do the work in it.

| Before                          | Now                                                          |
| ------------------------------- | ------------------------------------------------------------ |
| Code per domain                 | Instructions, schemas, and knowledge in an `.expert`         |
| Approval of every exact message | Alone inside the owner's limits; otherwise ask               |
| Case schema in code             | Task and document schemas brought by the expert              |
| Screens per domain              | Forms, limits, settings, and reports generated from the file |

Still true: domain data can never weaken the core's limits, and a genuinely new ability needs
a reviewed capability in the core.

## Today

Jobs and email work through four task kinds fixed in code; network runs from its file alone
([20](20-browser-agent.md)). The
older case and draft workflow with exact approvals also exists ([07](07-agents-workflows.md)).
Both move onto the expert platform. **Jobs and email are the first two experts and the main
prototype** ([28](28-expert-specification.md), section 10).

## Planned experts

The modes are examples of limits. The owner sets the real ones.

| Area     | Expert      | Phase | Alone                             | Asks                                  | Never                      | Documents                    |
| -------- | ----------- | ----- | --------------------------------- | ------------------------------------- | -------------------------- | ---------------------------- |
| Work     | Jobs, email | 2     | Search, apply, reply              | Questions it cannot answer truthfully | Invent experience          | CV, certificates             |
| Computer | Linux       | 3     | Diagnose, tidy, routine repairs   | Risky administrator commands          | Format, see passwords      | None                         |
| Housing  | Apartment   | 6     | Search, shortlist, write          | Sending payslips; ID needs a pass     | Sign, pay a deposit        | Payslips, credit report, ID  |
| Shopping | Shopping    | 6     | Compare; buy once a budget is set | Above the budget, unreadable price    | Change the budget          | None                         |
| Social   | Social      | 6     | Draft; post once a count is set   | Posts until then; private messages    | Pretend to be someone else | Photos, by the owner's rules |
| Taxes    | Tax refund  | 7     | Collect, calculate, prepare       | Gaps, conflicting figures, submission | Guess a figure             | The set for one tax year     |

Health, immigration, legal, and finance have no planned expert. Their documents are kept as
described in [26](26-file-system.md): health papers and deeds in the vault, the rest as documents.

## The Linux expert

The first new expert after the main prototype, by the owner's choice: an AI shell that also finds and fixes system problems.

| Level               | Examples                                   | Mode                                   |
| ------------------- | ------------------------------------------ | -------------------------------------- |
| Look                | Search files, read logs, explain a problem | Alone                                  |
| Own files and apps  | Sort, rename, convert, repair settings     | Alone, with undo                       |
| Routine system work | Updates, restarting a service              | Alone once the owner allowed that kind |
| Risky system work   | Drivers, boot settings, removing packages  | Owner sees the command, approves       |

- **The loop** is diagnose, explain, back up, fix, verify, remember. "Back up" means a copy of each
  setting file that will change and the list of installed package versions. Before driver or kernel
  changes it also asks for a system snapshot if the computer supports one.
- **Routine commands** are exact forms in the core, not free text. They run through a narrow system
  permission the owner installs once.
- **The administrator password** goes into the system's own password window for everything else. It
  is not kept in the vault and never reaches the clone.
- **Blocked:** formatting disks, changing partitions, switching off security.

Most of this expert is the shell capability in the core; the file adds know-how. It therefore comes
after the platform has been proven with jobs and email.

### Built

The first level, Look, is built ([15](15-api-tool-contracts.md)): from the chat, the clone runs one of
a fixed set of read-only looks (overview, disk, memory, busy, services, errors, unit log, network,
updates, boot), each over exact argument lists with a narrow environment. It changes nothing; the
files-with-undo and routine-repair levels come later.

## Owner control

Every expert respects: pause and stop, the owner's limits, visible activity, and the rule that
no model promotes itself to broader authority ([01](01-product.md)).
