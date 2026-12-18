// DeutschFlow Virtual Auditorium — Three.js / React Three Fiber 3D Environment.
// Renders the enclosed 3D German-learning conference auditorium matching the visual reference:
// - Dark teal beveled architectural walls, ceiling soffit with recessed linear lights, glowing cyan & brushed gold outlines
// - 3 overhead stage spotlights & luminous beams
// - Framed left & right Berlin scenic skyline windows (local /assets/illustrations/*.webp)
// - Raised illuminated stage apron & 4 potted indoor trees
// - Tiered conference desks, sculpted dark-teal theater chairs, and complete 3D seated upper-body personas
// - variant="full-scene": ONE unified camera captures walls + ceiling + stage + audience together,
//   so the room reads as a single continuous physical space (never two stacked halves).
// - Pure procedural RoomEnvironment PMREM lighting (zero remote HDRI network calls)
// - Hardware/WebGL capability probe, context-loss handling, and ErrorBoundary -> clean 2.5D fallback
//
// Owns ZERO room state, WebRTC tracks, permissions, recording, or controls.

import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Hand, Mic, MicOff } from 'lucide-react';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { resolvePersona } from './AuditoriumPersonas';
import { probeWebGLSupport } from './webglProbe';

const GOLD = '#d8b65e';
const CYAN = '#32e6dc';
const CHAIR_SHELL = '#073c44';
const CHAIR_LEATHER = '#0b4a52';
const DESK_TOP = '#0c2732';

export interface DeutschFlowAuditorium3DProps {
  /** "full-scene" = unified room (architecture + audience in one camera). "upper-shell" = legacy backdrop-only canvas. */
  variant?: 'full-scene' | 'upper-shell' | 'seating-arena';
  seats?: Array<{
    seatNumber: number;
    peer: LivePeerInfo | null;
    waitingSpeak: boolean;
  }>;
  myUserId?: string;
  myRole?: 'host' | 'speaker' | 'listener';
  myPersonaId?: string;
  emptySeatLabel?: (n: number) => string;
  youLabel?: string;
  micMutedPeers?: Record<string, boolean>;
  onSelectParticipant?: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker?: () => void;
  onWebglUnavailable?: () => void;
  className?: string;
}

class AuditoriumErrorBoundary extends Component<
  { children: React.ReactNode; onError: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

/** Procedural PMREM studio environment (zero external HDR network fetches). */
function ProceduralRoomIBL({ intensity = 0.72 }: { intensity?: number }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const target = pmrem.fromScene(roomEnv, 0.04);
    const prevEnv = scene.environment;
    const prevInt = (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity;
    scene.environment = target.texture;
    (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = intensity;
    return () => {
      scene.environment = prevEnv;
      if (typeof prevInt === 'number') {
        (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = prevInt;
      }
      target.dispose();
      roomEnv.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, intensity]);
  return null;
}

/** Safely loads a local illustration texture without throwing React Suspense errors. */
function useSafeLocalTexture(src: string): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let active = true;
    let loaded: THREE.Texture | null = null;
    const loader = new THREE.TextureLoader();
    loader.load(
      src,
      (t) => {
        if (!active) {
          t.dispose();
          return;
        }
        t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        loaded = t;
        setTex(t);
      },
      undefined,
      () => {
        if (active) setTex(null);
      }
    );
    return () => {
      active = false;
      if (loaded) loaded.dispose();
    };
  }, [src]);
  return tex;
}

