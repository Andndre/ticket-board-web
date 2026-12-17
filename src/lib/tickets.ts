export type TicketStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE';
export type BoardColumn = 'READY' | 'IN_PROGRESS' | 'WAITING' | 'BLOCKED' | 'DONE';
export type PromptMode = 'branch' | 'worktree';
export type ExecutionMode = 'standard' | 'goal' | 'codex';

export interface TicketSection {
  heading: string;
  body: string;
}

export interface CompanionSuggestion {
  id: string;
  title: string;
  reason: string;
}

export interface Ticket {
  id: string;
  prefix: string;
  num: number;
  title: string;
  status: TicketStatus;
  boardColumn: BoardColumn;
  phase: string;
  depends: string[];
  unblocks: string[];
  owner: string;
  branch: string;
  updated: string;
  path: string;
  sections: TicketSection[];
  criteriaDone: number;
  criteriaTotal: number;
  companions: {
    unblockedNext: CompanionSuggestion[];
    samePhaseReady: CompanionSuggestion[];
    otherReady: CompanionSuggestion[];
  };
}

export interface BoardData {
  projectName: string;
  sourceLabel: string;
  generatedAt: string;
  tickets: Ticket[];
  phases: string[];
  owners: string[];
  prefixes: string[];
  counts: Record<BoardColumn | 'total', number>;
  warnings: string[];
}

export interface RawTicketFile {
  name: string;
  path: string;
  content: string;
}

const VALID_STATUSES = new Set<string>(['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE']);
const PLACEHOLDER_BRANCHES = new Set(['', '-', 'none', 'n/a', 'unassigned', 'tbd']);
const TICKET_FILE_RE = /^([A-Z][A-Z0-9]+-\d+)\.md$/;
const HEADING_RE = /^#\s+([A-Z][A-Z0-9]+-\d+)(?:\s*[:\-–]\s*|\s+)(.+)$/m;
const META_RE = /^(Status|Phase|Depends|Owner|Branch|Updated)\s*:\s*(.+)$/gim;
const SECTION_RE = /^##\s+(.+)$/gm;
const CHECK_DONE_RE = /^\s*-\s+\[[xX]\]\s+.+$/gm;
const CHECK_TODO_RE = /^\s*-\s+\[\s\]\s+.+$/gm;

