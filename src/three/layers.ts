import * as THREE from 'three';

/**
 * Draws an object in a later layer than the pet's world (layer 0). three.js takes the order from
 * the nearest Group, so every Group inside has to carry it.
 */
export function drawAbove(object: THREE.Object3D, layer: number) {
  object.traverse((o) => {
    if ((o as THREE.Group).isGroup) o.renderOrder = layer;
  });
}

/**
 * Put first in the pet's layer: forgets how near the world was, so scenery can never hide the pet.
 * The pet, bowl and food still hide each other correctly.
 */
export function frontLayer() {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  mesh.onBeforeRender = (renderer) => {
    renderer.state.buffers.depth.setMask(true);
    renderer.clearDepth();
  };
  return mesh;
}
