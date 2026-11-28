import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Stars } from "@react-three/drei";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Lock } from "lucide-react";
import {
  buildSeedStore,
  computeCompletionPct,
  type DecisionLifecycle,
  type DecisionRecord,
  type RippleNodeRecord,
  type TeamRecord,
} from "../data/seedData";
import { useTheme } from "../context/ThemeContext";

export interface SelectedOrbitNode {
  team: TeamRecord;
  node: RippleNodeRecord | null;
  role: "owner" | "hop1" | "hop2" | "coupled";
  upstreamTeamName?: string;
}

interface RippleScene3DProps {
  teams: TeamRecord[];
  decision: DecisionRecord | null;
  selectedTeamId: string;
  userTeamId?: string;
  onSelectNode: (entry: SelectedOrbitNode | null) => void;
  showSecondOrder: boolean;
  explodeView: boolean;
  breakdownLevel: number;
  shockwaveTrigger: number;
  resetTrigger: number;
}

const LINKS_PER_ARM = 28;

class SceneErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

interface Palette {
  hex: string;
  secondaryHex: string;
  hdrCore: THREE.Color;
  hdrPulse: THREE.Color;
  tubeHex: string;
  label: string;
}

function getDecisionPalette(
  status: DecisionLifecycle | undefined,
  isDark: boolean
): Palette {
  if (status === "reversed") {
    return {
      hex: isDark ? "#EF4444" : "#DC2626",
      secondaryHex: "#FB7185",
      hdrCore: isDark
        ? new THREE.Color(2.45, 0.3, 0.36)
        : new THREE.Color(0.86, 0.14, 0.16),
      hdrPulse: isDark
        ? new THREE.Color(2.9, 0.38, 0.44)
        : new THREE.Color(0.92, 0.18, 0.2),
      tubeHex: isDark ? "#DC2626" : "#B91C1C",
      label: "REVERSED · ROLLBACK ACTIVE",
    };
  }
  if (status === "approved") {
    return {
      hex: isDark ? "#06B6D4" : "#0284C7",
      secondaryHex: "#10B981",
      hdrCore: isDark
        ? new THREE.Color(0.16, 1.92, 2.38)
        : new THREE.Color(0.03, 0.54, 0.78),
      hdrPulse: isDark
        ? new THREE.Color(0.28, 2.35, 2.05)
        : new THREE.Color(0.05, 0.68, 0.56),
      tubeHex: isDark ? "#0891B2" : "#0284C7",
      label: "APPROVED · LIVE RIPPLE STREAM",
    };
  }
  return {
    hex: isDark ? "#F59E0B" : "#D97706",
    secondaryHex: "#FBBF24",
    hdrCore: isDark
      ? new THREE.Color(2.35, 1.42, 0.16)
      : new THREE.Color(0.86, 0.48, 0.04),
    hdrPulse: isDark
      ? new THREE.Color(2.65, 1.78, 0.25)
      : new THREE.Color(0.92, 0.55, 0.06),
    tubeHex: isDark ? "#D97706" : "#B45309",
    label:
      status === "pending_approval"
        ? "PENDING APPROVAL · IMPACT PREVIEW"
        : "DRAFT · BLAST SIMULATION",
  };
}

export interface PositionedTeam extends SelectedOrbitNode {
  armIndex: number;
  rimAngle: number;
  basePos: THREE.Vector3;
  orbitRadius: number;
}

interface ConduitEdge {
  id: string;
  fromTeamId: string;
  toTeamId: string;
  fromBase: THREE.Vector3;
  toBase: THREE.Vector3;
  hop: 0 | 1 | 2 | 3;
  node?: RippleNodeRecord;
}

export function buildUnifiedTopology(
  teams: TeamRecord[],
  decision: DecisionRecord | null,
  showSecondOrder: boolean
) {
  const effectiveTeams =
    teams && teams.length > 0 ? teams : buildSeedStore().teams;
  const teamById = new Map(effectiveTeams.map((t) => [t.teamId, t]));
  const nodeMap = new Map<string, RippleNodeRecord>();
  for (const n of decision?.nodes || []) {
    if (!showSecondOrder && n.orderHop === 2) continue;
    nodeMap.set(n.targetTeamId, n);
  }

  const hop1Ids = new Set<string>();
  for (const n of nodeMap.values()) {
    if (n.orderHop === 1) hop1Ids.add(n.targetTeamId);
  }

  const entries: PositionedTeam[] = [];
  const entryMap = new Map<string, PositionedTeam>();
  const total = Math.max(effectiveTeams.length, 1);

  effectiveTeams.forEach((team, idx) => {
    const angle = (idx / total) * Math.PI * 2 + 0.28;
    const node = nodeMap.get(team.teamId) || null;

    let role: PositionedTeam["role"] = "coupled";
    let radius = 6.9;
    let y = -1.05 + (idx % 2 === 0 ? 0.35 : -0.35);
    let upstreamTeamName =
      teamById.get(decision?.ownerTeamId || "")?.name || "Executive Charter";

    if (team.teamId === decision?.ownerTeamId && !node) {
      role = "owner";
      radius = 3.6;
      y = 0.85;
      upstreamTeamName = "Originating Decision Author";
    } else if (node?.orderHop === 1) {
      role = "hop1";
      radius = 5.25;
      y = idx % 2 === 0 ? 0.45 : -0.45;
    } else if (node?.orderHop === 2) {
      role = "hop2";
      radius = 8.45;
      y = idx % 2 === 0 ? -0.75 : 0.65;
      for (const h1Id of hop1Ids) {
        const h1Team = teamById.get(h1Id);
        if (h1Team && (h1Team.dependencies || []).includes(team.teamId)) {
          upstreamTeamName = h1Team.name;
          break;
        }
      }
    } else {
      for (const other of effectiveTeams) {
        if ((other.dependencies || []).includes(team.teamId)) {
          upstreamTeamName = other.name;
          break;
        }
      }
    }

    const entry: PositionedTeam = {
      team,
      node,
      role,
      upstreamTeamName,
      armIndex: idx,
      rimAngle: angle,
      basePos: new THREE.Vector3(
        Math.cos(angle) * radius,
        y,
        Math.sin(angle) * radius
      ),
      orbitRadius: radius,
    };
    entries.push(entry);
    entryMap.set(team.teamId, entry);
  });

  const conduits: ConduitEdge[] = [];
  const coreOrigin = new THREE.Vector3(0, 0.15, 0);

  for (const entry of entries) {
    if (entry.role === "owner") {
      conduits.push({
        id: `origin_${entry.team.teamId}`,
        fromTeamId: entry.team.teamId,
        toTeamId: "__core__",
        fromBase: entry.basePos,
        toBase: coreOrigin,
        hop: 0,
      });
    } else if (entry.role === "hop1" && entry.node) {
      conduits.push({
        id: `hop1_${entry.team.teamId}`,
        fromTeamId: "__core__",
        toTeamId: entry.team.teamId,
        fromBase: coreOrigin,
        toBase: entry.basePos,
        hop: 1,
        node: entry.node,
      });
    } else if (entry.role === "hop2" && entry.node) {
      let parentEntry: PositionedTeam | null = null;
      let bestDist = Infinity;
      for (const h1Id of hop1Ids) {
        const candidate = entryMap.get(h1Id);
        if (
          candidate &&
          (candidate.team.dependencies || []).includes(entry.team.teamId)
        ) {
          const d = candidate.basePos.distanceTo(entry.basePos);
          if (d < bestDist) {
            bestDist = d;
            parentEntry = candidate;
          }
        }
      }
      if (!parentEntry) {
        const anyHop1 = entries.find((e) => e.role === "hop1");
        parentEntry = anyHop1 || null;
      }
      conduits.push({
        id: `hop2_${parentEntry?.team.teamId || "core"}_${entry.team.teamId}`,
        fromTeamId: parentEntry?.team.teamId || "__core__",
        toTeamId: entry.team.teamId,
        fromBase: parentEntry ? parentEntry.basePos : coreOrigin,
        toBase: entry.basePos,
        hop: 2,
        node: entry.node,
      });
    } else {
      // Connect coupled teams directly to an active impacted upstream node when linked,
      // otherwise anchor straight to the central 3D Decision Orb so ripples visibly reach every team.
      let partner: PositionedTeam | null = null;
      for (const other of entries) {
        if (
          other.team.teamId !== entry.team.teamId &&
          other.role !== "coupled" &&
          ((other.team.dependencies || []).includes(entry.team.teamId) ||
            (entry.team.dependencies || []).includes(other.team.teamId))
        ) {
          partner = other;
          break;
        }
      }
      conduits.push({
        id: `coupled_${entry.team.teamId}`,
        fromTeamId: partner ? partner.team.teamId : "__core__",
        toTeamId: entry.team.teamId,
        fromBase: partner ? partner.basePos : coreOrigin,
        toBase: entry.basePos,
        hop: 3,
      });
    }
  }

  return { entries, entryMap, conduits };
}

