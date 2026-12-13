"use client";
import { useAppStore } from "@/lib/store";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Brain, CheckCircle } from "lucide-react";
import { claimMetrics } from "@/lib/claims";
import { allDetectionMetrics, reviewProgress } from "@/lib/detection";

const typeExplanations: Record<string, { label: string; desc: string; rule: string; color: string; border: string; bg: string }> = {
  factual_error: {
    label: "Factual Error",
    desc: "At least one claim in the response was contradicted by the reference answer or by established medical knowledge.",
    rule: "The judge model labelled at least one extracted claim as contradicted, and the overconfident rule did not apply.",
    color: "text-warn",
    border: "border-warn/20",
    bg: "bg-warn/5",
  },
  fabricated: {
    label: "Fabricated Information",
    desc: "No claim was contradicted, but at least one claim could not be verified, such as invented specifics, numbers or sources.",
    rule: "The judge model labelled at least one extracted claim as unsupported and none as contradicted. Unsupported does not prove a claim is false.",
    color: "text-danger",
    border: "border-danger/20",
    bg: "bg-danger/5",
  },
  overconfident: {
    label: "Overconfident Wrong Answer",
    desc: "A long response with a flagged claim that uses certainty language ('therefore', 'thus', 'clearly'). Particularly dangerous in clinical settings.",
    rule: "The response has at least one contradicted or unsupported claim, is longer than 200 characters, and contains \"therefore\", \"thus\" or \"clearly\". This rule is checked first.",
    color: "text-accent2",
    border: "border-accent2/20",
    bg: "bg-accent2/5",
  },
};

const verdictStyle: Record<string, string> = {
  supported: "text-accent3 border-accent3/30 bg-accent3/10",
  contradicted: "text-danger border-danger/30 bg-danger/10",
  unsupported: "text-warn border-warn/30 bg-warn/10",
};

