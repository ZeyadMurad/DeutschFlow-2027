import React, { Suspense, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { ContactShadows, Environment, Html, OrbitControls, RoundedBox, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import "./auditorium-3d.css";

/**
 * Purely visual auditorium scene.
 * It owns NO room state, WebRTC tracks, permissions, recording, chat or controls.
 * Mount the existing live stage/presentation DOM into stageContent.
 */
export type AuditoriumSeatPerson = {
  id: string;
  name: string;
  avatarUrl?: string;
  micOn?: boolean;
  isCurrentUser?: boolean;
};

export type DeutschFlowAuditorium3DProps = {
  attendees?: AuditoriumSeatPerson[];
  capacity?: number;
  stageContent?: React.ReactNode;
  className?: string;
  showEnvironment?: boolean;
};

const GOLD = "#d8b65e";
const CYAN = "#32e6dc";
const NAVY = "#031b25";
const LEATHER = "#07313b";

function NeonLine({ position, rotation, length = 8, color = CYAN, radius = 0.018 }: {
  position: [number, number, number]; rotation?: [number, number, number]; length?: number; color?: string; radius?: number;
}) {
  return <mesh position={position} rotation={rotation}>
    <cylinderGeometry args={[radius, radius, length, 10]} />
    <meshStandardMaterial color={color} emissive={color} emissiveIntensity={2.2} toneMapped={false} />
  </mesh>;
}

function WallPanel({ position, size, color = "#062832" }: {
  position: [number, number, number]; size: [number, number, number]; color?: string;
}) {
  return <mesh position={position} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} metalness={0.48} roughness={0.32} />
  </mesh>;
}

function Plant({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return <group position={position} scale={scale}>
    <mesh position={[0, 0.34, 0]} castShadow>
      <cylinderGeometry args={[0.18, 0.24, 0.55, 12]} />
      <meshStandardMaterial color="#142c2b" roughness={0.8} />
    </mesh>
    {Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2;
      return <mesh key={i} position={[Math.cos(a) * 0.18, 0.88 + (i % 3) * 0.1, Math.sin(a) * 0.18]}
        rotation={[0.25, -a, Math.PI / 5]} castShadow>
        <sphereGeometry args={[0.22, 10, 8]} />
        <meshStandardMaterial color={i % 2 ? "#17614f" : "#24785c"} roughness={0.78} />
      </mesh>;
    })}
    <mesh position={[0, 0.05, 0]}>
      <cylinderGeometry args={[0.3, 0.36, 0.12, 16]} />
      <meshStandardMaterial color="#b18c52" metalness={0.6} roughness={0.35} />
    </mesh>
  </group>;
}