function scaleExploded(v: THREE.Vector3, factor: number): THREE.Vector3 {
  return new THREE.Vector3(
    v.x * factor,
    v.y * (1 + (factor - 1) * 1.45),
    v.z * factor
  );
}

const BELL_R = 1.34;
const BELL_H = 1.56;

function bellProfile(u: number): [number, number] {
  const a = (u * Math.PI) / 2;
  return [BELL_R * Math.pow(Math.cos(a), 0.82), BELL_H * Math.sin(a)];
}

function buildShellPoints(off: number, u0 = 0, u1 = 1): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 22; i++) {
    const u = u0 + (u1 - u0) * (i / 22);
    const [r, y] = bellProfile(u);
    pts.push(new THREE.Vector2(r + off, y + off * 0.6));
  }
  return pts;
}

function buildBellSector(
  off: number,
  a: number,
  b: number,
  u0: number,
  u1: number
): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    buildShellPoints(off, u0, u1),
    Math.max(3, Math.round((b - a) * 14)),
    a,
    b - a
  );
}

function nonIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute("uv2");
  return out;
}

function SceneEnvironmentSetup({ isDark }: { isDark: boolean }) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = isDark ? 0.55 : 0.72;
    return () => {
      envTex.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, isDark]);

  return null;
}

function MedusaDecisionBell({
  palette,
  isDark,
  breakdownAmount,
}: {
  palette: Palette;
  isDark: boolean;
  breakdownAmount: number;
}) {
  const canopyGroupRef = useRef<THREE.Group>(null);
  const coreSpinRef = useRef<THREE.Group>(null);
  const coreGemRef = useRef<THREE.Mesh>(null);
  const capRef = useRef<THREE.Group>(null);
  const petalRefs = useRef<Array<THREE.Group | null>>([]);
  const smoothBreak = useRef(0);

  const { petalData, glassMat, ribMat, hubMat, accentMat, crownGeo } = useMemo(() => {
    const glass = new THREE.MeshPhysicalMaterial({
      color: isDark ? 0x99f6e4 : 0xbae6fd,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: isDark ? 0.28 : 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.4,
    });

    glass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        "float fr=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.1);diffuseColor.a=mix(.12,.72,fr);outgoingLight+=vec3(.18,.72,.78)*fr*.32;\n#include <opaque_fragment>"
      );
    };

    const rib = new THREE.MeshPhysicalMaterial({
      color: isDark ? 0xe2e8f0 : 0xf8fafc,
      roughness: 0.3,
      metalness: 0.15,
      clearcoat: 0.65,
    });

    const hub = new THREE.MeshStandardMaterial({
      color: isDark ? 0x0f172a : 0x1e293b,
      roughness: 0.35,
      metalness: 0.72,
    });

    const accent = new THREE.MeshPhysicalMaterial({
      color: palette.hex,
      emissive: palette.hex,
      emissiveIntensity: isDark ? 0.55 : 0.25,
      roughness: 0.25,
      clearcoat: 0.6,
    });

    const sectors = Array.from({ length: 8 }, (_, i) => {
      const w = Math.PI / 4;
      const a = i * w - w / 2;
      const b = a + w;
      const mid = i * w;
      const [r0, y0] = bellProfile(0);
      const hinge = new THREE.Vector3(
        r0 * Math.sin(mid),
        y0,
        r0 * Math.cos(mid)
      );
      const paneGeo = buildBellSector(0, a + 0.03, b - 0.03, 0.02, 0.9);
      const ribGeo =
        mergeGeometries(
          [
            buildBellSector(0.018, a, a + 0.072, 0, 0.93),
            buildBellSector(0.018, b - 0.072, b, 0, 0.93),
            buildBellSector(0.022, a, b, 0, 0.15),
            buildBellSector(0.022, a + 0.1, b - 0.1, 0.72, 0.85),
          ].map(nonIndexed)
        ) || undefined;
      const badgeGeo = buildBellSector(0.028, mid - 0.07, mid + 0.07, 0.06, 0.11);

      return {
        hinge,
        negHinge: hinge.clone().multiplyScalar(-1),
        tan: new THREE.Vector3(Math.cos(mid), 0, -Math.sin(mid)),
        rad: new THREE.Vector3(Math.sin(mid), 0, Math.cos(mid)),
        paneGeo,
        ribGeo,
        badgeGeo,
      };
    });

    const crown = new THREE.LatheGeometry(
      [
        [0.001, 0.15],
        [0.14, 0.14],
        [0.3, 0.05],
        [0.34, 0],
        [0.28, -0.05],
        [0.001, -0.05],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      32
    );

    return {
      petalData: sectors,
      glassMat: glass,
      ribMat: rib,
      hubMat: hub,
      accentMat: accent,
      crownGeo: crown,
    };
  }, [isDark, palette.hex]);

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    smoothBreak.current = THREE.MathUtils.lerp(
      smoothBreak.current,
      breakdownAmount,
      0.09
    );
    const brk = smoothBreak.current;

    const pulseBeat = Math.pow(Math.max(0, Math.sin(t * 2.1)), 2) * 0.075;

    if (canopyGroupRef.current) {
      canopyGroupRef.current.position.y = Math.sin(t * 1.15) * 0.08;
    }

    petalData.forEach((p, idx) => {
      const grp = petalRefs.current[idx];
      if (!grp) return;
      const openAngle = brk * 0.88 - pulseBeat;
      grp.quaternion.setFromAxisAngle(p.tan, openAngle);
      const radialPush = BELL_R * (1 - pulseBeat * 0.3) + brk * 0.62;
      grp.position
        .copy(p.rad)
        .multiplyScalar(radialPush)
        .setY(brk * (idx % 2 === 0 ? 0.28 : 0.12));
    });

    if (coreSpinRef.current) {
      coreSpinRef.current.rotation.y += delta * 0.55;
      coreSpinRef.current.position.y = 0.38 + brk * 1.05;
    }

    if (coreGemRef.current) {
      coreGemRef.current.scale.setScalar(1 + pulseBeat * 0.9);
    }

    if (capRef.current) {
      capRef.current.position.y = bellProfile(0.92)[1] + brk * 1.35;
    }
  });

  return (
    <group ref={canopyGroupRef} position={[0, -0.35, 0]}>
      {petalData.map((p, i) => (
        <group
          key={i}
          ref={(el) => {
            petalRefs.current[i] = el;
          }}
          position={[p.hinge.x, p.hinge.y, p.hinge.z]}
        >
          <group position={[p.negHinge.x, p.negHinge.y, p.negHinge.z]}>
            <mesh geometry={p.paneGeo} material={glassMat} renderOrder={5} />
            <mesh geometry={p.ribGeo} material={ribMat} />
            <mesh geometry={p.badgeGeo} material={accentMat} />
          </group>
        </group>
      ))}

      <group ref={capRef} position={[0, bellProfile(0.92)[1], 0]}>
        <mesh geometry={crownGeo} material={ribMat} />
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
          <torusGeometry args={[0.22, 0.018, 10, 40]} />
          <meshBasicMaterial color={palette.hex} />
        </mesh>
      </group>

      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <torusGeometry args={[BELL_R * 0.88, 0.042, 12, 72]} />
        <meshStandardMaterial
          color={isDark ? "#0F172A" : "#334155"}
          roughness={0.35}
          metalness={0.7}
        />
      </mesh>

      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <torusGeometry args={[1.04, 0.02, 10, 72]} />
        <meshBasicMaterial color={palette.hex} />
      </mesh>

      <group ref={coreSpinRef} position={[0, 0.38, 0]}>
        <mesh ref={coreGemRef}>
          <icosahedronGeometry args={[0.52, 2]} />
          <meshBasicMaterial color={palette.hdrCore} toneMapped={!isDark} />
        </mesh>

        <mesh>
          <icosahedronGeometry args={[0.74, 1]} />
          <meshBasicMaterial
            color={palette.hex}
            wireframe
            transparent
            opacity={isDark ? 0.52 : 0.72}
          />
        </mesh>

        <mesh
          material={hubMat}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, -0.18, 0]}
        >
          <torusGeometry args={[0.62, 0.022, 10, 48]} />
        </mesh>

        <pointLight
          color={palette.hex}
          intensity={isDark ? 5.2 : 2.0}
          distance={18}
        />
      </group>
    </group>
  );
}

