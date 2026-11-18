// src/utils/srsConfig.js
// SRS configuration management - replaces mutable module state

import { create } from "zustand";

/**
 * Default SRS intervals and thresholds
 */
const DEFAULT_INTERVALS = { fail: 1, hard: 1, good: 2, easy: 4 };
const DEFAULT_SECOND_INTERVALS = { hard: 2, good: 5, easy: 8 };
const DEFAULT_MASTERED_THRESHOLD = 3;
const DEFAULT_MASTERED_MIN_INTERVAL = 14;
const DEFAULT_MASTERED_MIN_EASE = 2.0;
const DEFAULT_MATURE_INTERVAL = 21;
const DEFAULT_MAX_INTERVAL = 365;
const DEFAULT_LEECH_THRESHOLD = 6;

/**
 * Zustand store for SRS configuration
 * Allows server-side or user configuration while maintaining reactivity
 */
export const useSrsConfig = create((set) => ({
  intervals: { ...DEFAULT_INTERVALS },
  secondIntervals: { ...DEFAULT_SECOND_INTERVALS },
  masteredThreshold: DEFAULT_MASTERED_THRESHOLD,
  masteredMinInterval: DEFAULT_MASTERED_MIN_INTERVAL,
  masteredMinEase: DEFAULT_MASTERED_MIN_EASE,
  matureInterval: DEFAULT_MATURE_INTERVAL,
  maxInterval: DEFAULT_MAX_INTERVAL,
  leechThreshold: DEFAULT_LEECH_THRESHOLD,

  setConfig: (cfg) => set((state) => ({
    intervals: cfg.intervals ? { ...state.intervals, ...cfg.intervals } : state.intervals,
    secondIntervals: cfg.secondIntervals ? { ...state.secondIntervals, ...cfg.secondIntervals } : state.secondIntervals,
    masteredThreshold: cfg.masteredThreshold ?? state.masteredThreshold,
    masteredMinInterval: cfg.masteredMinInterval ?? state.masteredMinInterval,
    masteredMinEase: cfg.masteredMinEase ?? state.masteredMinEase,
    matureInterval: cfg.matureInterval ?? state.matureInterval,
    maxInterval: cfg.maxInterval ?? state.maxInterval,
    leechThreshold: cfg.leechThreshold ?? state.leechThreshold,
  })),

  reset: () => set({
    intervals: { ...DEFAULT_INTERVALS },
    secondIntervals: { ...DEFAULT_SECOND_INTERVALS },
    masteredThreshold: DEFAULT_MASTERED_THRESHOLD,
    masteredMinInterval: DEFAULT_MASTERED_MIN_INTERVAL,
    masteredMinEase: DEFAULT_MASTERED_MIN_EASE,
    matureInterval: DEFAULT_MATURE_INTERVAL,
    maxInterval: DEFAULT_MAX_INTERVAL,
    leechThreshold: DEFAULT_LEECH_THRESHOLD,
  }),
}));

/**
 * Get initial interval (reps === 0) for a rating key
 */
export const getInterval = (key) => useSrsConfig.getState().intervals[key];

/**
 * Get second-step interval (reps === 1) for a rating key
 */
export const getSecondInterval = (key) => useSrsConfig.getState().secondIntervals[key];

/**
 * Get mastered repetitions threshold
 */
export const getMasteredThreshold = () => useSrsConfig.getState().masteredThreshold;

/**
 * Get mastered minimum interval (days)
 */
export const getMasteredMinInterval = () => useSrsConfig.getState().masteredMinInterval;

/**
 * Get mastered minimum easeFactor
 */
export const getMasteredMinEase = () => useSrsConfig.getState().masteredMinEase;

/**
 * Get mature interval
 */
export const getMatureInterval = () => useSrsConfig.getState().matureInterval;

/**
 * Get maximum scheduling interval (days)
 */
export const getMaxInterval = () => useSrsConfig.getState().maxInterval;

/**
 * Get leech lapse/fail threshold
 */
export const getLeechThreshold = () => useSrsConfig.getState().leechThreshold;

/**
 * Initialize SRS config from server data
 */
export const initSrsConfig = (cfg) => {
  if (cfg) {
    useSrsConfig.getState().setConfig(cfg);
  }
};

export default useSrsConfig;