import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', ...options });
}

// Invoke npm through the current Node binary so Windows (npm.cmd) and Linux behave alike.
const npmCliPath = resolve(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const npmCommand = existsSync(npmCliPath) ? process.execPath : 'npm';
const npmArgs = existsSync(npmCliPath) ? [npmCliPath] : [];

function fail(message) {
  console.error(`SECURITY FAIL: ${message}`);
  process.exitCode = 1;
}

// 1. Dependency vulnerabilities (high/critical only, to keep the gate actionable).
{
  const audit = run(npmCommand, [...npmArgs, 'audit', '--audit-level=high', '--json']);
  if (audit.error) {
    fail(`npm audit failed to run: ${audit.error.message}`);
  } else {
    let report;
    try {
      report = JSON.parse(audit.stdout || '{}');
    } catch {
      fail(`npm audit produced unreadable output: ${audit.stderr || audit.stdout}`);
    }
    if (report) {
      const high = report.metadata?.vulnerabilities?.high ?? 0;
      const critical = report.metadata?.vulnerabilities?.critical ?? 0;
      console.log(`npm audit: ${high} high, ${critical} critical vulnerabilities`);
      if (high + critical > 0 || audit.status !== 0) {
        fail('dependency audit found high/critical vulnerabilities (run `npm audit fix`)');
      }
    }
  }
}

// 2. Secret scanning over tracked files only (fast, no external service).
{
  const files = run('git', ['ls-files']);
  if (files.status !== 0) {
    fail('git ls-files failed; cannot run secret scan');
  } else {
    const patterns = [
      { name: 'GitHub token', re: /\b(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]{20,}/ },
      { name: 'OpenAI key', re: /\bsk-[A-Za-z0-9_-]{20,}/ },
      { name: 'Anthropic key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
      { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
      { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{20,}/ },
      { name: 'Private key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
    ];
    const ignoreCheck = run('git', ['check-ignore', '-q', '.env']);
    if (ignoreCheck.status !== 0) fail('.env is not gitignored');

    let hits = 0;
    for (const file of files.stdout.split('\n').filter(Boolean)) {
      if (file.endsWith('package-lock.json') || file.endsWith('.jpg') || file.endsWith('.png')) continue;
      if (file === '.env.example') continue;
      const content = readFileSync(file, 'utf8');
      for (const { name, re } of patterns) {
        if (re.test(content)) {
          fail(`possible ${name} committed in ${file}`);
          hits++;
        }
      }
    }
    if (hits === 0) console.log('secret scan: clean (tracked files, .env gitignored)');
  }
}

// 3. Static analysis via Semgrep CLI (installed on the self-hosted runner).
{
  const semgrep = run('semgrep', [
    '--config', '.github/semgrep.yml',
    '--error',
    '--metrics=off',
    '--disable-version-check',
    '--exclude=node_modules',
    '--exclude=dist',
    '--exclude=artifacts',
    '--quiet',
    '.',
  ]);
  if (semgrep.error && semgrep.error.code === 'ENOENT') {
    fail('semgrep CLI not found on runner; see .github/runner-setup.md');
  } else if (
    semgrep.status !== 0 ||
    semgrep.stderr.includes('[ERROR]') ||
    /Code Finding|invalid configuration file/.test(semgrep.stdout)
  ) {
    fail(`semgrep found issues:\n${semgrep.stdout}\n${semgrep.stderr}`);
  } else {
    console.log('semgrep: clean');
  }
}

if (process.exitCode) {
  console.error('Security gate failed.');
} else {
  console.log('Security gate passed.');
}
