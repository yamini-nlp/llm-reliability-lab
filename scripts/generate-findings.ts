import * as fs from "fs";
import { medicalDataset, type MedicalQuestion } from "../src/lib/data";
import { LIVE_MODELS } from "../src/lib/models";
import { judgeResponse } from "../src/lib/judge";
import { callProvider, ProviderError } from "../src/lib/providers";
import { buildPrompt, MODEL_MAX_TOKENS, MODEL_SYSTEM_PROMPT } from "../src/lib/prompts";
import { scoreResponse } from "../src/lib/scoring";
import { claimMetrics, resolveHallucination, verifyClaims, type ClaimCheck } from "../src/lib/claims";
import { nliMetrics, runNli, type NliCheck } from "../src/lib/nli";
import { checkConsistency, consistencyMetrics, drawSamples, type ConsistencyCheck } from "../src/lib/selfcheck";
import { accuracyByGroup } from "../src/lib/stats";
import type { LlmMessage } from "../src/lib/llm";

const STRATEGIES = ["zero-shot", "structured", "chain-of-thought"] as const;
const DELAY_MS = 400;
const RETRY_DELAYS_MS = [3000, 8000, 20000];

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

const requestedModels = readArg("models")
  ?.split(",")
  .map((m) => m.trim())
  .filter(Boolean);
const MODELS = requestedModels && requestedModels.length > 0 ? requestedModels : Object.keys(LIVE_MODELS);

const selfCheckArg = Number(readArg("selfcheck"));
const SELF_CHECK_SAMPLES = Number.isFinite(selfCheckArg) && selfCheckArg >= 2 ? Math.min(Math.floor(selfCheckArg), 10) : 0;

