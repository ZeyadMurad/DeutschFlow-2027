# GEMINI — STRICT VISUAL-ONLY INTEGRATION BRIEF

Repository: https://github.com/ZeyadMurad/DeutschFlow-2027

Reference: `reference/room-reference.png` (1536×864). The requested composition is a premium dark teal / cyan / warm-gold German-learning auditorium:
- persistent thin top header (brand, Live, participant count, lesson level, network, timer, REC, settings, fullscreen)
- broad central stage wall with a large luminous cyan/gold framed screen
- two live speaker camera tiles on the left side of the presentation surface
- central lesson/presentation canvas
- right presentation thumbnail rail
- right-side vertical quick tools
- tiered dark teal audience seating, realistic seated people viewed from behind, name labels and mic states
- warm/cyan ceiling spotlights, architectural wall ribs, side city-image lightboxes, plants
- bottom dock with existing room actions and a distinct red leave-room action.

## Non-negotiable boundary
This task is ONLY to integrate and refine the 3D visual scene. Do not rebuild the Live Community feature. Do not refactor the audio engine or room provider. Do not change behavior.

The inspected current code shows:
- `src/services/liveRoomContext.tsx` is the hoisted room-session provider and owns room state, WebRTC session state, participants, chat/vocabulary, screen-share streams/frames, camera streams and moderation, recording state/consent, room actions and role transitions.
- `src/components/community/RoomScreen.tsx` is the large room UI orchestrator (currently ~3,093 lines) and consumes `useLiveRoom`.
- `src/components/community/ScreenShareStage.tsx` owns the existing whiteboard, presentation, PDF/PPTX/media stage and its floating radial toolbar.
- `src/components/community/AuditoriumSeatingArena.tsx` derives seats from room capacity and preserves seat assignments across listener/speaker transitions.
- `src/components/community/AuditoriumPersonas.tsx` contains persona identity/selection and storage; keep its user selection semantics.
- `src/components/community/AuditoriumStageRails.tsx` owns speaker priority and existing presentation/action rails.
- `src/components/community/ParticipantVideoGrid.tsx` owns existing participant camera rendering/layout.
- `src/components/community/RecordingControlsAndModal.tsx` owns recording UI and consent flow.

## Required integration approach
1. Read the latest versions of all files above before editing. The GitHub default branch may have changed since this kit was prepared.
2. Add the isolated files from `src/` into the repository, adjusting imports/paths only as required.
3. Add `three`, `@react-three/fiber`, `@react-three/drei`, and `@types/three` only if compatible with the current React 19/Vite 8 package versions. Do not upgrade unrelated packages.
4. Add the 3D Canvas as a visual environment/background layer in `RoomScreen`. Keep the existing room DOM and controls as the authoritative interactive UI.
5. Mount the current `ScreenShareStage` content in the new screen slot if technically safe. Do not rewrite `ScreenShareStage`; preserve its internal state, PDF/PPTX rendering, slide navigation, media playback, whiteboard drawing, radial toolbar and screen-share behavior.
6. Keep speaker camera tiles, participant video elements and their `srcObject` attachment lifecycle unchanged. Position/style them in the left camera zone only if possible without remounting streams or changing keys.
7. Keep current header, right rail, bottom dock, menus, modals, buttons and callbacks. Style and reposition existing components; never create replacement buttons with fake handlers.
8. Map audience display props from existing `participants`, current `myRole`, role/queue/mic state and existing seat assignments. Do not create a second participant store or capacity setting. Actual room capacity remains authoritative.
9. Preserve all existing language support (Arabic / English / German), RTL/LTR behavior, mobile behavior, accessibility labels and keyboard operation.
10. Preserve recording consent and participant notification requirements. Never bypass consent or hide a recording state indicator.
11. Keep the whiteboard's existing floating radial toolbar on the board itself, as it currently works.
12. If the 3D layer fails to load, gracefully fall back to the existing room UI. Do not block joining a room or audio playback while the 3D assets load.

## Forbidden changes
- No changes to `liveRoomContext.tsx`, `liveAudioClient.ts`, `liveCommunityApi.ts`, TURN/STUN configuration, WebRTC negotiation, WebSocket signaling, media capture, microphone/camera permissions, screen capture, recording pipeline, consent policy, participant roles, moderation rules, room capacity, chat, vocabulary persistence or APIs.
- No replacing live media with static images or video placeholders.
- No duplicate mic/camera/share/record/whiteboard controls.
- No removing existing controls, dialogs, settings or accessibility features.
- No fake click handlers, TODO callbacks, mock data in production, or dead visual controls.
- No CSS selector that globally breaks existing modals, video elements, canvas, touch/pointer events or focus behavior.

## Visual fidelity checklist
Match the reference's overall camera angle and proportions:
- wide 16:9-like auditorium viewport; stage occupies the upper-middle majority
- dark navy/teal architectural shell with glossy surfaces and cyan edge lighting
- gold warm highlights around stage apron and ceiling lamps
- huge bright screen centered and framed by a thick layered luminous surround
- camera tiles aligned to the left of central learning content; presentation strip on right
- side quick-tools remain a slim rail
- audience occupies lower foreground with multiple rows and visible chair backs
- people face the stage; use licensed GLB/GLTF seated human models with baked textures for realistic appearance, not flat SVG heads or emoji
- plants at stage edges; city/architecture panels on side walls
- bottom controls remain readable and never overlap seat nameplates.

## Human asset requirement
The supplied TSX currently contains procedural stylized human geometry. It is a functional integration starter, not a photoreal human asset pack. For production fidelity, use optimized licensed seated-person GLB/GLTF assets with diverse appearance and outfits. Keep models low-poly enough for mobile. Preserve `id`, display name, avatar identity and mic-state labels as HTML overlays.

## Required tests before reporting completion
Run:
- `npm run lint`
- `npm run build`

Then manually verify in a real joined room:
1. Join as host, speaker and listener.
2. Promote/demote a listener; verify seat identity is preserved.
3. Mute/unmute and verify status labels.
4. Start/stop camera and confirm live streams still render.
5. Start native share where supported; test file/whiteboard fallback.
6. Test PDF pages, PPTX slides, images, video/audio and radial whiteboard tools.
7. Test recording start, consent prompt, pause/resume/stop and recordings library.
8. Test chat, vocabulary, invitations, moderation, room settings, leave/end room.
9. Test Arabic RTL, English, German, narrow mobile width and fullscreen.
10. Disable WebGL / force Canvas failure and verify fallback room still works.

Report exact files changed, dependency changes, lint/build output, manual test results, and any test not performed. Do not claim a test passed unless it was actually run.