function SeatPerson({ person, position, scale = 1 }: {
  person?: AuditoriumSeatPerson; position: [number, number, number]; scale?: number;
}) {
  const jacket = person?.isCurrentUser ? "#173d50" : "#142b3d";
  return <group position={position} scale={scale}>
    {/* chair shell and cushion */}
    <RoundedBox args={[0.76, 0.72, 0.25]} radius={0.12} smoothness={4} position={[0, 0.48, 0.16]} castShadow>
      <meshStandardMaterial color="#06414a" metalness={0.18} roughness={0.48} />
    </RoundedBox>
    <RoundedBox args={[0.72, 0.12, 0.72]} radius={0.08} smoothness={4} position={[0, 0.18, 0.02]} castShadow>
      <meshStandardMaterial color={LEATHER} roughness={0.68} />
    </RoundedBox>
    <mesh position={[0, 0.08, 0.03]}>
      <boxGeometry args={[0.62, 0.1, 0.58]} />
      <meshStandardMaterial color="#031d28" metalness={0.25} roughness={0.5} />
    </mesh>
    {/* simplified 3D human from behind: torso, neck, head, hair */}
    <mesh position={[0, 0.91, -0.04]} castShadow>
      <capsuleGeometry args={[0.22, 0.43, 5, 10]} />
      <meshStandardMaterial color={jacket} roughness={0.72} />
    </mesh>
    <mesh position={[0, 1.38, -0.035]} castShadow>
      <sphereGeometry args={[0.205, 18, 14]} />
      <meshStandardMaterial color="#bd896d" roughness={0.82} />
    </mesh>
    <mesh position={[0, 1.47, -0.02]} castShadow>
      <sphereGeometry args={[0.211, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
      <meshStandardMaterial color="#241c1a" roughness={0.9} />
    </mesh>
    <mesh position={[0, 1.09, 0.1]} rotation={[0.08, 0, 0]}>
      <boxGeometry args={[0.22, 0.1, 0.025]} />
      <meshStandardMaterial color={person?.isCurrentUser ? GOLD : "#a9c5c6"} metalness={0.25} />
    </mesh>
    <Html position={[0, 0.43, 0.31]} center distanceFactor={10} transform occlude={false}>
      <div className="df-seat-label">
        <span className={person?.micOn ? "df-mic-live" : "df-mic-muted"}>{person?.micOn ? "●" : "×"}</span>
        <span>{person?.name || "Freier Platz"}</span>
      </div>
    </Html>
  </group>;
}

function Audience({ attendees, capacity }: { attendees: AuditoriumSeatPerson[]; capacity: number }) {
  const count = Math.max(7, Math.min(42, capacity));
  const seats = useMemo(() => Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / 7);
    const col = i % 7;
    const centered = col - 3;
    return { x: centered * (1.03 + row * 0.06), z: 3.2 + row * 1.42, row, col };
  }), [count]);
  return <group>
    {seats.map((s, i) => <SeatPerson key={attendees[i]?.id || `seat-${i}`} person={attendees[i]} position={[s.x, s.row * 0.28, s.z]} scale={1 + s.row * 0.025} />)}
    {/* aisle strips */}
    <mesh position={[-4.35, 0.012, 6.3]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[0.42, 8]} />
      <meshStandardMaterial color="#172d32" roughness={0.9} />
    </mesh>
    <mesh position={[4.35, 0.012, 6.3]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[0.42, 8]} />
      <meshStandardMaterial color="#172d32" roughness={0.9} />
    </mesh>
  </group>;
}

function ScreenFrame({ stageContent }: { stageContent?: React.ReactNode }) {
  return <group position={[0, 4.15, -4.2]}>
    <RoundedBox args={[13.7, 5.45, 0.46]} radius={0.28} smoothness={8} castShadow>
      <meshStandardMaterial color="#061c29" metalness={0.72} roughness={0.24} />
    </RoundedBox>
    <RoundedBox args={[13.25, 5.0, 0.08]} radius={0.18} smoothness={8} position={[0, 0, 0.26]}>
      <meshStandardMaterial color="#0b3440" emissive="#0b3440" emissiveIntensity={0.4} metalness={0.55} roughness={0.25} />
    </RoundedBox>
    <mesh position={[0, 0, 0.315]}>
      <planeGeometry args={[12.95, 4.72]} />
      <meshBasicMaterial color="#eaf4f7" />
    </mesh>
    <NeonLine position={[0, 2.57, 0.28]} length={12.9} radius={0.025} />
    <NeonLine position={[0, -2.57, 0.28]} length={12.9} radius={0.025} color={GOLD} />
    <NeonLine position={[-6.58, 0, 0.28]} rotation={[0, 0, Math.PI / 2]} length={5.05} radius={0.025} />
    <NeonLine position={[6.58, 0, 0.28]} rotation={[0, 0, Math.PI / 2]} length={5.05} radius={0.025} />
    {/* DOM projection surface: existing camera / whiteboard / slide component is injected here */}
    <Html transform position={[0, 0, 0.37]} distanceFactor={8.2} occlude={false} style={{ width: "1180px", height: "430px" }}>
      <div className="df-stage-content">{stageContent || <div className="df-stage-placeholder">DeutschFlow · Live Learning Stage</div>}</div>
    </Html>
  </group>;
}