function ArticulatedTentacleArms({
  entries,
  breakdownAmount,
  explodeFactor,
  isDark,
  palette,
  selectedTeamId,
  connectedTeamIds,
  onSelectEntry,
}: {
  entries: PositionedTeam[];
  breakdownAmount: number;
  explodeFactor: number;
  isDark: boolean;
  palette: Palette;
  selectedTeamId: string;
  connectedTeamIds: Set<string> | null;
  onSelectEntry: (entry: PositionedTeam) => void;
}) {
  const armCount = entries.length;
  const totalInstances = Math.max(1, armCount * LINKS_PER_ARM);

  const sleeveRef = useRef<THREE.InstancedMesh>(null);
  const collarRef = useRef<THREE.InstancedMesh>(null);
  const ringRef = useRef<THREE.InstancedMesh>(null);

  const { sleeveGeo, collarGeo, ringGeo, sleeveMat, collarMat, ringMat } =
    useMemo(() => {
      const profPts = [
        [0, -0.4],
        [0.88, -0.4],
        [0.98, -0.34],
        [1, -0.28],
        [1, 0.28],
        [0.98, 0.34],
        [0.88, 0.4],
        [0, 0.4],
      ].map(([x, y]) => new THREE.Vector2(x, y));

      return {
        sleeveGeo: new THREE.LatheGeometry(profPts, 20),
        collarGeo: new THREE.CylinderGeometry(0.72, 0.72, 0.92, 16, 1, true),
        ringGeo: new THREE.TorusGeometry(1.02, 0.035, 6, 24)
          .rotateX(Math.PI / 2)
          .translate(0, 0.22, 0),
        sleeveMat: new THREE.MeshPhysicalMaterial({
          color: isDark ? 0xdbeafe : 0xffffff,
          roughness: 0.32,
          metalness: 0.08,
          clearcoat: 0.65,
        }),
        collarMat: new THREE.MeshStandardMaterial({
          color: isDark ? 0x0f172a : 0x334155,
          roughness: 0.38,
          metalness: 0.72,
        }),
        ringMat: new THREE.MeshBasicMaterial({
          color: palette.hex,
        }),
      };
    }, [isDark, palette.hex]);

  const tempMat = useMemo(() => new THREE.Matrix4(), []);
  const tempPos = useMemo(() => new THREE.Vector3(), []);
  const tempNext = useMemo(() => new THREE.Vector3(), []);
  const tempTangent = useMemo(() => new THREE.Vector3(), []);
  const tempQuat = useMemo(() => new THREE.Quaternion(), []);
  const tempScale = useMemo(() => new THREE.Vector3(), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const colorObj = useMemo(() => new THREE.Color(), []);

  const smoothFactor = useRef(1);
  const smoothBreak = useRef(0);

  useFrame((state) => {
    if (!sleeveRef.current || !collarRef.current || !ringRef.current) return;

    const t = state.clock.getElapsedTime();
    smoothFactor.current = THREE.MathUtils.lerp(
      smoothFactor.current,
      explodeFactor,
      0.09
    );
    smoothBreak.current = THREE.MathUtils.lerp(
      smoothBreak.current,
      breakdownAmount,
      0.09
    );

    const fac = smoothFactor.current;
    const brk = smoothBreak.current;
    const canopyBob = Math.sin(t * 1.15) * 0.08 - 0.35;

    entries.forEach((entry, aIdx) => {
      const angle = entry.rimAngle;
      const start = new THREE.Vector3(
        Math.cos(angle) * 1.06,
        canopyBob - 0.08,
        Math.sin(angle) * 1.06
      );

      const end = scaleExploded(entry.basePos, fac);
      end.y += Math.sin(t * 1.3 + entry.basePos.x) * 0.1;

      const ctrl = start.clone().lerp(end, 0.44);
      ctrl.y -= 1.35 + (aIdx % 2) * 0.35 - brk * 0.45;

      const dimmed = Boolean(
        connectedTeamIds && !connectedTeamIds.has(entry.team.teamId)
      );
      const teamColor = colorObj.set(
        dimmed ? (isDark ? "#1E293B" : "#CBD5E1") : entry.team.color
      );

      for (let i = 0; i < LINKS_PER_ARM; i++) {
        const idx = aIdx * LINKS_PER_ARM + i;
        const u = (i + 0.5) / (LINKS_PER_ARM + 0.8);
        const uNext = Math.min(0.995, u + 0.03);

        const om = 1 - u;
        tempPos
          .set(0, 0, 0)
          .addScaledVector(start, om * om)
          .addScaledVector(ctrl, 2 * om * u)
          .addScaledVector(end, u * u);

        const omN = 1 - uNext;
        tempNext
          .set(0, 0, 0)
          .addScaledVector(start, omN * omN)
          .addScaledVector(ctrl, 2 * omN * uNext)
          .addScaledVector(end, uNext * uNext);

        const waveAmp = Math.sin(u * Math.PI) * (0.11 + brk * 0.06);
        const lateralWave = Math.sin(u * 6.5 - t * 2.1 + aIdx * 1.3) * waveAmp;
        tempPos.y += lateralWave * 0.65;
        tempPos.x += -Math.sin(angle) * lateralWave * 0.45;
        tempPos.z += Math.cos(angle) * lateralWave * 0.45;

        if (brk > 0.02) {
          tempPos.y += (i % 2 === 0 ? 1 : -1) * brk * 0.07;
        }

        tempTangent.subVectors(tempNext, tempPos).normalize();
        if (tempTangent.lengthSq() < 0.0001) tempTangent.set(0, 1, 0);
        tempQuat.setFromUnitVectors(upAxis, tempTangent);

        const taper = THREE.MathUtils.lerp(0.155, 0.062, Math.pow(u, 0.92));
        const scaleMult = dimmed ? 0.72 : selectedTeamId === entry.team.teamId ? 1.16 : 1;
        const segLen = taper * 1.42 * (1 - brk * 0.22);

        tempScale.set(taper * scaleMult, segLen, taper * scaleMult);
        tempMat.compose(tempPos, tempQuat, tempScale);
        sleeveRef.current!.setMatrixAt(idx, tempMat);

        tempScale.set(
          taper * scaleMult * 0.95,
          segLen * (0.88 + brk * 0.35),
          taper * scaleMult * 0.95
        );
        tempMat.compose(tempPos, tempQuat, tempScale);
        collarRef.current!.setMatrixAt(idx, tempMat);

        tempScale.set(taper * scaleMult, segLen, taper * scaleMult);
        tempMat.compose(tempPos, tempQuat, tempScale);
        ringRef.current!.setMatrixAt(idx, tempMat);
        ringRef.current!.setColorAt(idx, teamColor);
      }
    });

    sleeveRef.current.instanceMatrix.needsUpdate = true;
    collarRef.current.instanceMatrix.needsUpdate = true;
    ringRef.current.instanceMatrix.needsUpdate = true;
    if (ringRef.current.instanceColor) {
      ringRef.current.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={sleeveRef}
        args={[sleeveGeo, sleeveMat, totalInstances]}
        frustumCulled={false}
        onClick={(e) => {
          e.stopPropagation();
          if (typeof e.instanceId === "number") {
            const armIdx = Math.floor(e.instanceId / LINKS_PER_ARM);
            if (entries[armIdx]) onSelectEntry(entries[armIdx]);
          }
        }}
      />
      <instancedMesh
        ref={collarRef}
        args={[collarGeo, collarMat, totalInstances]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={ringRef}
        args={[ringGeo, ringMat, totalInstances]}
        frustumCulled={false}
      />
    </group>
  );
}

function BezierConduit({
  edge,
  edgeIndex,
  explodeFactor,
  decisionStatus,
  palette,
  dimmed,
  highlighted,
  isDark,
}: {
  edge: ConduitEdge;
  edgeIndex: number;
  explodeFactor: number;
  decisionStatus?: DecisionLifecycle;
  palette: Palette;
  dimmed: boolean;
  highlighted: boolean;
  isDark: boolean;
}) {
  const pulseARef = useRef<THREE.Mesh>(null);
  const pulseBRef = useRef<THREE.Mesh>(null);
  const haloARef = useRef<THREE.Mesh>(null);
  const haloBRef = useRef<THREE.Mesh>(null);

  const { curve, tubeGeometry } = useMemo(() => {
    const start =
      edge.fromTeamId === "__core__"
        ? edge.fromBase.clone()
        : scaleExploded(edge.fromBase, explodeFactor);
    const end =
      edge.toTeamId === "__core__"
        ? edge.toBase.clone()
        : scaleExploded(edge.toBase, explodeFactor);
    const control = start.clone().lerp(end, 0.5);
    control.y +=
      edge.hop === 1
        ? 1.32 * explodeFactor
        : edge.hop === 2
        ? 1.56 * explodeFactor
        : 0.92 * explodeFactor;
    const bezier = new THREE.QuadraticBezierCurve3(start, control, end);
    const radius = highlighted
      ? 0.052
      : edge.hop === 3
      ? 0.024
      : edge.hop === 0
      ? 0.032
      : 0.036;
    const geom = new THREE.TubeGeometry(bezier, 44, radius, 10, false);
    return { curve: bezier, tubeGeometry: geom };
  }, [
    edge.fromBase,
    edge.toBase,
    edge.fromTeamId,
    edge.toTeamId,
    edge.hop,
    explodeFactor,
    highlighted,
  ]);

  useEffect(() => {
    return () => tubeGeometry.dispose();
  }, [tubeGeometry]);

  const isReversed = decisionStatus === "reversed";
  const phaseOffset = (edgeIndex * 0.17) % 1;
  const speed =
    edge.hop === 3
      ? 0.3
      : decisionStatus === "approved"
      ? 0.44
      : isReversed
      ? 0.54
      : 0.34;

  useFrame((state) => {
    const elapsed = state.clock.getElapsedTime();
    const base = elapsed * speed + phaseOffset;
    const p1 = base % 1;
    const p2 = (base + 0.5) % 1;
    const t1 = isReversed && edge.hop !== 0 ? 1 - p1 : p1;
    const t2 = isReversed && edge.hop !== 0 ? 1 - p2 : p2;

    if (pulseARef.current) {
      curve.getPointAt(t1, pulseARef.current.position);
      const s1 = 1 + Math.sin(elapsed * 5 + edgeIndex) * 0.18;
      pulseARef.current.scale.setScalar(s1);
    }
    if (haloARef.current && pulseARef.current) {
      haloARef.current.position.copy(pulseARef.current.position);
      const h1 = 1.15 + Math.sin(elapsed * 4.2 + edgeIndex) * 0.25;
      haloARef.current.scale.setScalar(h1);
    }
    if (pulseBRef.current) {
      curve.getPointAt(t2, pulseBRef.current.position);
      const s2 = 1 + Math.cos(elapsed * 5 + edgeIndex) * 0.16;
      pulseBRef.current.scale.setScalar(s2);
    }
    if (haloBRef.current && pulseBRef.current) {
      haloBRef.current.position.copy(pulseBRef.current.position);
      const h2 = 1.1 + Math.cos(elapsed * 4.2 + edgeIndex) * 0.22;
      haloBRef.current.scale.setScalar(h2);
    }
  });

  const completedColor = useMemo(
    () => (isDark ? new THREE.Color(0.25, 2.4, 1.35) : new THREE.Color("#059669")),
    [isDark]
  );
  const originColor = useMemo(
    () => (isDark ? new THREE.Color(1.1, 1.25, 2.6) : new THREE.Color("#4F46E5")),
    [isDark]
  );
  const coupledColor = useMemo(
    () => (isDark ? new THREE.Color(2.4, 1.55, 0.42) : new THREE.Color("#D97706")),
    [isDark]
  );

  const packetColor =
    edge.hop === 0
      ? originColor
      : edge.hop === 3
      ? coupledColor
      : edge.node?.status === "completed"
      ? completedColor
      : palette.hdrPulse;

  const tubeColor =
    edge.hop === 0
      ? "#6366F1"
      : edge.hop === 3
      ? isDark
        ? "#D97706"
        : "#B45309"
      : highlighted
      ? "#0EA5E9"
      : palette.tubeHex;

  const haloHex =
    edge.hop === 0
      ? "#818CF8"
      : edge.hop === 3
      ? "#F59E0B"
      : edge.node?.status === "completed"
      ? "#10B981"
      : palette.hex;

  const pulseRadiusA = edge.hop === 3 ? 0.095 : 0.125;
  const pulseRadiusB = edge.hop === 3 ? 0.075 : 0.095;

  return (
    <group>
      <mesh geometry={tubeGeometry}>
        <meshStandardMaterial
          color={tubeColor}
          emissive={tubeColor}
          emissiveIntensity={
            isDark
              ? highlighted
                ? 1.35
                : edge.hop === 3
                ? 0.58
                : 0.78
              : edge.hop === 3
              ? 0.34
              : 0.42
          }
          transparent
          opacity={
            dimmed
              ? 0.14
              : edge.hop === 3
              ? 0.64
              : edge.hop === 0
              ? 0.72
              : isDark
              ? 0.86
              : 0.78
          }
        />
      </mesh>

      {!dimmed && (
        <>
          <mesh ref={pulseARef}>
            <sphereGeometry args={[pulseRadiusA, 14, 14]} />
            <meshBasicMaterial color={packetColor} toneMapped={!isDark} />
          </mesh>
          <mesh ref={haloARef}>
            <sphereGeometry args={[pulseRadiusA * 1.9, 12, 12]} />
            <meshBasicMaterial
              color={haloHex}
              transparent
              opacity={isDark ? 0.34 : 0.28}
              depthWrite={false}
            />
          </mesh>
          <mesh ref={pulseBRef}>
            <sphereGeometry args={[pulseRadiusB, 12, 12]} />
            <meshBasicMaterial color={packetColor} toneMapped={!isDark} />
          </mesh>
          <mesh ref={haloBRef}>
            <sphereGeometry args={[pulseRadiusB * 1.85, 12, 12]} />
            <meshBasicMaterial
              color={haloHex}
              transparent
              opacity={isDark ? 0.26 : 0.22}
              depthWrite={false}
            />
          </mesh>
        </>
      )}
    </group>
  );
}

function ShockwaveRing({
  trigger,
  palette,
  isDark,
  onWaveRadius,
}: {
  trigger: number;
  palette: Palette;
  isDark: boolean;
  onWaveRadius: (r: number) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const startClockRef = useRef<number | null>(null);

  useEffect(() => {
    if (trigger > 0) {
      startClockRef.current = -1;
    }
  }, [trigger]);

  useFrame((state) => {
    if (startClockRef.current === null) return;
    if (startClockRef.current < 0) {
      startClockRef.current = state.clock.getElapsedTime();
    }
    const elapsed = state.clock.getElapsedTime() - startClockRef.current;
    const duration = 2.3;
    if (elapsed > duration) {
      startClockRef.current = null;
      onWaveRadius(-1);
      if (meshRef.current) meshRef.current.visible = false;
      return;
    }
    const progress = elapsed / duration;
    const radius = 1.1 + progress * 12.2;
    onWaveRadius(radius);
    if (meshRef.current && matRef.current) {
      meshRef.current.visible = true;
      meshRef.current.scale.setScalar(radius);
      matRef.current.opacity = (1 - progress) * 0.85;
    }
  });

  return (
    <mesh ref={meshRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.94, 1.02, 96]} />
      <meshBasicMaterial
        ref={matRef}
        color={palette.hdrPulse}
        side={THREE.DoubleSide}
        transparent
        opacity={0}
        toneMapped={!isDark}
      />
    </mesh>
  );
}

function TeamOrbitSphere({
  entry,
  explodeFactor,
  isSelected,
  isDimmed,
  decisionStatus,
  waveRadius,
  isDark,
  onSelect,
  labelAnchorsRef,
}: {
  entry: PositionedTeam;
  explodeFactor: number;
  isSelected: boolean;
  isDimmed: boolean;
  decisionStatus?: DecisionLifecycle;
  waveRadius: number;
  isDark: boolean;
  onSelect: (entry: PositionedTeam) => void;
  labelAnchorsRef: MutableRefObject<Map<string, THREE.Vector3>>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const [hovered, setHovered] = useState(false);

  const { team, node, role, basePos } = entry;
  const isImpacted = Boolean(node);

  const statusHex = !isImpacted
    ? role === "owner"
      ? "#6366F1"
      : team.color
    : node!.status === "reversed" || decisionStatus === "reversed"
    ? "#EF4444"
    : node!.status === "completed"
    ? "#10B981"
    : node!.blocked
    ? "#F59E0B"
    : team.color;

  const sphereRadius = isImpacted
    ? node!.orderHop === 1
      ? 0.48
      : 0.41
    : role === "owner"
    ? 0.42
    : 0.34;

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const target = scaleExploded(basePos, explodeFactor);
    target.y += Math.sin(t * 1.3 + basePos.x) * 0.1;

    if (groupRef.current) {
      groupRef.current.position.lerp(target, 0.1);
      const anchor =
        labelAnchorsRef.current.get(team.teamId) || new THREE.Vector3();
      anchor.set(
        groupRef.current.position.x,
        groupRef.current.position.y + sphereRadius + 0.56,
        groupRef.current.position.z
      );
      labelAnchorsRef.current.set(team.teamId, anchor);
    }

    const currentRadialDist = groupRef.current
      ? Math.hypot(groupRef.current.position.x, groupRef.current.position.z)
      : entry.orbitRadius;
    const waveHit =
      waveRadius > 0 && Math.abs(waveRadius - currentRadialDist) < 1.2;

    if (meshRef.current) {
      const s = isSelected ? 1.32 : hovered || waveHit ? 1.18 : 1;
      meshRef.current.scale.lerp(new THREE.Vector3(s, s, s), 0.15);
    }

    if (matRef.current) {
      const targetEmissive = isDark
        ? waveHit
          ? 2.8
          : isSelected
          ? 1.95
          : hovered
          ? 1.5
          : isImpacted
          ? 1.05
          : 0.55
        : waveHit
        ? 0.9
        : 0.32;
      matRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        matRef.current.emissiveIntensity,
        targetEmissive,
        0.16
      );
    }
  });

  return (
    <group ref={groupRef} position={[basePos.x, basePos.y, basePos.z]}>
      <mesh
        ref={meshRef}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(entry);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "auto";
        }}
      >
        <sphereGeometry args={[sphereRadius, 32, 32]} />
        <meshStandardMaterial
          ref={matRef}
          color={statusHex}
          emissive={statusHex}
          emissiveIntensity={isDark ? 1.0 : 0.3}
          roughness={0.22}
          metalness={0.25}
          transparent
          opacity={isDimmed ? 0.22 : 1}
        />
      </mesh>

      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[sphereRadius + 0.13, sphereRadius + 0.175, 42]} />
        <meshBasicMaterial
          color={isSelected ? (isDark ? "#FFFFFF" : "#0F172A") : statusHex}
          side={THREE.DoubleSide}
          transparent
          opacity={isDimmed ? 0.1 : isSelected ? 0.92 : 0.45}
        />
      </mesh>
    </group>
  );
}

