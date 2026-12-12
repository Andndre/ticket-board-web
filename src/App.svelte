<script lang="ts">
  import {
    FolderOpen,
    RefreshCw,
    Pause,
    Play,
    Search,
    LayoutGrid,
    ListChecks,
    TriangleAlert,
    Sun,
    Moon,
    Sparkles,
    GitBranch,
    User,
    X,
  } from "@lucide/svelte";
  import {
    buildBoardData,
    loadSampleBoard,
    readFromDirectoryHandle,
    readFromFileList,
    type BoardColumn,
    type BoardData,
    type Ticket,
  } from "./lib/tickets";
  import TicketDrawer from "./lib/TicketDrawer.svelte";

  const COLUMNS: { key: BoardColumn; label: string; dotClass: string }[] = [
    { key: "READY", label: "Ready", dotClass: "bg-(--ready)" },
    {
      key: "IN_PROGRESS",
      label: "In Progress",
      dotClass: "bg-(--progress)",
    },
    { key: "WAITING", label: "Waiting", dotClass: "bg-(--waiting)" },
    { key: "BLOCKED", label: "Blocked", dotClass: "bg-(--blocked)" },
    { key: "DONE", label: "Done", dotClass: "bg-(--done)" },
  ];

  let board = $state<BoardData | null>(null);
  let dirHandle = $state<FileSystemDirectoryHandle | null>(null);
  let errorMsg = $state<string | null>(null);
  let view = $state<"board" | "roadmap">("board");
  let search = $state("");
  let phaseFilter = $state("");
  let ownerFilter = $state("");
  let prefixFilter = $state("");
  let selectedId = $state<string | null>(null);

  // Auto-refresh for FileSystemDirectoryHandle
  let paused = $state(false);
  let countdown = $state(10);

  // Fallback <input webkitdirectory>
  let fallbackInput: HTMLInputElement | undefined = $state();

  // Two-state color-scheme toggle (System default vs Override)
  let storedScheme = $state<"light" | "dark" | null>(null);
  let systemDark = $state(false);

  const supportsDirectoryPicker =
    typeof window !== "undefined" && "showDirectoryPicker" in window;

  $effect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    systemDark = mq.matches;
    const onMqChange = (e: MediaQueryListEvent) => {
      systemDark = e.matches;
    };
    mq.addEventListener("change", onMqChange);

    try {
      const saved = localStorage.getItem("color-scheme");
      if (saved === "light" || saved === "dark") {
        storedScheme = saved;
      }
    } catch {
      // ignore storage errors
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        storedScheme =
          e.newValue === "light" || e.newValue === "dark" ? e.newValue : null;
        syncMetaScheme(storedScheme);
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", onMqChange);
      window.removeEventListener("storage", onStorage);
    };
  });

  const renderedDark = $derived(
    storedScheme ? storedScheme === "dark" : systemDark,
  );

  function syncMetaScheme(val: "light" | "dark" | null) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute("content", val ?? "light dark");
    }
  }

  function toggleColorScheme() {
    const target: "light" | "dark" = renderedDark ? "light" : "dark";
    const sysCurrent: "light" | "dark" = systemDark ? "dark" : "light";
    if (target === sysCurrent) {
      storedScheme = null;
      try {
        localStorage.removeItem("color-scheme");
      } catch {}
    } else {
      storedScheme = target;
      try {
        localStorage.setItem("color-scheme", target);
      } catch {}
    }
    syncMetaScheme(storedScheme);
  }

  async function refreshFromHandle() {
    if (!dirHandle) return;
    try {
      const { projectName, files } = await readFromDirectoryHandle(dirHandle);
      if (files.length === 0) {
        errorMsg =
          "No <PREFIX>-NNN.md ticket files found in the selected folder or its tickets/ subfolder.";
        return;
      }
      errorMsg = null;
      board = buildBoardData(files, projectName, "Local folder (live sync)");
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : "Failed to read directory.";
    }
  }

  async function openWithDirectoryPicker() {
    errorMsg = null;
    if (!supportsDirectoryPicker) {
      fallbackInput?.click();
      return;
    }
    try {
      const picker = window as unknown as {
        showDirectoryPicker: (opts?: {
          mode?: string;
        }) => Promise<FileSystemDirectoryHandle>;
      };
      const handle = await picker.showDirectoryPicker({ mode: "read" });
      dirHandle = handle;
      countdown = 10;
      await refreshFromHandle();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      errorMsg =
        err instanceof Error
          ? `${err.message} — try the fallback folder picker.`
          : "Could not open folder picker.";
    }
  }

  async function handleFallbackFiles(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    dirHandle = null;
    errorMsg = null;
    try {
      const { projectName, files } = await readFromFileList(input.files);
      if (files.length === 0) {
        errorMsg =
          "No <PREFIX>-NNN.md ticket files found in the selected folder.";
        return;
      }
      board = buildBoardData(files, projectName, "Static snapshot");
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : "Failed to read selected files.";
    } finally {
      input.value = "";
    }
  }

  function handleLoadSample() {
    dirHandle = null;
    errorMsg = null;
    board = loadSampleBoard();
  }

  // Polling timer when dirHandle is active
  $effect(() => {
    if (!dirHandle || paused) return;
    const timer = setInterval(() => {
      countdown -= 1;
      if (countdown <= 0) {
        countdown = 10;
        refreshFromHandle();
      }
    }, 1000);
    return () => clearInterval(timer);
  });

  const filteredTickets = $derived.by(() => {
    if (!board) return [];
    const q = search.trim().toLowerCase();
    return board.tickets.filter((t) => {
      if (phaseFilter && t.phase !== phaseFilter) return false;
      if (ownerFilter && t.owner !== ownerFilter) return false;
      if (prefixFilter && t.prefix !== prefixFilter) return false;
      if (!q) return true;
      const hay = [
        t.id,
        t.title,
        t.owner,
        t.branch,
        t.phase,
        ...t.sections.map((s) => `${s.heading} ${s.body}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  });

  const selectedTicket = $derived(
    board && selectedId
      ? (board.tickets.find((t) => t.id === selectedId) ?? null)
      : null,
  );

  const hasActiveFilters = $derived(
    Boolean(search.trim() || phaseFilter || ownerFilter || prefixFilter),
  );

  function clearFilters() {
    search = "";
    phaseFilter = "";
    ownerFilter = "";
    prefixFilter = "";
  }

  const donePct = $derived(
    board && board.counts.total > 0
      ? Math.round((board.counts.DONE / board.counts.total) * 100)
      : 0,
  );

  function pillClass(col: BoardColumn): string {
    switch (col) {
      case "READY":
        return "bg-(--ready-soft) text-(--ready)";
      case "IN_PROGRESS":
        return "bg-(--progress-soft) text-(--progress)";
      case "BLOCKED":
        return "bg-(--blocked-soft) text-(--blocked)";
      case "DONE":
        return "bg-(--done-soft) text-(--done)";
      default:
        return "bg-(--waiting-soft) text-(--waiting)";
    }
  }
</script>

{#snippet ticketCard(t: Ticket)}
  <button
    type="button"
    onclick={() => (selectedId = t.id)}
    class="w-full text-left rounded-xl border border-(--border) bg-(--surface) p-3.5 shadow-(--shadow-sm) transition hover:border-(--accent) hover:-translate-y-0.5 cursor-pointer"
  >
    <div class="flex items-center justify-between gap-2">
      <span class="font-mono text-xs font-bold text-(--accent)">
        {t.id}
      </span>
      <span
        class={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${pillClass(t.boardColumn)}`}
      >
        {t.boardColumn}
      </span>
    </div>

    <div class="mt-1.5 text-sm font-semibold leading-snug">{t.title}</div>

    <div
      class="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-(--muted)"
    >
      <span
        class="inline-flex items-center gap-1 rounded-md border border-(--border) bg-(--surface-2) px-1.5 py-0.5"
      >
        <User class="h-3 w-3" />
        {t.owner}
      </span>
      {#if t.branch && t.branch !== "-"}
        <span
          class="inline-flex items-center gap-1 rounded-md border border-(--border) bg-(--surface-2) px-1.5 py-0.5 font-mono"
        >
          <GitBranch class="h-3 w-3" />
          {t.branch}
        </span>
      {/if}
      {#if t.criteriaTotal > 0}
        <span
          class="rounded-md border border-(--border) bg-(--surface-2) px-1.5 py-0.5 font-mono"
        >
          {t.criteriaDone}/{t.criteriaTotal}
        </span>
      {/if}
      {#if t.depends.length > 0}
        <span
          class="rounded-md border border-(--border) bg-(--surface-2) px-1.5 py-0.5"
        >
          deps: {t.depends.length}
        </span>
      {/if}
    </div>
  </button>
{/snippet}

<input
  bind:this={fallbackInput}
  type="file"
  webkitdirectory
  multiple
  class="hidden"
  onchange={handleFallbackFiles}
/>

<div class="min-h-screen flex flex-col">
  <!-- Sticky Top Bar -->
  <header
    class="sticky top-0 z-20 border-b border-(--border) bg-(--surface)/95 backdrop-blur"
  >
    <div
      class="mx-auto flex max-w-370 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6"
    >
      <div class="min-w-0">
        <div class="flex items-center gap-2.5">
          <h1 class="truncate text-base sm:text-lg font-bold tracking-tight">
            {board ? `${board.projectName} — Tickets` : "Ticket Board"}
          </h1>
          {#if board}
            <span
              class="hidden sm:inline-flex items-center rounded-full border border-(--border) bg-(--surface-2) px-2.5 py-0.5 text-[11px] font-medium text-(--muted)"
            >
              {board.sourceLabel}
            </span>
          {/if}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onclick={openWithDirectoryPicker}
          class="inline-flex items-center gap-1.5 rounded-lg bg-(--accent) px-3 py-1.5 text-xs font-semibold text-(--accent-text) shadow-sm hover:opacity-90 cursor-pointer"
        >
          <FolderOpen class="h-3.5 w-3.5" />
          {board ? "Switch Folder" : "Open tickets/ Folder"}
        </button>

        {#if dirHandle}
          <div
            class="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-2) px-2.5 py-1.5 text-xs text-(--muted)"
          >
            <span
              class={`h-2 w-2 rounded-full ${paused ? "bg-(--muted)" : "bg-(--done) animate-pulse"}`}
            ></span>
            <span class="font-mono w-9 text-center">
              {paused ? "paused" : `${countdown}s`}
            </span>
            <button
              type="button"
              onclick={() => (paused = !paused)}
              aria-label={paused ? "Resume auto-refresh" : "Pause auto-refresh"}
              class="rounded p-0.5 hover:text-(--text) cursor-pointer"
            >
              {#if paused}
                <Play class="h-3.5 w-3.5" />
              {:else}
                <Pause class="h-3.5 w-3.5" />
              {/if}
            </button>
            <button
              type="button"
              onclick={() => {
                countdown = 10;
                refreshFromHandle();
              }}
              aria-label="Refresh now"
              class="rounded p-0.5 hover:text-(--text) cursor-pointer"
            >
              <RefreshCw class="h-3.5 w-3.5" />
            </button>
          </div>
        {/if}

        <button
          type="button"
          onclick={toggleColorScheme}
          aria-label={renderedDark
            ? "Switch to light theme"
            : "Switch to dark theme"}
          title={renderedDark
            ? "Switch to light theme"
            : "Switch to dark theme"}
          class="inline-flex items-center justify-center rounded-lg border border-(--border) bg-(--surface-2) p-1.5 text-(--text) hover:border-(--accent) cursor-pointer"
        >
          {#if renderedDark}
            <Sun class="h-4 w-4" />
          {:else}
            <Moon class="h-4 w-4" />
          {/if}
        </button>
      </div>
    </div>
  </header>

  <main class="mx-auto w-full max-w-370 flex-1 px-4 py-5 sm:px-6 space-y-5">
    {#if errorMsg}
      <div
        class="flex items-start justify-between gap-3 rounded-xl border border-(--blocked) bg-(--blocked-soft) px-4 py-3 text-xs text-(--blocked)"
      >
        <div class="flex items-start gap-2">
          <TriangleAlert class="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
        <button
          type="button"
          onclick={() => (errorMsg = null)}
          class="cursor-pointer"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    {/if}

    {#if !board}
      <!-- Landing / Empty State -->
      <div
        class="mx-auto mt-10 max-w-2xl rounded-2xl border border-(--border) bg-(--surface) p-6 sm:p-8 shadow-(--shadow-md) space-y-6"
      >
        <div class="space-y-2">
          <span
            class="inline-flex items-center rounded-full bg-(--accent-soft) px-3 py-1 text-xs font-semibold text-(--accent)"
          >
            100% Client-Side &middot; Read-Only
          </span>
          <h2 class="text-2xl font-bold tracking-tight">
            Open your workspace tickets
          </h2>
          <p class="text-sm text-(--muted)">
            Select your project root (containing <code class="font-mono">
              tickets/
            </code>) or the
            <code class="font-mono">tickets/</code> folder directly. All Markdown
            files are parsed locally in your browser—nothing leaves your machine.
          </p>
        </div>

        <div class="flex flex-wrap gap-3">
          <button
            type="button"
            onclick={openWithDirectoryPicker}
            class="inline-flex items-center gap-2 rounded-xl bg-(--accent) px-4 py-2.5 text-sm font-semibold text-(--accent-text) shadow-sm hover:opacity-90 cursor-pointer"
          >
            <FolderOpen class="h-4 w-4" />
            {supportsDirectoryPicker
              ? "Choose Project or tickets/ Folder"
              : "Choose Folder"}
          </button>

          {#if supportsDirectoryPicker}
            <button
              type="button"
              onclick={() => fallbackInput?.click()}
              class="inline-flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface-2) px-4 py-2.5 text-sm font-medium hover:border-(--accent) cursor-pointer"
            >
              Fallback Picker
            </button>
          {/if}

          <button
            type="button"
            onclick={handleLoadSample}
            class="inline-flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface-2) px-4 py-2.5 text-sm font-medium hover:border-(--accent) cursor-pointer"
          >
            <Sparkles class="h-4 w-4 text-(--accent)" />
            Preview Sample Board
          </button>
        </div>

        <div
          class="grid sm:grid-cols-3 gap-3 border-t border-(--border) pt-5 text-xs text-(--muted)"
        >
          <div>
            <strong class="block text-(--text) mb-1">
              Live Local Refresh
            </strong>
            Chromium browsers auto-refresh changes from your active branch or worktree
            every 10s.
          </div>
          <div>
            <strong class="block text-(--text) mb-1">
              Worktree &amp; Branch Prompts
            </strong>
            Click any ticket to copy a scoped AI session prompt for a branch or isolated
            worktree.
          </div>
          <div>
            <strong class="block text-(--text) mb-1"> Multi-Role Ready </strong>
            Filter cleanly by prefix (<code class="font-mono">CORE</code>,
            <code class="font-mono">BE</code>,
            <code class="font-mono">FE</code>), owner, or phase.
          </div>
        </div>
      </div>
    {:else}
      <!-- Summary Strip -->
      <section class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div
          class="rounded-xl border border-(--border) bg-(--surface) p-3.5 shadow-(--shadow-sm)"
        >
          <div
            class="text-[11px] font-semibold uppercase tracking-wider text-(--muted)"
          >
            Completion
          </div>
          <div class="mt-1 flex items-baseline justify-between">
            <span class="text-xl font-bold">{donePct}%</span>
            <span class="text-xs text-(--muted)">
              {board.counts.DONE}/{board.counts.total}
            </span>
          </div>
          <div
            class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--surface-2)"
          >
            <div
              class="h-full bg-(--done) transition-all duration-300"
              style={`width: ${donePct}%`}
            ></div>
          </div>
        </div>

        {#each COLUMNS as col (col.key)}
          <div
            class="rounded-xl border border-(--border) bg-(--surface) p-3.5 shadow-(--shadow-sm)"
          >
            <div
              class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-(--muted)"
            >
              <span class={`h-2 w-2 rounded-full ${col.dotClass}`}></span>
              {col.label}
            </div>
            <div class="mt-1 text-2xl font-bold">{board.counts[col.key]}</div>
          </div>
        {/each}
      </section>

      <!-- Warnings Banner -->
      {#if board.warnings.length > 0}
        <details
          class="rounded-xl border border-(--progress) bg-(--progress-soft) px-4 py-3 text-xs"
        >
          <summary class="cursor-pointer font-semibold text-(--progress)">
            {board.warnings.length} validation warning(s) detected
          </summary>
          <ul class="mt-2 list-disc space-y-1 pl-5 text-(--text)">
            {#each board.warnings as w, idx (idx)}
              <li>{w}</li>
            {/each}
          </ul>
        </details>
      {/if}

      <!-- Toolbar: View + Filters -->
      <section
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) p-3 shadow-(--shadow-sm)"
      >
        <div
          class="inline-flex rounded-lg border border-(--border) bg-(--surface-2) p-0.5 text-xs"
        >
          <button
            type="button"
            onclick={() => (view = "board")}
            class={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
              view === "board"
                ? "bg-(--surface) text-(--text) shadow-sm"
                : "text-(--muted) hover:text-(--text)"
            }`}
          >
            <LayoutGrid class="h-3.5 w-3.5" />
            Board
          </button>
          <button
            type="button"
            onclick={() => (view = "roadmap")}
            class={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
              view === "roadmap"
                ? "bg-(--surface) text-(--text) shadow-sm"
                : "text-(--muted) hover:text-(--text)"
            }`}
          >
            <ListChecks class="h-3.5 w-3.5" />
            Roadmap
          </button>
        </div>

        <div class="flex flex-1 flex-wrap items-center justify-end gap-2">
          <div class="relative min-w-50 flex-1 sm:max-w-xs">
            <Search
              class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--muted)"
            />
            <input
              type="search"
              bind:value={search}
              placeholder="Search ID, title, owner, branch..."
              class="w-full rounded-lg border border-(--border) bg-(--surface-2) py-1.5 pl-8 pr-3 text-xs focus:border-(--accent) focus:outline-none"
            />
          </div>

          <select
            bind:value={prefixFilter}
            aria-label="Filter by prefix"
            class="rounded-lg border border-(--border) bg-(--surface-2) px-2.5 py-1.5 text-xs focus:border-(--accent) focus:outline-none"
          >
            <option value="">All Prefixes</option>
            {#each board.prefixes as p (p)}
              <option value={p}>{p}</option>
            {/each}
          </select>

          <select
            bind:value={ownerFilter}
            aria-label="Filter by owner"
            class="rounded-lg border border-(--border) bg-(--surface-2) px-2.5 py-1.5 text-xs focus:border-(--accent) focus:outline-none"
          >
            <option value="">All Owners</option>
            {#each board.owners as o (o)}
              <option value={o}>{o}</option>
            {/each}
          </select>

          <select
            bind:value={phaseFilter}
            aria-label="Filter by phase"
            class="rounded-lg border border-(--border) bg-(--surface-2) px-2.5 py-1.5 text-xs focus:border-(--accent) focus:outline-none"
          >
            <option value="">All Phases</option>
            {#each board.phases as ph (ph)}
              <option value={ph}>{ph}</option>
            {/each}
          </select>

          {#if hasActiveFilters}
            <button
              type="button"
              onclick={clearFilters}
              class="inline-flex items-center gap-1 rounded-lg border border-(--border) px-2.5 py-1.5 text-xs text-(--muted) hover:text-(--text) cursor-pointer"
            >
              <X class="h-3.5 w-3.5" />
              Clear
            </button>
          {/if}
        </div>
      </section>

      <!-- Main Content -->
      {#if view === "board"}
        <section
          class="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4 items-start"
        >
          {#each COLUMNS as col (col.key)}
            {@const items = filteredTickets.filter(
              (t) => t.boardColumn === col.key,
            )}
            <div
              class="rounded-xl border border-(--border) bg-(--surface-2) p-3 min-h-55"
            >
              <div class="flex items-center justify-between px-1 pb-3">
                <div
                  class="flex items-center gap-2 text-xs font-bold uppercase tracking-wider"
                >
                  <span class={`h-2 w-2 rounded-full ${col.dotClass}`}></span>
                  {col.label}
                </div>
                <span
                  class="rounded-full border border-(--border) bg-(--surface) px-2 py-0.5 text-[11px] font-semibold text-(--muted)"
                >
                  {items.length}
                </span>
              </div>

              <div class="space-y-2.5">
                {#if items.length === 0}
                  <div
                    class="rounded-lg border border-dashed border-(--border) py-8 text-center text-xs text-(--muted)"
                  >
                    No tickets
                  </div>
                {:else}
                  {#each items as t (t.id)}
                    {@render ticketCard(t)}
                  {/each}
                {/if}
              </div>
            </div>
          {/each}
        </section>
      {:else}
        <section class="space-y-4">
          {#each board.phases as ph (ph)}
            {@const phaseItems = filteredTickets.filter((t) => t.phase === ph)}
            {#if phaseItems.length > 0}
              {@const phaseDone = phaseItems.filter(
                (t) => t.boardColumn === "DONE",
              ).length}
              {@const pct = Math.round((phaseDone / phaseItems.length) * 100)}
              <div
                class="rounded-xl border border-(--border) bg-(--surface) p-4 sm:p-5 shadow-(--shadow-sm)"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h2 class="text-sm font-bold">{ph}</h2>
                  <span class="text-xs text-(--muted)">
                    {phaseDone}/{phaseItems.length} DONE ({pct}%)
                  </span>
                </div>
                <div
                  class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--surface-2)"
                >
                  <div
                    class="h-full bg-(--done)"
                    style={`width: ${pct}%`}
                  ></div>
                </div>
                <div
                  class="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                >
                  {#each phaseItems as t (t.id)}
                    {@render ticketCard(t)}
                  {/each}
                </div>
              </div>
            {/if}
          {/each}
        </section>
      {/if}
    {/if}
  </main>
</div>

<TicketDrawer
  ticket={selectedTicket}
  onClose={() => (selectedId = null)}
  onSelectTicket={(id) => (selectedId = id)}
/>