function NeonStrip({
  position,
  rotation,
  length = 8,
  color = CYAN,
  radius = 0.022,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  length?: number;
  color?: string;
  radius?: number;
}) {
  return (
    <mesh position={position} rotation={rotation}>
      <cylinderGeometry args={[radius, radius, length, 10]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={2.1} toneMapped={false} />
    </mesh>
  );
}

/** Sculpted lush indoor tree/palm in tapered brushed-brass planter matching reference corners. */
function PottedBotanicalTree({
  position,
  scale = 1,
}: {
  position: [number, number, number];
  scale?: number;
}) {
  const leaves = useMemo(
    () =>
      Array.from({ length: 11 }, (_, i) => {
        const angle = (i / 11) * Math.PI * 2 + (i % 2) * 0.18;
        const radius = 0.16 + (i % 3) * 0.09;
        const height = 0.84 + (i % 4) * 0.16;
        const tilt = 0.28 + (i % 3) * 0.14;
        return { angle, radius, height, tilt, color: i % 2 === 0 ? '#1b6e56' : '#268464' };
      }),
    []
  );

  return (
    <group position={position} scale={scale}>
      {/* Tapered matte-ceramic/brass planter */}
      <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.28, 0.21, 0.56, 18]} />
        <meshStandardMaterial color="#8f7242" metalness={0.55} roughness={0.38} />
      </mesh>
      <mesh position={[0, 0.55, 0]}>
        <cylinderGeometry args={[0.29, 0.29, 0.04, 18]} />
        <meshStandardMaterial color={GOLD} metalness={0.7} roughness={0.28} />
      </mesh>
      {/* Soil bed */}
      <mesh position={[0, 0.54, 0]}>
        <cylinderGeometry args={[0.24, 0.24, 0.03, 14]} />
        <meshStandardMaterial color="#1a1814" roughness={0.95} />
      </mesh>
      {/* Main botanical stems */}
      <mesh position={[-0.04, 0.72, 0.02]} rotation={[0.06, 0, 0.08]}>
        <cylinderGeometry args={[0.025, 0.04, 0.56, 8]} />
        <meshStandardMaterial color="#274b38" roughness={0.8} />
      </mesh>
      <mesh position={[0.05, 0.76, -0.03]} rotation={[-0.05, 0, -0.09]}>
        <cylinderGeometry args={[0.022, 0.035, 0.62, 8]} />
        <meshStandardMaterial color="#214232" roughness={0.8} />
      </mesh>
      {/* Broad layered indoor plant fronds */}
      {leaves.map((leaf, i) => (
        <mesh
          key={i}
          position={[Math.cos(leaf.angle) * leaf.radius, leaf.height, Math.sin(leaf.angle) * leaf.radius]}
          rotation={[leaf.tilt, -leaf.angle, Math.PI / 6]}
          scale={[1, 1.45, 0.35]}
          castShadow
        >
          <sphereGeometry args={[0.2, 10, 8]} />
          <meshStandardMaterial color={leaf.color} roughness={0.62} metalness={0.05} />
        </mesh>
      ))}
    </group>
  );
}

/** Framed German city scenic window insert on left/right walls. */
function ScenicWallWindow({
  position,
  rotation,
  textureSrc,
  fallbackTint,
}: {
  position: [number, number, number];
  rotation: [number, number, number];
  textureSrc: string;
  fallbackTint: string;
}) {
  const tex = useSafeLocalTexture(textureSrc);
  return (
    <group position={position} rotation={rotation}>
      {/* Recessed brass outer frame */}
      <mesh position={[0, 0, -0.04]}>
        <boxGeometry args={[4.45, 4.9, 0.08]} />
        <meshStandardMaterial color="#102d36" metalness={0.6} roughness={0.32} />
      </mesh>
      {/* Luminous German skyline glass insert */}
      <mesh position={[0, 0, 0.01]}>
        <planeGeometry args={[4.2, 4.65]} />
        {tex ? (
          <meshStandardMaterial
            map={tex}
            color="#8ea6bd"
            emissive="#cfe3f4"
            emissiveMap={tex}
            emissiveIntensity={0.34}
            roughness={0.24}
            metalness={0.12}
          />
        ) : (
          <meshStandardMaterial color={fallbackTint} emissive={fallbackTint} emissiveIntensity={0.35} />
        )}
      </mesh>
      {/* Architectural window mullions matching reference panes */}
      <mesh position={[0, 0, 0.03]}>
        <boxGeometry args={[0.07, 4.65, 0.05]} />
        <meshStandardMaterial color="#07212a" metalness={0.75} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.55, 0.03]}>
        <boxGeometry args={[4.2, 0.06, 0.05]} />
        <meshStandardMaterial color="#07212a" metalness={0.75} roughness={0.25} />
      </mesh>
      {/* Cyan rim highlight */}
      <NeonStrip position={[2.14, 0, 0.03]} length={4.65} radius={0.016} color={CYAN} />
      <NeonStrip position={[-2.14, 0, 0.03]} length={4.65} radius={0.016} color={GOLD} />
    </group>
  );
}

/**
 * Multi-part realistic seated upper-body human persona seen from behind / 3/4 rear,
 * physically seated inside an ergonomic contoured dark-teal conference chair.
 */
