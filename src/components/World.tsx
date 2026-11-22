import { Canvas } from "@react-three/fiber";
import {
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	Cache,
	type Group,
	type Material,
	type Mesh,
	type ShaderMaterial,
	Texture,
} from "three";
import type { Stop } from "../years/types";
import type { HallSeason } from "./hall/Groves";
import HallScene from "./hall/HallScene";
import YearScene from "./YearScene";

/** What the current page shows in 3D. Every page sends its own; the world keeps the canvas across them. */
export type WorldScene =
	| { kind: "hall"; seasons: HallSeason[]; lineUrl: string }
	| { kind: "line"; year: number; stops: Stop[] };

// Models and textures are fetched once per visit: coming back to a scene rebuilds it from memory.
Cache.enabled = true;

/**
 * The one 3D world of the visit (Base.astro, transition:persist): a single WebGL canvas that survives
 * page navigations. Only the scene inside changes, when `id` does (the hall, or a year's line, per language).
 */
export default function World({
	id,
	scene,
}: {
	id: string;
	scene: WorldScene;
}) {
	const has3d = useHas3d();
	// Every page of a line sends the same scene as a new object: keep the first one, so nothing rebuilds.
	const current = useRef({ id, scene });
	if (current.current.id !== id) current.current = { id, scene };
	const shown = current.current.scene;

	if (!has3d) return null;
	return (
		<Canvas
			dpr={[1, 1.5]}
			camera={{ near: 0.1, far: 2400 }}
			// The hall's groves and props are clickable; the line is only looked at.
			style={{
				position: "fixed",
				inset: 0,
				zIndex: 0,
				pointerEvents: shown.kind === "hall" ? "auto" : "none",
			}}
			className="scene-canvas"
			aria-hidden
		>
			<Released key={id}>
				{shown.kind === "hall" ? (
					<HallScene seasons={shown.seasons} lineUrl={shown.lineUrl} />
				) : (
					<YearScene year={shown.year} stops={shown.stops} />
				)}
			</Released>
		</Canvas>
	);
}

/** Whether the visit is in 3D: decided once in Base, dropped for good if a scene cannot load. */
function useHas3d() {
	const [has3d, setHas3d] = useState(() =>
		document.documentElement.classList.contains("has-3d"),
	);
	useEffect(() => {
		const root = document.documentElement;
		const observer = new MutationObserver(() =>
			setHas3d(root.classList.contains("has-3d")),
		);
		observer.observe(root, { attributes: true, attributeFilter: ["class"] });
		return () => observer.disconnect();
	}, []);
	return has3d;
}

/**
 * Frees the GPU memory of a scene the world leaves: its geometries, materials and textures. Objects shared
 * between scenes (tree models, bark and leaf materials) are uploaded again on their next use.
 */
function Released({ children }: { children: ReactNode }) {
	const group = useRef<Group>(null);
	useLayoutEffect(() => {
		const scene = group.current;
		return () =>
			scene?.traverse((object) => {
				// Meshes, instanced meshes and particle points alike.
				const { geometry, material } = object as Partial<Mesh>;
				geometry?.dispose();
				for (const used of [material ?? []].flat() as Material[]) {
					const uniforms = Object.values(
						(used as ShaderMaterial).uniforms ?? {},
					);
					for (const value of [
						...Object.values(used),
						...uniforms.map((u) => u.value),
					])
						if (value instanceof Texture) value.dispose();
					used.dispose();
				}
			});
	}, []);
	return <group ref={group}>{children}</group>;
}
