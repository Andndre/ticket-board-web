<script lang="ts">
  import { Check, Copy, GitBranch, FolderGit2, X, ArrowRight } from '@lucide/svelte';
  import {
    buildSessionPrompt,
    type PromptMode,
    type Ticket,
    type CompanionSuggestion,
  } from './tickets';

  interface Props {
    ticket: Ticket | null;
    onClose: () => void;
    onSelectTicket: (id: string) => void;
  }

  let { ticket, onClose, onSelectTicket }: Props = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let selectedCompanions = $state<string[]>([]);
  let promptMode = $state<PromptMode>('branch');
  let copiedPrompt = $state(false);
  let copiedBranch = $state(false);

  const supportsClosedBy =
    typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

  $effect(() => {
    if (!dialogEl) return;
    if (ticket && !dialogEl.open) {
      dialogEl.showModal();
    } else if (!ticket && dialogEl.open) {
      dialogEl.close();
    }
  });

  // Reset companion selection when switching tickets
  $effect(() => {
    if (ticket?.id) {
      selectedCompanions = [];
      copiedPrompt = false;
      copiedBranch = false;
    }
  });

  const promptText = $derived(
    ticket ? buildSessionPrompt(ticket, selectedCompanions, promptMode) : ''
  );

  function handleDialogClose() {
    if (dialogEl) {
      dialogEl.returnValue = '';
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

  async function copyText(text: string, which: 'prompt' | 'branch') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (which === 'prompt') {
      copiedPrompt = true;
      setTimeout(() => (copiedPrompt = false), 2000);
    } else {
      copiedBranch = true;
      setTimeout(() => (copiedBranch = false), 1800);
    }
  }

  function pillClass(col: Ticket['boardColumn']): string {
    switch (col) {
      case 'READY':
        return 'bg-[var(--ready-soft)] text-[var(--ready)]';
      case 'IN_PROGRESS':
        return 'bg-[var(--progress-soft)] text-[var(--progress)]';
      case 'BLOCKED':
        return 'bg-[var(--blocked-soft)] text-[var(--blocked)]';
      case 'DONE':
        return 'bg-[var(--done-soft)] text-[var(--done)]';
      default:
        return 'bg-[var(--waiting-soft)] text-[var(--waiting)]';
    }
  }

  function parseSectionLines(body: string) {
    return body.split('\n').map((line) => {
      const doneMatch = line.match(/^\s*-\s+\[[xX]\]\s+(.+)$/);
      if (doneMatch) return { type: 'done' as const, text: doneMatch[1] };
      const todoMatch = line.match(/^\s*-\s+\[\s\]\s+(.+)$/);
      if (todoMatch) return { type: 'todo' as const, text: todoMatch[1] };
      return { type: 'text' as const, text: line };
    });
  }
</script>

{#snippet companionGroup(label: string, items: CompanionSuggestion[])}
  {#if items.length > 0}
    <div class="space-y-1.5">
      <div class="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
        {label}
      </div>
      <div class="space-y-1">
        {#each items as item (item.id)}
          <label
            class="flex cursor-pointer items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs hover:border-[var(--accent)]"
          >
            <input
              type="checkbox"
              class="mt-0.5 accent-[var(--accent)]"
              checked={selectedCompanions.includes(item.id)}
              onchange={() => toggleCompanion(item.id)}
            />
            <span>
              <strong class="font-mono text-[var(--accent)]">{item.id}</strong>
              — {item.title}
              <span class="text-[var(--muted)]">({item.reason})</span>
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
            <span class="font-mono text-xs text-[var(--muted)]">{ticket.path}</span>
          </div>
          <h1 id="drawer-title" class="mt-1.5 text-lg font-bold tracking-tight">
            <span class="font-mono text-[var(--accent)]">{ticket.id}</span> — {ticket.title}
          </h1>
        </div>

        <button
          type="button"
          onclick={() => dialogEl?.close()}
          aria-label="Close ticket details"
          class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
        >
          <X class="h-3.5 w-3.5" />
          Close
        </button>
      </div>

      <!-- Meta Grid -->
      <div
        class="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-xs"
      >
        <div>
          <div class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Status</div>
          <div class="mt-0.5 font-semibold">{ticket.status}</div>
        </div>
        <div>
          <div class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Phase</div>
          <div class="mt-0.5 font-semibold">{ticket.phase}</div>
        </div>
        <div>
          <div class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Owner</div>
          <div class="mt-0.5 font-semibold">{ticket.owner}</div>
        </div>
        <div class="col-span-2 sm:col-span-2">
          <div class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Branch</div>
          <div class="mt-0.5 flex items-center gap-1.5">
            <code class="font-mono text-xs">{ticket.branch || '-'}</code>
            {#if ticket.branch && ticket.branch !== '-'}
              <button
                type="button"
                onclick={() => copyText(ticket!.branch, 'branch')}
                class="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] hover:border-[var(--accent)] cursor-pointer"
                title="Copy branch name"
              >
                {#if copiedBranch}
                  <Check class="h-3 w-3 text-[var(--done)]" />
                {:else}
                  <Copy class="h-3 w-3" />
                {/if}
              </button>
            {/if}
          </div>
        </div>
        <div>
          <div class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Updated</div>
          <div class="mt-0.5 font-mono">{ticket.updated || '-'}</div>
        </div>

        <div class="col-span-2 sm:col-span-3 flex flex-wrap gap-4 border-t border-[var(--border)] pt-2.5">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Depends:</span>
            {#if ticket.depends.length === 0}
              <span class="text-[var(--muted)]">none</span>
            {:else}
              {#each ticket.depends as dep (dep)}
                <button
                  type="button"
                  onclick={() => onSelectTicket(dep)}
                  class="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-xs hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                >
                  {dep}
                </button>
              {/each}
            {/if}
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Unblocks:</span>
            {#if ticket.unblocks.length === 0}
              <span class="text-[var(--muted)]">none</span>
            {:else}
              {#each ticket.unblocks as u (u)}
                <button
                  type="button"
                  onclick={() => onSelectTicket(u)}
                  class="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-xs hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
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
      <section class="rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-bold">Copy Prompt for New AI Session</h2>
            <p class="text-xs text-[var(--muted)]">
              Token-efficient prompt scoped strictly to this ticket and its allowed paths.
            </p>
          </div>
          <button
            type="button"
            onclick={() => copyText(promptText, 'prompt')}
            class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] shadow-sm hover:opacity-90 cursor-pointer"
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

        <!-- Mode Switch -->
        <div class="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-xs">
          <button
            type="button"
            onclick={() => (promptMode = 'branch')}
            class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
              promptMode === 'branch'
                ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <GitBranch class="h-3.5 w-3.5" />
            Standard Branch
          </button>
          <button
            type="button"
            onclick={() => (promptMode = 'worktree')}
            class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
              promptMode === 'worktree'
                ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <FolderGit2 class="h-3.5 w-3.5" />
            Dedicated Worktree
          </button>
        </div>

        {@render companionGroup('Next unblocked after this finishes', ticket.companions.unblockedNext)}
        {@render companionGroup('Other READY in same phase', ticket.companions.samePhaseReady)}
        {@render companionGroup('Other READY tickets', ticket.companions.otherReady)}

        <textarea
          readonly
          rows="7"
          value={promptText}
          aria-label="Generated session prompt"
          class="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 font-mono text-xs leading-relaxed text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        ></textarea>
      </section>

      <!-- Ticket Markdown Sections -->
      <div class="space-y-3 pb-4">
        {#each ticket.sections as sec (sec.heading)}
          <div class="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
            <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              {sec.heading}
            </h3>
            <div class="mt-2 space-y-1 text-xs leading-relaxed">
              {#each parseSectionLines(sec.body) as line, idx (idx)}
                {#if line.type === 'done'}
                  <div class="flex items-start gap-2 text-[var(--done)]">
                    <span class="mt-0.5 font-mono font-bold">[x]</span>
                    <span class="line-through opacity-80">{line.text}</span>
                  </div>
                {:else if line.type === 'todo'}
                  <div class="flex items-start gap-2">
                    <span class="mt-0.5 font-mono text-[var(--muted)]">[ ]</span>
                    <span>{line.text}</span>
                  </div>
                {:else if line.text.trim() === ''}
                  <div class="h-1"></div>
                {:else}
                  <div class="whitespace-pre-wrap">{line.text}</div>
                {/if}
              {/each}
            </div>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</dialog>
