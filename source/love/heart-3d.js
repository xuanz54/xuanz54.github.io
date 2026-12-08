(() => {
  'use strict';

  const stage = document.querySelector('.scene');
  const still = stage.querySelector('.still-heart');
  const fallback = stage.querySelector('canvas');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let renderer;

  function useFallback() {
    if (renderer) {
      renderer.domElement.remove();
      renderer = null;
    }
    fallback.hidden = false;
    const script = document.createElement('script');
    script.src = 'scene.js';
    document.head.append(script);
  }

  function start(THREE, context) {
    const touch = matchMedia('(pointer: coarse)').matches;
    const canvas = context.canvas;
    renderer = new THREE.WebGLRenderer({canvas, context, powerPreference: 'low-power'});
    renderer.setClearColor(0x0a0612);
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0612, 0.016);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 240);
    const center = new THREE.Vector3(0, -0.35, 0);
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1));
    const pointer = new THREE.Vector2();
    const look = new THREE.Vector2();
    const local = new THREE.Vector3();
    let active = false;
    let finger = null;
    let release = 0;
    let nextBurst = 1.7;
    let time = 0;
    let frame = 0;
    let last = 0;
    let tick = 0;

    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 64;
    const ink = sprite.getContext('2d');
    const glow = ink.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(0.28, '#fffe');
    glow.addColorStop(0.55, '#fff5');
    glow.addColorStop(1, '#fff0');
    ink.fillStyle = glow;
    ink.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(sprite);

    function cloud(positions, options, colors) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const points = new THREE.Points(geo, new THREE.PointsMaterial({
        map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexColors: !!colors, ...options,
      }));
      scene.add(points);
      return points;
    }

    const stars = new Float32Array((touch ? 650 : 1400) * 3);
    for (let i = 0; i < stars.length; i += 3) {
      stars[i] = (Math.random() - 0.5) * 155;
      stars[i + 1] = (Math.random() - 0.5) * 140;
      stars[i + 2] = -10 - Math.random() * 62;
    }
    cloud(stars, {size: 0.22, color: 0xbfb0ff, opacity: 0.73});

    function heartAt(t) {
      return [
        16 * Math.sin(t) ** 3,
        13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
      ];
    }

    const base = new Float32Array((touch ? 6500 : 11000) * 3);
    const tint = new Float32Array(base.length);
    const hot = new THREE.Color(0xff5083);
    const pale = new THREE.Color(0xffb8cb);
    const gold = new THREE.Color(0xffd9a0);
    const color = new THREE.Color();
    for (let i = 0; i < base.length; i += 3) {
      const [x, y] = heartAt(Math.random() * Math.PI * 2);
      const fill = Math.random() ** 0.38;
      base[i] = x * 0.36 * fill;
      base[i + 1] = (y + 1) * 0.36 * fill;
      base[i + 2] = (Math.random() - 0.5) * 4.2 * (1 - fill * fill * 0.75) * (1 - Math.abs(x) / 24);
      color.copy(hot).lerp(pale, Math.random() * 0.85);
      if (Math.random() < 0.1) color.copy(gold);
      color.multiplyScalar(0.79 + 0.21 * fill).toArray(tint, i);
    }
    const positions = base.slice();
    const speed = new Float32Array(base.length);
    const heart = cloud(positions, {size: touch ? 0.235 : 0.19}, tint);
    heart.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);

    const sparks = [];
    const rockets = [];
    const capacity = touch ? 2200 : 4300;
    const particles = new Float32Array(capacity * 3);
    const sparkColors = new Float32Array(particles.length);
    const fireworks = cloud(particles, {size: touch ? 0.29 : 0.25}, sparkColors);
    fireworks.frustumCulled = false;
    fireworks.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
    fireworks.geometry.attributes.color.setUsage(THREE.DynamicDrawUsage);
    fireworks.geometry.setDrawRange(0, 0);
    const palette = [0xff648c, 0xffd9a0, 0xff9ab5, 0xc9a7ff, 0xff896a, 0x8fe3ff].map(hex => new THREE.Color(hex));

    function burst(x, y, z, shaped) {
      const count = touch ? 150 : 240;
      const primary = palette[Math.floor(Math.random() * palette.length)];
      for (let i = 0; i < count; i++) {
        const angle = (i + Math.random()) / count * Math.PI * 2;
        const [dx, dy] = shaped ? heartAt(angle) : [16 * Math.cos(angle), 16 * Math.sin(angle)];
        const spread = shaped ? 0.011 : 0.006 + Math.random() * 0.01;
        sparks.push({
          x, y, z, vx: dx * spread, vy: dy * spread, vz: (Math.random() - 0.5) * 0.11,
          life: 1, decay: 0.009 + Math.random() * 0.012, color: i % 4 ? primary : gold,
        });
      }
      if (sparks.length > capacity) sparks.splice(0, sparks.length - capacity);
    }

    function pointAt(z, target) {
      ray.setFromCamera(pointer, camera);
      plane.constant = -z;
      return ray.ray.intersectPlane(plane, target);
    }

    function movePointer(event) {
      const bounds = stage.getBoundingClientRect();
      pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1,
        1 - (event.clientY - bounds.top) / bounds.height * 2);
      active = true;
    }

    function resize() {
      if (!renderer) return;
      const {width, height} = stage.getBoundingClientRect();
      camera.aspect = width / Math.max(1, height);
      // Keep the original desktop framing, but fit the heart's widest beat on phones.
      camera.position.z = Math.max(16, 16 / camera.aspect);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, touch ? 1.65 : 2,
        Math.sqrt(3000000 / Math.max(1, width * height))));
      renderer.setSize(width, height, false);
      camera.lookAt(center);
      renderer.render(scene, camera);
    }

    function simulate() {
      time += 1 / 60;
      const hover = active || time < release;
      const lookX = hover ? pointer.x : 0;
      const lookY = hover ? pointer.y : 0;
      look.x += (lookX - look.x) * 0.06;
      look.y += (lookY - look.y) * 0.06;
      heart.rotation.y += (look.x * 0.6 + Math.sin(time * 0.4) * 0.25 - heart.rotation.y) * 0.05;
      heart.rotation.x += (-look.y * 0.3 - heart.rotation.x) * 0.05;
      camera.position.x += (look.x * 1.4 - camera.position.x) * 0.03;
      camera.position.y += (look.y * 0.9 - camera.position.y) * 0.03;
      camera.lookAt(center);
      camera.updateMatrixWorld();
      heart.updateMatrixWorld();
      const influence = hover && pointAt(0, local);
      if (influence) heart.worldToLocal(local);

      const phase = time % 1.3;
      const beat = 1 + Math.exp(-phase * 9) * 0.09 +
        (phase > 0.28 ? Math.exp(-(phase - 0.28) * 11) * 0.06 : 0);
      const reach = touch ? 2.35 : 2.6;
      for (let i = 0; i < positions.length; i += 3) {
        if (influence) {
          const dx = positions[i] - local.x;
          const dy = positions[i + 1] - local.y;
          const distance2 = dx * dx + dy * dy;
          if (distance2 < reach * reach) {
            const distance = Math.sqrt(distance2) + 0.001;
            const push = (1 - distance / reach) * (touch ? 0.23 : 0.19);
            speed[i] += dx / distance * push;
            speed[i + 1] += dy / distance * push;
            speed[i + 2] += (Math.random() - 0.3) * push * 1.6;
          }
        }
        for (let axis = i; axis < i + 3; axis++) {
          speed[axis] = (speed[axis] + (base[axis] * beat - positions[axis]) * 0.035) * 0.9;
          positions[axis] += speed[axis];
        }
      }
      heart.geometry.attributes.position.needsUpdate = true;

      if (time >= nextBurst) {
        const halfHeight = (camera.position.z + 5) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const x = (Math.random() - 0.5) * camera.aspect * halfHeight * 1.52;
        const target = halfHeight * (0.4 + Math.random() * 0.27);
        rockets.push({x, y: -halfHeight, z: -5, vy: 0, target});
        nextBurst = time + 1.85 + Math.random() * 1.45;
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const rocket = rockets[i];
        rocket.vy = Math.min(rocket.vy + 0.018, 0.65);
        rocket.y += rocket.vy;
        sparks.push({
          x: rocket.x, y: rocket.y, z: rocket.z, vx: (Math.random() - 0.5) * 0.06,
          vy: -0.036, vz: 0, life: 0.85, decay: 0.046, color: gold,
        });
        if (rocket.y >= rocket.target) {
          burst(rocket.x, rocket.y, rocket.z, Math.random() < 0.45);
          rockets.splice(i, 1);
        }
      }

      let alive = 0;
      for (const spark of sparks) {
        spark.life -= spark.decay;
        if (spark.life <= 0) continue;
        spark.vx *= 0.984;
        spark.vy = (spark.vy - 0.002) * 0.984;
        spark.vz *= 0.984;
        const i = alive * 3;
        particles[i] = spark.x += spark.vx;
        particles[i + 1] = spark.y += spark.vy;
        particles[i + 2] = spark.z += spark.vz;
        color.copy(spark.color).multiplyScalar(spark.life ** 1.7).toArray(sparkColors, i);
        sparks[alive++] = spark;
        if (alive === capacity) break;
      }
      sparks.length = alive;
      fireworks.geometry.setDrawRange(0, alive);
      fireworks.geometry.attributes.position.needsUpdate = true;
      fireworks.geometry.attributes.color.needsUpdate = true;
    }

    function animate(now) {
      frame = requestAnimationFrame(animate);
      if (!last) last = now;
      tick += Math.min(now - last, 48);
      last = now;
      const interval = 1000 / 60;
      if (tick < interval - 0.3) return;
      do {
        simulate();
        tick -= interval;
      } while (tick >= interval - 0.3);
      renderer.render(scene, camera);
    }

    function sync() {
      cancelAnimationFrame(frame);
      last = tick = 0;
      if (renderer && !document.hidden) frame = requestAnimationFrame(animate);
    }

    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);
    resize();
    if (context.isContextLost()) throw new Error('WebGL initialization failed');
    still.hidden = true;
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse' || event.pointerId === finger) movePointer(event);
    });
    canvas.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse') active = false;
    });
    canvas.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      movePointer(event);
      if (event.pointerType !== 'mouse') {
        finger = event.pointerId;
        canvas.setPointerCapture(finger);
      }
      if (pointAt(-2, local)) burst(local.x, local.y, local.z, true);
    });
    function endTouch(event) {
      if (event.pointerId !== finger) return;
      finger = null;
      active = false;
      release = time + 0.14;
    }
    canvas.addEventListener('pointerup', endTouch);
    canvas.addEventListener('pointercancel', endTouch);
    const observer = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(stage);
    else addEventListener('resize', resize);
    document.addEventListener('visibilitychange', sync);
    function stop() {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', sync);
      if (observer) observer.disconnect();
      else removeEventListener('resize', resize);
      if (motion.removeEventListener) motion.removeEventListener('change', onMotion);
      else motion.removeListener(onMotion);
      renderer.dispose();
      useFallback();
    }
    function onMotion() {
      if (motion.matches) stop();
    }
    if (motion.addEventListener) motion.addEventListener('change', onMotion);
    else motion.addListener(onMotion);
    canvas.addEventListener('webglcontextlost', stop, {once: true});
    sync();
  }

  const canvas = document.createElement('canvas');
  const options = {antialias: false, powerPreference: 'low-power'};
  const context = motion.matches ? null : canvas.getContext('webgl2', options) || canvas.getContext('webgl', options);
  if (!context) {
    useFallback();
    return;
  }
  const library = document.createElement('script');
  library.src = 'three.min.js';
  library.onload = () => {
    try {
      if (motion.matches) useFallback();
      else start(window.THREE, context);
    } catch (error) {
      useFallback();
    }
  };
  library.onerror = useFallback;
  document.head.append(library);
})();
