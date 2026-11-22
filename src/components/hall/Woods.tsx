import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import {
	Color,
	DefaultLoadingManager,
	type InstancedMesh,
	Matrix4,
	type MeshStandardMaterial,
	Quaternion,
	Vector3,
} from "three";
import { fbm } from "../../years/2026/terrain";
import { barkMaterial, leafMaterial } from "../../years/2026/Vegetation";
import { plantCards, texturesLoaded, treeCard, treeParts } from "../cards";
import { gltfLoader } from "../loading";
import {
	cameraStage,
	hallHeight,
	SNOW_LINE,
	sando,
	sandoLength,
	TRAIN,
	valleyWidth,
} from "./layout";
import { random } from "./shared";

/**
 * The forest that clothes every slope of the valley, far from the camera: thousands of the line's own pine,
 * as cards (components/cards.ts), so the far woods look like the near ones at four triangles a tree.
 */

const PINE = "pine_1";
const PINE_TINT = "#4f6f4a";

/** Item counts of each season: their avenues stay open. */
export function Woods({ counts }: { counts: number[] }) {
	const renderer = useThree((state) => state.gl);
	const [mesh, setMesh] = useState<InstancedMesh>();
	const spots = useMemo(() => {
		const rand = random(31);
		const avenues = counts.map((n, i) => sando(i, sandoLength(n)));
		const cameras = [1, 2, 3].map((stage) => cameraStage(stage).position);
		const spots: Matrix4[] = [];
		const m = new Matrix4();
		const turn = new Quaternion();
		const up = new Vector3(0, 1, 0);
		for (let n = 0; n < 9000 && spots.length < 4000; n++) {
			const d = 30 + rand() * 500;
			const x = TRAIN.x + (rand() - 0.5) * 640;
			const z = -d;
			const lateral = Math.abs(x - TRAIN.x);
			const width = valleyWidth(d);
			if (lateral < Math.min(30, width * 0.9)) continue;
			const y = hallHeight(x, z);
			const slope =
				Math.hypot(
					hallHeight(x + 1, z) - hallHeight(x - 1, z),
					hallHeight(x, z + 1) - hallHeight(x, z - 1),
				) / 2;
			if (y > SNOW_LINE - 12 || slope > 1.4) continue;
			// Thick on the slopes, in clumps on the valley floor.
			const onSlope = lateral > width * 0.85;
			if (fbm(x * 0.018, z * 0.018, 3) < (onSlope ? 0.32 : 0.55)) continue;
			// The detailed trees own the near ground of every stop and the avenues.
			if (cameras.some(([cx, , cz]) => Math.hypot(x - cx, z - cz) < 70))
				continue;
			const nearAvenue = avenues.some(({ entrance, shrine }) => {
				const [ax, az] = entrance;
				const [bx, bz] = shrine;
				const t = Math.max(
					0,
					Math.min(
						1,
						((x - ax) * (bx - ax) + (z - az) * (bz - az)) /
							((bx - ax) ** 2 + (bz - az) ** 2),
					),
				);
				return Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) < 16;
			});
			if (nearAvenue) continue;
			const size = 0.6 + rand() * 0.5;
			turn.setFromAxisAngle(up, rand() * Math.PI * 2);
			m.compose(
				new Vector3(x, y - 0.3, z),
				turn,
				new Vector3(size, size * (0.9 + rand() * 0.4), size),
			);
			spots.push(m.clone());
		}
		return spots;
	}, [counts]);

	useEffect(() => {
		let cancelled = false;
		// load() rather than loadAsync(): the scene stays in its loading state until the pine is planted.
		gltfLoader().load("/models/2026/trees.glb", async (gltf) => {
			DefaultLoadingManager.itemStart("woods cards");
			gltf.scene.updateMatrixWorld(true);
			const parts: [string, MeshStandardMaterial][] = [
				["branches", barkMaterial("pine")],
				["leaves", leafMaterial("pine", PINE_TINT)],
			];
			await texturesLoaded(parts.map(([, material]) => material));
			if (cancelled) return DefaultLoadingManager.itemEnd("woods cards");
			const mesh = plantCards(
				treeCard(renderer, treeParts(gltf.scene, PINE, parts)),
				spots,
			);
			const shade = random(43);
			const tint = new Color();
			spots.forEach((_, i) => {
				mesh.setColorAt(i, tint.setScalar(0.8 + shade() * 0.25));
			});
			setMesh(mesh);
			DefaultLoadingManager.itemEnd("woods cards");
		});
		return () => {
			cancelled = true;
		};
	}, [renderer, spots]);
	return mesh ? <primitive object={mesh} /> : null;
}
