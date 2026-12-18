/* MOKO — інтерактивна 3D-модель для першого екрана (Three.js з CDN).
 *
 * • Модель: глянцева «квітка-подушка» з 10 пелюстками та намальованим обличчям (очі й усмішка
 *   лягають точно на поверхню). Надута форма при наведенні — morph target тієї ж геометрії.
 * • Освітлення: власне PMREM-оточення в кольорах бренду (без зовнішніх HDR-файлів).
 * • Рух: левітація, «дихання» пелюсток, стеження за курсором, моргання; наведення — квітка
 *   надувається й ширше усміхається; клік/тап/Enter — підстрибує, повертається на одну пелюстку,
 *   робить «^^» очима й дає м’який імпульс фіолетового світла.
 * • Продуктивність: рендер лише коли сцена видима, обмеження devicePixelRatio, один WebGL-контекст
 *   на весь сайт (полотно переноситься між переходами сторінок).
 * • prefers-reduced-motion: без левітації й відскоків — статичний кадр, реакції миттєві.
 * • Немає WebGL або CDN недоступний — лишається пласка SVG-квітка з розмітки.
 */
(function () {
  "use strict";

  /* Офіційний ES-модуль Three.js (у пакеті 0.187 немає .min-збірки). Друга адреса — запасний CDN. */
  const THREE_VERSION = "0.187.0";
  const THREE_URLS = [
    `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build/three.module.js`,
    `https://unpkg.com/three@${THREE_VERSION}/build/three.module.js`,
  ];
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const fineMQ = matchMedia("(hover: hover) and (pointer: fine)");

  let loading = null;
  let engine = null;
  let broken = false;

  function supportsWebGL() {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch {
      return false;
    }
  }
  async function importFirst(urls) {
    let lastError;
    for (const url of urls) {
      try {
        return await import(url);
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  }
  const load = () =>
    loading ||
    (loading = importFirst(THREE_URLS).catch((err) => {
      loading = null; // дозволимо повторну спробу при наступному відкритті головної
      throw err;
    }));

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- геометрія: «квітка-подушка» з обличчям ---------- */
  const LOBES = 10; // кількість пелюсток
  const PUFF_BASE = 0.15; // глибина пелюсток у спокої
  const PUFF_HOVER = 0.22; // «надувається» при наведенні

  /* Деформуємо одиничну сферу: контур — пелюстки, перед і зад — сплющені, як надута подушка.
     Біля центру лиця модуляція згасає, тож обличчя лежить на гладкій поверхні. */
  function bloomPositions(src, puff) {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      const c = Math.cos((LOBES * Math.atan2(y, x)) / 2);
      const lobe = Math.pow(Math.sqrt(c * c + 0.01), 0.6); // 1 — центр пелюстки, ~0 — складка між ними
      const r = Math.hypot(x, y);
      const k = r < 0.3 ? 0 : r > 0.97 ? 1 : ((r - 0.3) / 0.67) ** 2 * (3 - 2 * ((r - 0.3) / 0.67)); // smoothstep: пелюстки лише по краю
      const d = puff * (lobe - 0.55) * k;
      const sxy = 1.18 * (1 + d);
      out[i] = x * sxy;
      out[i + 1] = y * sxy;
      out[i + 2] = z * 0.62 * (1 + d * 2.2) * (1 + 0.1 * (1 - r)); // пелюстки товщі за складки, лице трохи опукле
    }
    return out;
  }

  /* Нормалі вздовж шва сфери й на полюсах усереднюємо, щоб не було видимої лінії. */
  function seamlessNormals(THREE, geo, W, H) {
    geo.computeVertexNormals();
    const n = geo.attributes.normal.array;
    const v = new THREE.Vector3();
    const avg = (ids) => {
      v.set(0, 0, 0);
      ids.forEach((i) => v.add({ x: n[i * 3], y: n[i * 3 + 1], z: n[i * 3 + 2] }));
      v.normalize();
      ids.forEach((i) => v.toArray(n, i * 3));
    };
    const row = (iy) => Array.from({ length: W + 1 }, (_, ix) => iy * (W + 1) + ix);
    for (let iy = 1; iy < H; iy++) avg([iy * (W + 1), iy * (W + 1) + W]);
    avg(row(0));
    avg(row(H));
    return geo.attributes.normal;
  }

  function bloomGeometry(THREE, hq) {
    const W = hq ? 180 : 110, H = hq ? 130 : 80;
    const sphere = new THREE.SphereGeometry(1, W, H);
    const base = sphere.attributes.position.array;
    const make = (puff) => {
      const g = sphere.clone();
      g.setAttribute("position", new THREE.BufferAttribute(bloomPositions(base, puff), 3));
      return { pos: g.attributes.position, nor: seamlessNormals(THREE, g, W, H) };
    };
    const calm = make(PUFF_BASE), puffed = make(PUFF_HOVER);
    sphere.setAttribute("position", calm.pos);
    sphere.setAttribute("normal", calm.nor);
    sphere.morphAttributes.position = [puffed.pos];
    sphere.morphAttributes.normal = [puffed.nor];
    sphere.computeBoundingSphere();
    return sphere;
  }

  /* Обличчя: точки «проєктуємо» на передню поверхню променями, щоб рот і очі лягали точно на неї. */
  function surfaceProbe(THREE, mesh) {
    const ray = new THREE.Raycaster();
    const from = new THREE.Vector3(), dir = new THREE.Vector3(0, 0, -1);
    mesh.updateMatrixWorld(true);
    return (x, y) => {
      ray.set(from.set(x, y, 5), dir);
      const hit = ray.intersectObject(mesh, false)[0];
      return hit ? { point: hit.point.clone(), normal: hit.face.normal.clone() } : { point: new THREE.Vector3(x, y, 0.7), normal: new THREE.Vector3(0, 0, 1) };
    };
  }

  function mouthPath(k) {
    // k = 0 — усмішка як на референсі (трохи навскіс), 1 — ширша
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * 2 - 1;
      pts.push([-0.04 + (0.42 + 0.06 * k) * t, -0.35 - 0.05 * k + (0.31 + 0.1 * k) * t * t - 0.045 * t]);
    }
    return pts;
  }

  function faceGeometry(THREE, probe, hq) {
    const R = 0.046;
    const build = (k) => {
      const pts = mouthPath(k).map(([x, y]) => {
        const h = probe(x, y);
        return h.point.addScaledVector(h.normal, -R * 0.25);
      });
      return new THREE.CatmullRomCurve3(pts);
    };
    const tube = (curve) => new THREE.TubeGeometry(curve, hq ? 96 : 60, R, hq ? 14 : 10, false);
    const calm = build(0), wide = build(1);
    const g = tube(calm);
    const g2 = tube(wide);
    g.morphAttributes.position = [g2.attributes.position];
    g.morphAttributes.normal = [g2.attributes.normal];
    g2.dispose();
    const ends = [
      [calm.getPoint(0), wide.getPoint(0)],
      [calm.getPoint(1), wide.getPoint(1)],
    ];
    return { mouth: g, ends, radius: R };
  }

  /* Студійне оточення в кольорах бренду: градієнтний купол + «софтбокси». */
  function environment(THREE, renderer) {
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color("#e4e5ff") },
          mid: { value: new THREE.Color("#6c72d9") },
          bot: { value: new THREE.Color("#1d2170") },
        },
        vertexShader:
          "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader:
          "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vDir;" +
          "void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.7)) : mix(mid, bot, pow(-h, 0.6)); gl_FragColor = vec4(c, 1.0); }",
      }),
    );
    env.add(dome);
    const panel = (w, h, hex, power, x, y, z) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }),
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    panel(8, 4, "#ffffff", 5, -5, 7, 8); // ключовий софтбокс зверху зліва
    panel(5, 7, "#b79bff", 3.4, 9, 1, 2); // фіолетовий контровий праворуч
    panel(4, 8, "#ffffff", 1.6, -9, -1, -3); // тонкий кант зліва
    panel(10, 3, "#8d93ff", 1.3, 0, -8, 4); // відбите світло знизу
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(env, 0.035);
    pmrem.dispose();
    env.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    return rt;
  }

  function shadowTexture(THREE) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(128, 32, 0, 128, 32, 128);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.45, "rgba(255,255,255,.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.setTransform(1, 0, 0, 0.25, 0, 24);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /* ---------- рушій ---------- */
  function createEngine(THREE) {
    const coarse = !fineMQ.matches;
    const hq = !coarse && (navigator.hardwareConcurrency || 4) >= 4;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "default" });
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    const canvas = renderer.domElement;
    canvas.className = "smile-canvas";
    canvas.setAttribute("aria-hidden", "true");

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    const envRT = environment(THREE, renderer);
    scene.environment = envRT.texture;

    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(-3, 4.5, 6);
    scene.add(key);
    const glow = new THREE.PointLight(0xa780ff, 0, 0, 2);
    glow.position.set(0, -0.2, 2.4);
    scene.add(glow);

    const material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#6670ff"),
      roughness: 0.17,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      iridescence: hq ? 0.18 : 0,
      iridescenceIOR: 1.3,
      sheen: hq ? 0.55 : 0,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color("#b3b8ff"),
      envMapIntensity: 1.4,
      emissive: new THREE.Color("#8b6bff"),
      emissiveIntensity: 0,
    });
    const ink = new THREE.MeshStandardMaterial({ color: new THREE.Color("#0b0c16"), roughness: 0.62, metalness: 0, envMapIntensity: 0.4 });

    const rig = new THREE.Group(); // поворот за курсором + паралакс
    const body = new THREE.Group(); // левітація, відскок, «сплющування»
    scene.add(rig);
    rig.add(body);

    const bloom = new THREE.Mesh(bloomGeometry(THREE, hq), material);
    bloom.morphTargetInfluences = [0];
    body.add(bloom);

    // обличчя будуємо по поверхні «квітки»
    const probe = surfaceProbe(THREE, bloom);
    const face = new THREE.Group();
    body.add(face);
    const faceParts = faceGeometry(THREE, probe, hq);
    const mouth = new THREE.Mesh(faceParts.mouth, ink);
    mouth.morphTargetInfluences = [0];
    const capGeo = new THREE.SphereGeometry(faceParts.radius, 16, 12);
    const caps = faceParts.ends.map(() => new THREE.Mesh(capGeo, ink));
    face.add(mouth, ...caps);

    const eyeGeo = new THREE.SphereGeometry(1, hq ? 32 : 20, hq ? 20 : 14);
    const eyeBase = [
      [-0.21, 0.2, -0.07],
      [0.22, 0.17, -0.06],
    ].map(([x, y, tilt]) => {
      const h = probe(x, y);
      return { pos: h.point.addScaledVector(h.normal, -0.012), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.normal), tilt };
    });
    const eyes = eyeBase.map((e) => {
      const pivot = new THREE.Group();
      pivot.position.copy(e.pos);
      pivot.quaternion.copy(e.q);
      const m = new THREE.Mesh(eyeGeo, ink);
      m.scale.set(0.074, 0.172, 0.045);
      m.rotation.z = e.tilt;
      pivot.add(m);
      face.add(pivot);
      return m;
    });
    const [eyeL, eyeR] = eyes;

    const shadowTex = shadowTexture(THREE);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.9, 0.75),
      new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x141766, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    shadow.position.set(0, -1.62, -0.6);
    scene.add(shadow);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hitTargets = [bloom];

    /* стан анімації */
    const S = {
      t: 0,
      target: { x: 0, y: 0 },
      look: { x: 0, y: 0 },
      hover: 0,
      hoverTarget: 0,
      focus: 0,
      grin: 0,
      boostUntil: 0,
      bounce: 0, bounceV: 0,
      squash: 0, squashV: 0,
      wobble: 0, wobbleV: 0,
      spin: 0, spinV: 0, spinTarget: 0,
      intro: 0.55, introV: 0,
      pulse: 0,
      blinkAt: 2.2, blinkT: -1,
      squintUntil: 0,
      needsRay: false, rayX: 0, rayY: 0,
    };

    let stage = null, ro = null, io = null, raf = 0, last = 0, visible = false, size = { w: 1, h: 1 };
    let reduced = reduceMQ.matches;
    let touchTimer = 0;

    function fit() {
      const r = stage.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      if (w === size.w && h === size.h) return;
      size = { w, h };
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // вміщуємо модель (з урахуванням широкої усмішки й відскоку) у будь-яке співвідношення сторін
      const halfW = 1.6, halfH = 1.78, centerY = -0.08, margin = 1.06;
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max((halfH * margin) / tan, (halfW * margin) / (tan * camera.aspect));
      camera.position.set(0, centerY, dist);
      camera.lookAt(0, centerY, 0);
      camera.updateProjectionMatrix();
      requestFrame();
    }

    function spring(value, velocity, target, k, d, dt) {
      const a = -k * (value - target) - d * velocity;
      velocity += a * dt;
      return [value + velocity * dt, velocity];
    }
    const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

    function update(dt) {
      S.t += dt;
      const t = S.t;
      const motion = !reduced;

      if (S.needsRay) {
        S.needsRay = false;
        ndc.set(S.rayX, S.rayY);
        raycaster.setFromCamera(ndc, camera);
        S.hoverTarget = raycaster.intersectObjects(hitTargets, false).length ? 1 : 0;
        stage && stage.classList.toggle("is-hot", S.hoverTarget === 1);
      }

      // погляд за курсором
      const lk = motion ? 5 : 1e3;
      S.look.x = damp(S.look.x, S.target.x, lk, dt);
      S.look.y = damp(S.look.y, S.target.y, lk, dt);

      // ширша усмішка: наведення, фокус або щойно клікнули
      const wantGrin = Math.max(S.hoverTarget, S.focus, t < S.boostUntil ? 1 : 0);
      S.grin = motion ? damp(S.grin, wantGrin, 8, dt) : wantGrin;
      S.hover = motion ? damp(S.hover, Math.max(S.hoverTarget, S.focus), 6, dt) : Math.max(S.hoverTarget, S.focus);
      // пелюстки «дихають» і надуваються при наведенні, рот ширшає
      const breathe = motion ? (Math.sin(t * 1.7) * 0.5 + 0.5) * 0.18 : 0;
      bloom.morphTargetInfluences[0] = Math.min(1, S.grin * 0.85 + breathe + S.pulse * 0.4);
      mouth.morphTargetInfluences[0] = S.grin;
      faceParts.ends.forEach(([a, b], i) => caps[i].position.lerpVectors(a, b, S.grin));

      // пружини: вступ, відскок, сплющування, похитування
      if (motion) {
        [S.intro, S.introV] = spring(S.intro, S.introV, 1, 55, 9, dt);
        [S.bounce, S.bounceV] = spring(S.bounce, S.bounceV, 0, 70, 7.5, dt);
        [S.squash, S.squashV] = spring(S.squash, S.squashV, 0, 160, 10, dt);
        [S.wobble, S.wobbleV] = spring(S.wobble, S.wobbleV, 0, 50, 5, dt);
        [S.spin, S.spinV] = spring(S.spin, S.spinV, S.spinTarget, 38, 7.5, dt);
      } else {
        S.intro = 1;
        S.bounce = S.squash = S.wobble = 0;
      }

      const bob = motion ? Math.sin(t * 1.15) * 0.085 : 0;
      const sway = motion ? Math.sin(t * 0.55) * 0.07 : 0;
      rig.rotation.set(S.look.y * 0.32, S.look.x * 0.5 + sway, 0);
      rig.position.set(S.look.x * 0.14, -S.look.y * 0.08, 0);
      body.position.y = bob + S.bounce;
      body.rotation.z = (motion ? Math.sin(t * 0.8) * 0.035 : 0) + S.wobble;
      bloom.rotation.z = S.spin + (motion ? t * 0.06 : 0); // пелюстки повільно обертаються під обличчям
      const s = S.intro * (1 + S.hover * 0.035);
      body.scale.set(s * (1 - S.squash * 0.5), s * (1 + S.squash), s * (1 - S.squash * 0.5));

      // обличчя трохи «дивиться» за курсором, очі моргають і роблять «^^»
      face.position.set(S.look.x * 0.045, -S.look.y * 0.035 + S.grin * 0.015, 0);
      let blink = 1;
      if (motion) {
        if (S.blinkT < 0 && t > S.blinkAt) S.blinkT = 0;
        if (S.blinkT >= 0) {
          S.blinkT += dt / 0.17;
          blink = 1 - Math.sin(Math.min(1, S.blinkT) * Math.PI) * 0.9;
          if (S.blinkT >= 1) {
            S.blinkT = -1;
            S.blinkAt = t + (Math.random() < 0.18 ? 0.25 : 2.4 + Math.random() * 3.6);
          }
        }
      }
      const squint = t < S.squintUntil ? 0.3 : 1 - S.grin * 0.12;
      const eyeY = 0.172 * Math.min(blink, squint);
      eyeL.scale.y = eyeR.scale.y = motion ? damp(eyeL.scale.y, eyeY, 18, dt) : eyeY;

      // світловий імпульс
      S.pulse = S.pulse * Math.exp(-dt * 2.6);
      glow.intensity = S.pulse * 16;
      material.emissiveIntensity = S.pulse * 0.32;

      // тінь «дихає» разом із висотою
      const h = body.position.y;
      shadow.position.x = rig.position.x;
      shadow.scale.setScalar(1 - h * 0.35);
      shadow.material.opacity = clamp(0.5 - h * 0.45, 0.15, 0.6);
    }

    function frame(now) {
      raf = 0;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      update(dt);
      renderer.render(scene, camera);
      if (stage && !stage.classList.contains("is-3d")) stage.classList.add("is-3d");
      const settling = S.pulse > 0.01 || Math.abs(S.bounceV) > 0.01;
      if (visible && (!reduced || settling)) raf = requestAnimationFrame(frame);
      else last = 0;
    }
    function requestFrame() {
      if (!raf && stage) raf = requestAnimationFrame(frame);
    }
    function stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
    }

    function react() {
      S.pulse = 1;
      S.boostUntil = S.t + 1.1;
      S.squintUntil = S.t + 0.55;
      if (!reduced) {
        S.bounceV += 3.1;
        S.squashV -= 2.4;
        S.wobbleV += (Math.random() < 0.5 ? -1 : 1) * 1.6;
        S.spinTarget += (Math.PI * 2) / LOBES; // повертаємось рівно на одну пелюстку
      }
      requestFrame();
    }

    /* ---------- події ---------- */
    function toLocal(e) {
      const r = stage.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * 2 - 1,
        y: -(((e.clientY - r.top) / r.height) * 2 - 1),
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
      };
    }
    function onWindowMove(e) {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      const l = toLocal(e);
      S.target.x = clamp((e.clientX - l.cx) / (window.innerWidth * 0.5), -1, 1);
      S.target.y = clamp((e.clientY - l.cy) / (window.innerHeight * 0.5), -1, 1);
      S.needsRay = true;
      S.rayX = l.x;
      S.rayY = l.y;
      if (reduced) requestFrame();
    }
    function onWindowLeave() {
      S.target.x = S.target.y = 0;
      S.hoverTarget = 0;
      stage && stage.classList.remove("is-hot");
      requestFrame();
    }
    function onStageTouch(e) {
      if (e.pointerType === "mouse") return;
      const l = toLocal(e);
      S.target.x = clamp(l.x, -1, 1);
      S.target.y = clamp(-l.y, -1, 1);
      clearTimeout(touchTimer);
      touchTimer = setTimeout(() => {
        S.target.x = S.target.y = 0;
        requestFrame();
      }, 1400);
      requestFrame();
    }
    const onClick = () => react();
    function onKey(e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        react();
      }
    }
    const onFocus = () => {
      S.focus = stage.matches(":focus-visible") ? 1 : 0;
      requestFrame();
    };
    const onBlur = () => {
      S.focus = 0;
      requestFrame();
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else if (visible) requestFrame();
    };
    const onReduced = () => {
      reduced = reduceMQ.matches;
      requestFrame();
    };
    function onLost(e) {
      e.preventDefault();
      stop();
      broken = true;
      if (stage) {
        stage.classList.remove("is-3d"); // плавно повертаємо SVG-усмішку
        stage.classList.add("is-static");
      }
    }
    canvas.addEventListener("webglcontextlost", onLost);

    function attach(el) {
      if (stage) detach();
      stage = el;
      stage.prepend(canvas);
      size = { w: 0, h: 0 };
      S.intro = reduced ? 1 : 0.55;
      S.introV = 0;
      ro = new ResizeObserver(fit);
      ro.observe(stage);
      io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) requestFrame();
        else stop();
      });
      io.observe(stage);
      window.addEventListener("pointermove", onWindowMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onWindowLeave);
      stage.addEventListener("pointerdown", onStageTouch);
      stage.addEventListener("pointermove", onStageTouch, { passive: true });
      stage.addEventListener("click", onClick);
      stage.addEventListener("keydown", onKey);
      stage.addEventListener("focus", onFocus);
      stage.addEventListener("blur", onBlur);
      document.addEventListener("visibilitychange", onVisibility);
      reduceMQ.addEventListener("change", onReduced);
      fit();
    }

    function detach() {
      stop();
      if (!stage) return;
      ro && ro.disconnect();
      io && io.disconnect();
      window.removeEventListener("pointermove", onWindowMove);
      document.documentElement.removeEventListener("pointerleave", onWindowLeave);
      stage.removeEventListener("pointerdown", onStageTouch);
      stage.removeEventListener("pointermove", onStageTouch);
      stage.removeEventListener("click", onClick);
      stage.removeEventListener("keydown", onKey);
      stage.removeEventListener("focus", onFocus);
      stage.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      reduceMQ.removeEventListener("change", onReduced);
      clearTimeout(touchTimer);
      canvas.remove();
      stage = null;
      visible = false;
    }

    return {
      attach,
      detach,
      react,
      get stage() {
        return stage;
      },
      /* для тестів і налагодження */
      debug: { S, renderer, scene, camera, update, render: () => renderer.render(scene, camera) },
    };
  }

  function mount(stage) {
    let alive = true;
    const handle = {
      destroy() {
        alive = false;
        if (engine && engine.stage === stage) engine.detach();
      },
    };
    if (broken || !supportsWebGL()) {
      stage.classList.add("is-static");
      return handle;
    }
    stage.classList.add("is-loading");
    load()
      .then((THREE) => {
        if (!alive) return;
        if (!engine) engine = createEngine(THREE);
        engine.attach(stage);
        stage.classList.remove("is-loading");
      })
      .catch((err) => {
        console.warn("MOKO: 3D-усмішку не завантажено, показуємо SVG.", err);
        stage.classList.remove("is-loading");
        stage.classList.add("is-static");
      });
    return handle;
  }

  window.MOKO = window.MOKO || {};
  window.MOKO.hero3d = {
    mount,
    preload() {
      if (supportsWebGL()) load().catch(() => {});
    },
    get engine() {
      return engine;
    },
  };
})();
