// Shared profile-id resolution for learner-scoped routes (Phase 3).
// The canonical learning identity travels in the X-DeutschFlow-Profile
// header — validated with the same rules the learning engine uses.

import type express from 'express';
import { validateProfileId } from './learningStore.js';

export function getValidatedProfileId(
  req: express.Request,
  opts?: { header?: string }
): string | null {
  const raw =
    (opts?.header && req.headers[opts.header]) ||
    req.headers['x-deutschflow-profile'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return validateProfileId(value || (req.query.profileId ? String(req.query.profileId) : null));
}
