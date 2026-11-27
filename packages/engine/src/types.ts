export type GhostType = 'dead-code' | 'zombie-dep' | 'haunted-todo' | 'ghost-file';

export interface Ghost {
  id: string;
  type: GhostType;
  severity: 'low' | 'medium' | 'high';
  /** Repo-relative path */
  file: string;
  line?: number;
  /** Dead export name / dep name / TODO text */
  symbol?: string;
  /** Haunted TODOs only — age in days from git blame */
  ageDays?: number;
  epitaph: string;
  safeToRemove: boolean;
}

export interface Report {
  repo: string;
  analyzedAt: string;
  score: number;
  filesAnalyzed: number;
  loc: number;
  ghosts: Ghost[];
  counts: Record<GhostType, number>;
}
