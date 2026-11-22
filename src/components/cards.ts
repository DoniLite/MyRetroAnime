import {
	Box3,
	type BufferGeometry,
	Color,
	DoubleSide,
	InstancedMesh,
	LinearMipmapLinearFilter,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	type Object3D,
	OrthographicCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	type Texture,
	Vector3,
	type WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Far trees as cards. A detailed tree costs ~8k triangles; a phone can draw a few hundred of them per frame,
 * not the thousands a valley needs. So each tree model is photographed once, from the front, into two
 * pictures (its colours, and which way each leaf faces), and planted far away on two crossed cards: four
 * triangles, lit by the scene's own sun and sky like the real trees around it.
 */

/** The tree's parts: geometry, its node's matrix in the model (it also undoes quantization), material. */
export interface TreePart {
	geometry: BufferGeometry;
	matrix: Matrix4;
	material: MeshStandardMaterial;
}

/** Leaf and bark textures arrive after the model: a photo taken earlier would be blank. */
export const texturesLoaded = (materials: MeshStandardMaterial[]) =>
	new Promise<void>((resolve) => {
		const wait = () =>
			materials.every((m) => !m.map || m.map.image)
				? resolve()
				: requestAnimationFrame(wait);
		wait();
	});

/** Which way the surface faces, packed as a tangent-space normal map; cut out like the leaves. */
const normals = (map: Texture | null, alphaTest: number) =>
	new ShaderMaterial({
		side: DoubleSide,
		uniforms: { map: { value: map }, alphaTest: { value: alphaTest } },
		vertexShader: /* glsl */ `
			varying vec3 vNormal;
			varying vec2 vUv;
			void main() {
				vNormal = normalize(normalMatrix * normal);
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D map;
			uniform float alphaTest;
			varying vec3 vNormal;
			varying vec2 vUv;
			void main() {
				if (alphaTest > 0.0 && texture2D(map, vUv).a < alphaTest) discard;
				vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
				gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
			}
		`,
	});

/** The surface's own colour (times its texture, if `textured`), cut out like the leaves. Linear output. */
const cutout = (
	map: Texture | null,
	alphaTest: number,
	color: Color,
	textured: boolean,
) =>
	new ShaderMaterial({
		side: DoubleSide,
		uniforms: {
			map: { value: map },
			alphaTest: { value: alphaTest },
			color: { value: color },
			textured: { value: textured && map ? 1 : 0 },
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D map;
			uniform float alphaTest, textured;
			uniform vec3 color;
			varying vec2 vUv;
			void main() {
				vec4 texel = texture2D(map, vUv);
				if (alphaTest > 0.0 && texel.a < alphaTest) discard;
				// sRGB maps are decoded by the GPU on read (WebGL 2): texel is already linear.
				vec3 tex = mix(vec3(1.0), texel.rgb, textured);
				gl_FragColor = vec4(color * tex, 1.0);
			}
		`,
	});

/** Photographs a tree into a card geometry and material, to instance like the tree itself. */
export function treeCard(renderer: WebGLRenderer, parts: TreePart[]) {
	const booth = new Scene();
	const place = (
		part: TreePart,
		material: MeshBasicMaterial | ShaderMaterial,
	) => {
		const mesh = new Mesh(part.geometry, material);
		mesh.applyMatrix4(part.matrix);
		return mesh;
	};
	const box = new Box3();
	for (const part of parts)
		box.expandByObject(place(part, new MeshBasicMaterial()));
	const half = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
	const height = box.max.y - box.min.y;
	const camera = new OrthographicCamera(
		-half,
		half,
		box.max.y,
		box.min.y,
		-500,
		500,
	);
	// Sharper on desktop; phones have small screens and little GPU memory to spare.
	const width = matchMedia("(pointer: coarse)").matches ? 256 : 512;
	const target = () => {
		const made = new WebGLRenderTarget(
			width,
			Math.round((width * height) / (2 * half)),
		);
		made.texture.generateMipmaps = true;
		made.texture.minFilter = LinearMipmapLinearFilter;
		return made;
	};
	const shoot = (
		into: WebGLRenderTarget,
		background: Color,
		material: (part: TreePart) => MeshBasicMaterial | ShaderMaterial,
	) => {
		booth.clear();
		const materials = parts.map(material);
		booth.add(
			...parts.map((part, i) => place(part, materials[i] as ShaderMaterial)),
		);
		renderer.setClearColor(background, 0);
		renderer.setRenderTarget(into);
		renderer.clear();
		renderer.render(booth, camera);
		for (const m of materials) m.dispose();
		return into.texture;
	};
	/**
	 * The average colour of the tree in a picture. Far away the GPU blends each texel with its neighbours,
	 * transparent ones included: filled with the tree's own average colour, the gaps between the leaves
	 * never darken (or tint) the far cards.
	 */
	const average = (from: WebGLRenderTarget) => {
		const pixels = new Uint8Array(from.width * from.height * 4);
		renderer.readRenderTargetPixels(
			from,
			0,
			0,
			from.width,
			from.height,
			pixels,
		);
		const sum = [0, 0, 0, 0];
		for (let i = 0; i < pixels.length; i += 4) {
			if ((pixels[i + 3] as number) < 128) continue;
			for (let c = 0; c < 3; c++)
				sum[c] = (sum[c] as number) + (pixels[i + c] as number);
			sum[3] = (sum[3] as number) + 1;
		}
		const n = Math.max(1, sum[3] as number) * 255;
		return new Color(
			(sum[0] as number) / n,
			(sum[1] as number) / n,
			(sum[2] as number) / n,
		);
	};
	const twice = (
		material: (part: TreePart) => MeshBasicMaterial | ShaderMaterial,
	) => {
		const picture = target();
		shoot(picture, new Color(0, 0, 0), material);
		return shoot(picture, average(picture), material);
	};

	const previous = renderer.getRenderTarget();
	const clear = renderer.getClearColor(new Color());
	const alpha = renderer.getClearAlpha();
	const colors = twice(({ material }) =>
		cutout(material.map, material.alphaTest, material.color, true),
	);
	// Light passing through the leaves (leafMaterial's emissive), photographed on its own as on the tree.
	const glow = twice(({ material }) =>
		cutout(
			material.map,
			material.alphaTest,
			material.emissive.clone().multiplyScalar(material.emissiveIntensity),
			false,
		),
	);
	const facing = shoot(target(), new Color(0.5, 0.5, 1), ({ material }) =>
		normals(material.map, material.alphaTest),
	);
	renderer.setRenderTarget(previous);
	renderer.setClearColor(clear, alpha);

	const card = new PlaneGeometry(2 * half, height).translate(
		0,
		box.min.y + height / 2,
		0,
	);
	const geometry = mergeGeometries([card, card.clone().rotateY(Math.PI / 2)]);
	const material = new MeshStandardMaterial({
		map: colors,
		normalMap: facing,
		alphaTest: 0.5,
		side: DoubleSide,
		roughness: 0.85,
		emissive: "#ffffff",
		emissiveMap: glow,
	});
	return { geometry, material };
}

/** A tree model's parts in a loaded glTF scene (`<name>_branches`, `<name>_leaves`), with their materials. */
export function treeParts(
	model: Object3D,
	name: string,
	materials: [part: string, material: MeshStandardMaterial | undefined][],
): TreePart[] {
	return materials.flatMap(([part, material]) => {
		const node = model.getObjectByName(`${name}_${part}`);
		return node instanceof Mesh && material
			? [{ geometry: node.geometry, matrix: node.matrixWorld, material }]
			: [];
	});
}

/** Plants a card at each spot (the same matrices the detailed tree would get). */
export function plantCards(
	card: ReturnType<typeof treeCard>,
	spots: Matrix4[],
) {
	const mesh = new InstancedMesh(card.geometry, card.material, spots.length);
	spots.forEach((spot, i) => {
		mesh.setMatrixAt(i, spot);
	});
	mesh.computeBoundingSphere();
	return mesh;
}

/**
 * One tree model planted at many spots, full near the camera and a card beyond `radius`: call `update` with
 * the camera position each frame. Each part (branches, leaves) is one instanced mesh, the cards another, so
 * a whole valley of one model costs three draw calls whatever the view.
 */
export function lodTrees(
	parts: TreePart[],
	card: ReturnType<typeof treeCard>,
	spots: Matrix4[],
	radius: number,
) {
	const at = spots.map((spot) => new Vector3().setFromMatrixPosition(spot));
	const full = parts.map((part) => {
		const mesh = new InstancedMesh(part.geometry, part.material, spots.length);
		mesh.frustumCulled = false;
		return { mesh, node: part.matrix };
	});
	const cards = new InstancedMesh(card.geometry, card.material, spots.length);
	cards.frustumCulled = false;
	const near = spots.map(() => false);
	const last = new Vector3(Number.POSITIVE_INFINITY, 0, 0);
	const m = new Matrix4();
	const update = (camera: Vector3) => {
		if (last.distanceToSquared(camera) < 4) return;
		last.copy(camera);
		let n = 0;
		let f = 0;
		at.forEach((p, i) => {
			const d = p.distanceTo(camera);
			// A margin either way, so a tree on the edge does not flicker between its two forms.
			near[i] = near[i] ? d < radius + 6 : d < radius;
			const spot = spots[i] as Matrix4;
			if (near[i]) {
				for (const { mesh, node } of full)
					mesh.setMatrixAt(n, m.multiplyMatrices(spot, node));
				n++;
			} else cards.setMatrixAt(f++, spot);
		});
		for (const { mesh } of full) {
			mesh.count = n;
			mesh.instanceMatrix.needsUpdate = true;
		}
		cards.count = f;
		cards.instanceMatrix.needsUpdate = true;
	};
	return { meshes: [...full.map(({ mesh }) => mesh), cards], update };
}
