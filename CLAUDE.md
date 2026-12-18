# Working on alter-ego

Read [AGENTS.md](AGENTS.md) and [docs/README.md](docs/README.md).
The canonical specification and engineering standards live in `docs/`.

The application is implemented: a loopback NestJS API serving a React dashboard,
with a browser agent for LinkedIn and Gmail and a central chat agent
([docs/20-browser-agent.md](docs/20-browser-agent.md)). Live actions in real
accounts happen only through the app's own Agent board, under the owner's limits.
Do not run them while developing or testing, and never use historical personal
records as authorization. Implement only the work the owner requests.

For any UI or frontend work, start from the Cortex design in `design/cortex/` and use the
design skills listed in [docs/10-engineering.md](docs/10-engineering.md), section "Design and
frontend work": `frontend-design`, `design-taste-frontend`, `awesome-design-md`, then
`web-design-guidelines` as the review before a pull request.

Track work as GitHub issues and the Project board, not in chat or the memory bank;
see [docs/25-backlog-practice.md](docs/25-backlog-practice.md).

Never name an AI provider or model (Anthropic, Claude, OpenAI, ChatGPT and the like) in anything
the clone says, its prompts and character, the app's screens, commits or PRs. The clone never
names the technology it runs on. See [AGENTS.md](AGENTS.md).
