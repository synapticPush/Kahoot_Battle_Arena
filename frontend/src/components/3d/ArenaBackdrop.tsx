import { Float } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Component, useMemo, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import { hasWebGLSupport, prefersReducedMotion } from './webgl-support';

class CanvasErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

interface FloatingShapeProps {
  position: [number, number, number];
  color: string;
  emissive: string;
  speed: number;
  reducedMotion: boolean;
  shape: 'tetra' | 'octa' | 'sphere' | 'box';
}

function FloatingShape({
  position,
  color,
  emissive,
  speed,
  reducedMotion,
  shape,
}: FloatingShapeProps) {
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame((_state, delta) => {
    if (reducedMotion || !meshRef.current) return;
    meshRef.current.rotation.x += delta * speed * 0.45;
    meshRef.current.rotation.y += delta * speed * 0.65;
  });

  const mesh = (
    <mesh ref={meshRef} position={position}>
      {shape === 'tetra' && <tetrahedronGeometry args={[0.92, 0]} />}
      {shape === 'octa' && <octahedronGeometry args={[0.88, 0]} />}
      {shape === 'sphere' && <sphereGeometry args={[0.74, 18, 18]} />}
      {shape === 'box' && <boxGeometry args={[1.08, 1.08, 1.08]} />}
      <meshStandardMaterial
        color={color}
        emissive={emissive}
        emissiveIntensity={0.48}
        roughness={0.28}
        metalness={0.42}
        transparent
        opacity={0.68}
      />
    </mesh>
  );

  if (reducedMotion) {
    return mesh;
  }

  return (
    <Float speed={speed} rotationIntensity={0.35} floatIntensity={0.75}>
      {mesh}
    </Float>
  );
}

export function ArenaBackdrop() {
  const canRender = useMemo(() => hasWebGLSupport(), []);
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  if (!canRender) {
    return null;
  }

  return (
    <div className="arena-backdrop" aria-hidden="true" style={{ pointerEvents: 'none' }}>
      <CanvasErrorBoundary>
        <Canvas
          style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}
          dpr={isMobile ? [1, 1.25] : [1, 1.5]}
          camera={{ position: [0, 0, 9.8], fov: 46 }}
          gl={{ antialias: !isMobile, alpha: true, powerPreference: 'low-power' }}
        >
          <ambientLight intensity={0.7} />
          <pointLight position={[-6, 4, 5]} intensity={22} color="#38bdf8" />
          <pointLight position={[6, -4, 4]} intensity={20} color="#c084fc" />
          <directionalLight position={[0, 6, 4]} intensity={0.9} color="#e0e7ff" />

          {/* Corner-framed Red Triangle / Tetrahedron */}
          <FloatingShape
            shape="tetra"
            position={[-6.0, 2.85, -2.4]}
            color="#ff4d6d"
            emissive="#9d174d"
            speed={1.05}
            reducedMotion={reducedMotion}
          />
          {/* Corner-framed Blue Diamond / Octahedron */}
          <FloatingShape
            shape="octa"
            position={[6.0, 2.85, -2.4]}
            color="#38bdf8"
            emissive="#0369a1"
            speed={0.9}
            reducedMotion={reducedMotion}
          />
          {/* Corner-framed Yellow Sphere */}
          <FloatingShape
            shape="sphere"
            position={[-5.9, -2.75, -2.4]}
            color="#fbbf24"
            emissive="#b45309"
            speed={0.85}
            reducedMotion={reducedMotion}
          />
          {/* Corner-framed Green Cube */}
          <FloatingShape
            shape="box"
            position={[5.9, -2.75, -2.4]}
            color="#34d399"
            emissive="#047857"
            speed={1.0}
            reducedMotion={reducedMotion}
          />
        </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
}
