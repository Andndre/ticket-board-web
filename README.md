# Ticket Board

100% client-side, read-only web viewer for Markdown ticket boards (`tickets/<PREFIX>-NNN.md`).

- Reads your local project root or `tickets/` directory directly in the browser (no server, no uploads).
- Supports live 10s auto-refresh via the File System Access API (Chromium) plus a `<input webkitdirectory>` fallback for other browsers.
- Includes Kanban Board, Phase Roadmap, Prefix/Owner/Phase filters, dependency validation warnings, and a scoped AI Session Prompt builder supporting both standard branches and dedicated Git worktrees.

## Local Development

```sh
npm install
npm run dev
```

## Deploy to GitHub Pages

1. Push this repository to GitHub (`main` branch).
2. Open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The included `.github/workflows/deploy.yml` workflow builds `dist/` and deploys automatically on every push to `main`.
