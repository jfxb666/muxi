import { createSelectionStore } from '../utils/selection-state';

export const useSelectionStore = createSelectionStore();
export type {
  CandidateDecision,
  DeskTab,
  SelectionProjectState,
  SelectionStoreState,
} from '../utils/selection-state';
