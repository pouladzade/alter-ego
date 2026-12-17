# Working on alter-ego

Read [AGENTS.md](AGENTS.md) and [docs/README.md](docs/README.md).
The canonical specification and engineering standards live in `docs/`.

The application is implemented: a loopback NestJS API serving a React dashboard,
with a browser agent for LinkedIn and Gmail and a central chat agent
([docs/20-browser-agent.md](docs/20-browser-agent.md)). Live actions in real
accounts happen only through the app's own Agent board, under the owner's limits.
Do not run them while developing or testing, and never use historical personal
records as authorization. Implement only the work the owner requests.

Track work as GitHub issues and the Project board, not in chat or the memory bank;
see [docs/25-backlog-practice.md](docs/25-backlog-practice.md).