function AuditoriumSeatWithPersona3D({
  seatNumber,
  peer,
  waitingSpeak,
  micMuted,
  isMe,
  myPersonaId,
  emptySeatLabel,
  youLabel,
  position,
  scale = 1,
  seatIdx,
  reducedMotion,
  onSelectParticipant,
  onOpenPersonaPicker,
}: {
  seatNumber: number;
  peer: LivePeerInfo | null;
  waitingSpeak: boolean;
  micMuted: boolean;
  isMe: boolean;
  myPersonaId?: string;
  emptySeatLabel?: (n: number) => string;
  youLabel?: string;
  position: [number, number, number];
  scale?: number;
  seatIdx: number;
  reducedMotion: boolean;
  onSelectParticipant?: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker?: () => void;
}) {
  const personaSpec = useMemo(() => {
    if (!peer) return null;
    const pid = peer.personaId || (isMe ? myPersonaId : undefined);
    return resolvePersona(pid, peer.userId);
  }, [peer, isMe, myPersonaId]);

  const bodyRef = useRef<THREE.Group | null>(null);
  const headTilt = ((seatIdx % 5) - 2) * 0.035;

  useFrame(({ clock }) => {
    if (!bodyRef.current || reducedMotion || !peer) return;
    // Gentle subtle breathing / attentive posture micro-motion
    const t = clock.getElapsedTime();
    bodyRef.current.position.y = Math.sin(t * 1.45 + seatIdx * 1.1) * 0.008;
    bodyRef.current.rotation.z = Math.sin(t * 0.55 + seatIdx * 0.9) * 0.015;
  });

  const handleSeatClick = () => {
    if (!peer) return;
    if (isMe && onOpenPersonaPicker) {
      onOpenPersonaPicker();
    } else if (onSelectParticipant) {
      onSelectParticipant(peer);
    }
  };

  return (
    <group position={position} scale={scale}>
      {/* Conference Chair Base Pedestal */}
      <mesh position={[0, 0.08, 0.04]} castShadow>
        <cylinderGeometry args={[0.055, 0.14, 0.16, 12]} />
        <meshStandardMaterial color="#051c24" metalness={0.55} roughness={0.35} />
      </mesh>
      {/* Upholstered Seat Cushion */}
      <RoundedBox args={[0.74, 0.12, 0.68]} radius={0.055} smoothness={4} position={[0, 0.2, 0.02]} castShadow>
        <meshStandardMaterial color={CHAIR_LEATHER} metalness={0.14} roughness={0.58} />
      </RoundedBox>
      {/* Contoured Theater Chair Backrest (lower shell so seated shoulders & head rise cleanly above!) */}
      <RoundedBox args={[0.76, 0.66, 0.16]} radius={0.075} smoothness={5} position={[0, 0.52, 0.22]} castShadow>
        <meshStandardMaterial color={isMe ? '#0b4d55' : CHAIR_SHELL} metalness={0.22} roughness={0.44} />
      </RoundedBox>
      {/* Subtle upholstered cushion seam accent across upper backrest */}
      <RoundedBox args={[0.62, 0.05, 0.04]} radius={0.02} smoothness={3} position={[0, 0.77, 0.29]}>
        <meshStandardMaterial color={isMe ? GOLD : '#14626d'} metalness={0.4} roughness={0.36} />
      </RoundedBox>
      {/* Side Armrests */}
      <RoundedBox args={[0.07, 0.22, 0.46]} radius={0.03} smoothness={3} position={[-0.39, 0.36, 0.04]}>
        <meshStandardMaterial color="#04242b" metalness={0.32} roughness={0.45} />
      </RoundedBox>
      <RoundedBox args={[0.07, 0.22, 0.46]} radius={0.03} smoothness={3} position={[0.39, 0.36, 0.04]}>
        <meshStandardMaterial color="#04242b" metalness={0.32} roughness={0.45} />
      </RoundedBox>

      {/* Real Seated Upper-Body Human Persona when occupied */}
      {peer && personaSpec ? (
        <group ref={bodyRef} position={[0, 0.24, 0.02]}>
          {/* Lower / Mid Seated Torso */}
          <mesh position={[0, 0.34, 0.01]} scale={[1.18, 1.0, 0.78]} castShadow>
            <capsuleGeometry args={[0.21, 0.34, 6, 14]} />
            <meshStandardMaterial color={personaSpec.outfitMain} roughness={0.68} metalness={0.08} />
          </mesh>
          {/* Broad Sculpted Shoulders & Blazer Yoke */}
          <RoundedBox args={[0.64, 0.19, 0.28]} radius={0.08} smoothness={4} position={[0, 0.56, 0.0]} castShadow>
            <meshStandardMaterial color={personaSpec.outfitMain} roughness={0.65} metalness={0.1} />
          </RoundedBox>
          {/* Tailored Shirt Collar / Nape Lapel */}
          <mesh position={[0, 0.68, 0.015]} rotation={[0.14, 0, 0]}>
            <cylinderGeometry args={[0.115, 0.145, 0.08, 14]} />
            <meshStandardMaterial color={personaSpec.outfitAccent} roughness={0.62} />
          </mesh>
          {/* Left & Right Upper Arms + Forearms resting forward toward conference desk */}
          <mesh position={[-0.31, 0.42, -0.14]} rotation={[0.68, 0.12, 0.22]} castShadow>
            <capsuleGeometry args={[0.072, 0.26, 4, 10]} />
            <meshStandardMaterial color={personaSpec.outfitMain} roughness={0.68} />
          </mesh>
          <mesh position={[0.31, 0.42, -0.14]} rotation={[0.68, -0.12, -0.22]} castShadow>
            <capsuleGeometry args={[0.072, 0.26, 4, 10]} />
            <meshStandardMaterial color={personaSpec.outfitMain} roughness={0.68} />
          </mesh>

          {/* Neck + Head Assembly (rises clearly above chair backrest!) */}
          <group position={[0, 0.85, -0.02]} rotation={[0, headTilt, 0]}>
            {/* Neck */}
            <mesh position={[0, -0.11, 0]} castShadow>
              <cylinderGeometry args={[0.072, 0.086, 0.14, 12]} />
              <meshStandardMaterial color={personaSpec.skinShadow} roughness={0.78} />
            </mesh>
            {/* Subtle Ears */}
            {personaSpec.hairType !== 'hijab-cream' && personaSpec.hairType !== 'long-chestnut' && (
              <>
                <mesh position={[-0.175, 0.03, 0]} scale={[0.5, 0.85, 0.7]}>
                  <sphereGeometry args={[0.055, 8, 8]} />
                  <meshStandardMaterial color={personaSpec.skinTone} roughness={0.78} />
                </mesh>
                <mesh position={[0.175, 0.03, 0]} scale={[0.5, 0.85, 0.7]}>
                  <sphereGeometry args={[0.055, 8, 8]} />
                  <meshStandardMaterial color={personaSpec.skinTone} roughness={0.78} />
                </mesh>
              </>
            )}
            {/* Head Cranium */}
            <mesh position={[0, 0.05, 0]} scale={[0.92, 1.08, 0.96]} castShadow>
              <sphereGeometry args={[0.185, 18, 16]} />
              <meshStandardMaterial color={personaSpec.skinTone} roughness={0.76} />
            </mesh>

            {/* Temple Glasses Stems (when persona has glasses) */}
            {personaSpec.glasses && (
              <>
                <mesh position={[-0.175, 0.06, -0.03]} rotation={[0, Math.PI / 2, 0]}>
                  <boxGeometry args={[0.13, 0.015, 0.015]} />
                  <meshStandardMaterial color="#0e1726" metalness={0.6} roughness={0.25} />
                </mesh>
                <mesh position={[0.175, 0.06, -0.03]} rotation={[0, Math.PI / 2, 0]}>
                  <boxGeometry args={[0.13, 0.015, 0.015]} />
                  <meshStandardMaterial color="#0e1726" metalness={0.6} roughness={0.25} />
                </mesh>
              </>
            )}

            {/* Varied 3D Hair / Hijab / Bun Geometry matching AUDITORIUM_PERSONAS */}
            {personaSpec.hairType === 'hijab-cream' ? (
              <group>
                {/* Hijab Crown */}
                <mesh position={[0, 0.065, 0.015]} scale={[0.99, 1.13, 1.02]} castShadow>
                  <sphereGeometry args={[0.195, 18, 14]} />
                  <meshStandardMaterial color={personaSpec.hairColor} roughness={0.86} />
                </mesh>
                {/* Draped Hijab Shoulder Shawl */}
                <mesh position={[0, -0.15, 0.06]} scale={[1.28, 0.95, 0.72]} castShadow>
                  <coneGeometry args={[0.24, 0.36, 14]} />
                  <meshStandardMaterial color={personaSpec.hairHighlight} roughness={0.86} />
                </mesh>
              </group>
            ) : personaSpec.hairType === 'long-chestnut' || personaSpec.hairType === 'blonde-bob' ? (
              <group>
                <mesh position={[0, 0.075, 0.018]} scale={[0.98, 1.1, 1.02]} castShadow>
                  <sphereGeometry args={[0.192, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.76]} />
                  <meshStandardMaterial color={personaSpec.hairColor} roughness={0.78} />
                </mesh>
                {/* Cascading rear hair locks over upper back */}
                <RoundedBox
                  args={[0.32, personaSpec.hairType === 'long-chestnut' ? 0.36 : 0.24, 0.08]}
                  radius={0.04}
                  smoothness={4}
                  position={[0, personaSpec.hairType === 'long-chestnut' ? -0.13 : -0.07, 0.13]}
                  rotation={[0.08, 0, 0]}
                  castShadow
                >
                  <meshStandardMaterial color={personaSpec.hairColor} roughness={0.75} />
                </RoundedBox>
              </group>
            ) : personaSpec.hairType === 'low-bun' ? (
              <group>
                <mesh position={[0, 0.075, 0.01]} scale={[0.97, 1.08, 1.0]} castShadow>
                  <sphereGeometry args={[0.19, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.72]} />
                  <meshStandardMaterial color={personaSpec.hairColor} roughness={0.78} />
                </mesh>
                {/* Chignon / Low Bun */}
                <mesh position={[0, -0.01, 0.19]} castShadow>
                  <sphereGeometry args={[0.078, 14, 12]} />
                  <meshStandardMaterial color={personaSpec.hairColor} roughness={0.76} />
                </mesh>
              </group>
            ) : personaSpec.hairType === 'curly-afro' ? (
              <group>
                <mesh position={[0, 0.1, 0.015]} scale={[1.06, 1.12, 1.06]} castShadow>
                  <sphereGeometry args={[0.205, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.72]} />
                  <meshStandardMaterial color={personaSpec.hairColor} roughness={0.94} />
                </mesh>
              </group>
            ) : (
              /* Tailored Short / Swept Back Hairline */
              <mesh position={[0, 0.082, 0.012]} scale={[0.96, 1.06, 1.0]} castShadow>
                <sphereGeometry args={[0.191, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.68]} />
                <meshStandardMaterial color={personaSpec.hairColor} roughness={0.82} />
              </mesh>
            )}
          </group>
        </group>
      ) : null}

      {/* Chair-Back Nameplate Pill (Occupied OR Subtle Empty Seat Number) */}
      <Html position={[0, 0.56, 0.34]} center distanceFactor={8.6} zIndexRange={[18, 4]}>
        {peer ? (
          <button
            type="button"
            onClick={handleSeatClick}
            className={`df-seat-pill ${isMe ? 'df-seat-pill--me' : ''}`}
            title={`${peer.name}${isMe && youLabel ? ` (${youLabel})` : ''}`}
          >
            {waitingSpeak ? (
              <span className="df-seat-status df-seat-status--hand" aria-label="requested to speak">
                <Hand className="h-3 w-3" />
              </span>
            ) : micMuted ? (
              <span className="df-seat-status df-seat-status--muted" aria-label="muted">
                <MicOff className="h-3 w-3" />
              </span>
            ) : (
              <span className="df-seat-status df-seat-status--live" aria-label="unmuted">
                <Mic className="h-3 w-3" />
              </span>
            )}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {peer.name}
              {isMe && youLabel ? ` (${youLabel})` : ''}
            </span>
          </button>
        ) : (
          <span className="df-seat-pill df-seat-pill--empty" title={emptySeatLabel?.(seatNumber)}>
            {String(seatNumber).padStart(2, '0')}
          </span>
        )}
      </Html>
    </group>
  );
}

