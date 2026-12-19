// DeutschFlow Virtual Auditorium — canonical seat map.
//
// Geometry measured directly on the populated auditorium reference (Reference A)
// and mapped onto the 2400x1200 room backdrop through the giant-screen frame
// (x: ref 234.5/1398.5 -> 357/2118.5; y: screen-bottom band -> stage-front band).
// Rows are 7 / 10 / 15 / 26 = 58 seats, progressively smaller toward the stage,
// edge-to-edge in the front row, exactly like the reference. All coordinates are
// percentages of the backdrop, deterministic — seats never shift when
// participants join, leave or change status.

export interface SeatRowDef {
  /** Stable row id (R1 = front/nearest the camera … R4 = nearest the stage). */
  id: string;
  /** Seat count in this row (reference: 7 / 10 / 15 / 26). */
  count: number;
  /** First seat index used inside the seatId (always 1). */
  start: number;
  /** Seat-center x of the first seat (% of backdrop width). */
  xStart: number;
  /** Seat-center x of the last seat (% of backdrop width). */
  xEnd: number;
  /** Top edge of the chair backs in this row (% of backdrop height). */
  chairTopY: number;
  /** Desk edge that occludes this row's seats (% of backdrop height). */
  deskEdgeY: number;
  /** Width of one chair back in this row (% of backdrop width). */
  chairW: number;
  /** Visible desk face in front of this row (% of backdrop height). */
  deskFaceY: number;
  /** Person-sprite width as a fraction of the chair width (ref: ~0.61 body / 1.0 chair incl. margins). */
  spriteWf: number;
  /** Perspective scale — front row 1.0, rows toward the stage shrink. */
  scale: number;
}

/**
 * Row geometry measured on the populated reference and expressed on the
 * 2400x1200 backdrop (screen-frame affine calibration).
 */
export const SEAT_ROWS: SeatRowDef[] = [
  {
    id: 'R1', count: 7, start: 1, xStart: 7.8, xEnd: 95.2,
    chairTopY: 87.1, deskEdgeY: 97.5, chairW: 12.6, deskFaceY: 2.5, spriteWf: 0.81, scale: 1.0,
  },
  {
    id: 'R2', count: 10, start: 1, xStart: 4.8, xEnd: 96.6,
    chairTopY: 81.6, deskEdgeY: 90.4, chairW: 6.9, deskFaceY: 2.2, spriteWf: 0.81, scale: 0.55,
  },
  {
    id: 'R3', count: 15, start: 1, xStart: 4.1, xEnd: 96.2,
    chairTopY: 75.8, deskEdgeY: 83.2, chairW: 4.4, deskFaceY: 1.9, spriteWf: 0.81, scale: 0.35,
  },
  {
    id: 'R4', count: 26, start: 1, xStart: 1.7, xEnd: 97.8,
    chairTopY: 69.5, deskEdgeY: 75.5, chairW: 3.0, deskFaceY: 1.6, spriteWf: 0.81, scale: 0.24,
  },
];

export interface SeatDef {
  /** Stable seat id, e.g. R1S3 (row 1, seat 3). */
  seatId: string;
  rowId: string;
  /** 1..4 (front row = 1). */
  rowIndex: number;
  /** 1-based seat number inside its row. */
  seatNo: number;
  /** Global 1..58 seat number (front row first). */
  globalNo: number;
  /** Seat center x (% of backdrop width). */
  x: number;
  /** Copy of the row definition for rendering. */
  row: SeatRowDef;
}

const SEATS: SeatDef[] = [];
let globalNo = 0;
for (const row of SEAT_ROWS) {
  const span = row.xEnd - row.xStart;
  for (let i = 0; i < row.count; i++) {
    globalNo += 1;
    const x = row.count === 1 ? (row.xStart + row.xEnd) / 2 : row.xStart + (span * i) / (row.count - 1);
    SEATS.push({
      seatId: `${row.id}S${i + 1}`,
      rowId: row.id,
      rowIndex: SEAT_ROWS.indexOf(row) + 1,
      seatNo: i + 1,
      globalNo,
      x: Math.round(x * 100) / 100,
      row,
    });
  }
}

/** Full deterministic 58-seat inventory (7 + 10 + 15 + 26). */
export const ALL_SEATS: SeatDef[] = SEATS;
export const TOTAL_SEATS = SEATS.length; // 58

const byId = new Map(SEATS.map((s) => [s.seatId, s]));

export function seatById(seatId: string | null | undefined): SeatDef | undefined {
  return seatId ? byId.get(seatId) : undefined;
}

/**
 * The seven reference personas (Reference A front row, extracted verbatim).
 * Front-row seats map 1:1 to them exactly as in the reference; deeper rows
 * rotate deterministically with no adjacent repeats and the two female
 * silhouettes spread apart.
 */
export const HALL_PERSONAS = ['ahmed', 'aisha', 'david', 'maria', 'ali', 'sara', 'yusuf'] as const;
export type HallPersonaId = (typeof HALL_PERSONAS)[number];

const ROW_BASE: Record<string, number> = { R1: 0, R2: 2, R3: 3, R4: 1 };
const ROW_STEP: Record<string, number> = { R1: 1, R2: 3, R3: 2, R4: 2 };

/** Deterministic seat -> persona binding (picker preview == live appearance). */
export function personaForSeat(seatId: string): HallPersonaId {
  const seat = seatById(seatId);
  if (!seat) return 'ahmed';
  const base = ROW_BASE[seat.rowId] ?? 0;
  const step = ROW_STEP[seat.rowId] ?? 1;
  return HALL_PERSONAS[(base + step * (seat.seatNo - 1)) % 7];
}

/**
 * Deterministic claiming order used to suggest seats: front row first, each
 * row filled from its center outward (mirrors how the reference frames a
 * small audience symmetrically), then deeper rows.
 */
export const SUGGESTED_CLAIM_ORDER: string[] = (() => {
  const order: string[] = [];
  for (const row of SEAT_ROWS) {
    const mid = Math.floor((row.count - 1) / 2);
    const idxs: number[] = [mid];
    for (let off = 1; idxs.length < row.count; off++) {
      if (mid - off >= 0) idxs.push(mid - off);
      if (mid + off < row.count) idxs.push(mid + off);
    }
    for (const i of idxs) order.push(`${row.id}S${i + 1}`);
  }
  return order;
})();

/** First free seat by suggested order, or null when the hall is full. */
export function firstFreeSeat(occupied: Set<string>): string | null {
  for (const id of SUGGESTED_CLAIM_ORDER) {
    if (!occupied.has(id)) return id;
  }
  return null;
}

export interface SeatOccupant {
  seatId: string;
  userId: string;
  name: string;
  personaId?: string;
}

/** Live occupancy snapshot as broadcast by the signaling hub. */
export type SeatRegistrySnapshot = SeatOccupant[];
