<script lang="ts">
  import { untrack } from "svelte";
  import {
    Check,
    Copy,
    GitBranch,
    FolderGit2,
    X,
    ArrowRight,
  } from "@lucide/svelte";
  import {
    buildSessionPrompt,
    type ExecutionMode,
    type PromptMode,
    type Ticket,
    type CompanionSuggestion,
  } from "./tickets";
  import MarkdownView from "./MarkdownView.svelte";

  interface Props {
    ticket: Ticket | null;
    onClose: () => void;
    onSelectTicket: (id: string) => void;
  }

  let { ticket, onClose, onSelectTicket }: Props = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let selectedCompanions = $state<string[]>([]);
  let promptMode = $state<PromptMode>("branch");
  let executionMode = $state<ExecutionMode>("standard");
  let openPrOnDone = $state(true);
  let copiedPrompt = $state(false);
  let copiedBranch = $state(false);

  const supportsClosedBy =
    typeof HTMLDialogElement !== "undefined" &&
    "closedBy" in HTMLDialogElement.prototype;

  $effect(() => {
    if (!dialogEl) return;
    if (ticket && !dialogEl.open) {
      dialogEl.showModal();
    } else if (!ticket && dialogEl.open) {
      dialogEl.close();
    }
  });

  // Reset companion selection only when switching to a different ticket
  let lastTicketId: string | null = null;
  $effect(() => {
    const currentId = ticket?.id ?? null;
    if (currentId !== lastTicketId) {
      lastTicketId = currentId;
      selectedCompanions = [];
      copiedPrompt = false;
      copiedBranch = false;
      return;
    }
    if (ticket) {
      const availableIds = new Set([
        ...ticket.companions.unblockedNext.map((c) => c.id),
        ...ticket.companions.samePhaseReady.map((c) => c.id),
        ...ticket.companions.otherReady.map((c) => c.id),
      ]);
      const currentSelected = untrack(() => selectedCompanions);
      const pruned = currentSelected.filter((id) => availableIds.has(id));
      if (pruned.length !== currentSelected.length) {
        selectedCompanions = pruned;
      }
    }
  });

  const promptText = $derived(
    ticket && ticket.status !== "DONE"
      ? buildSessionPrompt(
          ticket,
          selectedCompanions,
          promptMode,
          openPrOnDone,
          executionMode,
        )
      : "",
  );

  function handleDialogClose() {
    if (dialogEl) {
      dialogEl.returnValue = "";
    }
    onClose();
  }

  function handleBackdropFallbackClick(event: MouseEvent) {
    if (supportsClosedBy || !dialogEl || event.target !== dialogEl) return;
    const rect = dialogEl.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) {
      dialogEl.close();
    }
  }

  function toggleCompanion(id: string) {
    copiedPrompt = false;
    if (selectedCompanions.includes(id)) {
      selectedCompanions = selectedCompanions.filter((c) => c !== id);
    } else {
      selectedCompanions = [...selectedCompanions, id];
    }
  }

  async function copyText(text: string, which: "prompt" | "branch") {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    if (which === "prompt") {
      copiedPrompt = true;
      setTimeout(() => (copiedPrompt = false), 2000);
    } else {
      copiedBranch = true;
      setTimeout(() => (copiedBranch = false), 1800);
    }
  }

  function pillClass(col: Ticket["boardColumn"]): string {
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

{#snippet companionGroup(label: string, items: CompanionSuggestion[])}
  {#if items.length > 0}
    <div class="space-y-1.5">
      <div
        class="text-[11px] font-semibold uppercase tracking-wider text-(--muted)"
      >
        {label}
      </div>
      <div class="space-y-1">
        {#each items as item (item.id)}
          <label
            class="flex cursor-pointer items-start gap-2 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs hover:border-(--accent)"
          >
            <input
              type="checkbox"
              class="mt-0.5 accent-(--accent)"
              checked={selectedCompanions.includes(item.id)}
              onchange={() => toggleCompanion(item.id)}
            />
            <span>
              <strong class="font-mono text-(--accent)">{item.id}</strong>
              — {item.title}
              <span class="text-(--muted)">({item.reason})</span>
            </span>
          </label>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

<dialog
  bind:this={dialogEl}
  closedby="any"
  aria-labelledby="drawer-title"
  onclose={handleDialogClose}
  onclick={handleBackdropFallbackClick}
  class="ticket-drawer"
>
  {#if ticket}
    <div class="flex h-full flex-col overflow-y-auto p-5 sm:p-6 gap-5">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${pillClass(ticket.boardColumn)}`}
            >
              {ticket.boardColumn}
            </span>
            <span class="font-mono text-xs text-(--muted)">
              {ticket.path}
            </span>
          </div>
          <h1 id="drawer-title" class="mt-1.5 text-lg font-bold tracking-tight">
            <span class="font-mono text-(--accent)">{ticket.id}</span> — {ticket.title}
          </h1>
        </div>

        <button
          type="button"
          onclick={() => dialogEl?.close()}
          aria-label="Close ticket details"
          class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-(--border) bg-(--surface-2) px-2.5 py-1.5 text-xs font-medium hover:border-(--accent) cursor-pointer"
        >
          <X class="h-3.5 w-3.5" />
          Close
        </button>
      </div>

      <!-- Meta Grid -->
      <div
        class="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-(--border) bg-(--surface-2) p-3.5 text-xs"
      >
        <div>
          <div
            class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
          >
            Status
          </div>
          <div class="mt-0.5 font-semibold">{ticket.status}</div>
        </div>
        <div>
          <div
            class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
          >
            Phase
          </div>
          <div class="mt-0.5 font-semibold">{ticket.phase}</div>
        </div>
        <div>
          <div
            class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
          >
            Owner
          </div>
          <div class="mt-0.5 font-semibold">{ticket.owner}</div>
        </div>
        <div class="col-span-2 sm:col-span-2">
          <div
            class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
          >
            Branch
          </div>
          <div class="mt-0.5 flex items-center gap-1.5">
            <code class="font-mono text-xs">{ticket.branch || "-"}</code>
            {#if ticket.branch && ticket.branch !== "-"}
              <button
                type="button"
                onclick={() => copyText(ticket!.branch, "branch")}
                class="inline-flex items-center gap-1 rounded border border-(--border) bg-(--surface) px-1.5 py-0.5 text-[10px] hover:border-(--accent) cursor-pointer"
                title="Copy branch name"
              >
                {#if copiedBranch}
                  <Check class="h-3 w-3 text-(--done)" />
                {:else}
                  <Copy class="h-3 w-3" />
                {/if}
              </button>
            {/if}
          </div>
        </div>
        <div>
          <div
            class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
          >
            Updated
          </div>
          <div class="mt-0.5 font-mono">{ticket.updated || "-"}</div>
        </div>

        <div
          class="col-span-2 sm:col-span-3 flex flex-wrap gap-4 border-t border-(--border) pt-2.5"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
            >
              Depends:
            </span>
            {#if ticket.depends.length === 0}
              <span class="text-(--muted)">none</span>
            {:else}
              {#each ticket.depends as dep (dep)}
                <button
                  type="button"
                  onclick={() => onSelectTicket(dep)}
                  class="rounded border border-(--border) bg-(--surface) px-2 py-0.5 font-mono text-xs hover:border-(--accent) hover:text-(--accent) cursor-pointer"
                >
                  {dep}
                </button>
              {/each}
            {/if}
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
            >
              Unblocks:
            </span>
            {#if ticket.unblocks.length === 0}
              <span class="text-(--muted)">none</span>
            {:else}
              {#each ticket.unblocks as u (u)}
                <button
                  type="button"
                  onclick={() => onSelectTicket(u)}
                  class="inline-flex items-center gap-1 rounded border border-(--border) bg-(--surface) px-2 py-0.5 font-mono text-xs hover:border-(--accent) hover:text-(--accent) cursor-pointer"
                >
                  <ArrowRight class="h-3 w-3" />
                  {u}
                </button>
              {/each}
            {/if}
          </div>
        </div>
      </div>

      <!-- Prompt Builder -->
      {#if ticket.status !== "DONE"}
        <section
          class="rounded-xl border border-(--accent) bg-(--accent-soft) p-4 space-y-3"
        >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-bold">Copy Prompt for New AI Session</h2>
            <p class="text-xs text-(--muted)">
              Token-efficient prompt scoped strictly to this ticket and its
              allowed paths.
            </p>
          </div>
          <button
            type="button"
            onclick={() => copyText(promptText, "prompt")}
            class="inline-flex items-center gap-1.5 rounded-lg bg-(--accent) px-3 py-1.5 text-xs font-semibold text-(--accent-text) shadow-sm hover:opacity-90 cursor-pointer"
          >
            {#if copiedPrompt}
              <Check class="h-3.5 w-3.5" />
              Copied!
            {:else}
              <Copy class="h-3.5 w-3.5" />
              Copy Prompt
            {/if}
          </button>
        </div>

        <!-- Mode Switch & PR Toggle -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div
            class="inline-flex rounded-lg border border-(--border) bg-(--surface) p-0.5 text-xs"
          >
            <button
              type="button"
              onclick={() => (promptMode = "branch")}
              class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                promptMode === "branch"
                  ? "bg-(--accent) text-(--accent-text)"
                  : "text-(--muted) hover:text-(--text)"
              }`}
            >
              <GitBranch class="h-3.5 w-3.5" />
              Standard Branch
            </button>
            <button
              type="button"
              onclick={() => (promptMode = "worktree")}
              class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                promptMode === "worktree"
                  ? "bg-(--accent) text-(--accent-text)"
                  : "text-(--muted) hover:text-(--text)"
              }`}
            >
              <FolderGit2 class="h-3.5 w-3.5" />
              Dedicated Worktree
            </button>
          </div>

          <label
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1 text-xs font-medium text-(--text) hover:border-(--accent)"
          >
            <input
              type="checkbox"
              class="accent-(--accent)"
              bind:checked={openPrOnDone}
            />
            <span>Push &amp; open PR on DONE</span>
          </label>
        </div>

        <!-- Execution Loop Mode -->
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="text-[11px] font-semibold uppercase tracking-wide text-(--muted)"
          >
            Loop:
          </span>
          <div
            class="inline-flex rounded-lg border border-(--border) bg-(--surface) p-0.5 text-xs"
          >
            {#each [
              { id: "standard", label: "Standard" },
              { id: "goal", label: "Antigravity /goal" },
              { id: "codex", label: "Codex Loop" },
            ] as const as opt (opt.id)}
              <button
                type="button"
                onclick={() => {
                  executionMode = opt.id;
                  copiedPrompt = false;
                }}
                class={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                  executionMode === opt.id
                    ? "bg-(--accent) text-(--accent-text)"
                    : "text-(--muted) hover:text-(--text)"
                }`}
              >
                {opt.label}
              </button>
            {/each}
          </div>
        </div>

        {@render companionGroup(
          "Next unblocked after this finishes",
          ticket.companions.unblockedNext,
        )}
        {@render companionGroup(
          "Other READY in same phase",
          ticket.companions.samePhaseReady,
        )}
        {@render companionGroup(
          "Other READY tickets",
          ticket.companions.otherReady,
        )}

          <textarea
            readonly
            rows="7"
            value={promptText}
            aria-label="Generated session prompt"
            class="w-full rounded-lg border border-(--border) bg-(--surface) p-3 font-mono text-xs leading-relaxed text-(--text) focus:outline-none focus:ring-2 focus:ring-(--accent)"
          ></textarea>
        </section>
      {/if}

      <!-- Ticket Markdown Sections -->
      <div class="space-y-3 pb-4">
        {#each ticket.sections as sec (sec.heading)}
          <div
            class="rounded-xl border border-(--border) bg-(--surface-2) p-3.5"
          >
            <h3
              class="text-xs font-bold uppercase tracking-wider text-(--muted)"
            >
              {sec.heading}
            </h3>
            <div class="mt-2.5">
              <MarkdownView content={sec.body} />
            </div>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</dialog>
