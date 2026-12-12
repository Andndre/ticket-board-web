<script lang="ts">
  import { Check } from "@lucide/svelte";
  import { parseMarkdown, type InlineToken } from "./markdown";

  interface Props {
    content: string;
  }

  let { content }: Props = $props();

  const blocks = $derived(parseMarkdown(content));
</script>

{#snippet renderInline(tokens: InlineToken[])}
  {#each tokens as tok, idx (idx)}
    {#if tok.type === "text"}
      {tok.text}
    {:else if tok.type === "code"}
      <code
        class="rounded border border-(--border) bg-(--surface) px-1 py-0.5 font-mono text-[11px] text-(--accent)"
      >
        {tok.text}
      </code>
    {:else if tok.type === "strong"}
      <strong class="font-semibold text-(--text)">
        {@render renderInline(tok.tokens)}
      </strong>
    {:else if tok.type === "em"}
      <em class="italic">{@render renderInline(tok.tokens)}</em>
    {:else if tok.type === "del"}
      <del class="line-through text-(--muted)">
        {@render renderInline(tok.tokens)}
      </del>
    {:else if tok.type === "link"}
      <a
        href={tok.href}
        target="_blank"
        rel="noopener noreferrer"
        class="text-(--accent) underline underline-offset-2 hover:opacity-80"
      >
        {tok.label}
      </a>
    {/if}
  {/each}
{/snippet}

<div class="space-y-2.5 text-xs leading-relaxed text-(--text)">
  {#each blocks as block, bIdx (bIdx)}
    {#if block.type === "heading"}
      <div
        class={`font-bold tracking-tight text-(--text) ${
          block.level <= 3 ? "text-[13px] pt-1" : "text-xs pt-0.5"
        }`}
      >
        {@render renderInline(block.tokens)}
      </div>
    {:else if block.type === "paragraph"}
      <p class="m-0">{@render renderInline(block.tokens)}</p>
    {:else if block.type === "hr"}
      <hr class="border-0 border-t border-(--border) my-2" />
    {:else if block.type === "code"}
      <div
        class="overflow-hidden rounded-lg border border-(--border) bg-(--surface)"
      >
        {#if block.lang}
          <div
            class="border-b border-(--border) bg-(--surface-2) px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-(--muted)"
          >
            {block.lang}
          </div>
        {/if}
        <pre
          class="m-0 overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-(--text)"><code>{block.code}</code></pre>
      </div>
    {:else if block.type === "blockquote"}
      <blockquote
        class="m-0 space-y-1 rounded-r-lg border-l-2 border-(--accent) bg-(--surface)/70 py-1.5 pl-3 pr-2 text-(--muted)"
      >
        {#each block.lines as line, lIdx (lIdx)}
          <p class="m-0">{@render renderInline(line)}</p>
        {/each}
      </blockquote>
    {:else if block.type === "table"}
      <div class="overflow-x-auto rounded-lg border border-(--border)">
        <table class="w-full border-collapse text-left text-xs">
          <thead class="bg-(--surface)">
            <tr>
              {#each block.headers as header, hIdx (hIdx)}
                <th
                  class="border-b border-(--border) px-2.5 py-1.5 font-semibold text-(--text)"
                >
                  {@render renderInline(header)}
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as row, rIdx (rIdx)}
              <tr class="border-b border-(--border) last:border-b-0">
                {#each row as cell, cIdx (cIdx)}
                  <td class="px-2.5 py-1.5 align-top">
                    {@render renderInline(cell)}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if block.type === "list"}
      <ul class="m-0 list-none space-y-1.5 p-0">
        {#each block.items as item, iIdx (iIdx)}
          <li
            class="flex items-start gap-2"
            style={item.indent > 0
              ? `padding-left: ${item.indent * 16}px`
              : undefined}
          >
            {#if item.checked !== null}
              <span
                aria-hidden="true"
                class={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                  item.checked
                    ? "border-(--done) bg-(--done) text-white"
                    : "border-(--border) bg-(--surface)"
                }`}
              >
                {#if item.checked}
                  <Check class="h-2.5 w-2.5" strokeWidth={3} />
                {/if}
              </span>
              <input
                type="checkbox"
                checked={item.checked}
                disabled
                tabindex="-1"
                aria-label={item.checked ? "Completed item" : "Pending item"}
                class="sr-only"
              />
              <span
                class={item.checked
                  ? "text-(--muted) line-through decoration-(--done)/50"
                  : "text-(--text)"}
              >
                {@render renderInline(item.tokens)}
              </span>
            {:else if block.ordered}
              <span
                class="mt-0.5 min-w-4 shrink-0 font-mono text-[11px] font-semibold text-(--muted)"
              >
                {iIdx + 1}.
              </span>
              <span>{@render renderInline(item.tokens)}</span>
            {:else}
              <span
                aria-hidden="true"
                class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-(--accent)/75"
              ></span>
              <span>{@render renderInline(item.tokens)}</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/each}
</div>
