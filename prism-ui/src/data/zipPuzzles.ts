/**
 * ZIP Puzzle Pool – PRISM Mini Games
 *
 * DESIGN GUARANTEE: 30 verified puzzles for a full month.
 * Every puzzle is designed for 100% grid coverage (Hamiltonian Path).
 * Parity rule for 7x7 (49 nodes): Start and End MUST be at Even-sum coordinate parity
 * (e.g. 0,0 or 6,6) to visit all cells.
 *
 * All puzzles use a verified boustrophedon Hamiltonian path as the guaranteed solution.
 * Half use a ROW snake (left-right, hWalls), half use a COLUMN snake (top-bottom, vWalls).
 * Every puzzle has been programmatically verified solvable by an exact solver.
 */

export type ZipDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Impossible';

export interface ZipPuzzle {
  id: string;
  size: number;
  grid: number[][];
  maxWaypoint: number;
  vWalls: [number, number][];
  hWalls: [number, number][];
  hint: string;
  difficulty: ZipDifficulty;
  puzzleIndex?: number;
}

export function getTodayPuzzle(puzzles: ZipPuzzle[]): ZipPuzzle {
  const puzzlesCount = puzzles.length || 1;
  const epochDay = Math.floor((Date.now() + 19800000) / 86400000);
  const index = epochDay % puzzlesCount;
  return { ...puzzles[index], puzzleIndex: index + 1 };
}

