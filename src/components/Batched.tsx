import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
	type BufferGeometry,
	type Group,
	InstancedMesh,
	type Material,
	Matrix4,
	Mesh,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Materials that draw the same, whatever object they belong to. */
const look = (material: Material) =>
	JSON.stringify(material.toJSON(), (key, value) =>
		key === "uuid" || key === "name" || key === "metadata" ? undefined : value,
	);

/**
 * Static decor drawn in a few draw calls: on mount, the meshes inside are merged by look (one draw call
 * per distinct material instead of one per piece). The pieces stay, hidden, so pointer events on them still
 * work. Only for decor that never moves or changes after mount.
 */
export function Batched({ children }: { children: ReactNode }) {
	const group = useRef<Group>(null);
	const [merged, setMerged] = useState<Mesh[]>([]);
	useLayoutEffect(() => {
		const root = group.current;
		if (!root) return;
		root.updateWorldMatrix(true, true);
		const toRoot = new Matrix4().copy(root.matrixWorld).invert();
		type Bucket = {
			material: Material;
			parts: BufferGeometry[];
			pieces: Mesh[];
		};
		const buckets = new Map<string, Bucket>();
		root.traverse((object) => {
			if (!(object instanceof Mesh) || object instanceof InstancedMesh) return;
			if (Array.isArray(object.material) || !object.geometry.index) return;
			const key = look(object.material);
			const bucket: Bucket = buckets.get(key) ?? {
				material: object.material,
				parts: [],
				pieces: [],
			};
			const geometry = object.geometry.clone();
			for (const name of Object.keys(geometry.attributes))
				if (!["position", "normal", "uv"].includes(name))
					geometry.deleteAttribute(name);
			bucket.parts.push(
				geometry.applyMatrix4(
					new Matrix4().multiplyMatrices(toRoot, object.matrixWorld),
				),
			);
			bucket.pieces.push(object);
			buckets.set(key, bucket);
		});
		const meshes = [...buckets.values()].flatMap(
			({ material, parts, pieces }) => {
				const geometry = mergeGeometries(parts);
				for (const part of parts) part.dispose();
				// Pieces that cannot merge (different attributes) keep drawing on their own.
				if (!geometry) return [];
				for (const piece of pieces) piece.visible = false;
				return [new Mesh(geometry, material)];
			},
		);
		setMerged(meshes);
		return () => {
			for (const mesh of meshes) mesh.geometry.dispose();
		};
	}, []);
	return (
		<>
			<group ref={group}>{children}</group>
			{merged.map((mesh) => (
				<primitive key={mesh.uuid} object={mesh} />
			))}
		</>
	);
}
