"use client";
import { useState } from "react";
import Link from "next/link";
import { FileText, Download, ArrowRight, Loader2 } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { computeInsights, type Tone } from "@/lib/insights";
import { downloadReportPdf } from "@/lib/report-pdf";

const TONE_CLASS: Record<Tone, string> = {
  accent: "text-accent",
  accent2: "text-accent2",
  accent3: "text-accent3",
  warn: "text-warn",
  danger: "text-danger",
};

export default function InsightsPage() {
  const { results } = useAppStore();
  const [exporting, setExporting] = useState(false);
  const d = computeInsights(results);

  const handleDownload = async () => {
    if (d.total === 0 || exporting) return;
    setExporting(true);
    try {
      await downloadReportPdf(results);
    } catch (error) {
      console.error(error);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-10">
      <div className="mb-8">
        <div className="flex items-center gap-2 text-accent text-xs font-mono mb-2">
          <FileText size={12} /> insights & report
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-white mb-2">Research Insights</h1>
            <p className="text-dim text-sm">Summary findings from the LLM reliability evaluation study.</p>
          </div>
          <button
            onClick={handleDownload}
            disabled={d.total === 0 || exporting}
            className="flex items-center gap-2 px-4 py-2 border border-accent/30 text-accent rounded-lg font-mono text-xs hover:bg-accent/10 transition-all shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            {exporting ? "Generating PDF..." : "Export Report"}
          </button>
        </div>
      </div>

      {d.total === 0 && (
        <div className="p-8 rounded-xl border border-border bg-surface/50 text-center mb-6">
          <p className="text-dim text-sm mb-4">No experiment data. Run an experiment first.</p>
          <Link href="/configure" className="inline-flex items-center gap-2 px-4 py-2 bg-accent text-bg rounded-lg font-mono text-sm font-bold">
            Configure <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {d.total > 0 && (
        <div className="space-y-6">
          <section className="p-6 rounded-xl border border-border bg-surface/50">
            <div className="text-[10px] font-mono text-accent mb-3 uppercase tracking-widest">Abstract</div>
            <p className="text-sm text-dim leading-7">{d.abstract}</p>
          </section>

          <section className="p-6 rounded-xl border border-border bg-surface/50">
            <div className="text-[10px] font-mono text-accent mb-3 uppercase tracking-widest">Key Findings</div>
            <div className="space-y-4">
              {d.findings.map((f) => (
                <div key={f.num} className="flex gap-4">
                  <span className={`font-display text-2xl font-bold ${TONE_CLASS[f.tone]} opacity-30 shrink-0`}>{f.num}</span>
                  <div>
                    <h3 className={`font-display font-semibold text-sm ${TONE_CLASS[f.tone]} mb-1`}>{f.title}</h3>
                    <p className="text-xs text-dim leading-relaxed">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="p-6 rounded-xl border border-accent/20 bg-accent/5">
            <div className="text-[10px] font-mono text-accent mb-3 uppercase tracking-widest">Recommendations</div>
            <ul className="space-y-2">
              {d.recommendations.map((rec, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-dim">
                  <span className="text-accent mt-0.5 shrink-0">→</span>
                  {rec}
                </li>
              ))}
            </ul>
          </section>

          <section className="p-6 rounded-xl border border-border bg-surface/50">
            <div className="text-[10px] font-mono text-accent mb-3 uppercase tracking-widest">Conclusion</div>
            <p className="text-sm text-dim leading-7">{d.conclusion}</p>
          </section>

          <section className="p-4 rounded-xl border border-border bg-surface/30">
            <div className="text-[10px] font-mono text-muted mb-2">CITATION</div>
            <p className="text-[11px] font-mono text-muted leading-relaxed">{d.citation}</p>
          </section>
        </div>
      )}
    </div>
  );
}