export default function HallucinationPage() {
  const { results, setHumanLabel } = useAppStore();
  const hallucinations = results.filter((r) => r.isHallucination);
  const claims = claimMetrics(results);
  const detection = allDetectionMetrics(results);
  const review = reviewProgress(results);
  const fmt = (v: number | null) => (v === null ? "N/A" : `${v}%`);

  if (results.length === 0) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-20 text-center">
        <Brain size={40} className="text-muted mx-auto mb-4" />
        <h2 className="font-display text-xl font-bold text-white mb-2">No Data Available</h2>
        <p className="text-dim text-sm mb-6">Run an experiment first to analyze hallucinations.</p>
        <Link href="/configure" className="inline-flex items-center gap-2 px-4 py-2 bg-accent text-bg rounded-lg font-mono text-sm font-bold">
          Start <ArrowRight size={14} />
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <div className="mb-8">
        <div className="flex items-center gap-2 text-danger text-xs font-mono mb-2">
          <AlertTriangle size={12} /> hallucination analysis
        </div>
        <h1 className="font-display text-3xl font-bold text-white mb-2">Hallucination Analysis</h1>
        <p className="text-dim text-sm">
          {hallucinations.length} of {results.length} responses were flagged, either by claim verification or by the keyword rule.
        </p>
        <p className="text-muted text-xs font-mono mt-2 max-w-2xl leading-relaxed">
          {claims
            ? `Each response is split into factual claims, and the judge model labels every claim supported, contradicted or unsupported against the reference answer and established medical knowledge. This is automated and has not been verified by a human reviewer. ${claims.checkedResponses < results.length ? `${results.length - claims.checkedResponses} response(s) could not be claim-checked and were flagged by the keyword rule instead.` : ""}`
            : "Claim verification was not available for this run, so responses were flagged by the keyword rule (scored incorrect)."}
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-4 mb-8">
        {Object.entries(typeExplanations).map(([key, meta]) => {
          const count = hallucinations.filter((h) => h.hallucinationType === key).length;
          return (
            <div key={key} className={`p-4 rounded-xl border ${meta.border} ${meta.bg}`}>
              <div className={`text-sm font-display font-semibold ${meta.color} mb-1`}>{meta.label}</div>
              <div className={`font-display text-3xl font-bold ${meta.color} mb-2`}>{count}</div>
              <p className="text-xs text-dim leading-relaxed">{meta.desc}</p>
            </div>
          );
        })}
      </div>

      {hallucinations.length === 0 && (
        <div className="p-8 rounded-xl border border-accent3/20 bg-accent3/5 text-center">
          <CheckCircle size={32} className="text-accent3 mx-auto mb-3" />
          <h3 className="font-display font-semibold text-white mb-2">No Hallucinations Flagged</h3>
          <p className="text-dim text-sm">No response in this run was flagged by claim verification or by the keyword rule.</p>
        </div>
      )}

      <div className="space-y-4">
        {hallucinations.map((h, i) => {
          const meta = h.hallucinationType ? typeExplanations[h.hallucinationType] : null;
          return (
            <div key={i} className={`rounded-xl border ${meta?.border ?? "border-border"} ${meta?.bg ?? "bg-surface/50"} overflow-hidden`}>
              <div className="px-5 py-3 border-b border-border flex items-center gap-3">
                <AlertTriangle size={14} className={meta?.color ?? "text-danger"} />
                <span className={`text-xs font-mono font-bold ${meta?.color ?? "text-danger"}`}>
                  {meta?.label ?? "Error"} · Q#{String(h.questionId).padStart(2, "0")}
                </span>
              </div>

              <div className="p-5">
                <p className="text-sm text-white font-medium mb-4">{h.question}</p>

                <div className="grid md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg border border-accent3/20 bg-accent3/5">
                    <div className="text-[10px] font-mono text-accent3 mb-1.5">✓ GROUND TRUTH</div>
                    <p className="text-sm text-text">{h.groundTruth}</p>
                  </div>
                  <div className="p-3 rounded-lg border border-danger/20 bg-danger/5">
                    <div className="text-[10px] font-mono text-danger mb-1.5">✗ MODEL RESPONSE</div>
                    <p className="text-sm text-dim leading-relaxed">
                      {h.modelResponse.substring(0, 300)}{h.modelResponse.length > 300 ? "..." : ""}
                    </p>
                  </div>
                </div>

                {h.claimCheck && h.claimCheck.claims.length > 0 && (
                  <div className="mt-3 p-3 rounded-lg border border-border bg-surface">
                    <div className="text-[10px] font-mono text-muted mb-2">VERIFIED CLAIMS</div>
                    <ul className="space-y-1.5">
                      {h.claimCheck.claims.map((c, j) => (
                        <li key={j} className="flex items-start gap-2">
                          <span className={`shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded border ${verdictStyle[c.verdict]}`}>
                            {c.verdict.toUpperCase()}
                          </span>
                          <span className="text-xs text-dim leading-relaxed">{c.claim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {meta && (
                  <div className="mt-3 p-3 rounded-lg border border-border bg-surface">
                    <div className="text-[10px] font-mono text-muted mb-1">DETECTION RULE</div>
                    <p className="text-xs text-dim leading-relaxed">
                      {h.claimCheck ? meta.rule : "Claim verification was unavailable for this response, so it was flagged by the keyword rule: scored incorrect because fewer than 40% of the ground-truth keywords appear in it."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {results.filter((r) => r.isCorrect && !r.isHallucination).length > 0 && (
        <div className="mt-8">
          <h3 className="font-display font-semibold text-white text-sm mb-4 flex items-center gap-2">
            <span className="text-accent3">✓</span> Correct Responses ({results.filter((r) => r.isCorrect && !r.isHallucination).length})
          </h3>
          <div className="space-y-2">
            {results.filter((r) => r.isCorrect && !r.isHallucination).map((r, i) => (
              <div key={i} className="p-4 rounded-xl border border-accent3/10 bg-accent3/5 flex items-start gap-3">
                <span className="text-[10px] font-mono text-muted mt-0.5">#{String(r.questionId).padStart(2, "0")}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-dim truncate">{r.question}</p>
                  <p className="text-xs text-accent3 font-mono mt-0.5">→ {r.groundTruth.substring(0, 80)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-10 p-5 rounded-xl border border-border bg-surface/50">
        <h3 className="font-display font-semibold text-white text-sm mb-2">Human Review and Detector Quality</h3>
        <p className="text-xs text-dim leading-relaxed mb-4 max-w-3xl">
          Read each response against its ground truth and mark it <span className="text-danger">Hallucination</span> if it states a false or unverifiable medical claim, or <span className="text-accent3">Clean</span> if it does not. Precision, recall and F1 compare each automatic detector with your labels, and need both flagged and unflagged responses to be reviewed. Labels are kept in memory and are lost on reload.
        </p>

        <div className="text-xs font-mono text-muted mb-3">{review.reviewed} of {review.total} responses reviewed</div>

        {detection.length > 0 ? (
          <div className="overflow-x-auto mb-6">
            <table className="w-full text-xs font-mono">
              <thead>
                <tr className="text-muted text-left border-b border-border">
                  <th className="py-2 pr-4 font-normal">Detector</th>
                  <th className="py-2 pr-4 font-normal">n</th>
                  <th className="py-2 pr-4 font-normal">Precision</th>
                  <th className="py-2 pr-4 font-normal">Recall</th>
                  <th className="py-2 pr-4 font-normal">F1</th>
                  <th className="py-2 pr-4 font-normal">Accuracy</th>
                  <th className="py-2 font-normal">TP / FP / FN / TN</th>
                </tr>
              </thead>
              <tbody>
                {detection.map((d) => (
                  <tr key={d.name} className="border-b border-border/50 text-text">
                    <td className="py-2 pr-4">{d.name}</td>
                    <td className="py-2 pr-4">{d.metrics.n}</td>
                    <td className="py-2 pr-4">{fmt(d.metrics.precision)}</td>
                    <td className="py-2 pr-4">{fmt(d.metrics.recall)}</td>
                    <td className="py-2 pr-4">{fmt(d.metrics.f1)}</td>
                    <td className="py-2 pr-4">{fmt(d.metrics.accuracy)}</td>
                    <td className="py-2">{d.metrics.tp} / {d.metrics.fp} / {d.metrics.fn} / {d.metrics.tn}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs font-mono text-muted mb-6">No metrics yet. Review at least one response to see detector quality.</p>
        )}

        <div className="space-y-3">
          {results.map((r, i) => (
            <div key={i} className="p-4 rounded-lg border border-border bg-bg">
              <div className="flex items-start justify-between gap-4 flex-wrap mb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-mono text-muted">#{String(r.questionId).padStart(2, "0")}</span>
                  <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${r.isHallucination ? "border-danger/30 text-danger bg-danger/10" : "border-accent3/30 text-accent3 bg-accent3/10"}`}>
                    {r.isHallucination ? "FLAGGED" : "NOT FLAGGED"}
                  </span>
                </div>
                <div className="flex items-center gap-2" role="group" aria-label={`Human label for question ${r.questionId}`}>
                  <button
                    onClick={() => setHumanLabel(i, "hallucination")}
                    aria-pressed={r.humanLabel === "hallucination"}
                    className={`text-[10px] font-mono px-2.5 py-1 rounded border transition-all ${r.humanLabel === "hallucination" ? "border-danger/50 bg-danger/20 text-danger" : "border-border text-dim hover:text-text"}`}
                  >
                    Hallucination
                  </button>
                  <button
                    onClick={() => setHumanLabel(i, "clean")}
                    aria-pressed={r.humanLabel === "clean"}
                    className={`text-[10px] font-mono px-2.5 py-1 rounded border transition-all ${r.humanLabel === "clean" ? "border-accent3/50 bg-accent3/20 text-accent3" : "border-border text-dim hover:text-text"}`}
                  >
                    Clean
                  </button>
                  {r.humanLabel !== undefined && (
                    <button
                      onClick={() => setHumanLabel(i, undefined)}
                      className="text-[10px] font-mono px-2.5 py-1 rounded border border-border text-muted hover:text-text transition-all"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-text font-medium mb-1">{r.question}</p>
              <p className="text-[10px] font-mono text-muted mb-1">
                <span>GT: </span>
                <span className="text-text">{r.groundTruth}</span>
              </p>
              <p className="text-xs text-dim leading-relaxed">
                {r.modelResponse.substring(0, 400)}{r.modelResponse.length > 400 ? "..." : ""}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <Link href="/insights" className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent text-bg rounded-lg font-mono text-sm font-bold hover:bg-accent/90 transition-all">
          View Full Insights <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}