<div align="center">

# LLM Reliability Lab

A web app for comparing how language models answer medical questions, and for checking how far the scoring method itself can be trusted. It runs a 40-question dataset through a chosen model and prompt, scores every answer two ways, and reports accuracy with confidence intervals.

[Live demo](https://llm-reliability-lab.vercel.app) · [Source](https://github.com/yamini-nlp/llm-reliability-lab) · [Architecture](#architecture) · [Evaluation](#evaluation) · [Limitations](#limitations)

![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-38bdf8?style=flat-square)
![Node](https://img.shields.io/badge/Node-%E2%89%A518.18-339933?style=flat-square)
[![License: MIT](https://img.shields.io/badge/License-MIT-lightgrey?style=flat-square)](LICENSE)

</div>

---

## 🖼️ Screenshots

All screenshots are from one live run of the app. Each run covers one model and one prompt strategy.

| | |
|---|---|
| <img src="docs/01-dataset.png" alt="Dataset explorer"><br><sub>Dataset explorer with search, filters and an expanded answer</sub> | <img src="docs/02-configure.png" alt="Configure page"><br><sub>Model, prompt strategy and sample size selection</sub> |
| <img src="docs/03-experiment.png" alt="Experiment runner"><br><sub>Experiment runner part-way through a run</sub> | <img src="docs/04-results.png" alt="Results dashboard"><br><sub>Results dashboard for a completed run</sub> |
| <img src="docs/05-hallucination.png" alt="Hallucination analysis"><br><sub>Flagged answers grouped by type, with the rule that flagged each</sub> | <img src="docs/06-insights.png" alt="Insights page"><br><sub>Insights page with the Export Report button</sub> |

<p align="center"><img src="docs/07-report-pdf.png" alt="First page of the exported PDF report" width="55%"><br><sub>First page of the exported PDF report</sub></p>

## 💡 Motivation

A single accuracy figure on a medical QA benchmark leaves two questions open. One is how the model failed. The other is whether the scoring method is any good, since keyword matching can mark a correct answer wrong when it is worded differently from the reference.

This project scores each answer with a keyword rule and, separately, with a second model acting as judge. It then reports how often the two agree and lists the cases where they do not. Hallucination is measured at claim level: the judge model splits each answer into factual claims and labels every claim supported, contradicted or unsupported. Every question is also tagged as precisely or ambiguously phrased, so accuracy can be split along that axis.

## ✨ Features

**Running an evaluation**
- **Dataset explorer** (`/dataset`): 40 questions with text search, category and difficulty filters, and a reveal for the ground truth and explanation. A subset can be selected to run in place of the first N.
- **Configure** (`/configure`): four live models plus a ground-truth baseline, three prompt strategies (zero-shot, structured, chain-of-thought), an optional custom template of up to 4,000 characters using `{question}`, and a sample size from 1 to 40.
- **Experiment runner** (`/experiment`): asks one question at a time, scores the answer, requests a judgement and a claim-level verification, then runs an NLI check on the extracted claims. An optional SelfCheck-style consistency check (3 or 5 resampled answers per question) can be switched on. Each question makes up to 4 model calls, or up to 4 plus the samples plus one consistency call with SelfCheck on, because the NLI and SelfCheck calls are skipped when the claim check fails. A run can be stopped or reset. Questions whose model call fails are left out of scoring and counted on screen.

**Reading the results**
- **Results** (`/results`): bar, pie and radar charts, an answer breakdown, claim-level hallucination metrics, accuracy by phrasing type with 95% Wilson intervals, and keyword-versus-judge agreement with up to three disagreement cases, plus NLI and SelfCheck panels when those checks ran.
- **Hallucination analysis** (`/hallucination`): each flagged response next to its ground truth, with every extracted claim and its verdict, grouped by type, with the rule that flagged it. A response can be flagged by claim verification or, when that fails, by the keyword rule. Every response can be marked Hallucination or Clean by hand, and detector precision, recall, F1 and accuracy are computed against those labels. Labels live in memory and are lost on reload.
- **Insights** (`/insights`): a short written summary of the run, exportable as a formatted A4 PDF generated in the browser.
- **Ethics** (`/ethics`): static notes on risks, principles and known limitations for clinical use of language models.

<a id="architecture"></a>
## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph Browser
    PG["Pages: dataset, configure, experiment, results, hallucination, insights"]
    ST[("Zustand store (in memory)")]
    RUN["Experiment runner"]
    KW["Keyword scorer"]
    JD["Judge and claim verifier"]
  end
  RUN -->|"callLLM"| API["/api/llm route handler"]
  JD -->|"callLLM"| API
  API --> GQ["Groq"]
  API --> GM["Google Gemini API"]
  API --> CF["Cloudflare Workers AI"]
  RUN --> KW --> ST
  JD --> ST
  ST --> PG
```

API keys stay on the server. The browser only talks to `/api/llm`, which picks the provider from the model name. The judge is always a different model from the one being judged:

| Model in the app | Served by | Judge model |
|---|---|---|
| `gpt-oss-20b` | Groq (`openai/gpt-oss-20b`) | `gemini-3.1-flash-lite` |
| `gpt-oss-120b` | Groq (`openai/gpt-oss-120b`) | `gemini-3.1-flash-lite` |
| `gemini-3.1-flash-lite` | Google Gemini API | `openai/gpt-oss-120b` (Groq) |
| `llama-3.3-70b` | Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) | `openai/gpt-oss-120b` (Groq) |
| `oracle` | None. Returns the ground truth, as a fixed reference | Not judged |

## 🔧 Engineering notes

- **Claim-level hallucination** (`src/lib/claims.ts`): for each answer, the judge model extracts up to 12 atomic factual claims and labels each one against the reference answer and explanation first, then established medical knowledge. The reference takes priority over the judge's own belief.
  - *Supported:* the reference states or implies it, or it is established knowledge consistent with the reference.
  - *Contradicted:* the reference conflicts with it, or it is clearly false.
  - *Unsupported:* the reference does not address it and it cannot be verified, such as invented specifics, numbers or sources. Unsupported does not prove a claim is false.
  - **Hallucination rate** = (contradicted + unsupported) ÷ total claims. The app also reports faithfulness (supported ÷ total), contradiction rate, unsupported rate, and the number of responses with at least one flagged claim.
  - A response is flagged when it has at least one contradicted or unsupported claim. Flagged responses are typed overconfident (over 200 characters with "therefore", "thus" or "clearly"), factual error (a contradicted claim) or fabricated (only unsupported claims).
  - If the claim check fails for a response, or the model is the `oracle` baseline, that response falls back to the keyword rule for flagging and is excluded from the claim-level rate. The UI shows which basis is in use.
- **NLI check** (`src/lib/nli.ts`): the judge model labels each extracted claim entailed, contradicted or neutral using only the reference answer and explanation, with no outside knowledge. This is an LLM-based check, not a dedicated NLI model. The app reports entailment, contradiction and neutral rates, and knowledge reliance: the share of claims the claim verifier called supported that the reference alone does not entail. A response is skipped if the classifier does not label every claim.
- **SelfCheck-style consistency** (`src/lib/selfcheck.ts`): when switched on, the model is asked the same question 3 or 5 more times at temperature 1, and the judge model checks whether each sample supports each extracted claim. A claim is inconsistent when fewer than half of the samples support it. The sampling is a SelfCheckGPT-style approach run through the judge model, not the original implementation. At least 2 samples must come back.
- **Human review and detector quality** (`src/lib/detection.ts`): precision, recall, F1 and accuracy for the claim-level flag, the keyword rule, SelfCheck and NLI, each compared with the labels entered on the Hallucination page. Each detector needs both flagged and unflagged responses to be reviewed.
- **Reference thresholds** (`src/lib/thresholds.ts`): the UI, Insights text and PDF use 70% accuracy and 15% hallucination rate as reference points. They are set by this project and are not clinical standards.
- **Keyword scorer** (`src/lib/scoring.ts`, shared by the app and the batch script): ground-truth words longer than 3 characters become keywords, and an answer counts as correct if at least 40% of them appear in it. It also provides the fallback flag used when a claim check is unavailable: an incorrect answer is then labelled overconfident (over 200 characters with "therefore", "thus" or "clearly"), fabricated (over 150 characters with no keyword match), or factual error (everything else).
- **Judge** (`src/lib/judge.ts`): the model is asked for JSON with `correct`, `confidence` and a short `rationale`. If the call fails or the output cannot be parsed, the response is scored by keywords only and a warning is shown. The claim verifier and the NLI check each make a separate call to the same judge model, so each question costs up to four model calls, and the NLI call is skipped when the claim check fails.
- **Statistics** (`src/lib/stats.ts`): 95% Wilson score intervals for accuracy, overall and by phrasing type.
- **Server route** (`src/app/api/llm/route.ts`): accepts only the models in `src/lib/models.ts`, at most 6 messages of up to 10,000 characters each, and caps `max_tokens` at 4,000. Provider calls live in `src/lib/providers.ts` and time out after 55 seconds. Before any provider call, `src/lib/guard.ts` rejects cross-origin requests, applies a per-IP rate limit, and checks an optional access code. The client retries HTTP 429 twice, after 3 s and 8 s or the server's `Retry-After`, whichever is longer.
- **Shared summary logic** (`src/lib/insights.ts`): the Insights page and the PDF export read the same computed values, so the two cannot drift apart.
- **Dataset** (`src/lib/data.ts`): 14 easy, 18 medium and 8 hard questions across 14 categories. 26 are textbook facts, 9 are clinical-guideline items and 5 are constructed with a deliberately wrong premise to see whether a model corrects it. 26 are tagged precise and 14 ambiguous.
- There are no automated tests in the repository.

<a id="evaluation"></a>
## 📊 Evaluation

The repository contains no committed results. Each run is produced in the browser, lives in memory, and is cleared when a new run starts or the page reloads. Accuracy is therefore tied to one model, one strategy and one pass over the chosen questions. Comparing runs means exporting a report for each.

What a run measures: keyword accuracy, judge accuracy, the rate at which the two agree, accuracy split by precise and ambiguous phrasing (each with a 95% Wilson interval), and the claim-level metrics above. Claim-level rates are shown as counts and percentages without intervals, because claims within one response are not independent.

Two small exported runs from 12 December 2026 (`llama-3.3-70b` with chain-of-thought, 10 questions; `gpt-oss-20b` with zero-shot, 5 questions) each had one question where the judge called the answer correct and the keyword scorer did not. These are anecdotes at tiny sample sizes, and the exported reports are not committed here. They show why the judge comparison exists. They say nothing about how the models rank.

## 🧰 Tech stack

| Area | Used |
|---|---|
| Framework | Next.js 15 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS 3, Lucide React icons |
| State and charts | Zustand 5, Recharts 2 |
| Report export | jsPDF 2.5.2, loaded on demand in the browser |
| Model providers | Groq, Google Gemini API, Cloudflare Workers AI, called over HTTP from `/api/llm` |

## 📁 Project structure

```
llm-reliability-lab/
├── docs/                    # README screenshots
├── scripts/
│   └── generate-findings.ts # Batch run using the app's providers, prompts, scorer, judge and claim verifier
├── src/
│   ├── app/
│   │   ├── api/llm/route.ts # Provider proxy used by the app
│   │   ├── configure/ dataset/ experiment/
│   │   ├── results/ hallucination/ insights/ ethics/
│   │   └── page.tsx         # Home
│   ├── components/Navbar.tsx
│   └── lib/
│       ├── claims.ts        # Claim verification and hallucination metrics
│       ├── data.ts          # Dataset and types
│       ├── detection.ts     # Human-label detector metrics
│       ├── guard.ts         # Origin check, rate limit, optional access code
│       ├── insights.ts      # Summary text and figures
│       ├── judge.ts         # Judge prompt and parsing
│       ├── llm.ts           # Client call with 429 retry
│       ├── models.ts        # Model, provider and judge table
│       ├── nli.ts           # Reference-only NLI check and metrics
│       ├── prompts.ts       # Prompt templates and system prompt
│       ├── providers.ts     # Server-side provider calls
│       ├── report-pdf.ts    # PDF layout
│       ├── scoring.ts       # Keyword scorer
│       ├── selfcheck.ts     # Resampling and consistency check
│       ├── stats.ts         # Wilson intervals and accuracy helpers
│       ├── store.ts         # Zustand store
│       └── thresholds.ts    # Reference accuracy and hallucination thresholds
├── LICENSE
└── package.json
```

## 🚀 Getting started

**Prerequisites:** Node.js 18.18 or newer (the minimum for the locked Next.js 15.5.14) and npm.

```bash
git clone https://github.com/yamini-nlp/llm-reliability-lab.git
cd llm-reliability-lab
npm install
```

Create `.env.local` in the project root:

```bash
GROQ_API_KEY=
GEMINI_API_KEY=
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
```

| Model chosen | Keys needed |
|---|---|
| `gpt-oss-20b`, `gpt-oss-120b` | `GROQ_API_KEY`, `GEMINI_API_KEY` (judge) |
| `gemini-3.1-flash-lite` | `GEMINI_API_KEY`, `GROQ_API_KEY` (judge) |
| `llama-3.3-70b` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `GROQ_API_KEY` (judge) |
| `oracle` | None |

Optional server settings for `/api/llm`:

| Variable | Effect |
|---|---|
| `LLM_ACCESS_CODE` | When set, requests must send this code. The browser asks for it once per session. |
| `LLM_RATE_LIMIT_PER_MIN` | Requests allowed per IP per minute. Default 60. |

```bash
npm run dev        # http://localhost:3000
npm run build      # production build
npm run typecheck  # tsc --noEmit
```

`npm run findings` runs `scripts/generate-findings.ts`, a batch script that reuses the app's provider code, prompts, keyword scorer and judge, and writes `findings-raw.json` and `findings-summary.md` (both git-ignored). It runs every model in `src/lib/models.ts` with that model's configured judge, including claim-level hallucination verification. Use `--models=gpt-oss-20b,llama-3.3-70b` to choose models, `--limit=10` to use fewer questions and `--selfcheck=3` to add SelfCheck resampling (2 to 10 samples), for example `npm run findings -- --models=gpt-oss-20b --limit=10`. It needs the API keys of every provider involved, including the judges'.

## 🔌 API overview

`POST /api/llm` with `{ "model": string, "messages": [{ "role", "content" }], "max_tokens"?: number }`. Returns `{ "content": string }`, or `{ "error": string }` with a 4xx or 5xx status. `model` must be an upstream model name listed in `src/lib/models.ts`, for example `openai/gpt-oss-120b`.

Requests must come from the same origin as the deployment. Each IP is limited to 60 requests a minute by default, and a 429 response carries `Retry-After`. If `LLM_ACCESS_CODE` is set, send it in an `x-access-code` header or the route returns 401.

<a id="limitations"></a>
## ⚠️ Limitations

- **Claims are checked by a model, not a human.** The judge model extracts and labels the claims, so its errors carry into the hallucination rate. No human-verified test set is included, and agreement with human reviewers has not been measured.
- **Not every standard hallucination metric is implemented.** The app reports hallucination rate, faithfulness, contradiction rate and unsupported rate. Detection precision, recall and F1 need human-labelled hallucination data, which this repository does not contain: they are computed only from labels you enter on the Hallucination page, and they are lost on reload. The consistency check is SelfCheckGPT-style and the NLI check is LLM-based, and both are run by the judge model, not by dedicated models.
- **Evidence is limited.** Claims are checked against a one-line reference answer and explanation, then the judge's own medical knowledge. A true but unlisted detail can be labelled unsupported, and a verbose answer can therefore score worse than a terse one.
- **Coverage depends on the judge call.** Responses whose claim check fails, and the `oracle` baseline, are flagged by the keyword rule instead and are left out of the claim-level rate.
- **Keyword scoring is crude.** It can mark a correct answer wrong when the wording differs from the reference.
- **One judge model per run.** The judge also scores correctness and verifies claims, and there is no second judge to compare with.
- **Small dataset.** 40 questions. The repository records no sources or clinical review for the reference answers, and some phrasing-type tags are subjective.
- **One model and one strategy per run, in memory only.** Results are lost on reload, and the app has no cross-run comparison.
- **No repeated runs.** Each question is scored on one answer per run, so run-to-run consistency is not measured. SelfCheck resamples are used only for the claim consistency check, not for scoring.
- **Limited protection on the API route.** The rate limit is held in memory, so on serverless hosting it applies per instance and resets on cold starts. The origin check stops other websites, not scripts that set headers by hand. Without `LLM_ACCESS_CODE` the deployment is open to anyone who opens the site, within the rate limit. For a public deployment, set the access code and consider a shared rate-limit store.
- **Data sent to providers.** The app sends the dataset questions and any custom template text, and no patient data.
- **Not for clinical use.** This is a study tool. It has not been validated for any medical purpose.

---

<div align="center">

Built by [Yamini G](https://github.com/yamini-nlp)

</div>
