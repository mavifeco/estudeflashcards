// src/utils/srsConfig.js
// SRS configuration management - replaces mutable module state

import { create } from "zustand";

/**
 * Default SRS intervals (days)
 */
const DEFAULT_INTERVALS = { fail: 1, hard: 3, good: 5, easy: 7 };
const DEFAULT_MASTERED_THRESHOLD = 3;
const DEFAULT_MATURE_INTERVAL = 21;

/**
 * Zustand store for SRS configuration
 * Allows server-side configuration while maintaining reactivity
 */
export const useSrsConfig = create((set) => ({
  intervals: { ...DEFAULT_INTERVALS },
  masteredThreshold: DEFAULT_MASTERED_THRESHOLD,
  matureInterval: DEFAULT_MATURE_INTERVAL,

  setConfig: (cfg) => set((state) => ({
    intervals: cfg.intervals ? { ...state.intervals, ...cfg.intervals } : state.intervals,
    masteredThreshold: cfg.masteredThreshold ?? state.masteredThreshold,
    matureInterval: cfg.matureInterval ?? state.matureInterval,
  })),

  reset: () => set({
    intervals: { ...DEFAULT_INTERVALS },
    masteredThreshold: DEFAULT_MASTERED_THRESHOLD,
    matureInterval: DEFAULT_MATURE_INTERVAL,
  }),
}));

/**
 * Get interval for a rating key
 */
export const getInterval = (key) => useSrsConfig.getState().intervals[key];

/**
 * Get mastered threshold
 */
export const getMasteredThreshold = () => useSrsConfig.getState().masteredThreshold;

/**
 * Get mature interval
 */
export const getMatureInterval = () => useSrsConfig.getState().matureInterval;

/**
 * Initialize SRS config from server data
 */
export const initSrsConfig = (cfg) => {
  if (cfg) {
    useSrsConfig.getState().setConfig(cfg);
  }
};

export default useSrsConfig;