import * as T from 'three';

export function seatedReader() {
  const root = new T.Group(),
    head = new T.Group();
  const shape = new T.SphereGeometry(1, 20, 14);
  const fur = new T.MeshStandardMaterial(),
    robe = new T.MeshStandardMaterial({ color: 0x407972 });
  const cream = new T.MeshStandardMaterial({ color: 0xffedcd }),
    ink = new T.MeshStandardMaterial({ color: 0x392520 });
  function part(parent, mat, x, y, z, w, h, d) {
    const mesh = new T.Mesh(shape, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  part(root, robe, 0, 0.226, 0.05, 0.218, 0.33, 0.19);
  part(root, cream, 0, 0.426, 0.11, 0.224, 0.054, 0.18);
  root.add(head);
  head.position.set(0, 0.707, 0.14);
  head.rotation.x = 0.31;
  part(head, fur, 0, 0, 0, 0.28, 0.246, 0.25);
  part(head, cream, 0, -0.069, 0.204, 0.139, 0.092, 0.075);
  part(head, ink, 0, -0.036, 0.274, 0.037, 0.025, 0.021);
  const ears = [],
    patches = [],
    arms = [],
    paws = [];
  for (const q of [-1, 1]) {
    ears.push(part(head, fur, q * 0.18, 0.18, 0, 0.084, 0.091, 0.061));
    patches.push(part(head, ink, q * 0.104, 0.015, 0.217, 0.068, 0.078, 0.019));
    part(head, ink, q * 0.104, 0.012, 0.234, 0.024, 0.031, 0.02);
    part(head, cream, q * 0.104 - 0.006, 0.023, 0.252, 0.008, 0.009, 0.006);
    arms.push(part(root, robe, 0, 0, 0, 0.078, 0.08, 0.24));
    paws.push(part(root, fur, 0, 0, 0, 0.063, 0.054, 0.065));
    part(root, robe, q * 0.108, 0.032, 0.187, 0.097, 0.083, 0.2);
    part(root, fur, q * 0.108, -0.09, 0.341, 0.073, 0.158, 0.074);
  }
  const wool = Array.from({ length: 9 }, (_, i) => {
    const a = (i - 4) * 0.39;
    return part(head, cream, 0.206 * Math.sin(a), 0.078 + 0.14 * Math.cos(a), 0.127, 0.086, 0.085, 0.087);
  });
  const page = new T.PlaneGeometry(1, 1, 18, 2);
  const sheet = new T.Mesh(page, new T.MeshStandardMaterial({ side: T.DoubleSide, color: 0xfff1cd }));
  sheet.frustumCulled = false;
  root.add(sheet);
  const axis = new T.Vector3(0, 0, 1),
    delta = new T.Vector3(),
    shoulder = new T.Vector3();
  let currentAvatar, state;
  function animate(t, index, reduced) {
    if (!root.visible) return;
    const time = t + index * 3.17;
    const phase = !reduced && state === 'reading' ? Math.min(1, (time % 14) / 1.65) : 0;
    const angle = phase * phase * (3 - 2 * phase) * Math.PI;
    const lift = Math.sin(angle);
    head.rotation.x = (state === 'reading' ? 0.22 : 0.07) + 0.045 * lift + 0.012 * Math.sin(time * 2);
    head.rotation.y = -0.13 * lift;
    sheet.visible = phase > 0 && phase < 1;
    if (sheet.visible) {
      // Curl the sheet around the spine of the open book built in timber.js.
      const p = page.attributes.position;
      for (let j = 0; j < p.count; j++) {
        const f = (j % 19) / 18,
          b = angle + 0.48 * lift * (1 - f);
        p.setXYZ(
          j,
          -0.248 * f * Math.cos(b),
          0.357 + f * (0.248 * Math.sin(b) - 0.024),
          0.665 + Math.floor(j / 19) * 0.168,
        );
      }
      p.needsUpdate = true;
      page.computeVertexNormals();
    }
    const reach = Math.sin(Math.PI * phase) ** 0.55;
    for (let i = 0; i < 2; i++) {
      const hand = paws[i],
        arm = arms[i];
      shoulder.set(i ? 0.17 : -0.17, 0.327, 0.155);
      hand.position.set(
        i ? 0.245 + 0.065 * lift : -0.225 + reach * (0.225 - 0.204 * Math.cos(angle)),
        i ? 0.37 : 0.368 + 0.204 * lift,
        0.637 + (i ? 0 : reach * 0.027),
      );
      arm.position.lerpVectors(shoulder, hand.position, 0.5);
      delta.subVectors(hand.position, shoulder);
      arm.scale.z = delta.length() * 0.54;
      arm.quaternion.setFromUnitVectors(axis, delta.normalize());
    }
  }
  return {
    root,
    animate,
    update(seat) {
      const avatar = seat?.avatar;
      if (currentAvatar === avatar && state === seat?.state) return false;
      state = seat?.state;
      currentAvatar = avatar;
      wool.forEach((w) => (w.visible = avatar === 'sheep'));
      root.visible = !!avatar;
      fur.color.set(
        { fox: 0xcc692e, rabbit: 0xffeddc, bear: 0x956041, panda: 0xfff4de, sheep: 0xc19979, dog: 0xc18a56 }[
          avatar
        ] ?? 0xcc692e,
      );
      ears.forEach((ear, i) => {
        const long = avatar === 'rabbit',
          drop = avatar === 'dog';
        ear.material = avatar === 'panda' || drop ? ink : fur;
        ear.position.set(
          (i ? 1 : -1) * (drop ? 0.255 : long ? 0.12 : 0.18),
          drop ? 0 : long ? 0.31 : 0.187,
          0,
        );
        ear.scale.y = long ? 0.215 : drop ? 0.165 : avatar === 'fox' ? 0.126 : 0.092;
        ear.rotation.z = i ? -0.35 : 0.35;
        patches[i].visible = avatar === 'panda';
      });
      return true;
    },
  };
}
