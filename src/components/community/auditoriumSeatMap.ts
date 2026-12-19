// DeutschFlow Virtual Auditorium — canonical seat map (§2 of the audience prompt).
//
// The populated audience reference is authoritative ONLY for the audience layer:
// 4 desk rows in front of the stage, 58 seats total, edge-to-edge front row,
// progressively smaller seats toward the stage. All coordinates are percentages
// of the 2400x1200 reference-room backdrop, measured against the populated
// reference (screen-rect affine calibration) so seats stay glued to the room at
// any viewport size. Seat IDs and coordinates are deterministic — seats never
// shift when participants join, leave or change status.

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
  /** Desk edge that occludes this row's people (% of backdrop height). */
  deskEdgeY: number;
  /** Height of the visible desk face in front of this row (% of backdrop height). */
  deskFaceY: number;
  /** Center y of the nameplate pill on the chair back (% of backdrop height). */
  pillY: number;
  /** Perspective scale — front row 1.0, rows toward the stage shrink. */
  scale: number;
  /** Visible seated-person height above the chair back (% of backdrop height). */
  personH: number;
  /** How deep the person sprite sinks behind the chair back (% of backdrop height). */
  sink: number;
}

/**
 * Row geometry measured on the populated reference and expressed on the
 * 2400x1200 backdrop (affine calibration via the giant-screen frame).
 */
export const SEAT_ROWS: SeatRowDef[] = [
  {
    id: 'R1', count: 7, start: 1, xStart: 8.0, xEnd: 92.0,
    chairTopY: 84.9, deskEdgeY: 95.4, deskFaceY: 2.5, pillY: 88.9,
    scale: 1.0, personH: 12.9, sink: 1.7,
  },
  {
    id: 'R2', count: 10, start: 1, xStart: 4.5, xEnd: 95.5,
    chairTopY: 76.8, deskEdgeY: 84.2, deskFaceY: 2.3, pillY: 79.7,
    scale: 0.74, personH: 9.5, sink: 1.3,
  },
  {
    id: 'R3', count: 15, start: 1, xStart: 2.5, xEnd: 96.0,
    chairTopY: 70.4, deskEdgeY: 77.0, deskFaceY: 2.0, pillY: 71.9,
    scale: 0.55, personH: 7.1, sink: 1.0,
  },
  {
    id: 'R4', count: 26, start: 1, xStart: 2.0, xEnd: 98.0,
    chairTopY: 65.6, deskEdgeY: 71.2, deskFaceY: 1.7, pillY: 66.6,
    scale: 0.4, personH: 5.2, sink: 0.75,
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
