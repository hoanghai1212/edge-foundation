<script lang="ts">
  import { onMount } from "svelte";
  import {
    fetchCapabilities,
    runAiCompletion,
    type AiCompletionResult,
    type AiUseCase
  } from "../../api/client.js";
  import {
    Badge,
    Button,
    Card,
    EmptyState,
    PageHeader,
    Select,
    Textarea,
    notifyError,
    notifySuccess,
    type SelectOption
  } from "../../ui/index.js";

  let useCases = $state<AiUseCase[]>([]);
  let aiUseCaseId = $state("core.summarize");
  let aiPrompt = $state("Summarize onboarding note for alice@example.com");
  let aiOutput = $state<AiCompletionResult | null>(null);
  let running = $state(false);

  const useCaseOptions = $derived<ReadonlyArray<SelectOption>>(
    useCases.length > 0
      ? useCases.map((uc) => ({
          value: uc.id,
          label: uc.id,
          description: uc.description
        }))
      : [{ value: "core.summarize", label: "core.summarize", description: "Summarize safely" }]
  );

  async function loadUseCases(): Promise<void> {
    try {
      const cap = await fetchCapabilities();
      useCases = cap.aiUseCases;
      if (useCases[0] && !useCases.some((u) => u.id === aiUseCaseId)) {
        aiUseCaseId = useCases[0].id;
      }
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Unable to load AI use cases");
    }
  }

  async function handleRun(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    running = true;
    try {
      aiOutput = await runAiCompletion(aiUseCaseId, aiPrompt);
      notifySuccess("AI completion finished");
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "AI request failed");
    } finally {
      running = false;
    }
  }

  onMount(() => {
    void loadUseCases();
  });
</script>

<div class="space-y-5">
  <PageHeader title="AI Gateway" description="Single routed inference boundary with PII redaction" />

  <div class="grid gap-4 lg:grid-cols-3">
    <Card title="Playground" class="lg:col-span-2">
      <form class="space-y-3" onsubmit={handleRun}>
        <Select
          label="Registered Use Case"
          bind:value={aiUseCaseId}
          options={useCaseOptions}
        />
        <Textarea label="Prompt" bind:value={aiPrompt} rows={4} />
        <Button type="submit" variant="primary" size="md" disabled={running}>
          {running ? "Running..." : "Run Completion"}
        </Button>
      </form>

      {#if aiOutput}
        <div class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <div class="mb-2 flex flex-wrap gap-2">
            <Badge tone="brand">{aiOutput.provider}</Badge>
            <Badge tone={aiOutput.redacted ? "warning" : "neutral"}>
              {aiOutput.redacted ? "PII Redacted" : "No Redaction"}
            </Badge>
            <Badge tone="neutral">{aiOutput.latencyMs} ms</Badge>
          </div>
          <p class="whitespace-pre-wrap text-slate-800">{aiOutput.content}</p>
        </div>
      {/if}
    </Card>

    <Card title="Registered Use Cases" padding="sm">
      {#if useCases.length === 0}
        <EmptyState title="No use cases loaded" description="Start edge-gateway to inspect registered AI routes." />
      {:else}
        <div class="space-y-2.5">
          {#each useCases as uc (uc.id)}
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-mono text-xs font-semibold text-indigo-700">{uc.id}</span>
                <Badge tone={uc.redactPii ? "success" : "warning"}>
                  {uc.redactPii ? "PII Safe" : "Raw"}
                </Badge>
              </div>
              <p class="mt-1 text-[11px] text-slate-600">{uc.description}</p>
              <p class="mt-1 text-[10px] text-slate-400">
                Module: {uc.module} · Max tokens: {uc.maxTokens}
              </p>
            </div>
          {/each}
        </div>
      {/if}
    </Card>
  </div>
</div>
