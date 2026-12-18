# DeutschFlow Virtual Auditorium — 3D Visual Kit

## Purpose
This is a visual-only 3D auditorium layer inspired by the supplied 1536×864 reference image. It is designed to be integrated into the existing DeutschFlow Live Community room by Gemini.

**It is not a replacement room implementation.** It contains no WebRTC, audio, camera capture, screen-capture, recording, consent, chat, moderation, room state, participant role transitions, or API calls.

## Files
- `src/DeutschFlowAuditorium3D.tsx` — procedural 3D auditorium scene.
- `src/auditorium-3d.css` — presentation styles.
- `reference/room-reference.png` — exact visual reference supplied by the user.
- `GEMINI-INTEGRATION-BRIEF.md` — strict integration contract and instructions.

## Dependencies
The current repository package manifest did not include Three.js / React Three Fiber. Add these dependencies only when integrating this isolated visual layer:

```bash
npm install three @react-three/fiber @react-three/drei
npm install -D @types/three
```

Use versions compatible with the repository's installed React 19 and Vite 8. Do not upgrade React, Vite, or unrelated packages.

## Integration concept
Mount this component as the room's visual environment, then place the existing `ScreenShareStage` / camera-stage DOM inside its `stageContent` slot. The existing top header, bottom control bar, side rails, dialogs and modals remain the original DOM components and retain their current callbacks.

The `attendees` prop is display data only. Gemini must map it from the existing participant list without changing participant state or role logic.

## Important limitation
The human figures in this starter kit are procedural stylized 3D silhouettes, not photorealistic scanned humans. For a closer match to the reference, replace `SeatPerson`'s human geometry with optimized, licensed GLB/GLTF seated-person assets (low-poly / mid-poly, with baked textures), while preserving the same props and DOM seat labels. Do not use random external assets with unclear licenses.

## Responsive / performance notes
- The Canvas uses capped DPR and moderate lighting.
- Keep the existing DOM controls above the Canvas in z-index.
- On mobile, reduce audience capacity rendered at once or use instanced/LOD models; do not reduce actual room capacity or participant count in the live state.
- Respect `prefers-reduced-motion` if adding animation.
- Do not allow OrbitControls to steal normal touch interactions; camera orbit is intentionally locked down.