function normalizeDepends(raw: string | undefined): string[] {
  if (!raw) return [];
  const cleaned = raw.trim();
  if (!cleaned || ['none', '-', 'n/a'].includes(cleaned.toLowerCase())) {
    return [];
  }
  const matches = cleaned.match(/[A-Z][A-Z0-9]+-\d+/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function splitSections(text: string): TicketSection[] {
  const matches = Array.from(text.matchAll(SECTION_RE));
  const sections: TicketSection[] = [];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    sections.push({
      heading: match[1].trim(),
      body: text.slice(start, end).trim(),
    });
  }
  return sections;
}

function ticketSortKey(id: string): [number, string, number] {
  const match = id.match(/^([A-Z][A-Z0-9]+)-(\d+)$/);
  if (!match) return [1, id, 0];
  return [0, match[1], Number(match[2])];
}

function compareTickets(a: { id: string }, b: { id: string }): number {
  const ka = ticketSortKey(a.id);
  const kb = ticketSortKey(b.id);
  if (ka[0] !== kb[0]) return ka[0] - kb[0];
  if (ka[1] !== kb[1]) return ka[1].localeCompare(kb[1]);
  return ka[2] - kb[2];
}

function parseTicketFile(file: RawTicketFile, warnings: string[]): Ticket | null {
  const fileMatch = file.name.match(TICKET_FILE_RE);
  if (!fileMatch) return null;

  const fallbackId = fileMatch[1];
  const headingMatch = file.content.match(HEADING_RE);
  const tid = headingMatch ? headingMatch[1].trim() : fallbackId;
  const title = headingMatch ? headingMatch[2].trim() : fallbackId;

  if (tid !== fallbackId) {
    warnings.push(`${file.name}: heading ID '${tid}' does not match filename '${fallbackId}'`);
  }

  const meta: Record<string, string> = {};
  for (const m of file.content.matchAll(META_RE)) {
    meta[m[1].toLowerCase()] = m[2].trim();
  }

  let statusRaw = (meta.status ?? 'TODO').toUpperCase();
  if (!VALID_STATUSES.has(statusRaw)) {
    warnings.push(`${tid}: unknown Status '${statusRaw}', treating as TODO`);
    statusRaw = 'TODO';
  }
  const status = statusRaw as TicketStatus;

  const phase = meta.phase || 'Unassigned';
  const depends = normalizeDepends(meta.depends);
  const owner = meta.owner || 'unassigned';
  const branch = meta.branch || '';
  const updated = meta.updated || '';

  const sections = splitSections(file.content);
  const criteriaSection = sections.find((s) => /acceptance|criteria/i.test(s.heading));
  const criteriaText = criteriaSection ? criteriaSection.body : file.content;
  const doneMatches = criteriaText.match(CHECK_DONE_RE) ?? [];
  const todoMatches = criteriaText.match(CHECK_TODO_RE) ?? [];

  if (status === 'DONE' && todoMatches.length > 0) {
    warnings.push(`${tid}: marked DONE but still has ${todoMatches.length} unchecked criteria`);
  }

  const [prefix, numStr] = tid.split('-');

  return {
    id: tid,
    prefix: prefix ?? 'TICKET',
    num: Number(numStr ?? '0'),
    title,
    status,
    boardColumn: 'READY',
    phase,
    depends,
    unblocks: [],
    owner,
    branch,
    updated,
    path: file.path,
    sections,
    criteriaDone: doneMatches.length,
    criteriaTotal: doneMatches.length + todoMatches.length,
    companions: {
      unblockedNext: [],
      samePhaseReady: [],
      otherReady: [],
    },
  };
}

function detectCycles(byId: Map<string, Ticket>, warnings: string[]): void {
  const state = new Map<string, 'visiting' | 'done'>();

  function dfs(tid: string, stack: string[]) {
    state.set(tid, 'visiting');
    const ticket = byId.get(tid);
    if (ticket) {
      for (const dep of ticket.depends) {
        if (!byId.has(dep)) continue;
        const depState = state.get(dep);
        if (depState === 'visiting') {
          const idx = stack.indexOf(dep);
          const cycle = [...stack.slice(idx), dep].join(' -> ');
          warnings.push(`Dependency cycle detected: ${cycle}`);
        } else if (!depState) {
          dfs(dep, [...stack, dep]);
        }
      }
    }
    state.set(tid, 'done');
  }

  for (const tid of byId.keys()) {
    if (!state.has(tid)) {
      dfs(tid, [tid]);
    }
  }
}

export function buildBoardData(
  files: RawTicketFile[],
  projectName: string,
  sourceLabel: string
): BoardData {
  const warnings: string[] = [];
  const parsed: Ticket[] = [];
  const seenIds = new Set<string>();

  for (const f of files) {
    const t = parseTicketFile(f, warnings);
    if (!t) continue;
    if (seenIds.has(t.id)) {
      warnings.push(`Duplicate ticket ID '${t.id}' (${f.path})`);
      continue;
    }
    seenIds.add(t.id);
    parsed.push(t);
  }

  parsed.sort(compareTickets);
  const byId = new Map<string, Ticket>(parsed.map((t) => [t.id, t]));

  // Reverse dependencies
  for (const t of parsed) {
    for (const dep of t.depends) {
      const parent = byId.get(dep);
      if (!parent) {
        warnings.push(`${t.id}: depends on missing ticket '${dep}'`);
      } else {
        parent.unblocks.push(t.id);
      }
    }
  }

  detectCycles(byId, warnings);

  // Duplicate active branches
  const branchOwners = new Map<string, string[]>();
  for (const t of parsed) {
    const normBranch = t.branch.trim().toLowerCase();
    if (t.status !== 'DONE' && !PLACEHOLDER_BRANCHES.has(normBranch)) {
      const list = branchOwners.get(normBranch) ?? [];
      list.push(t.id);
      branchOwners.set(normBranch, list);
    }
  }
  for (const [branch, ids] of branchOwners.entries()) {
    if (ids.length > 1) {
      warnings.push(`Duplicate active Branch '${branch}' claimed by: ${ids.join(', ')}`);
    }
  }

  // Board columns
  for (const t of parsed) {
    const unresolvedDeps = t.depends.filter((d) => byId.get(d)?.status !== 'DONE');
    if (t.status === 'DONE') {
      t.boardColumn = 'DONE';
    } else if (t.status === 'BLOCKED') {
      t.boardColumn = 'BLOCKED';
    } else if (t.status === 'IN_PROGRESS') {
      t.boardColumn = 'IN_PROGRESS';
      if (unresolvedDeps.length > 0) {
        warnings.push(`${t.id}: IN_PROGRESS while dependencies are not DONE (${unresolvedDeps.join(', ')})`);
      }
    } else {
      t.boardColumn = unresolvedDeps.length > 0 ? 'WAITING' : 'READY';
    }
  }

  // Companion suggestions
  for (const t of parsed) {
    const unblockedNext: CompanionSuggestion[] = [];
    const seen = new Set<string>([t.id]);

    for (const uid of t.unblocks) {
      const u = byId.get(uid);
      if (!u || u.status === 'DONE') continue;
      const remaining = u.depends.filter((d) => d !== t.id && byId.get(d)?.status !== 'DONE');
      if (remaining.length === 0) {
        unblockedNext.push({
          id: u.id,
          title: u.title,
          reason: `Unblocked as soon as ${t.id} finishes`,
        });
        seen.add(u.id);
      }
    }

    const samePhaseReady: CompanionSuggestion[] = [];
    const otherReady: CompanionSuggestion[] = [];
    for (const other of parsed) {
      if (seen.has(other.id) || other.boardColumn !== 'READY') continue;
      const item: CompanionSuggestion = {
        id: other.id,
        title: other.title,
        reason: other.phase === t.phase ? `Parallel READY in ${other.phase}` : `READY in ${other.phase}`,
      };
      if (other.phase === t.phase) {
        samePhaseReady.push(item);
      } else {
        otherReady.push(item);
      }
    }

    t.companions = {
      unblockedNext: unblockedNext.slice(0, 6),
      samePhaseReady: samePhaseReady.slice(0, 6),
      otherReady: otherReady.slice(0, 4),
    };
  }

  const counts: Record<BoardColumn | 'total', number> = {
    total: parsed.length,
    READY: 0,
    IN_PROGRESS: 0,
    WAITING: 0,
    BLOCKED: 0,
    DONE: 0,
  };
  for (const t of parsed) {
    counts[t.boardColumn] += 1;
  }

  const phases = Array.from(new Set(parsed.map((t) => t.phase)));
  const owners = Array.from(new Set(parsed.map((t) => t.owner))).sort();
  const prefixes = Array.from(new Set(parsed.map((t) => t.prefix))).sort();

  return {
    projectName,
    sourceLabel,
    generatedAt: new Date().toISOString(),
    tickets: parsed,
    phases,
    owners,
    prefixes,
    counts,
    warnings,
  };
}

export function buildSessionPrompt(
  ticket: Ticket,
  companions: string[],
  mode: PromptMode,
  openPr = false,
  executionMode: ExecutionMode = 'standard'
): string {
  const orderedIds = [ticket.id, ...companions.filter((c) => c !== ticket.id)];
  const ticketPaths = orderedIds.map((id) => `tickets/${id}.md`).join(', ');

  const normBranch = ticket.branch.trim();
  const hasRealBranch = !PLACEHOLDER_BRANCHES.has(normBranch.toLowerCase());
  const branchName = hasRealBranch
    ? normBranch
    : `feat/${ticket.id.toLowerCase()}`;
  const wtDir = `../wt-${ticket.id.toLowerCase()}`;

  const isMulti = orderedIds.length > 1;
  const ticketScope = isMulti ? 'each ticket' : 'the ticket';
  const taskLine = isMulti
    ? `Work through these tickets in order: ${orderedIds.join(', ')}.`
    : `Work on ticket ${ticket.id} (${ticket.title}).`;

  const lines: string[] = [
    executionMode === 'goal' ? `/goal ${taskLine}` : taskLine,
    `Read AGENTS.md and ONLY the assigned ticket file(s): ${ticketPaths} (plus any direct dependency files listed in Depends if needed). Do not read unrelated tickets.`,
    `Before editing:`,
    `1. Run \`git fetch origin\` and check \`git branch -a\` + \`git worktree list\` to verify no one else is already working on ${orderedIds[0]} or branch \`${branchName}\`.`,
  ];

  if (mode === 'worktree') {
    lines.push(
      `2. Create and work inside a dedicated Git worktree so parallel agents do not collide: \`git worktree add -b ${branchName} ${wtDir} origin/main\` (or reuse the existing branch/worktree if resuming).`,
      `3. Stay strictly inside the \`Allowed paths\` and respect \`Do not touch\` in ${ticketScope}; set \`Status: IN_PROGRESS\`, \`Owner\`, and \`Branch: ${branchName}\` in ${ticketPaths}, commit early so others see the claim, and push before starting heavy edits.`
    );
  } else {
    lines.push(
      `2. Create branch from latest main: \`git checkout -b ${branchName} origin/main\` (or check out the existing branch and \`git pull --rebase\` if resuming).`,
      `3. Set \`Status: IN_PROGRESS\`, \`Owner\`, and \`Branch: ${branchName}\` in ${ticketPaths}, commit & push the claim so other devices see it, and stay strictly inside \`Allowed paths\` / respect \`Do not touch\` in ${ticketScope}.`
    );
  }

  const prSuffix = openPr
    ? isMulti
      ? `; once all are complete, commit and push branch \`${branchName}\`, and open a single Pull Request (do not merge to main).`
      : `, commit and push branch \`${branchName}\`, and open a Pull Request (do not merge to main).`
    : '.';

  const doneStep = isMulti
    ? `For each ticket, run its verification, check off \`Acceptance criteria\`, add a concise \`Handoff\` note, and update \`Status: DONE\` (or \`BLOCKED\` with reason)${prSuffix}`
    : `When finished, run the verification listed in the ticket, check off \`Acceptance criteria\`, add a concise \`Handoff\` note, and update \`Status: DONE\` (or \`BLOCKED\` with reason)${prSuffix}`;

  lines.push(doneStep);

  if (executionMode !== 'standard') {
    const loopDirective =
      executionMode === 'goal'
        ? 'Run autonomously without pausing for confirmation until every Acceptance Criterion and verification check passes'
        : 'Work autonomously in a verify-and-fix loop until every Acceptance Criterion and verification check passes before your final response';
    lines.push(
      `${loopDirective} (and \`kickoff-board --dir . --validate\` passes if available). If blocked by missing access/credentials or repeated failures after 3 attempts, stop and mark \`Status: BLOCKED\` with the exact blocker in \`Handoff\`.`
    );
  }

  return lines.join('\n');
}

export async function readFromDirectoryHandle(
  rootHandle: FileSystemDirectoryHandle
): Promise<{ projectName: string; files: RawTicketFile[] }> {
  let ticketsHandle: FileSystemDirectoryHandle = rootHandle;
  let projectName = rootHandle.name || 'Workspace';

  // If user selected project root containing tickets/, step into tickets/
  try {
    const sub = await rootHandle.getDirectoryHandle('tickets');
    ticketsHandle = sub;
  } catch {
    // User selected tickets/ directly
    if (projectName.toLowerCase() === 'tickets') {
      projectName = 'Project';
    }
  }

  const files: RawTicketFile[] = [];
  for await (const [name, handle] of ticketsHandle.entries()) {
    if (handle.kind === 'file' && TICKET_FILE_RE.test(name)) {
      const file = await handle.getFile();
      const content = await file.text();
      files.push({
        name,
        path: `tickets/${name}`,
        content,
      });
    }
  }

  return { projectName, files };
}

export async function readFromFileList(
  fileList: FileList
): Promise<{ projectName: string; files: RawTicketFile[] }> {
  const files: RawTicketFile[] = [];
  let projectName = 'Project';

  const arr = Array.from(fileList);
  for (const file of arr) {
    const rel = file.webkitRelativePath || file.name;
    const parts = rel.split('/').filter(Boolean);
    if (parts.length >= 2 && parts[0].toLowerCase() !== 'tickets') {
      projectName = parts[0];
    }
    // Match either root/tickets/ID.md or tickets/ID.md
    const baseName = parts[parts.length - 1];
    const inTicketsRoot =
      parts.length === 2 ||
      (parts.length >= 2 && parts[parts.length - 2].toLowerCase() === 'tickets');

    if (inTicketsRoot && TICKET_FILE_RE.test(baseName)) {
      const content = await file.text();
      files.push({
        name: baseName,
        path: `tickets/${baseName}`,
        content,
      });
    }
  }

  return { projectName, files };
}

export function loadSampleBoard(): BoardData {
  const sampleFiles: RawTicketFile[] = [
    {
      name: 'CORE-001.md',
      path: 'tickets/CORE-001.md',
      content: `# CORE-001: Initialize auth & database schema
Status: DONE
Phase: Phase 1 - Foundation
Depends: none
Owner: andi
Branch: feat/core-001
Updated: 2026-12-12

## Goal
Establish base PostgreSQL schema and session middleware.

## Allowed paths
- \`src/db/**\`
- \`src/middleware/auth.ts\`

## Acceptance criteria
- [x] Migrations run cleanly on fresh DB
- [x] Session token verification middleware passes tests

## Handoff
Added \`users\` and \`sessions\` tables in \`src/db/schema.ts\`. Safe for BE and FE tickets to start.`,
    },
    {
      name: 'BE-001.md',
      path: 'tickets/BE-001.md',
      content: `# BE-001: Implement REST endpoints for orders
Status: IN_PROGRESS
Phase: Phase 2 - Core Features
Depends: CORE-001
Owner: budi
Branch: feat/be-001
Updated: 2026-12-13

## Goal
Build CRUD endpoints for orders with pagination and validation.

## Allowed paths
- \`src/api/orders/**\`

## Do not touch
- \`src/web/**\`

## Acceptance criteria
- [x] GET /api/orders returns paginated list
- [ ] POST /api/orders validates payload and writes to DB`,
    },
    {
      name: 'FE-001.md',
      path: 'tickets/FE-001.md',
      content: `# FE-001: Build order dashboard UI
Status: TODO
Phase: Phase 2 - Core Features
Depends: CORE-001
Owner: citra
Branch: feat/fe-001
Updated: 2026-12-13

## Goal
Create the order list table and filter controls.

## Allowed paths
- \`src/web/orders/**\`

## Acceptance criteria
- [ ] Table renders loading, empty, and populated states
- [ ] Search and status filter work without page reload`,
    },
    {
      name: 'FE-002.md',
      path: 'tickets/FE-002.md',
      content: `# FE-002: Wire order creation modal to API
Status: TODO
Phase: Phase 2 - Core Features
Depends: BE-001, FE-001
Owner: citra
Branch: feat/fe-002
Updated: 2026-12-13

## Goal
Connect the frontend order creation form to POST /api/orders.

## Allowed paths
- \`src/web/orders/**\`

## Acceptance criteria
- [ ] Form submits valid order and refreshes list
- [ ] Validation errors display inline`,
    },
  ];

  return buildBoardData(sampleFiles, 'Sample Workspace', 'Demo data (in-memory)');
}