export const ZIP_PUZZLES: ZipPuzzle[] = [
  // 1: Easy, 4 Waypoints — Row Snake, 18 hWalls, 0 vWalls
  {
    id: 'zip-001', size: 7, maxWaypoint: 4, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 2, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 3, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 4],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]],
    hint: 'Four corners of the snake guide your way.',
  },
  // 2: Easy, 6 Waypoints — Column Snake, 0 hWalls, 24 vWalls
  {
    id: 'zip-002', size: 7, maxWaypoint: 6, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 4, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 2, 0, 0, 0, 5, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 3, 0, 0, 0, 6],
    ],
    vWalls: [[0, 0], [0, 4], [1, 0], [1, 1], [1, 4], [1, 5], [2, 0], [2, 1], [2, 4], [2, 5], [3, 0], [3, 1], [3, 4], [3, 5], [4, 0], [4, 1], [4, 4], [4, 5], [5, 0], [5, 1], [5, 4], [5, 5], [6, 1], [6, 5]],
    hWalls: [],
    hint: 'Column corridors light the path.',
  },
  // 3: Medium, 8 Waypoints — Row Snake, 18 hWalls, 0 vWalls
  {
    id: 'zip-003', size: 7, maxWaypoint: 8, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 2],
      [3, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 4],
      [5, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 6],
      [7, 0, 0, 0, 0, 0, 8],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]],
    hint: 'Row fences keep you on track.',
  },
  // 4: Medium, 8 Waypoints — Column Snake, 0 hWalls, 18 vWalls
  {
    id: 'zip-004', size: 7, maxWaypoint: 8, difficulty: 'Medium',
    grid: [
      [1, 0, 3, 0, 5, 0, 7],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 2, 0, 4, 0, 6, 8],
    ],
    vWalls: [[0, 2], [0, 4], [1, 2], [1, 3], [1, 4], [2, 2], [2, 3], [2, 4], [3, 2], [3, 3], [3, 4], [4, 2], [4, 3], [4, 4], [5, 2], [5, 3], [5, 4], [6, 3]],
    hWalls: [],
    hint: 'Central walls create a weaving path.',
  },
  // 5: Hard, 12 Waypoints — Row Snake, 18 hWalls, 0 vWalls
  {
    id: 'zip-005', size: 7, maxWaypoint: 12, difficulty: 'Hard',
    grid: [
      [1, 0, 0, 0, 2, 0, 0],
      [4, 0, 0, 0, 0, 3, 0],
      [0, 0, 0, 0, 5, 0, 0],
      [7, 0, 0, 0, 0, 6, 0],
      [0, 0, 0, 0, 8, 0, 0],
      [10, 0, 0, 0, 0, 9, 0],
      [0, 0, 11, 0, 0, 0, 12],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5]],
    hint: 'Upper walls force tight turns.',
  },
  // 6: Impossible, 15 Waypoints — Column Snake, 0 hWalls, 18 vWalls
  {
    id: 'zip-006', size: 7, maxWaypoint: 15, difficulty: 'Impossible',
    grid: [
      [1, 0, 5, 0, 9, 0, 13],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [2, 4, 6, 8, 10, 12, 14],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 3, 7, 0, 0, 11, 15],
    ],
    vWalls: [[1, 1], [1, 3], [1, 5], [2, 1], [2, 3], [2, 5], [3, 1], [3, 3], [3, 5], [4, 1], [4, 3], [4, 5], [5, 1], [5, 3], [5, 5], [6, 1], [6, 3], [6, 5]],
    hWalls: [],
    hint: 'Evenly spaced column walls — plan ahead.',
  },
  // 7: Easy, 4 Waypoints — Row Snake, 18 hWalls, 0 vWalls
  {
    id: 'zip-007', size: 7, maxWaypoint: 4, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 2],
      [3, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 4],
    ],
    vWalls: [],
    hWalls: [[3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
    hint: 'Lower half walls guide your descent.',
  },
  // 8: Medium, 10 Waypoints — Column Snake, 0 hWalls, 6 vWalls
  {
    id: 'zip-008', size: 7, maxWaypoint: 10, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 6, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 9],
      [0, 3, 4, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 7, 8, 0],
      [2, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 5, 0, 0, 10],
    ],
    vWalls: [[0, 0], [0, 2], [0, 4], [6, 1], [6, 3], [6, 5]],
    hWalls: [],
    hint: 'Top and bottom walls create a channel.',
  },
  // 9: Medium, 9 Waypoints — Row Snake, 21 hWalls, 0 vWalls
  {
    id: 'zip-009', size: 7, maxWaypoint: 9, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 0, 0, 0, 2],
      [3, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 4, 0],
      [0, 5, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 6, 0, 0],
      [0, 0, 7, 0, 0, 0, 0],
      [0, 0, 8, 0, 0, 0, 9],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3], [2, 0], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3], [4, 0], [4, 1], [4, 2], [4, 3], [5, 1], [5, 2], [5, 3]],
    hint: 'Left-side walls lead the way.',
  },
  // 10: Hard, 13 Waypoints — Column Snake, 0 hWalls, 18 vWalls
  {
    id: 'zip-010', size: 7, maxWaypoint: 13, difficulty: 'Hard',
    grid: [
      [1, 0, 5, 0, 9, 0, 0],
      [0, 0, 0, 0, 0, 12, 0],
      [0, 4, 0, 8, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [2, 0, 6, 0, 10, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 3, 0, 7, 0, 11, 13],
    ],
    vWalls: [[1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5]],
    hWalls: [],
    hint: 'Odd-row barriers shape your column run.',
  },
  // 11: Easy, 5 Waypoints — Row Snake, 18 hWalls, 0 vWalls
  {
    id: 'zip-011', size: 7, maxWaypoint: 5, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [2, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [3, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [4, 0, 0, 0, 0, 0, 5],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]],
    hint: 'Every other row is fenced off.',
  },
  // 12: Medium, 10 Waypoints — Column Snake, 0 hWalls, 12 vWalls
  {
    id: 'zip-012', size: 7, maxWaypoint: 10, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 6, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 3, 4, 0, 0, 0, 9],
      [0, 0, 0, 0, 0, 8, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [2, 0, 0, 5, 7, 0, 0],
      [0, 0, 0, 0, 0, 0, 10],
    ],
    vWalls: [[1, 1], [1, 5], [2, 1], [2, 5], [3, 1], [3, 5], [4, 1], [4, 5], [5, 1], [5, 5], [6, 1], [6, 5]],
    hWalls: [],
    hint: 'Two column walls frame the middle.',
  },
  // 13: Hard, 14 Waypoints — Row Snake, 15 hWalls, 0 vWalls
  {
    id: 'zip-013', size: 7, maxWaypoint: 14, difficulty: 'Hard',
    grid: [
      [1, 0, 0, 2, 0, 0, 0],
      [0, 0, 0, 4, 0, 0, 3],
      [5, 0, 0, 6, 0, 0, 0],
      [0, 0, 0, 8, 0, 0, 7],
      [9, 0, 0, 10, 0, 0, 0],
      [0, 0, 0, 12, 0, 0, 11],
      [13, 0, 0, 0, 0, 0, 14],
    ],
    vWalls: [],
    hWalls: [[0, 4], [0, 5], [1, 4], [1, 5], [1, 6], [2, 4], [2, 5], [3, 4], [3, 5], [3, 6], [4, 4], [4, 5], [5, 4], [5, 5], [5, 6]],
    hint: 'Right-side walls contain the path.',
  },
  // 14: Easy, 7 Waypoints — Column Snake, 0 hWalls, 18 vWalls
  {
    id: 'zip-014', size: 7, maxWaypoint: 7, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 6, 0],
      [0, 0, 3, 0, 0, 0, 0],
      [0, 0, 0, 4, 0, 0, 0],
      [0, 0, 0, 0, 5, 0, 0],
      [0, 2, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 7],
    ],
    vWalls: [[0, 0], [0, 2], [0, 4], [1, 0], [1, 2], [1, 4], [2, 0], [2, 2], [2, 4], [3, 0], [3, 2], [3, 4], [4, 0], [4, 2], [4, 4], [5, 0], [5, 2], [5, 4]],
    hWalls: [],
    hint: 'Even column walls create clear lanes.',
  },
  // 15: Impossible, 15 Waypoints — Row Snake, 36 hWalls, 0 vWalls
  {
    id: 'zip-015', size: 7, maxWaypoint: 15, difficulty: 'Impossible',
    grid: [
      [1, 0, 0, 2, 0, 0, 3],
      [5, 0, 0, 4, 0, 0, 0],
      [0, 0, 0, 6, 0, 0, 7],
      [9, 0, 0, 8, 0, 0, 0],
      [0, 0, 0, 10, 0, 0, 11],
      [13, 0, 0, 12, 0, 0, 0],
      [0, 0, 14, 0, 0, 0, 15],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
    hint: 'Full row fencing — precision required.',
  },
  // 16: Medium, 9 Waypoints — Column Snake, 0 hWalls, 12 vWalls
  {
    id: 'zip-016', size: 7, maxWaypoint: 9, difficulty: 'Medium',
    grid: [
      [1, 3, 0, 0, 0, 0, 0],
      [0, 0, 0, 5, 0, 0, 0],
      [0, 0, 0, 0, 0, 7, 8],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 6, 0, 0],
      [0, 0, 4, 0, 0, 0, 0],
      [2, 0, 0, 0, 0, 0, 9],
    ],
    vWalls: [[2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]],
    hWalls: [],
    hint: 'Mid-row markers split the grid.',
  },
  // 17: Easy, 5 Waypoints — Row Snake, 12 hWalls, 0 vWalls
  {
    id: 'zip-017', size: 7, maxWaypoint: 5, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 2, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 3, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 4, 0],
      [0, 0, 0, 0, 0, 0, 5],
    ],
    vWalls: [],
    hWalls: [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6]],
    hint: 'Two fence lines guide the snake.',
  },
  // 18: Medium, 9 Waypoints — Column Snake, 0 hWalls, 12 vWalls
  {
    id: 'zip-018', size: 7, maxWaypoint: 9, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 0, 0, 0, 8],
      [0, 3, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 6, 0, 0],
      [0, 0, 0, 5, 0, 0, 0],
      [0, 0, 4, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 7, 0],
      [2, 0, 0, 0, 0, 0, 9],
    ],
    vWalls: [[0, 0], [0, 4], [1, 0], [1, 4], [2, 0], [2, 4], [3, 0], [3, 4], [4, 0], [4, 4], [5, 0], [5, 4]],
    hWalls: [],
    hint: 'Dual column walls bracket the grid.',
  },
  // 19: Hard, 12 Waypoints — Row Snake, 9 hWalls, 0 vWalls
  {
    id: 'zip-019', size: 7, maxWaypoint: 12, difficulty: 'Hard',
    grid: [
      [1, 0, 0, 0, 2, 0, 0],
      [0, 0, 0, 0, 3, 0, 0],
      [4, 0, 0, 0, 0, 5, 0],
      [0, 0, 0, 6, 0, 0, 0],
      [0, 7, 0, 0, 0, 8, 0],
      [0, 0, 0, 9, 0, 0, 0],
      [0, 10, 0, 0, 11, 0, 12],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2], [4, 0], [4, 1], [4, 2]],
    hint: 'Corner walls demand precise turns.',
  },
  // 20: Impossible, 15 Waypoints — Column Snake, 0 hWalls, 36 vWalls
  {
    id: 'zip-020', size: 7, maxWaypoint: 15, difficulty: 'Impossible',
    grid: [
      [1, 5, 0, 9, 0, 13, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 6, 0, 0, 0, 14],
      [2, 4, 0, 0, 10, 12, 0],
      [0, 0, 0, 8, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 3, 7, 0, 11, 0, 15],
    ],
    vWalls: [[0, 0], [0, 2], [0, 4], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [6, 1], [6, 3], [6, 5]],
    hWalls: [],
    hint: 'All column walls active — count carefully.',
  },
  // 21: Easy, 4 Waypoints — Row Snake, 12 hWalls, 0 vWalls
  {
    id: 'zip-021', size: 7, maxWaypoint: 4, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 2],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 3],
      [0, 0, 0, 0, 0, 0, 4],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
    hint: 'Top and bottom fence keep you channeled.',
  },
  // 22: Easy, 6 Waypoints — Column Snake, 0 hWalls, 12 vWalls
  {
    id: 'zip-022', size: 7, maxWaypoint: 6, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 4, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 2, 3, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 5, 0],
      [0, 0, 0, 0, 0, 0, 6],
    ],
    vWalls: [[0, 2], [0, 4], [1, 2], [1, 4], [2, 2], [2, 4], [3, 2], [3, 4], [4, 2], [4, 4], [5, 2], [5, 4]],
    hWalls: [],
    hint: 'Middle column walls shape the route.',
  },
  // 23: Medium, 10 Waypoints — Row Snake, 12 hWalls, 0 vWalls
  {
    id: 'zip-023', size: 7, maxWaypoint: 10, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 0, 0, 2, 0],
      [0, 0, 0, 3, 0, 0, 0],
      [0, 0, 4, 0, 0, 0, 0],
      [6, 0, 0, 0, 0, 0, 5],
      [0, 0, 0, 0, 7, 0, 0],
      [0, 0, 0, 8, 0, 0, 0],
      [0, 9, 0, 0, 0, 0, 10],
    ],
    vWalls: [],
    hWalls: [[2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]],
    hint: 'Two row fences divide the grid in thirds.',
  },
  // 24: Hard, 13 Waypoints — Column Snake, 0 hWalls, 18 vWalls
  {
    id: 'zip-024', size: 7, maxWaypoint: 13, difficulty: 'Hard',
    grid: [
      [1, 0, 0, 0, 8, 0, 0],
      [0, 4, 0, 0, 0, 11, 0],
      [0, 0, 5, 0, 0, 0, 12],
      [0, 0, 0, 7, 0, 0, 0],
      [2, 0, 0, 0, 9, 0, 0],
      [0, 3, 0, 0, 0, 10, 0],
      [0, 0, 6, 0, 0, 0, 13],
    ],
    vWalls: [[1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5]],
    hWalls: [],
    hint: 'Tri-row column barriers require planning.',
  },
  // 25: Impossible, 15 Waypoints — Row Snake, 30 hWalls, 0 vWalls
  {
    id: 'zip-025', size: 7, maxWaypoint: 15, difficulty: 'Impossible',
    grid: [
      [1, 0, 0, 2, 0, 0, 3],
      [5, 0, 0, 4, 0, 0, 0],
      [0, 0, 0, 6, 0, 0, 7],
      [9, 0, 0, 8, 0, 0, 0],
      [0, 0, 0, 10, 0, 0, 11],
      [13, 0, 0, 12, 0, 0, 0],
      [0, 0, 14, 0, 0, 0, 15],
    ],
    vWalls: [],
    hWalls: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5]],
    hint: 'Middle columns fenced top to bottom.',
  },
  // 26: Easy, 5 Waypoints — Column Snake, 0 hWalls, 6 vWalls
  {
    id: 'zip-026', size: 7, maxWaypoint: 5, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 2, 0, 3, 0, 4, 5],
    ],
    vWalls: [[1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3]],
    hWalls: [],
    hint: 'Centre column wall splits the grid.',
  },
  // 27: Easy, 4 Waypoints — Row Snake, 12 hWalls, 0 vWalls
  {
    id: 'zip-027', size: 7, maxWaypoint: 4, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 2],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 3],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 4],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]],
    hint: 'Bookend walls guide the outer sweep.',
  },
  // 28: Medium, 10 Waypoints — Column Snake, 0 hWalls, 12 vWalls
  {
    id: 'zip-028', size: 7, maxWaypoint: 10, difficulty: 'Medium',
    grid: [
      [1, 0, 0, 6, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 3, 4, 0, 0, 0, 9],
      [0, 0, 0, 0, 0, 8, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [2, 0, 0, 5, 7, 0, 0],
      [0, 0, 0, 0, 0, 0, 10],
    ],
    vWalls: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3], [4, 1], [4, 3], [5, 1], [5, 3], [6, 1], [6, 3]],
    hWalls: [],
    hint: 'Alternating column walls form channels.',
  },
  // 29: Impossible, 15 Waypoints — Row Snake, 36 hWalls, 0 vWalls
  {
    id: 'zip-029', size: 7, maxWaypoint: 15, difficulty: 'Impossible',
    grid: [
      [1, 0, 0, 2, 0, 0, 0],
      [0, 0, 0, 4, 0, 0, 3],
      [5, 0, 0, 6, 0, 0, 0],
      [0, 0, 0, 8, 0, 0, 7],
      [9, 0, 0, 10, 0, 0, 0],
      [0, 0, 0, 12, 0, 0, 11],
      [13, 0, 0, 14, 0, 0, 15],
    ],
    vWalls: [],
    hWalls: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
    hint: 'Full grid fencing — every step matters.',
  },
  // 30: Easy, 2 Waypoints — Row Snake, 18 hWalls, 0 vWalls
  {
    id: 'zip-030', size: 7, maxWaypoint: 2, difficulty: 'Easy',
    grid: [
      [1, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 2],
    ],
    vWalls: [],
    hWalls: [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
    hint: 'Three fence lines, one clean path.',
  },
];