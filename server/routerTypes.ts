// Shared request typing for routes that carry a verified user session.
import type express from 'express';

export interface RouterRequest extends express.Request {
  userSession?: { sub: string; displayName: string; exp: number };
}