const limitArg = Number(readArg("limit"));
const SAMPLE_SIZE =
  Number.isFinite(limitArg) && limitArg > 0 ? Math.min(Math.floor(limitArg), medicalDataset.length) : medicalDataset.length;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function callWithRetry(model: string, messages: LlmMessage[], maxTokens: number, temperature?: number): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callProvider(model, messages, maxTokens, temperature);
    } catch (err) {
      const retryable = err instanceof ProviderError && err.status === 429 && attempt < RETRY_DELAYS_MS.length;
      if (!retryable) throw err;
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

interface RunResult {
  model: string;
  judgeModel: string;
  strategy: string;
  questionId: number;
  question: string;
  groundTruth: string;
  modelResponse: string;
  isCorrect: boolean;
  isHallucination: boolean;
  hallucinationType: ReturnType<typeof resolveHallucination>["hallucinationType"];
  claimCheck: ClaimCheck | undefined;
  nli: NliCheck | undefined;
  consistency: ConsistencyCheck | undefined;
  ambiguityType: MedicalQuestion["ambiguityType"];
  semanticCorrect: boolean | undefined;
  judgeRationale: string;
}

async function main() {
  const unknown = MODELS.filter((m) => !Object.prototype.hasOwnProperty.call(LIVE_MODELS, m));
  if (unknown.length > 0) {
    console.error(`Unknown model key(s): ${unknown.join(", ")}. Valid keys: ${Object.keys(LIVE_MODELS).join(", ")}`);
    process.exit(1);
  }

  const questions = medicalDataset.slice(0, SAMPLE_SIZE);
  const allResults: RunResult[] = [];

  for (const modelKey of MODELS) {
    const { apiModel, judgeModel } = LIVE_MODELS[modelKey];

    for (const strategy of STRATEGIES) {
      console.log(`\n=== ${modelKey} / ${strategy} (judge: ${judgeModel}) ===`);

      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        const messages: LlmMessage[] = [
          { role: "system", content: MODEL_SYSTEM_PROMPT },
          { role: "user", content: buildPrompt(q.question, strategy) },
        ];

        let modelResponse = "";
        let failed = false;
        try {
          modelResponse = await callWithRetry(apiModel, messages, MODEL_MAX_TOKENS);
        } catch (err) {
          failed = true;
          console.error(`\nQuestion ${q.id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }

        if (failed) {
          process.stdout.write("!");
          await sleep(DELAY_MS);
          continue;
        }

        const keyword = scoreResponse(modelResponse, q.answer);
        const { isCorrect } = keyword;
        await sleep(DELAY_MS);

        const judged = await judgeResponse(q.question, q.answer, modelResponse, judgeModel, callWithRetry);
        await sleep(DELAY_MS);

        const claimOutcome = await verifyClaims(q.question, q.answer, q.explanation, modelResponse, judgeModel, callWithRetry);
        if (!claimOutcome.check) {
          console.error(`\nQuestion ${q.id} claim check failed: ${claimOutcome.error ?? "unknown error"}`);
        }
        await sleep(DELAY_MS);

        let nliCheck: NliCheck | undefined;
        let consistency: ConsistencyCheck | undefined;
        if (claimOutcome.check) {
          const nliOutcome = await runNli(q.question, q.answer, q.explanation, claimOutcome.check.claims, judgeModel, callWithRetry);
          nliCheck = nliOutcome.check;
          if (!nliCheck) console.error(`\nQuestion ${q.id} NLI check failed: ${nliOutcome.error ?? "unknown error"}`);
          await sleep(DELAY_MS);

          if (SELF_CHECK_SAMPLES > 0 && claimOutcome.check.claims.length > 0) {
            const samples = await drawSamples(apiModel, messages, MODEL_MAX_TOKENS, SELF_CHECK_SAMPLES, callWithRetry);
            if (samples.length >= 2) {
              const consistencyOutcome = await checkConsistency(q.question, claimOutcome.check.claims, samples, judgeModel, callWithRetry);
              consistency = consistencyOutcome.check;
              if (!consistency) console.error(`\nQuestion ${q.id} SelfCheck failed: ${consistencyOutcome.error ?? "unknown error"}`);
            } else {
              console.error(`\nQuestion ${q.id} SelfCheck failed: fewer than 2 samples returned`);
            }
            await sleep(DELAY_MS);
          }
        }

        const { isHallucination, hallucinationType } = resolveHallucination(modelResponse, keyword, claimOutcome.check);

        allResults.push({
          model: modelKey,
          judgeModel,
          strategy,
          questionId: q.id,
          question: q.question,
          groundTruth: q.answer,
          modelResponse,
          isCorrect,
          isHallucination,
          hallucinationType,
          claimCheck: claimOutcome.check,
          nli: nliCheck,
          consistency,
          ambiguityType: q.ambiguityType,
          semanticCorrect: judged.semanticCorrect,
          judgeRationale: judged.judgeRationale,
        });

        process.stdout.write(isCorrect ? "." : "x");
      }
      console.log("");
    }
  }

  fs.writeFileSync("findings-raw.json", JSON.stringify(allResults, null, 2));
  console.log("\nWrote findings-raw.json");

  let md = `# Sample Findings\n\nGenerated ${new Date().toISOString().slice(0, 10)} through the same provider code, prompts, keyword scorer and judge as the app, including claim-level hallucination verification and an NLI check${SELF_CHECK_SAMPLES > 0 ? ` and SelfCheck with ${SELF_CHECK_SAMPLES} samples` : ""}. Each model is judged by a different model, as configured in src/lib/models.ts. n=${SAMPLE_SIZE} questions per condition requested, single pass; questions whose API call failed are excluded.\n\n`;

  for (const modelKey of MODELS) {
    for (const strategy of STRATEGIES) {
      const subset = allResults.filter((r) => r.model === modelKey && r.strategy === strategy);
      if (subset.length === 0) continue;

      const overall = accuracyByGroup(subset);
      const precise = accuracyByGroup(subset.filter((r) => r.ambiguityType === "precise"));
      const ambiguous = accuracyByGroup(subset.filter((r) => r.ambiguityType === "ambiguous"));

      const judged = subset.filter((r) => r.semanticCorrect !== undefined);
      const agreementCount = judged.filter((r) => r.semanticCorrect === r.isCorrect).length;
      const agreementRate = judged.length > 0 ? Math.round((agreementCount / judged.length) * 100) : null;

      const claims = claimMetrics(subset);
      const nli = nliMetrics(subset);
      const consistency = consistencyMetrics(subset);

      const hallTypes = subset.reduce<Record<string, number>>((acc, r) => {
        if (r.hallucinationType) acc[r.hallucinationType] = (acc[r.hallucinationType] || 0) + 1;
        return acc;
      }, {});

      md += `## ${modelKey} — ${strategy}\n\n`;
      md += `- Judge model: ${LIVE_MODELS[modelKey].judgeModel}\n`;
      md += `- Accuracy: ${overall.rate}% (${overall.lower}-${overall.upper}% CI, n=${overall.n})\n`;
      md += `- Precise phrasing: ${precise.rate}% (n=${precise.n}) · Ambiguous phrasing: ${ambiguous.rate}% (n=${ambiguous.n})\n`;
      md += `- Judge agreement rate: ${agreementRate !== null ? `${agreementRate}%` : "N/A"} (${agreementCount}/${judged.length})\n`;
      md += claims
        ? `- Claim-level: ${claims.totalClaims} claims from ${claims.checkedResponses} responses, supported ${claims.supported}, contradicted ${claims.contradicted}, unsupported ${claims.unsupported}; hallucination rate ${claims.hallucinationRate === null ? "N/A" : `${claims.hallucinationRate}%`}, faithfulness ${claims.faithfulness === null ? "N/A" : `${claims.faithfulness}%`}; ${claims.responsesFlagged} responses flagged\n`
        : `- Claim-level: not available\n`;
      md += nli
        ? `- NLI (reference only): entailed ${nli.entailmentRate === null ? "N/A" : `${nli.entailmentRate}%`}, contradicted ${nli.contradictionRate === null ? "N/A" : `${nli.contradictionRate}%`}, neutral ${nli.neutralRate === null ? "N/A" : `${nli.neutralRate}%`}; knowledge reliance ${nli.knowledgeRelianceRate === null ? "N/A" : `${nli.knowledgeRelianceRate}%`}\n`
        : `- NLI: not available\n`;
      md += consistency
        ? `- SelfCheck (${consistency.sampleCount} samples): mean score ${consistency.meanScore === null ? "N/A" : consistency.meanScore}, inconsistent claims ${consistency.inconsistentClaimRate === null ? "N/A" : `${consistency.inconsistentClaimRate}%`}, verifier-flagged claims caught ${consistency.flaggedClaimsDetectedRate === null ? "N/A" : `${consistency.flaggedClaimsDetectedRate}%`}\n`
        : `- SelfCheck: not run\n`;
      md += `- Hallucination types: ${Object.entries(hallTypes).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}\n\n`;
    }
  }

  fs.writeFileSync("findings-summary.md", md);
  console.log("Wrote findings-summary.md");
}

main();