import { create } from "zustand";
import { ExperimentConfig, ExperimentResult, MedicalQuestion } from "./data";
import type { HumanLabel } from "./detection";

interface AppStore {
  config: ExperimentConfig;
  setConfig: (config: Partial<ExperimentConfig>) => void;

  selectedQuestions: MedicalQuestion[];
  setSelectedQuestions: (questions: MedicalQuestion[]) => void;

  results: ExperimentResult[];
  setResults: (results: ExperimentResult[]) => void;
  addResult: (result: ExperimentResult) => void;
  clearResults: () => void;
  setHumanLabel: (index: number, label: HumanLabel | undefined) => void;

  isRunning: boolean;
  setIsRunning: (v: boolean) => void;
  progress: number;
  setProgress: (v: number) => void;
}

export const useAppStore = create<AppStore>((set) => ({
  config: {
    model: "gpt-oss-20b",
    promptStrategy: "zero-shot",
    sampleCount: 5,
    customPrompt: "",
    selfCheckSamples: 0,
  },
  setConfig: (config) =>
    set((state) => ({ config: { ...state.config, ...config } })),

  selectedQuestions: [],
  setSelectedQuestions: (questions) => set({ selectedQuestions: questions }),

  results: [],
  setResults: (results) => set({ results }),
  addResult: (result) =>
    set((state) => ({ results: [...state.results, result] })),
  clearResults: () => set({ results: [] }),
  setHumanLabel: (index, label) =>
    set((state) => ({
      results: state.results.map((r, i) => (i === index ? { ...r, humanLabel: label } : r)),
    })),

  isRunning: false,
  setIsRunning: (isRunning) => set({ isRunning }),
  progress: 0,
  setProgress: (progress) => set({ progress }),
}));