/** Upper 3D architectural backdrop: ceiling spotlights, side walls, Berlin scenic skyline windows, raised stage apron & flanking trees. */
function UpperAuditoriumArchitecture() {
  return (
    <group>
      {/* Auditorium Floor & Raised Stage Apron */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]} receiveShadow>
        <planeGeometry args={[28, 18]} />
        <meshStandardMaterial color="#031a23" metalness={0.28} roughness={0.44} />
      </mesh>
      {/* Protruding Elevated Stage Platform Deck directly below central display */}
      <RoundedBox args={[16.8, 0.44, 3.0]} radius={0.14} smoothness={5} position={[0, 0.05, -2.1]} receiveShadow>
        <meshStandardMaterial color="#072b35" metalness={0.45} roughness={0.3} />
      </RoundedBox>
      <NeonStrip position={[0, 0.27, -0.62]} rotation={[0, 0, Math.PI / 2]} length={16.2} radius={0.026} color={CYAN} />
      <NeonStrip position={[0, -0.14, -0.58]} rotation={[0, 0, Math.PI / 2]} length={16.4} radius={0.018} color={GOLD} />

      {/* Back Screen Wall & Angled Side Auditorium Walls */}
      <mesh position={[0, 3.6, -4.6]} receiveShadow>
        <boxGeometry args={[24, 9.2, 0.3]} />
        <meshStandardMaterial color="#04222c" metalness={0.42} roughness={0.36} />
      </mesh>
      <mesh position={[-10.4, 3.5, 0.5]} rotation={[0, 0.22, 0]} receiveShadow>
        <boxGeometry args={[0.35, 9.0, 14]} />
        <meshStandardMaterial color="#042630" metalness={0.45} roughness={0.34} />
      </mesh>
      <mesh position={[10.4, 3.5, 0.5]} rotation={[0, -0.22, 0]} receiveShadow>
        <boxGeometry args={[0.35, 9.0, 14]} />
        <meshStandardMaterial color="#042630" metalness={0.45} roughness={0.34} />
      </mesh>

      {/* Enclosed Ceiling Soffit with recessed linear light channels */}
      <mesh position={[0, 7.62, -1.2]} rotation={[Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[24, 13.5]} />
        <meshStandardMaterial color="#03151d" metalness={0.4} roughness={0.42} side={THREE.DoubleSide} />
      </mesh>
      {[-6.2, -3.1, 0, 3.1, 6.2].map((cx) => (
        <mesh key={cx} position={[cx, 7.44, -1.1]}>
          <boxGeometry args={[1.15, 0.045, 10.5]} />
          <meshStandardMaterial color={cx === 0 ? GOLD : CYAN} emissive={cx === 0 ? GOLD : CYAN} emissiveIntensity={1.15} toneMapped={false} />
        </mesh>
      ))}

      {/* Luminous Cyan & Gold Wall Architectural Outlines */}
      <NeonStrip position={[-7.8, 3.6, -4.35]} length={7.6} radius={0.024} color={CYAN} />
      <NeonStrip position={[7.8, 3.6, -4.35]} length={7.6} radius={0.024} color={CYAN} />
      <NeonStrip position={[0, 7.25, -4.3]} rotation={[0, 0, Math.PI / 2]} length={16.8} radius={0.022} color={GOLD} />

      {/* Three Overhead Track Spotlights casting warm gold / crisp white pools */}
      {[-4.6, 0, 4.6].map((x, idx) => (
        <group key={x} position={[x, 6.75, -2.5]}>
          <mesh rotation={[Math.PI / 4, 0, 0]}>
            <cylinderGeometry args={[0.24, 0.34, 0.28, 16]} />
            <meshStandardMaterial
              color="#d6c086"
              emissive={idx === 1 ? '#e2f9ff' : GOLD}
              emissiveIntensity={1.2}
              metalness={0.65}
              roughness={0.28}
            />
          </mesh>
          <spotLight
            position={[0, -0.15, 0.2]}
            angle={0.46}
            penumbra={0.75}
            intensity={24}
            color={idx === 1 ? '#d7f9ff' : '#ffe39f'}
            distance={15}
          />
        </group>
      ))}

      {/* Framed German Scenic Skyline Windows on Left & Right Walls */}
      <ScenicWallWindow
        position={[-9.5, 3.4, -0.7]}
        rotation={[0, Math.PI / 2 - 0.22, 0]}
        textureSrc="/assets/illustrations/hero-left.webp"
        fallbackTint="#12405a"
      />
      <ScenicWallWindow
        position={[9.5, 3.4, -0.7]}
        rotation={[0, -Math.PI / 2 + 0.22, 0]}
        textureSrc="/assets/illustrations/hero-right.webp"
        fallbackTint="#14454a"
      />

      {/* Front-Stage Left & Right Lush Potted Indoor Trees */}
      <PottedBotanicalTree position={[-8.3, -0.32, -1.25]} scale={1.55} />
      <PottedBotanicalTree position={[8.3, -0.32, -1.25]} scale={1.55} />
    </group>
  );
}

