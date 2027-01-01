# Self-hosted CI runner setup

The PR workflow (`.github/workflows/pr.yml`) uses **two small CPU-only Linux VMs**.
No GPU, Ollama daemon, model download, Docker, CodeQL, or paid service is needed:
integration and TUI e2e tests talk to a deterministic in-process fake Ollama HTTP
server (`tests/helpers/mock-ollama.ts`) reached through `OLLAMA_HOST`.

## VM requirements (each)

- Ubuntu 22.04/24.04 or Debian 12, x64, 2 vCPU / 4 GB RAM, ~10 GB disk
- Outbound HTTPS to GitHub and npm registry (first run only; later runs use the local npm cache)
- Dedicated non-root user with a persistent `$HOME` so `~/.npm` survives runner restarts

## 1. Install dependencies

```bash
# Node.js 22 (nodejs.org tarball or NodeSource; must be on the runner user's PATH)
curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | sudo tar -xJ -C /usr/local --strip-components=1
node --version   # v22.x

# util-linux provides `script` and `stty` used by the PTY e2e driver
sudo apt-get update
sudo apt-get install -y git ca-certificates util-linux tar xz-utils curl python3 python3-venv pipx

# Only on the ci-fast VM: Semgrep CLI for custom static-analysis rules
pipx install semgrep
semgrep --version
```

Verify PTY prerequisites on the `ci-e2e` VM:

```bash
script -qec 'stty cols 100 rows 30; stty size' /dev/null
# expected: 30 100
```

## 2. Register the runners

In the GitHub repository: **Settings → Actions → Runners → New self-hosted runner**
(Linux, x64). Run the download/configure commands on each VM as the runner user,
and append the role label during configuration:

| VM | Labels |
| --- | --- |
| Fast checks | `self-hosted,linux,x64,ci-fast` |
| E2E + preview | `self-hosted,linux,x64,ci-e2e` |

Install as a service so they restart with the machine:

```bash
./svc.sh install
./svc.sh start
```

The default labels `self-hosted`, `linux`, `x64` are added automatically; only
`ci-fast` / `ci-e2e` need to be supplied as extra labels.

## 3. Warm the npm cache (optional, reduces first-PR latency)

On each VM, in a checkout of the repo:

```bash
npm ci --prefer-offline --no-audit
```

## 4. Local verification

Both jobs can be exercised locally on Linux before registering runners:

```bash
npm run test:ci          # typecheck, typecheck:tests, build, coverage, security
npm run test:e2e         # PTY e2e (needs `script`, `stty`, and npm run build)
npm run preview          # writes artifacts/pr-preview/
```

## Cost and security notes

- The two jobs run **in parallel** on separate VMs; `concurrency.cancel-in-progress`
  cancels older runs when new commits land on a PR.
- No secrets are passed to the workflow. Self-hosted runners execute PR code, so
  restrict fork PRs (require maintainer approval) or keep the VMs isolated with no
  credentials, as configured here.
- Artifacts (`coverage-*` and `pr-preview-*`) are retained for 7 days. The preview
  artifact contains `dist.tar.gz`, a sanitized TUI transcript (`tui-preview.txt`),
  an HTML rendering (`tui-preview.html`), and `manifest.json`.
