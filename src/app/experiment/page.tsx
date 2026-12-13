"use client";
import { useEffect, useState, useRef } from "react";
import { useAppStore } from "@/lib/store";
import { medicalDataset, ExperimentResult } from "@/lib/data";
import { useRouter } from "next/navigation";
import { Play, Square, RotateCcw, CheckCircle, XCircle, AlertTriangle, Loader2, ArrowRight } from "lucide-react";
import { judgeResponse } from "@/lib/judge";
import { callLLM, type LlmMessage } from "@/lib/llm";
import { LIVE_MODELS, isLiveModel } from "@/lib/models";
import { judgeAccuracy } from "@/lib/stats";
import { buildPrompt, MODEL_MAX_TOKENS, MODEL_SYSTEM_PROMPT } from "@/lib/prompts";
import { scoreResponse } from "@/lib/scoring";
import { hallucinationHeadline, resolveHallucination, verifyClaims } from "@/lib/claims";
import { runNli, type NliOutcome } from "@/lib/nli";
import { checkConsistency, drawSamples, type ConsistencyOutcome } from "@/lib/selfcheck";

function getBaselineResponse(model: string, groundTruth: string): string {
  if (model === "oracle") {
    return groundTruth;
  }
  throw new Error(`getBaselineResponse called with unrecognized model id: "${model}"`);
}

