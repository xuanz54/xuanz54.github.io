(() => {
  'use strict';

  const scene = document.querySelector('.scene');
  const canvas = scene.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(pointer: fine)');
  const tau = Math.PI * 2;
  const palette = ['#a73876', '#ff4d79', '#ff9ab5', '#ffd9a0', '#fff2f5', '#c9a7ff'];
  const starField = document.createElement('canvas');
  const stars = starField.getContext('2d');
  const sparks = [];
  const ripples = [];
  let width, height, centerX, centerY, radius, ratio, frameInterval;
  let tilt = 0;
  let pitch = 0;
  let pointerX = 0;
  let pointerY = 0;
  let pointerActive = false;
  let finger = null;
  let time = 0;
  let tap = 0;
  let nextBurst = 2.1;
  let sequence = 0;
  let request = 0;
  let lastFrame = 0;

  function heartAt(angle) {
    const x = Math.sin(angle) ** 3;
    const y = (13 * Math.cos(angle) - 5 * Math.cos(2 * angle) -
      2 * Math.cos(3 * angle) - Math.cos(4 * angle) + 2.5) / 16;
    return {x, y};
  }

  // Resample by distance so the top and tip don't collect all the bright points.
  const outline = [];
  let length = 0;
  for (let i = 0; i <= 480; i++) {
    const point = heartAt(i / 480 * tau);
    const previous = outline[i - 1];
    if (previous) length += Math.hypot(point.x - previous.x, point.y - previous.y);
    outline.push({...point, length});
  }

  function pointAlongHeart(distance) {
    let start = 0;
    let end = outline.length - 1;
    while (end - start > 1) {
      const mid = (start + end) >> 1;
      if (outline[mid].length < distance) start = mid;
      else end = mid;
    }
    const a = outline[start];
    const b = outline[end];
    const fraction = (distance - a.length) / (b.length - a.length);
    return {x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction};
  }

  function createHeart(count) {
    return Array.from({length: count}, (_, i) => {
      const phase = i / count;
      const point = pointAlongHeart(length * (i + Math.random()) / count);
      const edge = Math.random() < 0.38;
      const fill = edge ? 0.91 + Math.random() * 0.09 : Math.sqrt(Math.random()) * 0.98;
      const depth = (Math.random() * 2 - 1) * (0.12 + 0.32 * Math.sqrt(1 - fill * fill));
      const glint = Math.random();
      let color = point.x < 0 ? 1 : 2;
      if (glint < 0.17) color = 0;
      else if (glint > 0.96) color = 4;
      else if (glint > 0.88) color = 3;
      return {
        x: point.x * fill, y: point.y * fill, z: depth,
        phase, color, edge, shiftX: 0, shiftY: 0, dx: 0, dy: 0,
        size: (edge ? 0.85 : 0.68) + Math.random() ** 3 * 2.1,
      };
    }).sort((a, b) => a.z - b.z);
  }

  const heart = createHeart(finePointer.matches ? 2450 : 1560);
  const dots = palette.map(color => {
    const image = document.createElement('canvas');
    image.width = image.height = 32;
    const art = image.getContext('2d');
    const glow = art.createRadialGradient(16, 16, 0, 16, 16, 16);
    glow.addColorStop(0, '#fff2f5');
    glow.addColorStop(0.23, color);
    glow.addColorStop(0.47, `${color}a8`);
    glow.addColorStop(1, `${color}00`);
    art.fillStyle = glow;
    art.fillRect(0, 0, 32, 32);
    return image;
  });

  function dot(color, x, y, size, alpha) {
    ctx.globalAlpha = Math.min(alpha, 1);
    ctx.drawImage(dots[color], x - size / 2, y - size / 2, size, size);
  }

  function paintStars() {
    stars.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.min(310, Math.round(width * height / 2850));
    for (let i = 0; i < count; i++) {
      const x = Math.random() * width;
      const y = Math.random() * height;
      const bright = Math.random() > 0.95;
      const size = bright ? 5 + Math.random() * 4 : 0.9 + Math.random() ** 2 * 3;
      stars.globalAlpha = bright ? 0.7 : 0.12 + Math.random() * 0.58;
      stars.drawImage(dots[i % 4 === 0 ? 2 : 5], x - size / 2, y - size / 2, size, size);
      if (bright) {
        stars.globalAlpha = 0.28;
        stars.fillStyle = '#ffd9ee';
        stars.fillRect(x - size * 0.55, y - 0.35, size * 1.1, 0.7);
        stars.fillRect(x - 0.35, y - size * 0.55, 0.7, size * 1.1);
      }
    }
  }

  function measure() {
    const bounds = scene.getBoundingClientRect();
    width = bounds.width;
    height = bounds.height;
    ratio = Math.min(devicePixelRatio || 1, finePointer.matches ? 2 : 1.65,
      Math.sqrt(3000000 / Math.max(1, width * height)));
    frameInterval = finePointer.matches ? 1000 / 60 : 1000 / 36;
    centerX = width / 2;
    centerY = height * 0.49;
    radius = Math.min(width * 0.345, height * 0.305, 470);
    canvas.width = starField.width = Math.max(1, Math.round(width * ratio));
    canvas.height = starField.height = Math.max(1, Math.round(height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    paintStars();
    sparks.length = 0;
    ripples.length = 0;
    render();
  }

  function drawOrbit(front) {
    const angle = -0.24;
    const rx = radius * 1.38;
    const ry = radius * 0.39;
    ctx.save();
    ctx.translate(centerX, centerY + radius * 0.14);
    ctx.rotate(angle);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = front ? '#ff9ab542' : '#c9a7ff38';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, front ? 0 : Math.PI, front ? Math.PI : tau);
    ctx.stroke();
    for (let i = 0; i < 2; i++) {
      const head = (0.55 + i * Math.PI + time * 0.74) % tau;
      for (let j = 17; j >= 0; j--) {
        const a = (head - j * 0.019 + tau) % tau;
        if ((a < Math.PI) !== front) continue;
        const light = 1 - j / 18;
        dot(i ? 2 : 3, rx * Math.cos(a), ry * Math.sin(a),
          2 + light * (j === 0 ? 13 : 5), light * (front ? 0.85 : 0.56));
      }
    }
    ctx.restore();
  }

  function drawHeart(elapsed) {
    const yaw = Math.sin(time * 0.54) * 0.24 + tilt;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const beat = 1 + Math.sin(time * 2.5) * 0.025 + tap * 0.105;
    const entrance = 1 - Math.exp(-time * 4) * 0.11;
    const scale = radius * beat * entrance;
    const cursorX = centerX * (1 + pointerX);
    const cursorY = height * 0.5 * (1 + pointerY);
    const reach = radius * 0.46;
    const step = Math.min(elapsed * 60, 2);
    const damping = 0.86 ** step;
    for (const point of heart) {
      const x = point.x * cy + point.z * sy;
      const z = point.z * cy - point.x * sy;
      const y = point.y * cp - z * sp;
      const depth = 1 / (1 - z * 0.22);
      const wave = Math.max(0, Math.cos((point.phase - time * 0.16) * tau)) ** 7;
      const alpha = (point.edge ? 0.64 : 0.46) + depth * 0.16 + wave * 0.22;
      const color = point.edge && wave > 0.86 ? 3 : point.color;
      const screenX = centerX + x * scale * depth;
      const screenY = centerY - y * scale * depth;
      if (step) {
        let pushX = 0;
        let pushY = 0;
        if (pointerActive) {
          const dx = screenX + point.shiftX - cursorX;
          const dy = screenY + point.shiftY - cursorY;
          const distance2 = dx * dx + dy * dy;
          if (distance2 < reach * reach) {
            const distance = Math.sqrt(distance2) + 0.001;
            const push = (1 - distance / reach) * reach * 0.067;
            pushX = dx / distance * push;
            pushY = dy / distance * push;
          }
        }
        point.dx = (point.dx + (pushX - point.shiftX * 0.036) * step) * damping;
        point.dy = (point.dy + (pushY - point.shiftY * 0.036) * step) * damping;
        point.shiftX += point.dx * step;
        point.shiftY += point.dy * step;
      }
      dot(color, screenX + (motion.matches ? 0 : point.shiftX), screenY + (motion.matches ? 0 : point.shiftY),
        (2 + point.size * 2.6) * depth, alpha);
    }
  }

  function burst(x, y, heartShape) {
    const count = heartShape ? 76 : 58;
    const distance = Math.min(radius * 0.63, 150);
    for (let i = 0; i < count; i++) {
      const angle = tau * (i + Math.random()) / count;
      const point = heartShape ? pointAlongHeart(length * i / count) :
        {x: Math.cos(angle), y: Math.sin(angle)};
      const spread = heartShape ? 0.88 + Math.random() * 0.15 : 0.34 + Math.random() * 0.8;
      sparks.push({
        x, y, vx: point.x * distance * spread, vy: -point.y * distance * spread,
        age: 0, duration: 0.92 + Math.random() * 0.62,
        color: i % 7 === 0 ? 4 : i % 3 === 0 ? 3 : 2,
      });
    }
    ripples.push({x, y, age: 0});
    if (sparks.length > 520) sparks.splice(0, sparks.length - 520);
    if (ripples.length > 8) ripples.shift();
  }

  function drawBursts() {
    for (const ripple of ripples) {
      const phase = Math.min(ripple.age / 0.8, 1);
      ctx.globalAlpha = (1 - phase) ** 2 * 0.65;
      ctx.strokeStyle = '#ffd9a0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, 3 + radius * 0.48 * phase, 0, tau);
      ctx.stroke();
      dot(3, ripple.x, ripple.y, 8 + 28 * phase, (1 - phase) ** 4);
    }
    for (const spark of sparks) {
      const progress = spark.age / spark.duration;
      const travel = 1 - Math.exp(-spark.age * 3.6);
      const trail = 1 - Math.exp(-Math.max(0, spark.age - 0.055) * 3.6);
      const fall = 26 * spark.age ** 2;
      const x = spark.x + spark.vx * travel;
      const y = spark.y + spark.vy * travel + fall;
      const alpha = (1 - progress) ** 1.4;
      ctx.globalAlpha = alpha * 0.6;
      ctx.strokeStyle = palette[spark.color];
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(spark.x + spark.vx * trail, spark.y + spark.vy * trail + fall);
      ctx.lineTo(x, y);
      ctx.stroke();
      dot(spark.color, x, y, 3 + 5 * alpha, alpha);
    }
  }

  function render(elapsed = 0) {
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    ctx.drawImage(starField, 0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    drawOrbit(false);
    drawHeart(elapsed);
    drawOrbit(true);
    drawBursts();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function animate(now) {
    request = requestAnimationFrame(animate);
    if (!lastFrame) lastFrame = now;
    const elapsed = now - lastFrame;
    if (elapsed < frameInterval - 1) return;
    const delta = Math.min(elapsed / 1000, 0.06);
    lastFrame = now;
    time += delta;
    const ease = 1 - Math.exp(-7 * delta);
    tilt += (pointerX * 0.36 - tilt) * ease;
    pitch += (pointerY * 0.2 - pitch) * ease;
    tap *= Math.exp(-4.6 * delta);

    for (let i = sparks.length - 1; i >= 0; i--) {
      sparks[i].age += delta;
      if (sparks[i].age >= sparks[i].duration) sparks.splice(i, 1);
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].age += delta;
      if (ripples[i].age >= 0.8) ripples.splice(i, 1);
    }
    if (time >= nextBurst) {
      const side = sequence++ % 2 ? 1 : -1;
      const x = centerX + side * Math.min(width * 0.31, radius * 1.68);
      const y = centerY + (side === 1 ? 0.76 : -1) * radius;
      burst(x, y, side === -1);
      nextBurst = time + 4.2;
    }
    render(delta);
  }

  function syncMotion() {
    cancelAnimationFrame(request);
    lastFrame = 0;
    if (document.hidden) return;
    if (motion.matches) {
      tilt = pitch = tap = 0;
      sparks.length = 0;
      ripples.length = 0;
      render();
    } else request = requestAnimationFrame(animate);
  }

  function followPointer(event) {
    pointerX = event.clientX / width * 2 - 1;
    pointerY = event.clientY / height * 2 - 1;
    pointerActive = true;
  }
  function resetPointer() {
    pointerX = pointerY = 0;
    pointerActive = false;
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' || event.pointerId === finger) followPointer(event);
  });
  canvas.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') resetPointer();
  });
  canvas.addEventListener('pointerdown', event => {
    if (motion.matches || !event.isPrimary || event.button !== 0) return;
    followPointer(event);
    if (event.pointerType !== 'mouse') {
      finger = event.pointerId;
      canvas.setPointerCapture(finger);
    }
    tap = 1;
    burst(event.clientX, event.clientY, true);
  });
  function endTouch(event) {
    if (event.pointerId !== finger) return;
    finger = null;
    resetPointer();
  }
  canvas.addEventListener('pointerup', endTouch);
  canvas.addEventListener('pointercancel', endTouch);
  measure();
  scene.querySelector('.still-heart').hidden = true;
  syncMotion();
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(scene);
  else addEventListener('resize', measure);
  document.addEventListener('visibilitychange', syncMotion);
  if (motion.addEventListener) motion.addEventListener('change', syncMotion);
  else motion.addListener(syncMotion);
})();