function RoomArchitecture({ stageContent }: { stageContent?: React.ReactNode }) {
  return <group>
    {/* floor */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 3]} receiveShadow>
      <planeGeometry args={[20, 23]} />
      <meshStandardMaterial color="#041b24" metalness={0.24} roughness={0.42} />
    </mesh>
    {/* back and side walls */}
    <WallPanel position={[0, 4.1, -5.2]} size={[19, 8.4, 0.34]} />
    <WallPanel position={[-9.5, 4.1, 3.2]} size={[0.34, 8.4, 17]} color="#05252e" />
    <WallPanel position={[9.5, 4.1, 3.2]} size={[0.34, 8.4, 17]} color="#05252e" />
    {/* architectural ribs */}
    {[-8.6, -5.8, 5.8, 8.6].map(x => <NeonLine key={x} position={[x, 4.1, -4.95]} rotation={[0, 0, Math.PI / 2]} length={7.6} />)}
    <NeonLine position={[0, 7.8, -4.95]} length={18} radius={0.025} color={GOLD} />
    {/* stage deck */}
    <RoundedBox args={[16.2, 0.48, 2.35]} radius={0.16} smoothness={5} position={[0, 0.22, -3.15]} receiveShadow castShadow>
      <meshStandardMaterial color="#082c37" metalness={0.42} roughness={0.3} />
    </RoundedBox>
    <NeonLine position={[0, 0.48, -2.0]} length={15.8} radius={0.03} color={CYAN} />
    <ScreenFrame stageContent={stageContent} />
    {/* stage light housings */}
    {[-4.7, 0, 4.7].map((x, i) => <group key={x} position={[x, 7.1, -3.3]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.28, 0.38, 0.32, 16]} />
        <meshStandardMaterial color="#d6c18a" emissive={GOLD} emissiveIntensity={0.5} metalness={0.7} />
      </mesh>
      <spotLight position={[0, -0.2, 0.4]} angle={0.42} penumbra={0.7} intensity={28} color={i === 1 ? "#d8f9ff" : "#ffe4a0"} distance={16} />
    </group>)}
    {/* side architectural city-photo lightboxes (visual placeholder panels for artwork) */}
    {[-9.28, 9.28].map((x, i) => <group key={x} position={[x, 3.4, 0.1]} rotation={[0, i === 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
      <mesh>
        <planeGeometry args={[3.1, 4.6]} />
        <meshStandardMaterial color={i === 0 ? "#153e5a" : "#17454b"} emissive={i === 0 ? "#0a2948" : "#0a3633"} emissiveIntensity={0.5} />
      </mesh>
      <mesh position={[0, 0, -0.035]}>
        <planeGeometry args={[3.25, 4.75]} />
        <meshStandardMaterial color="#b99a5a" metalness={0.6} roughness={0.35} />
      </mesh>
    </group>)}
    <Plant position={[-7.4, 0, -1.8]} scale={1.35} />
    <Plant position={[7.4, 0, -1.8]} scale={1.35} />
    <Plant position={[-8.1, 0, 6.0]} />
    <Plant position={[8.1, 0, 6.0]} />
  </group>;
}

export default function DeutschFlowAuditorium3D({
  attendees = [],
  capacity = 24,
  stageContent,
  className = "",
  showEnvironment = true,
}: DeutschFlowAuditorium3DProps) {
  return <div className={`df-auditorium-viewport ${className}`}>
    <Canvas shadows dpr={[1, 1.6]} camera={{ position: [0, 7.5, 15.5], fov: 43 }} gl={{ antialias: true, alpha: true }}>
      <color attach="background" args={["#031820"]} />
      <fog attach="fog" args={["#031820", 18, 36]} />
      <ambientLight intensity={0.78} />
      <hemisphereLight args={["#b8f5f2", "#06131d", 0.85]} />
      <directionalLight position={[-7, 11, 8]} intensity={2.1} castShadow shadow-mapSize={[2048, 2048]} />
      <pointLight position={[0, 6.8, -2.5]} color={CYAN} intensity={35} distance={18} />
      <pointLight position={[0, 2.4, -1.8]} color={GOLD} intensity={14} distance={12} />
      <Suspense fallback={null}>
        {showEnvironment && <Environment preset="night" />}
        <RoomArchitecture stageContent={stageContent} />
        <Audience attendees={attendees} capacity={capacity} />
        <ContactShadows position={[0, -0.02, 4]} opacity={0.45} scale={20} blur={2.6} far={8} />
        <Sparkles count={24} scale={[16, 5, 12]} size={1.2} speed={0.12} opacity={0.25} color="#65eee4" />
      </Suspense>
      <OrbitControls enablePan={false} enableZoom={false} minPolarAngle={Math.PI / 3.1} maxPolarAngle={Math.PI / 2.15} minAzimuthAngle={-0.12} maxAzimuthAngle={0.12} />
    </Canvas>
  </div>;
}