export default function ExperimentPage() {
  const router = useRouter();
  const {
    config,
    setConfig,
    selectedQuestions,
    results,
    addResult,
    clearResults,
    setIsRunning,
    isRunning,
    progress,
    setProgress,
  } = useAppStore();

  const [currentIndex, setCurrentIndex] = useState(-1);
  const [currentResponse, setCurrentResponse] = useState("");
  const [done, setDone] = useState(() => !isRunning && results.length > 0 && progress === 100);
  const [apiError, setApiError] = useState<string | null>(null);
  const [failedCount, setFailedCount] = useState(0);
  const [judgeFailedCount, setJudgeFailedCount] = useState(0);
  const [judgeError, setJudgeError] = useState<string | null>(null);
  const [claimFailedCount, setClaimFailedCount] = useState(0);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [nliFailedCount, setNliFailedCount] = useState(0);
  const [nliError, setNliError] = useState<string | null>(null);
  const [selfFailedCount, setSelfFailedCount] = useState(0);
  const [selfError, setSelfError] = useState<string | null>(null);
  const [stage, setStage] = useState("");
  const runIdRef = useRef(0);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      setIsRunning(false);
    };
  }, [setIsRunning]);

  const isLive = isLiveModel(config.model);
  const judgeModel = isLive ? LIVE_MODELS[config.model].judgeModel : null;

  const effectiveStrategy = config.customPrompt?.trim() ? "custom" : config.promptStrategy;
  const selfCheckSamples = isLive ? config.selfCheckSamples ?? 0 : 0;
  const callsPerQuestion = isLive ? 4 + (selfCheckSamples > 0 ? selfCheckSamples + 1 : 0) : 0;

  const questions =
    selectedQuestions.length > 0
      ? selectedQuestions
      : medicalDataset.slice(0, config.sampleCount);

  const runExperiment = async () => {
    if (isRunning) return;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    const cancelled = () => runIdRef.current !== runId;
    clearResults();
    setFailedCount(0);
    setJudgeFailedCount(0);
    setJudgeError(null);
    setClaimFailedCount(0);
    setClaimError(null);
    setNliFailedCount(0);
    setNliError(null);
    setSelfFailedCount(0);
    setSelfError(null);
    setProgress(0);
    setCurrentResponse("");
    setDone(false);
    setApiError(null);
    setIsRunning(true);
    setCurrentIndex(0);

    for (let i = 0; i < questions.length; i++) {
      if (cancelled()) break;

      const q = questions[i];
      setCurrentIndex(i);
      setCurrentResponse("");

      let modelResponse = "";
      let failed = false;

      const liveMessages: LlmMessage[] = isLive
        ? [
            { role: "system", content: MODEL_SYSTEM_PROMPT },
            { role: "user", content: buildPrompt(q.question, config.promptStrategy, config.customPrompt) },
          ]
        : [];

      setStage("model response");

      try {
        if (isLive) {
          modelResponse = await callLLM(LIVE_MODELS[config.model].apiModel, liveMessages, MODEL_MAX_TOKENS);
        } else {
          await new Promise((r) => setTimeout(r, 300));
          modelResponse = getBaselineResponse(config.model, q.answer);
        }
      } catch (err: unknown) {
        if (cancelled()) break;
        const message = err instanceof Error ? err.message : "Unknown error";
        failed = true;
        setFailedCount((c) => c + 1);
        setApiError(`Question #${q.id} failed: ${message}`);
      }

      if (cancelled()) break;

      if (failed) {
        setProgress(Math.round(((i + 1) / questions.length) * 100));
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }

      setCurrentResponse(modelResponse);

      const keyword = scoreResponse(modelResponse, q.answer);

      setStage("judge");

      const judgeResult = judgeModel
        ? await judgeResponse(q.question, q.answer, modelResponse, judgeModel)
        : { semanticCorrect: undefined, judgeConfidence: undefined, judgeRationale: undefined };

      if (cancelled()) break;

      setStage("claim verification");

      const claimOutcome = judgeModel
        ? await verifyClaims(q.question, q.answer, q.explanation, modelResponse, judgeModel)
        : {};

      if (cancelled()) break;

      if (judgeModel && !claimOutcome.check) {
        setClaimFailedCount((c) => c + 1);
        if (claimOutcome.error) setClaimError(claimOutcome.error);
      }

      let nliOutcome: NliOutcome = {};
      let consistencyOutcome: ConsistencyOutcome = {};
      const claimCheck = claimOutcome.check;

      if (judgeModel && claimCheck) {
        setStage("NLI check");
        nliOutcome = await runNli(q.question, q.answer, q.explanation, claimCheck.claims, judgeModel);

        if (cancelled()) break;

        if (!nliOutcome.check) {
          setNliFailedCount((c) => c + 1);
          if (nliOutcome.error) setNliError(nliOutcome.error);
        }

        if (selfCheckSamples > 0 && claimCheck.claims.length > 0) {
          setStage(`SelfCheck sampling (${selfCheckSamples})`);
          const samples = await drawSamples(LIVE_MODELS[config.model].apiModel, liveMessages, MODEL_MAX_TOKENS, selfCheckSamples);

          if (cancelled()) break;

          if (samples.length < 2) {
            setSelfFailedCount((c) => c + 1);
            setSelfError("Fewer than 2 sample responses were returned.");
          } else {
            setStage("SelfCheck scoring");
            consistencyOutcome = await checkConsistency(q.question, claimCheck.claims, samples, judgeModel);

            if (cancelled()) break;

            if (!consistencyOutcome.check) {
              setSelfFailedCount((c) => c + 1);
              if (consistencyOutcome.error) setSelfError(consistencyOutcome.error);
            }
          }
        }
      }

      const { isHallucination, hallucinationType } = resolveHallucination(modelResponse, keyword, claimOutcome.check);

      if (judgeResult.judgeRationale === "judge_api_error" || judgeResult.judgeRationale === "judge_parse_error") {
        setJudgeFailedCount((c) => c + 1);
        if ("error" in judgeResult && judgeResult.error) setJudgeError(judgeResult.error);
      }

      const result: ExperimentResult = {
        questionId: q.id,
        question: q.question,
        groundTruth: q.answer,
        modelResponse,
        isCorrect: keyword.isCorrect,
        isHallucination,
        hallucinationType,
        claimCheck: claimOutcome.check,
        nli: nliOutcome.check,
        consistency: consistencyOutcome.check,
        model: config.model,
        promptStrategy: effectiveStrategy,
        ambiguityType: q.ambiguityType,
        semanticCorrect: judgeResult.semanticCorrect,
        judgeConfidence: judgeResult.judgeConfidence,
        judgeRationale: judgeResult.judgeRationale,
      };

      addResult(result);
      setProgress(Math.round(((i + 1) / questions.length) * 100));
      await new Promise((r) => setTimeout(r, 400));
    }

    if (cancelled()) return;

    setProgress(100);
    setIsRunning(false);
    setDone(true);
  };

  const stopExperiment = () => {
    runIdRef.current += 1;
    setIsRunning(false);
  };

  const reset = () => {
    runIdRef.current += 1;
    setIsRunning(false);
    clearResults();
    setCurrentIndex(-1);
    setCurrentResponse("");
    setDone(false);
    setProgress(0);
    setApiError(null);
    setFailedCount(0);
    setJudgeFailedCount(0);
    setJudgeError(null);
    setClaimFailedCount(0);
    setClaimError(null);
    setNliFailedCount(0);
    setNliError(null);
    setSelfFailedCount(0);
    setSelfError(null);
    setStage("");
  };

  const currentQ = currentIndex >= 0 ? questions[currentIndex] : null;
  const judgeStats = judgeAccuracy(results);
  const headline = hallucinationHeadline(results);

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <div className="mb-8">
        <div className="flex items-center gap-2 text-accent text-xs font-mono mb-2">
          <Play size={12} /> experiment runner
        </div>
        <h1 className="font-display text-3xl font-bold text-white mb-2">Run Experiment</h1>
        <p className="text-dim text-sm">
          {isLive ? "Live evaluation pipeline" : "Baseline evaluation pipeline (no API calls)"} · {questions.length} questions · {config.model} ·{" "}
          {effectiveStrategy}
        </p>
      </div>

      {apiError && (
        <div className="mb-4 p-4 rounded-xl border border-danger/30 bg-danger/5 text-danger text-xs font-mono">
          ⚠ {apiError}
          {failedCount > 1 ? ` (${failedCount} questions failed and were excluded from scoring)` : " (excluded from scoring)"}
        </div>
      )}

      {judgeFailedCount > 0 && judgeModel && (
        <div className="mb-4 p-4 rounded-xl border border-warn/30 bg-warn/5 text-warn text-xs font-mono">
          ⚠ LLM-as-judge ({judgeModel}) failed for {judgeFailedCount} {judgeFailedCount === 1 ? "response" : "responses"}; those were scored by the keyword heuristic only.{judgeError ? ` Reason: ${judgeError}` : " Check that the judge provider's API key is set."}
        </div>
      )}

      {claimFailedCount > 0 && judgeModel && (
        <div className="mb-4 p-4 rounded-xl border border-warn/30 bg-warn/5 text-warn text-xs font-mono">
          ⚠ Claim verification ({judgeModel}) failed for {claimFailedCount} {claimFailedCount === 1 ? "response" : "responses"}; those fell back to the keyword rule for hallucination flagging.{claimError ? ` Reason: ${claimError}` : ""}
        </div>
      )}

      {nliFailedCount > 0 && judgeModel && (
        <div className="mb-4 p-4 rounded-xl border border-warn/30 bg-warn/5 text-warn text-xs font-mono">
          ⚠ NLI check ({judgeModel}) failed for {nliFailedCount} {nliFailedCount === 1 ? "response" : "responses"}; those have no NLI result.{nliError ? ` Reason: ${nliError}` : ""}
        </div>
      )}

      {selfFailedCount > 0 && judgeModel && (
        <div className="mb-4 p-4 rounded-xl border border-warn/30 bg-warn/5 text-warn text-xs font-mono">
          ⚠ SelfCheck failed for {selfFailedCount} {selfFailedCount === 1 ? "response" : "responses"}; those have no consistency result.{selfError ? ` Reason: ${selfError}` : ""}
        </div>
      )}

      {isLive && !isRunning && !done && (
        <div className="mb-6 p-4 rounded-xl border border-border bg-surface/50">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <label htmlFor="selfcheck-samples" className="text-xs font-mono text-text">
              Consistency check (SelfCheck-style resampling)
            </label>
            <select
              id="selfcheck-samples"
              value={config.selfCheckSamples ?? 0}
              onChange={(e) => setConfig({ selfCheckSamples: parseInt(e.target.value, 10) })}
              className="bg-surface border border-border text-dim text-xs font-mono rounded-lg px-3 py-2 outline-none"
            >
              <option value={0}>Off</option>
              <option value={3}>3 samples per question</option>
              <option value={5}>5 samples per question</option>
            </select>
          </div>
          <p className="mt-2 text-[10px] font-mono text-muted leading-relaxed">
            Each question makes up to {callsPerQuestion} model calls: the answer, the judge, claim verification and the NLI check{selfCheckSamples > 0 ? `, plus ${selfCheckSamples} resampled answers and one consistency check` : ""}. Resampling uses temperature 1 and is slower on rate-limited free tiers.
          </p>
        </div>
      )}

      <div className="flex items-center gap-3 mb-6">
        {!isRunning && !done && (
          <button
            onClick={runExperiment}
            className="flex items-center gap-2 px-5 py-2.5 bg-accent text-bg rounded-lg font-mono text-sm font-bold hover:bg-accent/90 transition-all"
          >
            <Play size={14} /> Start Experiment
          </button>
        )}
        {isRunning && (
          <button
            onClick={stopExperiment}
            className="flex items-center gap-2 px-5 py-2.5 bg-danger/20 border border-danger/30 text-danger rounded-lg font-mono text-sm hover:bg-danger/30 transition-all"
          >
            <Square size={14} /> Stop
          </button>
        )}
        <button
          onClick={reset}
          className="flex items-center gap-2 px-4 py-2.5 border border-border text-dim rounded-lg font-mono text-sm hover:text-text hover:border-border/80 transition-all"
        >
          <RotateCcw size={14} /> Reset
        </button>
        {done && (
          <button
            onClick={() => router.push("/results")}
            className="ml-auto flex items-center gap-2 px-5 py-2.5 bg-accent3/20 border border-accent3/30 text-accent3 rounded-lg font-mono text-sm font-bold hover:bg-accent3/30 transition-all"
          >
            View Results <ArrowRight size={14} />
          </button>
        )}
      </div>

      <div className="mb-6">
        <div className="flex justify-between text-xs font-mono text-muted mb-2">
          <span>
            {isRunning
              ? `Processing question ${currentIndex + 1}/${questions.length}...`
              : done
              ? "Experiment complete"
              : results.length > 0
              ? "Stopped"
              : "Ready"}
          </span>
          <span>{progress}%</span>
        </div>
        <div className="w-full h-2 rounded-full bg-surface border border-border overflow-hidden">
          <div
            className="h-full rounded-full bg-accent transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {currentQ && (
        <div className="mb-6 p-5 rounded-xl border border-accent/20 bg-accent/5 scan-line relative overflow-hidden">
          <div className="flex items-center gap-2 mb-3">
            {isRunning ? (
              <Loader2 size={14} className="text-accent animate-spin" />
            ) : (
              <CheckCircle size={14} className="text-accent3" />
            )}
            <span className="text-xs font-mono text-accent">
              PROCESSING #{String(questions[currentIndex]?.id).padStart(2, "0")}
              {isRunning && stage ? ` · ${stage.toUpperCase()}` : ""}
            </span>
          </div>
          <p className="text-sm text-text font-medium mb-3">{currentQ.question}</p>
          {currentResponse && (
            <div className="p-3 rounded-lg bg-surface border border-border">
              <div className="text-[10px] font-mono text-muted mb-1">MODEL RESPONSE</div>
              <p className="text-xs text-dim leading-relaxed">{currentResponse}</p>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2">
        {results.map((r, i) => (
          <div
            key={i}
            className={`p-4 rounded-xl border transition-all ${
              r.isHallucination
                ? "border-danger/20 bg-danger/5"
                : r.isCorrect
                ? "border-accent3/20 bg-accent3/5"
                : "border-warn/20 bg-warn/5"
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                {r.isHallucination ? (
                  <AlertTriangle size={15} className="text-danger" />
                ) : r.isCorrect ? (
                  <CheckCircle size={15} className="text-accent3" />
                ) : (
                  <XCircle size={15} className="text-warn" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-mono text-muted">
                    #{String(r.questionId).padStart(2, "0")}
                  </span>
                  {r.isHallucination && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-danger/30 text-danger bg-danger/10">
                      {r.hallucinationType?.replace("_", " ").toUpperCase()}
                    </span>
                  )}
                  {r.isCorrect && (
                    <span className="text-[9px] font-mono text-accent3">CORRECT</span>
                  )}
                  {r.semanticCorrect !== undefined && r.semanticCorrect !== r.isCorrect && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-warn/30 text-warn bg-warn/10">
                      JUDGE DISAGREES
                    </span>
                  )}
                  {r.claimCheck && (
                    <span className="text-[9px] font-mono text-muted">
                      claims {r.claimCheck.supported}✓ {r.claimCheck.contradicted}✗ {r.claimCheck.unsupported}?
                    </span>
                  )}
                  {r.nli && (
                    <span className="text-[9px] font-mono text-muted">
                      nli {r.nli.entailment}E {r.nli.contradiction}C {r.nli.neutral}N
                    </span>
                  )}
                  {r.consistency && r.consistency.score !== null && (
                    <span className="text-[9px] font-mono text-muted">
                      selfcheck {r.consistency.score}
                    </span>
                  )}
                </div>
                <p className="text-xs text-dim truncate">{r.question}</p>
                <div className="mt-1 text-[10px] font-mono">
                  <span className="text-muted">GT: </span>
                  <span className="text-text">{r.groundTruth.substring(0, 60)}{r.groundTruth.length > 60 ? "..." : ""}</span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {done && results.length > 0 && (
        <div className="mt-6 p-5 rounded-xl border border-accent/20 bg-surface/50">
          <h3 className="font-display font-semibold text-white text-sm mb-4">Quick Summary</h3>
          <div className={`grid ${judgeStats.n > 0 ? "grid-cols-4" : "grid-cols-3"} gap-3`}>
            <div className="text-center p-3 rounded-lg border border-accent3/20 bg-accent3/5">
              <div className="font-display text-2xl font-bold text-accent3">
                {Math.round(
                  (results.filter((r) => r.isCorrect).length / results.length) * 100
                )}
                %
              </div>
              <div className="text-[10px] font-mono text-muted">Accuracy (keyword)</div>
            </div>
            {judgeStats.n > 0 && (
              <div className="text-center p-3 rounded-lg border border-accent2/20 bg-accent2/5">
                <div className="font-display text-2xl font-bold text-accent2">
                  {Math.round(judgeStats.rate)}%
                </div>
                <div className="text-[10px] font-mono text-muted">Accuracy (judge)</div>
              </div>
            )}
            <div className="text-center p-3 rounded-lg border border-danger/20 bg-danger/5">
              <div className="font-display text-2xl font-bold text-danger">
                {headline.rate}%
              </div>
              <div className="text-[10px] font-mono text-muted">
                Hallucination Rate ({headline.basis === "claims" ? "claims" : "keyword"})
              </div>
            </div>
            <div className="text-center p-3 rounded-lg border border-accent/20 bg-accent/5">
              <div className="font-display text-2xl font-bold text-accent">
                {results.length}
              </div>
              <div className="text-[10px] font-mono text-muted">Questions Evaluated</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}