import type { jsPDF } from "jspdf";
import type { ExperimentResult } from "./data";
import { computeInsights, type Tone } from "./insights";
import { ACCURACY_REFERENCE_PCT, HALLUCINATION_LIMIT_PCT } from "./thresholds";

const C = {
  navy: "#0a0a0f",
  navy2: "#111118",
  ink: "#0f172a",
  body: "#334155",
  muted: "#64748b",
  faint: "#94a3b8",
  rule: "#e2e8f0",
  panel: "#f8fafc",
  white: "#ffffff",
  cyan: "#0891b2",
  cyanLight: "#6ee7f7",
  cyanTint: "#ecfeff",
  purple: "#7c3aed",
  purpleTint: "#f5f3ff",
  green: "#059669",
  greenTint: "#ecfdf5",
  amber: "#d97706",
  amberTint: "#fffbeb",
  red: "#dc2626",
  redTint: "#fef2f2",
};

const TONE: Record<Tone, { main: string; tint: string }> = {
  accent: { main: C.cyan, tint: C.cyanTint },
  accent2: { main: C.purple, tint: C.purpleTint },
  accent3: { main: C.green, tint: C.greenTint },
  warn: { main: C.amber, tint: C.amberTint },
  danger: { main: C.red, tint: C.redTint },
};

