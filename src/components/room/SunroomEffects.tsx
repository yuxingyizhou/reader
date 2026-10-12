'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Contact shading is important to the miniature look: books, upholstery and
// foliage should feel like objects resting against one another, not flat icons.
export default function SunroomEffects({ lowPower }: { lowPower: boolean }) {
  const { gl, scene, camera, size, invalidate } = useThree();
  const composer = useRef<EffectComposer | null>(null);
  useEffect(() => {
    if (lowPower) return;
    const target = new THREE.WebGLRenderTarget(size.width, size.height, { type: THREE.HalfFloatType, samples: 4 });
    const pipeline = new EffectComposer(gl, target), ao = new SSAOPass(scene, camera, size.width, size.height, 32), output = new OutputPass();
    ao.kernelRadius = 10; ao.minDistance = 0.002; ao.maxDistance = 0.055;
    ao.ssaoMaterial.defines.PERSPECTIVE_CAMERA = 0;
    ao.depthRenderMaterial.defines.PERSPECTIVE_CAMERA = 0;
    pipeline.addPass(new RenderPass(scene, camera)); pipeline.addPass(ao); pipeline.addPass(output);
    pipeline.setPixelRatio(gl.getPixelRatio()); pipeline.setSize(size.width, size.height);
    const autoReset = gl.info.autoReset; gl.info.autoReset = false;
    composer.current = pipeline; invalidate();
    return () => {
      composer.current = null; gl.info.autoReset = autoReset;
      // three 0.186 SSAOPass.dispose omits these two owned resources.
      // Explicitly release them when resizing or switching to low power.
      ao.ssaoMaterial.dispose(); ao.noiseTexture?.dispose();
      ao.dispose(); output.dispose(); pipeline.dispose();
    };
  }, [gl, scene, camera, size.width, size.height, lowPower, invalidate]);
  useFrame((state, delta) => {
    state.gl.info.reset();
    if (composer.current) composer.current.render(delta);
    else state.gl.render(state.scene, state.camera);
  }, 1);
  return null;
}
