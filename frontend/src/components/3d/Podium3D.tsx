import { Html, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import confetti from 'canvas-confetti';
import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import type { LeaderboardEntry } from '@ps04/contracts';
import { hasWebGLSupport, prefersReducedMotion } from './webgl-support';

class PodiumErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (this.state.failed) return this.props.fallback;
    return this.props.children;
  }
}

interface PedestalProps {
  entry: LeaderboardEntry;
  x: number;
  targetHeight: number;
  color: string;
  emissive: string;
  placeLabel: string;
  reducedMotion: boolean;
}

function Pedestal({
  entry,
  x,
  targetHeight,
  color,
  emissive,
  placeLabel,
  reducedMotion,
}: PedestalProps) {
  const groupRef = useRef<THREE.Group>(null);
  const crownRef = useRef<THREE.Mesh>(null);
  const currentHeightRef = useRef(reducedMotion ? targetHeight : 0.15);

  useFrame((_state, delta) => {
    if (groupRef.current) {
      if (!reducedMotion) {
        currentHeightRef.current +=
          (targetHeight - currentHeightRef.current) * Math.min(1, delta * 4.5);
      }
      const h = currentHeightRef.current;
      groupRef.current.scale.y = h;
      groupRef.current.position.y = h / 2 - 1.1;
    }
    if (!reducedMotion && crownRef.current) {
      crownRef.current.rotation.y += delta * 1.4;
    }
  });

  const labelY = targetHeight - 0.28;

  return (
    <group position={[x, 0, 0]}>
      <group
        ref={groupRef}
        position={[0, targetHeight / 2 - 1.1, 0]}
        scale={[1, reducedMotion ? targetHeight : 0.15, 1]}
      >
        <mesh>
          <boxGeometry args={[1.45, 1, 1.35]} />
          <meshStandardMaterial
            color={color}
            emissive={emissive}
            emissiveIntensity={0.35}
            metalness={0.65}
            roughness={0.22}
          />
        </mesh>
      </group>

      {entry.rank === 1 && (
        <mesh ref={crownRef} position={[0, targetHeight - 0.15, 0]}>
          <octahedronGeometry args={[0.32, 0]} />
          <meshStandardMaterial
            color="#fde047"
            emissive="#ca8a04"
            emissiveIntensity={0.6}
            metalness={0.75}
            roughness={0.18}
          />
        </mesh>
      )}

      <Html position={[0, labelY, 0.72]} center distanceFactor={8}>
        <div className={`podium3d-tag podium3d-rank-${entry.rank}`}>
          <span className="podium3d-place">{placeLabel}</span>
          <strong className="podium3d-name">{entry.nickname}</strong>
          <span className="podium3d-score">{entry.score.toLocaleString()} pts</span>
        </div>
      </Html>
    </group>
  );
}

export function Podium3D({
  entries,
  fallback,
}: {
  entries: LeaderboardEntry[];
  fallback: ReactNode;
}) {
  const canRender = useMemo(() => hasWebGLSupport(), []);
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);

  useEffect(() => {
    if (reducedMotion) return;
    try {
      const colors = ['#f59e0b', '#e21b3c', '#1368ce', '#26890c', '#fde047'];
      void confetti({
        particleCount: 65,
        angle: 60,
        spread: 68,
        origin: { x: 0.14, y: 0.62 },
        colors,
      });
      void confetti({
        particleCount: 65,
        angle: 120,
        spread: 68,
        origin: { x: 0.86, y: 0.62 },
        colors,
      });
    } catch {
      // Ignore confetti errors in headless test environments
    }
  }, [reducedMotion]);

  if (!canRender || entries.length === 0) {
    return <>{fallback}</>;
  }

  const first = entries.find((e) => e.rank === 1);
  const second = entries.find((e) => e.rank === 2);
  const third = entries.find((e) => e.rank === 3);

  return (
    <PodiumErrorBoundary fallback={fallback}>
      <div className="podium3d-stage" aria-label="Interactive 3D Podium Stage">
        <Canvas dpr={[1, 1.5]} camera={{ position: [0, 1.75, 6.8], fov: 42 }}>
          <ambientLight intensity={1.15} />
          <directionalLight position={[4, 8, 5]} intensity={1.8} color="#ffffff" />
          <spotLight
            position={[0, 7, 3]}
            angle={0.65}
            penumbra={0.5}
            intensity={38}
            color="#fde047"
          />
          <pointLight position={[-4.5, 3.5, 4]} intensity={20} color="#ec4899" />
          <pointLight position={[4.5, 3.5, 4]} intensity={20} color="#38bdf8" />

          {/* Reflective Stage Floor */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.12, 0]}>
            <circleGeometry args={[4.6, 48]} />
            <meshStandardMaterial color="#3b1278" metalness={0.45} roughness={0.28} />
          </mesh>

          {second && (
            <Pedestal
              entry={second}
              x={-1.85}
              targetHeight={1.85}
              color="#e2e8f0"
              emissive="#64748b"
              placeLabel="2nd 🥈"
              reducedMotion={reducedMotion}
            />
          )}
          {first && (
            <Pedestal
              entry={first}
              x={0}
              targetHeight={2.55}
              color="#facc15"
              emissive="#ca8a04"
              placeLabel="1st 👑"
              reducedMotion={reducedMotion}
            />
          )}
          {third && (
            <Pedestal
              entry={third}
              x={1.85}
              targetHeight={1.35}
              color="#f59e0b"
              emissive="#b45309"
              placeLabel="3rd 🥉"
              reducedMotion={reducedMotion}
            />
          )}

          <OrbitControls
            enableZoom={false}
            enablePan={false}
            minPolarAngle={Math.PI / 4}
            maxPolarAngle={Math.PI / 2.05}
          />
        </Canvas>
      </div>
    </PodiumErrorBoundary>
  );
}