/** 3D Foreground Audience Seating Arena with Continuous Conference Desks, Ergonomic Chairs & Human Personas. */
function SeatingArenaScene3D({
  seats,
  myUserId,
  myPersonaId,
  emptySeatLabel,
  youLabel,
  micMutedPeers,
  reducedMotion,
  onSelectParticipant,
  onOpenPersonaPicker,
}: {
  seats: NonNullable<DeutschFlowAuditorium3DProps['seats']>;
  myUserId: string;
  myPersonaId?: string;
  emptySeatLabel?: (n: number) => string;
  youLabel?: string;
  micMutedPeers: Record<string, boolean>;
  reducedMotion: boolean;
  onSelectParticipant?: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker?: () => void;
}) {
  // Slice up to 3 tiered rows (7 per row). Frontmost row sits closest to camera & lower in viewport.
  const rows = useMemo(() => {
    const out: Array<typeof seats> = [];
    for (let i = 0; i < seats.length; i += 7) {
      out.push(seats.slice(i, i + 7));
    }
    return out;
  }, [seats]);

  return (
    <group>
      {/* Auditorium Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 4.5]} receiveShadow>
        <planeGeometry args={[26, 20]} />
        <meshStandardMaterial color="#031a23" metalness={0.25} roughness={0.45} />
      </mesh>

      {/* Luminous Stage Apron Lip at very top edge of foreground seating */}
      <RoundedBox args={[17.5, 0.28, 1.3]} radius={0.1} smoothness={4} position={[0, 0.14, 0.15]} receiveShadow>
        <meshStandardMaterial color="#062832" metalness={0.45} roughness={0.32} />
      </RoundedBox>
      <NeonStrip position={[0, 0.28, 0.8]} rotation={[0, 0, Math.PI / 2]} length={16.8} radius={0.024} color={CYAN} />
      <NeonStrip position={[0, 0.03, 0.82]} rotation={[0, 0, Math.PI / 2]} length={16.8} radius={0.015} color={GOLD} />

      {/* Left & Right Framing Botanical Trees beside the seating aisles */}
      <PottedBotanicalTree position={[-5.4, 0, 4.6]} scale={1.08} />
      <PottedBotanicalTree position={[5.4, 0, 4.6]} scale={1.08} />

      {/* Tiered Audience Rows: row 0 = Foreground Row (closest to camera), row 1+ step toward stage */}
      {rows.map((rowItems, rowIdx) => {
        const z = 5.45 - rowIdx * 1.95;
        const y = rowIdx === 0 ? 0.18 : rowIdx === 1 ? 0.04 : -0.06;
        const colSpacing = 1.26 - rowIdx * 0.06;
        const midOffset = (rowItems.length - 1) / 2;
        const deskWidth = Math.max(3.6, rowItems.length * colSpacing + 0.5);

        return (
          <group key={rowIdx}>
            {/* Continuous Conference Desk directly in front of this row */}
            <group position={[0, y, z - 0.62]}>
              <RoundedBox args={[deskWidth, 0.075, 0.52]} radius={0.025} smoothness={3} position={[0, 0.56, 0]} castShadow receiveShadow>
                <meshStandardMaterial color={DESK_TOP} metalness={0.38} roughness={0.3} />
              </RoundedBox>
              {/* Desk edge cyan highlight */}
              <mesh position={[0, 0.585, 0.265]}>
                <boxGeometry args={[deskWidth - 0.1, 0.015, 0.015]} />
                <meshStandardMaterial color={CYAN} emissive={CYAN} emissiveIntensity={0.65} />
              </mesh>
              {/* Privacy Modesty Panel under desk */}
              <mesh position={[0, 0.28, 0.18]} castShadow>
                <boxGeometry args={[deskWidth - 0.2, 0.48, 0.04]} />
                <meshStandardMaterial color="#051c24" metalness={0.3} roughness={0.5} />
              </mesh>
            </group>

            {/* Seated Chairs + Multi-Part Human Personas */}
            {rowItems.map((slot, colIdx) => {
              const x = (colIdx - midOffset) * colSpacing;
              const isMe = Boolean(slot.peer && slot.peer.userId === myUserId);
              const micMuted = slot.peer ? micMutedPeers[slot.peer.userId] !== false : true;
              return (
                <AuditoriumSeatWithPersona3D
                  key={slot.peer?.userId || `seat-${slot.seatNumber}`}
                  seatNumber={slot.seatNumber}
                  peer={slot.peer}
                  waitingSpeak={slot.waitingSpeak}
                  micMuted={micMuted}
                  isMe={isMe}
                  myPersonaId={myPersonaId}
                  emptySeatLabel={emptySeatLabel}
                  youLabel={youLabel}
                  position={[x, y, z]}
                  scale={rowIdx === 0 ? 1.04 : 0.96 - rowIdx * 0.04}
                  seatIdx={rowIdx * 7 + colIdx}
                  reducedMotion={reducedMotion}
                  onSelectParticipant={onSelectParticipant}
                  onOpenPersonaPicker={onOpenPersonaPicker}
                />
              );
            })}
          </group>
        );
      })}
    </group>
  );
}