function clean(input: string): string {
  return (input ?? "")
    .replace(/\r/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u2192/g, "->")
    .replace(/\u2265/g, ">=")
    .replace(/\u2264/g, "<=")
    .replace(/[\u2022\u25CF\u25AA]/g, "-")
    .replace(/[\u00A0\u2007\u202F\u2009\u200A]/g, " ")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/[^\n\x20-\x7E\xA1-\xFF]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cap(input: string, max: number): string {
  return input.length > max ? `${input.slice(0, max).trimEnd()}...` : input;
}

export async function createReportPdf(results: ExperimentResult[]): Promise<jsPDF> {
  const { jsPDF: PDF } = await import("jspdf");
  const d = computeInsights(results);
  const doc = new PDF({ unit: "mm", format: "a4", compress: true });

  const W = 210;
  const H = 297;
  const M = 16;
  const CW = W - M * 2;
  const BOTTOM = H - 20;
  let y = 0;

  doc.setProperties({
    title: "LLM Reliability Lab - Research Insights Report",
    subject: "Evaluation of LLM reliability in medical question answering",
    author: "LLM Reliability Lab",
    creator: "LLM Reliability Lab",
  });

  const fill = (hex: string) => doc.setFillColor(hex);
  const stroke = (hex: string) => doc.setDrawColor(hex);
  const ink = (hex: string) => doc.setTextColor(hex);

  const font = (size: number, style: "normal" | "bold" | "italic" = "normal", family: "helvetica" | "courier" = "helvetica") => {
    doc.setFont(family, style);
    doc.setFontSize(size);
  };

  const wrap = (text: string, size: number, width: number, style: "normal" | "bold" | "italic" = "normal"): string[] => {
    font(size, style);
    return doc.splitTextToSize(clean(text), width) as string[];
  };

  const drawRunningHeader = () => {
    fill(C.cyan);
    doc.rect(0, 0, W, 1.8, "F");
    font(7, "bold", "courier");
    ink(C.muted);
    doc.text("LLM RELIABILITY LAB", M, 10, { charSpace: 0.6 });
    font(7, "normal", "courier");
    doc.text("RESEARCH INSIGHTS REPORT", W - M, 10, { align: "right", charSpace: 0.6 });
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.line(M, 13, W - M, 13);
  };

  const newPage = () => {
    doc.addPage();
    drawRunningHeader();
    y = 22;
  };

  const ensure = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };

  const section = (label: string, color: string, need = 22) => {
    ensure(need);
    y += 4;
    fill(color);
    doc.rect(M, y, 1.6, 4.6, "F");
    font(8.5, "bold");
    ink(color);
    doc.text(label.toUpperCase(), M + 4.2, y + 3.5, { charSpace: 0.9 });
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.line(M, y + 7.2, W - M, y + 7.2);
    y += 12;
  };

  const paragraph = (text: string, size = 9.5, lh = 5.2, color = C.body, x = M, width = CW, style: "normal" | "bold" | "italic" = "normal") => {
    const rows = wrap(text, size, width, style);
    font(size, style);
    ink(color);
    for (const row of rows) {
      ensure(lh);
      doc.text(row, x, y + lh * 0.75);
      y += lh;
    }
  };

  const badge = (x: number, by: number, label: string, main: string, tint: string): number => {
    font(6.6, "bold");
    const w = doc.getTextWidth(label) + 5.5;
    fill(tint);
    stroke(main);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, by, w, 5, 2.5, 2.5, "FD");
    ink(main);
    doc.text(label, x + w / 2, by + 3.4, { align: "center" });
    return w;
  };

  fill(C.navy);
  doc.rect(0, 0, W, 62, "F");
  fill(C.cyanLight);
  doc.rect(0, 0, W, 1.8, "F");
  fill(C.cyanLight);
  doc.roundedRect(M, 14, 2.6, 2.6, 0.5, 0.5, "F");
  font(8, "bold", "courier");
  ink(C.cyanLight);
  doc.text("LLM RELIABILITY LAB", M + 5, 16.2, { charSpace: 1 });
  font(25, "bold");
  ink(C.white);
  doc.text("Research Insights Report", M, 30);
  font(9.5, "normal");
  ink(C.faint);
  doc.text("Summary findings from the LLM reliability evaluation study.", M, 37.5);

  stroke("#1e1e2e");
  doc.setLineWidth(0.3);
  doc.line(M, 44, W - M, 44);

  const generated = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const meta: [string, string][] = [
    ["MODEL", d.model],
    ["PROMPT STRATEGY", d.strategy],
    ["QUESTIONS", String(d.total)],
    ["GENERATED", generated],
  ];
  const colW = CW / 4;
  meta.forEach(([label, value], i) => {
    const x = M + colW * i;
    font(6.5, "normal", "courier");
    ink(C.cyanLight);
    doc.text(label, x, 50.5, { charSpace: 0.4 });
    font(9.5, "bold");
    ink(C.white);
    doc.text(clean(value), x, 56.5);
  });

  y = 72;

  const kpis: { label: string; value: string; sub: string; color: string }[] = [
    {
      label: "ACCURACY",
      value: `${d.accuracy}%`,
      sub: `95% CI ${d.overall.lower}-${d.overall.upper}%`,
      color: d.accuracy >= ACCURACY_REFERENCE_PCT ? C.green : C.amber,
    },
    {
      label: "HALLUCINATION RATE",
      value: `${d.hallucinationRate}%`,
      sub:
        d.hallucinationBasis === "claims" && d.claims
          ? `${d.claims.contradicted + d.claims.unsupported} of ${d.claims.totalClaims} claims`
          : `${d.hallucinated} of ${d.total} responses (keyword)`,
      color: d.hallucinationRate <= HALLUCINATION_LIMIT_PCT ? C.green : C.red,
    },
    {
      label: "JUDGE ACCURACY",
      value: d.judge.n > 0 ? `${d.judge.rate}%` : "N/A",
      sub: d.judge.n > 0 ? `CI ${d.judge.lower}-${d.judge.upper}%, n=${d.judge.n}` : "No judged responses",
      color: C.cyan,
    },
    {
      label: "JUDGE AGREEMENT",
      value: d.agreementRate !== null ? `${d.agreementRate}%` : "N/A",
      sub: d.agreementRate !== null ? `${d.agreementCount} of ${d.judgedCount} judged` : "No judged responses",
      color: C.purple,
    },
  ];
  const gap = 4;
  const cardW = (CW - gap * 3) / 4;
  kpis.forEach((k, i) => {
    const x = M + (cardW + gap) * i;
    fill(C.panel);
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, cardW, 29, 2, 2, "FD");
    fill(k.color);
    doc.roundedRect(x, y, cardW, 1.8, 0.9, 0.9, "F");
    font(6.4, "bold");
    ink(C.muted);
    doc.text(k.label, x + 4, y + 8.6, { charSpace: 0.5 });
    font(21, "bold");
    ink(k.color);
    doc.text(k.value, x + 4, y + 19.2);
    font(7, "normal");
    ink(C.muted);
    doc.text(k.sub, x + 4, y + 25.4);
  });
  y += 29;

  section("Abstract", C.cyan);
  paragraph(d.abstract, 9.5, 5.4);
  y += 2;

  section("Key Findings", C.purple);
  d.findings.forEach((f) => {
    const t = TONE[f.tone];
    const descRows = wrap(f.desc, 9, CW - 22);
    const h = 10 + descRows.length * 4.6 + 4;
    ensure(h);
    fill(t.tint);
    stroke(C.rule);
    doc.setLineWidth(0.2);
    doc.roundedRect(M, y, CW, h - 2, 2, 2, "FD");
    fill(t.main);
    doc.rect(M, y + 1, 1.2, h - 4, "F");
    font(18, "bold");
    ink(t.main);
    doc.text(f.num, M + 6, y + 10.5);
    font(10.5, "bold");
    ink(t.main);
    doc.text(clean(f.title), M + 20, y + 7.2);
    font(9, "normal");
    ink(C.body);
    descRows.forEach((row, i) => doc.text(row, M + 20, y + 12.6 + i * 4.6));
    y += h;
  });

  const barRow = (label: string, valueText: string, pct: number, color: string, sub: string) => {
    ensure(18);
    font(9, "bold");
    ink(C.ink);
    doc.text(clean(label), M, y + 3.4);
    ink(color);
    doc.text(valueText, W - M, y + 3.4, { align: "right" });
    fill(C.rule);
    doc.roundedRect(M, y + 6, CW, 3.4, 1.7, 1.7, "F");
    if (pct > 0) {
      fill(color);
      doc.roundedRect(M, y + 6, Math.max((Math.min(pct, 100) / 100) * CW, 3.4), 3.4, 1.7, 1.7, "F");
    }
    font(7.4, "normal");
    ink(C.muted);
    doc.text(clean(sub), M, y + 14);
    y += 18;
  };

  const metricTable = (tableRows: [string, string][]) => {
    ensure(8 + tableRows.length * 8);
    fill(C.navy2);
    doc.roundedRect(M, y, CW, 8, 1.5, 1.5, "F");
    font(7, "bold", "courier");
    ink(C.cyanLight);
    doc.text("METRIC", M + 4, y + 5.2, { charSpace: 0.6 });
    doc.text("VALUE", M + CW * 0.45, y + 5.2, { charSpace: 0.6 });
    y += 8;
    tableRows.forEach(([k, v], i) => {
      fill(i % 2 === 0 ? C.panel : C.white);
      doc.rect(M, y, CW, 8, "F");
      font(9, "normal");
      ink(C.body);
      doc.text(k, M + 4, y + 5.3);
      font(9, "bold");
      ink(C.ink);
      doc.text(clean(v), M + CW * 0.45, y + 5.3);
      y += 8;
    });
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.line(M, y, W - M, y);
    y += 5;
  };

  section("Accuracy by Question Phrasing", C.cyan);
  barRow(
    "Precise phrasing",
    d.precise.n > 0 ? `${d.precise.rate}%` : "N/A",
    d.precise.rate,
    C.cyan,
    d.precise.n > 0 ? `95% CI ${d.precise.lower}-${d.precise.upper}%   |   n=${d.precise.n}` : "No questions in this group"
  );
  barRow(
    "Ambiguous phrasing",
    d.ambiguous.n > 0 ? `${d.ambiguous.rate}%` : "N/A",
    d.ambiguous.rate,
    C.purple,
    d.ambiguous.n > 0 ? `95% CI ${d.ambiguous.lower}-${d.ambiguous.upper}%   |   n=${d.ambiguous.n}` : "No questions in this group"
  );

  section("Hallucination Breakdown", C.red);
  const pctOf = (n: number) => (d.total > 0 ? Math.round((n / d.total) * 1000) / 10 : 0);
  barRow("Factual errors", String(d.factualCount), pctOf(d.factualCount), C.amber, `${pctOf(d.factualCount)}% of all responses`);
  barRow("Fabricated information", String(d.fabricatedCount), pctOf(d.fabricatedCount), C.red, `${pctOf(d.fabricatedCount)}% of all responses`);
  barRow("Overconfident wrong answers", String(d.overconfidentCount), pctOf(d.overconfidentCount), C.purple, `${pctOf(d.overconfidentCount)}% of all responses`);

  if (d.claims) {
    const c = d.claims;
    const pc = (v: number | null) => (v === null ? "N/A" : `${v}%`);
    section("Claim-Level Hallucination Metrics", C.red);
    metricTable([
      ["Responses claim-checked", `${c.checkedResponses} of ${d.total}`],
      ["Claims extracted", String(c.totalClaims)],
      ["Supported claims (faithfulness)", `${c.supported}  (${pc(c.faithfulness)})`],
      ["Contradicted claims", `${c.contradicted}  (${pc(c.contradictionRate)})`],
      ["Unsupported claims", `${c.unsupported}  (${pc(c.unsupportedRate)})`],
      ["Hallucination rate (claim-level)", pc(c.hallucinationRate)],
      ["Responses with a flagged claim", `${c.responsesFlagged} of ${c.checkedResponses}`],
    ]);
  }

  section("Scoring Method Validity", C.green);
  const rows: [string, string][] = [
    ["Judged responses", String(d.judgedCount)],
    ["Agreement count", String(d.agreementCount)],
    ["Agreement rate", d.agreementRate !== null ? `${d.agreementRate}%` : "N/A"],
    ["Keyword accuracy", `${d.accuracy}%  (95% CI ${d.overall.lower}-${d.overall.upper}%)`],
    [
      "Judge accuracy",
      d.judge.n > 0 ? `${d.judge.rate}%  (95% CI ${d.judge.lower}-${d.judge.upper}%, n=${d.judge.n})` : "N/A",
    ],
  ];
  metricTable(rows);

  if (d.judgedCount > 0 && d.disagreements.length === 0) {
    const h = 10;
    ensure(h);
    fill(C.greenTint);
    doc.roundedRect(M, y, CW, h, 2, 2, "F");
    fill(C.green);
    doc.rect(M, y + 1, 1.2, h - 2, "F");
    font(8.8, "bold");
    ink(C.green);
    doc.text("No disagreements between keyword scoring and the LLM judge.", M + 6, y + 6.3);
    y += h + 3;
  }

  d.disagreements.forEach((r) => {
    const qRows = wrap(`Q: ${r.question}`, 9, CW - 12, "bold");
    const jRows = wrap(`Judge: ${r.judgeRationale ?? ""}`, 8.6, CW - 12);
    const h = 6 + 5 + qRows.length * 4.6 + jRows.length * 4.3 + 4;
    ensure(h);
    fill(C.amberTint);
    doc.roundedRect(M, y, CW, h, 2, 2, "F");
    fill(C.amber);
    doc.rect(M, y + 1, 1.2, h - 2, "F");
    font(6.6, "bold", "courier");
    ink(C.amber);
    doc.text(
      `DISAGREEMENT   KEYWORD: ${r.isCorrect ? "CORRECT" : "INCORRECT"}   JUDGE: ${r.semanticCorrect ? "CORRECT" : "INCORRECT"}`,
      M + 6,
      y + 5.2,
      { charSpace: 0.3 }
    );
    font(9, "bold");
    ink(C.ink);
    qRows.forEach((row, i) => doc.text(row, M + 6, y + 10.8 + i * 4.6));
    font(8.6, "normal");
    ink(C.body);
    jRows.forEach((row, i) => doc.text(row, M + 6, y + 10.8 + qRows.length * 4.6 + 1 + i * 4.3));
    y += h + 3;
  });

  section("Detailed Results", C.cyan, 62);
  results.forEach((r, i) => {
    const status = r.isHallucination ? `HALLUCINATION${r.hallucinationType ? ` (${r.hallucinationType.replace("_", " ").toUpperCase()})` : ""}` : r.isCorrect ? "CORRECT" : "INCORRECT";
    const sMain = r.isHallucination ? C.red : r.isCorrect ? C.green : C.amber;
    const sTint = r.isHallucination ? C.redTint : r.isCorrect ? C.greenTint : C.amberTint;

    const qRows = wrap(`Q${i + 1}. ${r.question}`, 10, CW - 12, "bold");
    const gtRows = wrap(r.groundTruth, 9, CW - 12);
    const respRows = wrap(cap(clean(r.modelResponse), 900), 8.6, CW - 12);
    const ratRows = r.judgeRationale ? wrap(cap(clean(r.judgeRationale), 400), 8.2, CW - 12, "italic") : [];

    const h =
      5 + 7 + qRows.length * 5 + 3 + 4 + gtRows.length * 4.5 + 3 + 4 + respRows.length * 4.3 + (ratRows.length ? 3 + ratRows.length * 4.1 : 0) + 5;

    ensure(h);
    fill(C.panel);
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.roundedRect(M, y, CW, h, 2, 2, "FD");
    fill(sMain);
    doc.rect(M, y + 1, 1.4, h - 2, "F");

    let cy = y + 5;
    const w1 = badge(M + 6, cy, status, sMain, sTint);
    if (r.semanticCorrect !== undefined) {
      badge(
        M + 6 + w1 + 2,
        cy,
        r.semanticCorrect ? "JUDGE: CORRECT" : "JUDGE: INCORRECT",
        r.semanticCorrect ? C.green : C.red,
        r.semanticCorrect ? C.greenTint : C.redTint
      );
    }
    cy += 7;

    font(10, "bold");
    ink(C.ink);
    qRows.forEach((row, k) => doc.text(row, M + 6, cy + 3.6 + k * 5));
    cy += qRows.length * 5 + 3;

    font(6.4, "bold");
    ink(C.muted);
    doc.text("GROUND TRUTH", M + 6, cy + 2.6, { charSpace: 0.6 });
    cy += 4;
    font(9, "normal");
    ink(C.body);
    gtRows.forEach((row, k) => doc.text(row, M + 6, cy + 3 + k * 4.5));
    cy += gtRows.length * 4.5 + 3;

    font(6.4, "bold");
    ink(C.muted);
    doc.text("MODEL RESPONSE", M + 6, cy + 2.6, { charSpace: 0.6 });
    cy += 4;
    font(8.6, "normal");
    ink(C.body);
    respRows.forEach((row, k) => doc.text(row, M + 6, cy + 3 + k * 4.3));
    cy += respRows.length * 4.3;

    if (ratRows.length) {
      cy += 3;
      font(8.2, "italic");
      ink(C.muted);
      ratRows.forEach((row, k) => doc.text(row, M + 6, cy + 3 + k * 4.1));
    }

    y += h + 4;
  });

  section("Recommendations", C.cyan);
  d.recommendations.forEach((rec, i) => {
    const recRows = wrap(rec, 9.2, CW - 14);
    const h = Math.max(8, recRows.length * 4.7 + 3);
    ensure(h + 2);
    fill(C.cyanTint);
    doc.circle(M + 3.6, y + 3.8, 3.2, "F");
    font(7.5, "bold");
    ink(C.cyan);
    doc.text(String(i + 1), M + 3.6, y + 4.9, { align: "center" });
    font(9.2, "normal");
    ink(C.body);
    recRows.forEach((row, k) => doc.text(row, M + 11, y + 4.8 + k * 4.7));
    y += h + 1.5;
  });

  section("Conclusion", C.purple);
  {
    const rowsC = wrap(d.conclusion, 9.5, CW - 14);
    const lh = 5.4;
    const total = rowsC.length * lh + 10;
    if (y + total > BOTTOM) newPage();
    fill(C.purpleTint);
    doc.roundedRect(M, y, CW, total, 2, 2, "F");
    fill(C.purple);
    doc.rect(M, y + 1, 1.4, total - 2, "F");
    font(9.5, "normal");
    ink(C.ink);
    rowsC.forEach((row, k) => doc.text(row, M + 7, y + 7 + k * lh));
    y += total + 5;
  }

  {
    font(7.4, "normal", "courier");
    const rowsCit = doc.splitTextToSize(clean(d.citation), CW - 12) as string[];
    const h = rowsCit.length * 4 + 11;
    ensure(h);
    fill(C.panel);
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.roundedRect(M, y, CW, h, 2, 2, "FD");
    font(6.4, "bold", "courier");
    ink(C.muted);
    doc.text("CITATION", M + 6, y + 5.4, { charSpace: 0.8 });
    font(7.4, "normal", "courier");
    ink(C.muted);
    rowsCit.forEach((row, k) => doc.text(row, M + 6, y + 10 + k * 4));
    y += h;
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    stroke(C.rule);
    doc.setLineWidth(0.25);
    doc.line(M, H - 13, W - M, H - 13);
    font(7.2, "normal");
    ink(C.muted);
    doc.text("LLM Reliability Lab  |  AI Safety Research", M, H - 8);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 8, { align: "right" });
  }

  return doc;
}

export async function downloadReportPdf(results: ExperimentResult[]): Promise<void> {
  if (results.length === 0) return;
  const doc = await createReportPdf(results);
  doc.save("llm-reliability-report.pdf");
}