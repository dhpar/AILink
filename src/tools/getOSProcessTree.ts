import { spawnSync } from 'node:child_process';
import os from 'node:os';

// This function retrieves the process tree of the current system, returning an array of root processes, each containing their child processes in a hierarchical structure. It uses platform-specific commands to gather process information and constructs a tree based on parent-child relationships.
function getOSProcessTree() {
  const isWin = os.platform() === 'win32';
  const result = isWin
    ? spawnSync('powershell', [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json',
      ], { encoding: 'utf8', shell: false })
    : spawnSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8', shell: false });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`getOSProcessTree failed (exit ${result.status}): ${result.stderr?.trim() ?? ''}`);
  }
  const output = result.stdout ?? '';
  const processes = new Map();

  if (isWin) {
    const list = JSON.parse(output);
    for (const p of list) {
      processes.set(p.ProcessId, { pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, children: [] });
    }
  } else {
    for (const line of output.trim().split('\n')) {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
      if (match) {
        const [, pid, ppid, name] = match;
        processes.set(Number(pid), { pid: Number(pid), ppid: Number(ppid), name, children: [] });
      }
    }
  }

  const roots = [];
  for (const proc of processes.values()) {
    const parent = processes.get(proc.ppid);
    if (parent && proc.pid !== proc.ppid) {
      parent.children.push(proc);
    } else {
      roots.push(proc);
    }
  }

  return roots;
}

// console.dir(getProcessTree(), { depth: 3 });
export default getOSProcessTree;