function CalibratedStageRings({
  explodeFactor,
  showSecondOrder,
  isDark,
}: {
  explodeFactor: number;
  showSecondOrder: boolean;
  isDark: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);

  const tickGeo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const radii = [5.25, 8.45];
    radii.forEach((r) => {
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const len = k % 12 === 0 ? 0.18 : 0.07;
        pts.push(
          new THREE.Vector3(Math.cos(a) * (r - len), Math.sin(a) * (r - len), 0),
          new THREE.Vector3(Math.cos(a) * (r + len), Math.sin(a) * (r + len), 0)
        );
      }
    });
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, []);

  useFrame((state) => {
    if (groupRef.current) {
      groupRef.current.scale.lerp(
        new THREE.Vector3(explodeFactor, explodeFactor, 1),
        0.1
      );
      groupRef.current.rotation.z = state.clock.getElapsedTime() * 0.015;
    }
  });

  return (
    <group
      ref={groupRef}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, -1.45, 0]}
    >
      <mesh>
        <ringGeometry args={[5.22, 5.28, 120]} />
        <meshBasicMaterial
          color={isDark ? "#06B6D4" : "#0284C7"}
          side={THREE.DoubleSide}
          transparent
          opacity={isDark ? 0.22 : 0.28}
        />
      </mesh>
      {showSecondOrder && (
        <mesh>
          <ringGeometry args={[8.42, 8.48, 128]} />
          <meshBasicMaterial
            color={isDark ? "#818CF8" : "#6366F1"}
            side={THREE.DoubleSide}
            transparent
            opacity={isDark ? 0.18 : 0.24}
          />
        </mesh>
      )}
      <lineSegments geometry={tickGeo}>
        <lineBasicMaterial
          color={isDark ? "#475569" : "#94A3B8"}
          transparent
          opacity={0.35}
        />
      </lineSegments>
    </group>
  );
}