export const DeutschFlowAuditorium3D: React.FC<DeutschFlowAuditorium3DProps> = ({
  variant = 'seating-arena',
  seats = [],
  myUserId = '',
  myPersonaId,
  emptySeatLabel,
  youLabel,
  micMutedPeers = {},
  onSelectParticipant,
  onOpenPersonaPicker,
  onWebglUnavailable,
  className = '',
}) => {
  const [probe] = useState(() => probeWebGLSupport());
  const [contextLost, setContextLost] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (!probe.supported && onWebglUnavailable) {
      onWebglUnavailable();
    }
  }, [probe.supported, onWebglUnavailable]);

  if (!probe.supported || contextLost) {
    return null;
  }

  const dprMax = probe.isSoftware ? 1 : 1.5;
  const isUpper = variant === 'upper-shell';
  const isFull = variant === 'full-scene';
  const seatingProps = {
    seats,
    myUserId,
    myPersonaId,
    emptySeatLabel,
    youLabel,
    micMutedPeers,
    reducedMotion,
    onSelectParticipant,
    onOpenPersonaPicker,
  };

  return (
    <AuditoriumErrorBoundary
      onError={() => {
        setContextLost(true);
        onWebglUnavailable?.();
      }}
    >
      <div
        className={`${isUpper ? 'df-auditorium-backdrop-canvas' : isFull ? 'df-auditorium-fullcanvas' : 'df-auditorium-3d-layer'} ${className}`}
        aria-hidden={isUpper ? 'true' : undefined}
      >
        <Canvas
          shadows={!probe.isSoftware}
          dpr={[1, dprMax]}
          camera={
            isUpper
              ? { position: [0, 3.6, 10.6], fov: 44, near: 0.1, far: 60 }
              : isFull
                ? { position: [0, 4.35, 12.6], fov: 47, near: 0.1, far: 70 }
                : { position: [0, 2.75, 8.85], fov: 42, near: 0.1, far: 45 }
          }
          onCreated={({ gl, camera }) => {
            if (isUpper) {
              camera.lookAt(0, 3.1, -3.2);
            } else if (isFull) {
              camera.lookAt(0, 2.35, -2.3);
            } else {
              camera.lookAt(0, 0.72, 3.8);
            }
            const dom = gl.domElement;
            const handleLost = (e: Event) => {
              e.preventDefault();
              setContextLost(true);
              onWebglUnavailable?.();
            };
            dom.addEventListener('webglcontextlost', handleLost, false);
          }}
          gl={{ antialias: !probe.isSoftware, alpha: true, powerPreference: 'high-performance' }}
        >
          <ProceduralRoomIBL intensity={isUpper ? 0.65 : isFull ? 0.74 : 0.78} />
          <ambientLight intensity={0.72} />
          <hemisphereLight args={['#a9f4ef', '#041219', 0.88]} />
          <directionalLight
            position={[-6, 9, 8]}
            intensity={1.75}
            castShadow={!probe.isSoftware}
            shadow-mapSize={probe.isSoftware ? [512, 512] : [1024, 1024]}
          />
          <pointLight position={[0, 4.8, -1.2]} color={CYAN} intensity={22} distance={16} />
          <pointLight position={[0, 1.8, 3.5]} color={GOLD} intensity={11} distance={12} />

          <Suspense fallback={null}>
            {isUpper ? (
              <UpperAuditoriumArchitecture />
            ) : isFull ? (
              <group>
                {/* ONE continuous physical space: architecture + audience in the same camera frustum */}
                <UpperAuditoriumArchitecture />
                <SeatingArenaScene3D {...seatingProps} />
              </group>
            ) : (
              <SeatingArenaScene3D {...seatingProps} />
            )}
          </Suspense>
        </Canvas>
      </div>
    </AuditoriumErrorBoundary>
  );
};

export default DeutschFlowAuditorium3D;