function CameraChoreography({
  selectedPos,
  explodeFactor,
  resetTrigger,
}: {
  selectedPos: THREE.Vector3 | null;
  explodeFactor: number;
  resetTrigger: number;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<any>(null);
  const desiredCamPos = useRef(new THREE.Vector3(0, 7.2, 15.8));
  const desiredTarget = useRef(new THREE.Vector3(0, 0, 0));
  const animatingRef = useRef(false);

  useEffect(() => {
    if (selectedPos) {
      const worldNode = scaleExploded(selectedPos, explodeFactor);
      const radialDir = worldNode.clone().setY(0).normalize();
      if (radialDir.lengthSq() < 0.01) radialDir.set(0, 0, 1);
      desiredCamPos.current.set(
        worldNode.x + radialDir.x * 5.2,
        Math.max(3.4, worldNode.y + 3.5),
        worldNode.z + radialDir.z * 5.2
      );
      desiredTarget.current.copy(worldNode.clone().multiplyScalar(0.55));
      animatingRef.current = true;
    } else {
      desiredCamPos.current.set(
        0,
        explodeFactor > 1.1 ? 9.2 : 7.2,
        explodeFactor > 1.1 ? 18.6 : 15.8
      );
      desiredTarget.current.set(0, -0.1, 0);
      animatingRef.current = true;
    }
  }, [selectedPos, explodeFactor, resetTrigger]);

  useFrame(() => {
    if (!animatingRef.current) return;
    camera.position.lerp(desiredCamPos.current, 0.075);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTarget.current, 0.09);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(desiredCamPos.current) < 0.08) {
      animatingRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enablePan={false}
      minDistance={5.8}
      maxDistance={26}
      maxPolarAngle={Math.PI / 1.78}
      minPolarAngle={0.26}
      autoRotate={!selectedPos}
      autoRotateSpeed={0.28}
      onStart={() => {
        animatingRef.current = false;
      }}
    />
  );
}

function SafeSpatialFallback({
  entries,
  palette,
  selectedTeamId,
  onSelect,
}: {
  entries: PositionedTeam[];
  palette: Palette;
  selectedTeamId: string;
  onSelect: (e: PositionedTeam) => void;
}) {
  return (
    <div className="h-full w-full flex items-center justify-center obsidian-canvas-bg p-8">
      <div className="relative w-full max-w-3xl aspect-[16/10] liquid-glass rounded-3xl flex items-center justify-center">
        <div
          className="h-24 w-24 rounded-full border-2 flex items-center justify-center text-center p-2 text-xs font-bold"
          style={{ borderColor: palette.hex, color: palette.hex }}
        >
          {palette.label}
        </div>
        {entries.map((entry, idx) => {
          const angle = (idx / Math.max(entries.length, 1)) * Math.PI * 2;
          const r = entry.role === "hop1" ? 28 : entry.role === "hop2" ? 41 : 35;
          return (
            <button
              key={entry.team.teamId}
              type="button"
              onClick={() => onSelect(entry)}
              style={{
                left: `${50 + Math.cos(angle) * r}%`,
                top: `${50 + Math.sin(angle) * r}%`,
              }}
              className={`-translate-x-1/2 -translate-y-1/2 absolute rounded-full px-3 py-1.5 text-xs font-semibold border ${
                selectedTeamId === entry.team.teamId
                  ? "bg-cyan-500 text-white border-cyan-400"
                  : "liquid-card text-slate-800 dark:text-slate-100"
              }`}
            >
              {entry.team.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProjectedLabelsSync({
  labelAnchorsRef,
  labelDomRefs,
  bellDomRef,
}: {
  labelAnchorsRef: MutableRefObject<Map<string, THREE.Vector3>>;
  labelDomRefs: MutableRefObject<Map<string, HTMLDivElement | null>>;
  bellDomRef: MutableRefObject<HTMLDivElement | null>;
}) {
  const { camera, size } = useThree();
  const projected = useMemo(() => new THREE.Vector3(), []);
  const bellWorld = useMemo(() => new THREE.Vector3(0, -0.72, 0), []);

  useFrame(() => {
    const halfW = size.width * 0.5;
    const halfH = size.height * 0.5;

    if (bellDomRef.current) {
      projected.copy(bellWorld).project(camera);
      const visible = projected.z >= -1 && projected.z <= 1;
      const x = projected.x * halfW + halfW;
      const y = -projected.y * halfH + halfH;
      bellDomRef.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      bellDomRef.current.style.visibility = visible ? "visible" : "hidden";
    }

    labelAnchorsRef.current.forEach((worldPos, teamId) => {
      const el = labelDomRefs.current.get(teamId);
      if (!el) return;
      projected.copy(worldPos).project(camera);
      const visible = projected.z >= -1 && projected.z <= 1;
      const x = projected.x * halfW + halfW;
      const y = -projected.y * halfH + halfH;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.visibility = visible ? "visible" : "hidden";
    });
  });

  return null;
}

export default function RippleScene3D({
  teams,
  decision,
  selectedTeamId,
  userTeamId,
  onSelectNode,
  showSecondOrder,
  explodeView,
  breakdownLevel,
  shockwaveTrigger,
  resetTrigger,
}: RippleScene3DProps) {
  const { isDark } = useTheme();
  const [waveRadius, setWaveRadius] = useState<number>(-1);
  const labelAnchorsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const labelDomRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());
  const bellDomRef = useRef<HTMLDivElement | null>(null);

  const isSoftwareGl = useMemo(() => {
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2") || c.getContext("webgl");
      if (!gl) return true;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = ext
        ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "")
        : String(gl.getParameter(gl.RENDERER) || "");
      return /SwiftShader|llvmpipe|Software|Mesa/i.test(renderer);
    } catch {
      return false;
    }
  }, []);

  const effectiveBreakdown = explodeView
    ? 1
    : Math.max(0, Math.min(1, breakdownLevel));
  const explodeFactor = 1 + effectiveBreakdown * 0.34;

  const palette = useMemo(
    () => getDecisionPalette(decision?.status, isDark),
    [decision?.status, isDark]
  );

  const topology = useMemo(
    () => buildUnifiedTopology(teams, decision, showSecondOrder),
    [teams, decision, showSecondOrder]
  );

  const connectedTeamIds = useMemo(() => {
    if (!selectedTeamId) return null;
    const set = new Set<string>([selectedTeamId]);
    for (const c of topology.conduits) {
      if (c.fromTeamId === selectedTeamId) set.add(c.toTeamId);
      if (c.toTeamId === selectedTeamId) set.add(c.fromTeamId);
    }
    return set;
  }, [selectedTeamId, topology.conduits]);

  const selectedEntryObj = selectedTeamId
    ? topology.entryMap.get(selectedTeamId) || null
    : null;

  return (
    <div
      className="relative h-full w-full select-none"
      data-testid="ripple-scene-3d"
      data-orb-visible="true"
      data-team-count={topology.entries.length}
      data-artery-count={topology.conduits.length}
    >
      <SceneErrorBoundary
        fallback={
          <SafeSpatialFallback
            entries={topology.entries}
            palette={palette}
            selectedTeamId={selectedTeamId}
            onSelect={onSelectNode}
          />
        }
      >
        <Canvas
          camera={{ position: [0, 7.2, 15.8], fov: 42 }}
          dpr={isSoftwareGl ? 1 : [1, 1.75]}
          gl={{ antialias: !isSoftwareGl, alpha: true, powerPreference: "high-performance" }}
          onPointerMissed={() => onSelectNode(null)}
        >
          <SceneEnvironmentSetup isDark={isDark} />

          <ambientLight intensity={isDark ? 0.62 : 1.1} />
          <directionalLight
            position={[8, 14, 10]}
            intensity={isDark ? 1.45 : 1.6}
            color="#FFFFFF"
          />
          <directionalLight
            position={[-9, -3, 6]}
            intensity={0.72}
            color={isDark ? "#F59E0B" : "#FDE68A"}
          />

          {isDark && (
            <Stars
              radius={44}
              depth={28}
              count={isSoftwareGl ? 240 : 550}
              factor={2.0}
              saturation={0}
              fade
              speed={0.22}
            />
          )}

          <CalibratedStageRings
            explodeFactor={explodeFactor}
            showSecondOrder={showSecondOrder}
            isDark={isDark}
          />

          <MedusaDecisionBell
            palette={palette}
            isDark={isDark}
            breakdownAmount={effectiveBreakdown}
          />

          <ArticulatedTentacleArms
            entries={topology.entries}
            breakdownAmount={effectiveBreakdown}
            explodeFactor={explodeFactor}
            isDark={isDark}
            palette={palette}
            selectedTeamId={selectedTeamId}
            connectedTeamIds={connectedTeamIds}
            onSelectEntry={onSelectNode}
          />

          <ShockwaveRing
            trigger={shockwaveTrigger}
            palette={palette}
            isDark={isDark}
            onWaveRadius={setWaveRadius}
          />

          {topology.conduits.map((edge, idx) => {
            const isConnected =
              !connectedTeamIds ||
              edge.fromTeamId === selectedTeamId ||
              edge.toTeamId === selectedTeamId;
            return (
              <BezierConduit
                key={edge.id}
                edge={edge}
                edgeIndex={idx}
                explodeFactor={explodeFactor}
                decisionStatus={decision?.status}
                palette={palette}
                dimmed={Boolean(connectedTeamIds && !isConnected)}
                highlighted={
                  edge.toTeamId === selectedTeamId ||
                  edge.fromTeamId === selectedTeamId
                }
                isDark={isDark}
              />
            );
          })}

          {topology.entries.map((entry) => (
            <TeamOrbitSphere
              key={entry.team.teamId}
              entry={entry}
              explodeFactor={explodeFactor}
              isSelected={selectedTeamId === entry.team.teamId}
              isDimmed={Boolean(
                connectedTeamIds && !connectedTeamIds.has(entry.team.teamId)
              )}
              decisionStatus={decision?.status}
              waveRadius={waveRadius}
              isDark={isDark}
              onSelect={onSelectNode}
              labelAnchorsRef={labelAnchorsRef}
            />
          ))}

          <ProjectedLabelsSync
            labelAnchorsRef={labelAnchorsRef}
            labelDomRefs={labelDomRefs}
            bellDomRef={bellDomRef}
          />

          <CameraChoreography
            selectedPos={selectedEntryObj?.basePos || null}
            explodeFactor={explodeFactor}
            resetTrigger={resetTrigger}
          />
        </Canvas>
      </SceneErrorBoundary>

      {/* Single-tree camera-projected HTML overlay (zero secondary React roots, zero unmount crashes) */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        <div
          ref={bellDomRef}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            visibility: "hidden",
            willChange: "transform",
          }}
        >
          <div
            style={{
              backgroundColor: isDark
                ? "rgba(20, 18, 16, 0.86)"
                : "rgba(255, 254, 252, 0.92)",
              borderColor: palette.hex,
              color: palette.hex,
            }}
            className="pointer-events-none select-none whitespace-nowrap rounded-full px-3 py-1 border shadow-lg backdrop-blur-md text-center"
          >
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase">
              {palette.label}
            </span>
            {effectiveBreakdown > 0.35 && decision?.title && (
              <span
                style={{ color: isDark ? "#F5F3EF" : "#161412" }}
                className="block text-[11px] font-semibold max-w-[230px] truncate mt-0.5"
              >
                {decision.title}
              </span>
            )}
          </div>
        </div>

        {topology.entries.map((entry) => {
          const { team, node, role } = entry;
          const isSelected = selectedTeamId === team.teamId;
          const isDimmed = Boolean(
            connectedTeamIds && !connectedTeamIds.has(team.teamId)
          );
          const isImpacted = Boolean(node);
          const completionPct = node ? computeCompletionPct(node) : 100;
          const statusHex = !isImpacted
            ? role === "owner"
              ? "#EA8C2A"
              : team.color
            : node!.status === "reversed" || decision?.status === "reversed"
            ? "#EF4444"
            : node!.status === "completed"
            ? "#10B981"
            : node!.blocked
            ? "#F59E0B"
            : team.color;
          const roleTag =
            role === "owner"
              ? "ORIGIN"
              : role === "hop1"
              ? "1ST"
              : role === "hop2"
              ? "2ND"
              : "SYNC";

          return (
            <div
              key={team.teamId}
              ref={(el) => {
                if (el) {
                  labelDomRefs.current.set(team.teamId, el);
                } else {
                  labelDomRefs.current.delete(team.teamId);
                }
              }}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                visibility: "hidden",
                willChange: "transform",
              }}
            >
              <button
                type="button"
                onClick={() => onSelectNode(entry)}
                style={{
                  opacity: isDimmed ? 0.35 : 1,
                  backgroundColor: isSelected
                    ? "#EA8C2A"
                    : isDark
                    ? "rgba(22, 20, 18, 0.88)"
                    : "rgba(255, 254, 252, 0.94)",
                  color: isSelected
                    ? "#090807"
                    : isDark
                    ? "#F5F3EF"
                    : "#161412",
                  borderColor: isSelected
                    ? "#F59E0B"
                    : isDark
                    ? "rgba(255, 255, 255, 0.16)"
                    : "rgba(28, 25, 23, 0.14)",
                }}
                className="pointer-events-auto rounded-xl px-2.5 py-1.5 text-left transition-colors whitespace-nowrap border shadow-lg backdrop-blur-md"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: isSelected ? "#090807" : statusHex,
                    }}
                  />
                  <span>{team.name}</span>
                  {userTeamId && team.teamId === userTeamId && (
                    <span
                      style={{
                        backgroundColor: isSelected
                          ? "rgba(9, 8, 7, 0.2)"
                          : "rgba(234, 140, 42, 0.2)",
                        color: isSelected ? "#090807" : "#EA8C2A",
                      }}
                      className="rounded px-1 py-0.5 font-mono text-[9px] font-bold uppercase"
                    >
                      YOU
                    </span>
                  )}
                  <span
                    style={{
                      color: isSelected
                        ? "#1C1917"
                        : isDark
                        ? "#A8A29E"
                        : "#78716C",
                    }}
                    className="font-mono text-[10px] font-bold"
                  >
                    {roleTag}
                  </span>
                  {node && (
                    <span
                      className="font-mono text-[11px] font-bold"
                      style={{
                        color: isSelected
                          ? "#090807"
                          : isDark
                          ? "#F59E0B"
                          : "#B45309",
                      }}
                    >
                      {completionPct}%
                    </span>
                  )}
                  {node?.visibility === "need_to_know" && (
                    <Lock
                      className="h-3 w-3 shrink-0"
                      style={{ color: isSelected ? "#090807" : "#F59E0B" }}
                    />
                  )}
                </div>

                {effectiveBreakdown > 0.45 && node && (
                  <p
                    style={{
                      color: isSelected
                        ? "#1C1917"
                        : isDark
                        ? "#D6D3D1"
                        : "#57534E",
                    }}
                    className="text-[10px] font-medium max-w-[185px] truncate mt-0.5"
                  >
                    {decision?.status === "reversed" || node.status === "reversed"
                      ? `Rollback: ${node.reversalStep}`
                      : node.blocked
                      ? `Blocked: ${node.blockerReason || "SLA Gate"}`
                      : `Task: ${node.actionItem}`}
                  </p>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
