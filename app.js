// =========================================================
//  app.js · Consola, sonido, fondo 3D y control por mano
// =========================================================
import { loadGames } from './games.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const $ = (id) => document.getElementById(id);

const ui = {
  bg: $('bg'),
  clock: $('clock'),
  sound: $('btn-sound'),
  refresh: $('btn-refresh'),
  fullscreen: $('btn-fullscreen'),
  camButton: $('btn-camera'),
  badge: $('hero-badge'),
  title: $('hero-title'),
  desc: $('hero-desc'),
  play: $('btn-play'),
  prev: $('btn-prev'),
  next: $('btn-next'),
  viewport: $('viewport'),
  track: $('track'),
  counter: $('counter'),
  status: $('status'),
  camPanel: $('cam-panel'),
  video: $('cam'),
  overlay: $('cam-overlay'),
  camStatus: $('cam-status'),
  cursor: $('hand-cursor'),
  ring: $('ring'),
  player: $('player'),
  back: $('btn-back'),
  loader: $('loader'),
  loaderText: $('loader-text'),
  frame: $('game-frame')
};

const state = {
  games: [],
  index: 0,
  inGame: false,
  wantsCamera: false // preferencia del usuario; sobrevive al abrir un juego
};

// =========================================================
//  SONIDO (Web Audio API)
// =========================================================
const sound = (() => {
  let ctx = null;
  let enabled = true;
  let suspendTimer = 0;

  function ensure() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, { to = freq, delay = 0, length = 0.1, type = 'sine', volume = 0.12 } = {}) {
    if (!enabled) return;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    const start = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  return {
    unlock: ensure,
    toggle() {
      enabled = !enabled;
      return enabled;
    },
    move(direction) {
      tone(direction > 0 ? 520 : 440, { to: direction > 0 ? 760 : 320, length: 0.09, type: 'triangle' });
    },
    launch() {
      [392, 523, 659, 1047].forEach((f, i) =>
        tone(f, { delay: i * 0.08, length: 0.28, type: 'triangle', volume: 0.14 }));
      tone(110, { to: 880, length: 0.5, type: 'sawtooth', volume: 0.05 });
    },
    back() {
      tone(700, { to: 220, length: 0.22, type: 'triangle' });
    },
    ready() {
      tone(660, { length: 0.1 });
      tone(990, { delay: 0.1, length: 0.16 });
    },
    sleep(ms = 900) {
      clearTimeout(suspendTimer);
      suspendTimer = setTimeout(() => ctx?.suspend().catch(() => {}), ms);
    },
    wake() {
      clearTimeout(suspendTimer);
      ensure();
    }
  };
})();

// =========================================================
//  FONDO THREE.JS (ligero: 30 FPS, sin antialias, sin luces)
// =========================================================
const background = (() => {
  const FRAME_MS = 1000 / 30;
  let renderer, scene, camera, stars, grid, shapes;
  let raf = 0;
  let last = 0;
  let time = 0;
  let wanted = false;
  let ready = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resize() {
    if (!ready) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Resolución interna limitada a ~1280 px de ancho
    renderer.setPixelRatio(Math.min(1, 1280 / Math.max(w, 1)));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  async function init() {
    try {
      const THREE = await import(THREE_URL);
      renderer = new THREE.WebGLRenderer({
        canvas: ui.bg,
        alpha: true,
        antialias: false,
        stencil: false,
        powerPreference: 'low-power'
      });
      scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x060818, 12, 46);
      camera = new THREE.PerspectiveCamera(60, 1, 0.1, 80);
      camera.position.set(0, 1.5, 10);

      // Campo de estrellas
      const COUNT = 420;
      const positions = new Float32Array(COUNT * 3);
      for (let i = 0; i < COUNT; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 50;
        positions[i * 3 + 1] = (Math.random() - 0.3) * 24;
        positions[i * 3 + 2] = (Math.random() - 0.8) * 36;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      stars = new THREE.Points(geometry, new THREE.PointsMaterial({
        color: 0x8fdcff, size: 0.09, transparent: true, opacity: 0.85
      }));
      scene.add(stars);

      // Suelo de rejilla neón
      grid = new THREE.GridHelper(90, 45, 0x8b5cff, 0x2a2f7a);
      grid.position.y = -5;
      scene.add(grid);

      // Figuras flotantes en alambre
      shapes = new THREE.Group();
      [
        [new THREE.IcosahedronGeometry(2.2, 0), 0x29e7ff, -11, 3, -8],
        [new THREE.TorusGeometry(1.7, 0.45, 8, 24), 0xff3fa4, 11, 1, -6],
        [new THREE.OctahedronGeometry(1.4, 0), 0x8b5cff, 7, 6, -12]
      ].forEach(([geo, color, x, y, z]) => {
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          color, wireframe: true, transparent: true, opacity: 0.35
        }));
        mesh.position.set(x, y, z);
        shapes.add(mesh);
      });
      scene.add(shapes);

      ui.bg.addEventListener('webglcontextlost', (e) => { e.preventDefault(); halt(); });
      ui.bg.addEventListener('webglcontextrestored', () => { if (wanted) start(); });

      ready = true;
      resize();
      if (wanted) start();
    } catch (error) {
      console.warn('Fondo 3D no disponible; se usa el fondo CSS.', error);
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const delta = now - last;
    if (delta < FRAME_MS - 1) return;
    last = now;
    const dt = Math.min(delta, 100) / 1000;
    time += dt;

    stars.rotation.y = Math.sin(time * 0.05) * 0.25;
    grid.position.z = (time * 1.2) % 2; // desplazamiento continuo (celda = 2)
    shapes.children.forEach((mesh, i) => {
      mesh.rotation.x += dt * (0.15 + i * 0.05);
      mesh.rotation.y += dt * (0.22 - i * 0.04);
    });
    renderer.render(scene, camera);
  }

  function halt() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function start() {
    wanted = true;
    if (!ready || raf || reducedMotion) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    wanted = false;
    halt();
  }

  return { init, start, pause, resize };
})();

// =========================================================
//  CONTROL POR MANO (MediaPipe HandLandmarker)
// =========================================================
const hands = (() => {
  const DETECT_MS = 66;          // ~15 detecciones por segundo
  const HOLD_MS = 1200;          // palma quieta para lanzar
  const SWIPE_WINDOW = 350;
  const SWIPE_DISTANCE = 0.17;   // fracción del ancho de la imagen
  const SWIPE_COOLDOWN = 700;
  const RETURN_LOCK = 1300;      // ignora el regreso de la mano tras deslizar
  const STILL_RADIUS = 0.045;
  const RING_LENGTH = 169.65;

  let landmarker = null;
  let stream = null;
  let timer = 0;
  let session = 0;               // invalida arranques que quedaron a medias
  let running = false;

  let trail = [];
  let anchor = null;
  let held = 0;
  let lastSeen = 0;
  let lockedUntil = 0;
  let lastSwipe = { direction: 0, time: 0 };
  let armed = false;             // exige cerrar o retirar la mano antes de lanzar
  let lastVideoTime = -1;

  function setStatus(text) {
    if (ui.camStatus.textContent !== text) ui.camStatus.textContent = text;
  }

  function setProgress(p) {
    ui.ring.style.strokeDashoffset = String(RING_LENGTH * (1 - p));
  }

  function resetHold() {
    anchor = null;
    held = 0;
    setProgress(0);
  }

  function resetGesture() {
    trail = [];
    resetHold();
  }

  async function createLandmarker() {
    const { FilesetResolver, HandLandmarker } = await import(`${VISION_URL}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${VISION_URL}/wasm`);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.5
    });
    try {
      return await HandLandmarker.createFromOptions(files, options('GPU'));
    } catch (error) {
      console.warn('GPU no disponible para MediaPipe; usando CPU.', error);
      return HandLandmarker.createFromOptions(files, options('CPU'));
    }
  }

  async function start() {
    if (running) return;
    running = true;
    const mine = ++session;
    const stale = () => mine !== session;

    ui.camPanel.hidden = false;
    setStatus('Pidiendo permiso de cámara…');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador necesita HTTPS o localhost para usar la cámara');
      }
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' }
      });
      if (stale()) { media.getTracks().forEach((t) => t.stop()); return; }
      stream = media;
      media.getVideoTracks()[0].addEventListener('ended', () => {
        if (!stale()) fail('La cámara se desconectó');
      });
      ui.video.srcObject = media;
      await ui.video.play();
      if (stale()) return;

      setStatus('Cargando detector de manos…');
      const created = await createLandmarker();
      if (stale()) { created.close(); return; }
      landmarker = created;

      resetGesture();
      armed = false;
      lastVideoTime = -1;
      lastSeen = performance.now();
      setStatus('Muestra tu mano');
      sound.ready();
      loop(mine);
    } catch (error) {
      if (stale()) return;
      console.error(error);
      const messages = {
        NotAllowedError: 'Permiso de cámara denegado',
        NotFoundError: 'No se encontró ninguna cámara',
        NotReadableError: 'Otra aplicación está usando la cámara'
      };
      fail(messages[error.name] || 'No se pudo iniciar el control por mano');
    }
  }

  function fail(message) {
    stop();
    state.wantsCamera = false;
    updateCameraButton();
    ui.status.textContent = `⚠️ ${message}`;
  }

  /** Apaga la webcam y libera el modelo por completo. */
  function stop() {
    session++;
    running = false;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    ui.video.pause();
    ui.video.srcObject = null;
    try { landmarker?.close(); } catch (error) { console.warn(error); }
    landmarker = null;
    resetGesture();
    ui.overlay.getContext('2d').clearRect(0, 0, ui.overlay.width, ui.overlay.height);
    ui.camPanel.hidden = true;
    ui.cursor.hidden = true;
  }

  function loop(mine) {
    if (mine !== session) return;
    const started = performance.now();
    if (ui.video.readyState >= 2 && ui.video.currentTime !== lastVideoTime) {
      lastVideoTime = ui.video.currentTime;
      try {
        const result = landmarker.detectForVideo(ui.video, started);
        process(result.landmarks?.[0], started);
      } catch (error) {
        console.error(error);
        fail('El detector de manos se detuvo');
        return;
      }
    }
    // process() puede haber lanzado un juego y apagado la cámara
    if (mine !== session) return;
    timer = setTimeout(() => loop(mine), Math.max(15, DETECT_MS - (performance.now() - started)));
  }

  function isOpenPalm(points) {
    const wrist = points[0];
    const dist = (p) => Math.hypot(p.x - wrist.x, (p.y - wrist.y) * 0.75);
    // Índice, medio, anular y meñique extendidos (punta más lejos que la articulación)
    return [[8, 6], [12, 10], [16, 14], [20, 18]]
      .every(([tip, joint]) => dist(points[tip]) > dist(points[joint]) * 1.12);
  }

  function draw(points, open) {
    const g = ui.overlay.getContext('2d');
    g.clearRect(0, 0, ui.overlay.width, ui.overlay.height);
    if (!points) return;
    g.fillStyle = open ? '#4dffb0' : '#ff3fa4';
    for (const p of points) {
      g.beginPath();
      g.arc(p.x * ui.overlay.width, p.y * ui.overlay.height, 4, 0, Math.PI * 2);
      g.fill();
    }
  }

  function process(points, now) {
    const delta = Math.min(now - lastSeen, 150);

    if (!points) {
      draw(null);
      // Tolera parpadeos breves del detector
      if (now - lastSeen > 300) {
        resetGesture();
        armed = true;
        ui.cursor.hidden = true;
        setStatus('Muestra tu mano');
      }
      return;
    }
    lastSeen = now;

    const open = isOpenPalm(points);
    draw(points, open);

    const palm = [0, 5, 9, 13, 17].reduce(
      (sum, i) => ({ x: sum.x + points[i].x / 5, y: sum.y + points[i].y / 5 }),
      { x: 0, y: 0 });
    const x = 1 - palm.x; // espejo: coincide con lo que ve el jugador
    const y = palm.y;

    ui.cursor.hidden = false;
    ui.cursor.style.transform = `translate(${x * window.innerWidth}px, ${y * window.innerHeight}px)`;

    if (!open) {
      armed = true;
      resetGesture();
      setStatus('Abre la palma');
      return;
    }

    // ---- Deslizamiento ----
    trail.push({ x, y, t: now });
    trail = trail.filter((p) => now - p.t <= SWIPE_WINDOW);
    const dx = x - trail[0].x;
    const dy = y - trail[0].y;

    if (now >= lockedUntil && Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.4) {
      // Mano hacia la izquierda = siguiente juego (como en un celular)
      const direction = dx < 0 ? 1 : -1;
      const isReturn = direction === -lastSwipe.direction && now - lastSwipe.time < RETURN_LOCK;
      resetGesture();
      if (!isReturn) {
        lastSwipe = { direction, time: now };
        lockedUntil = now + SWIPE_COOLDOWN;
        move(direction);
        setStatus(direction > 0 ? 'Siguiente ➡' : '⬅ Anterior');
      }
      return;
    }

    // ---- Mantener para jugar ----
    if (now < lockedUntil) return;
    if (!armed) {
      setStatus('Cierra el puño para armar');
      return;
    }
    if (!anchor || Math.hypot(x - anchor.x, y - anchor.y) > STILL_RADIUS) {
      anchor = { x, y };
      held = 0;
      setProgress(0);
      setStatus('Desliza o mantén quieta');
      return;
    }
    held += delta;
    setProgress(Math.min(held / HOLD_MS, 1));
    setStatus('Mantén para jugar…');
    if (held >= HOLD_MS) {
      armed = false;
      resetHold();
      launch();
    }
  }

  return { start, stop };
})();

// =========================================================
//  CARRUSEL
// =========================================================
function center() {
  const card = ui.track.children[state.index];
  if (!card) {
    ui.track.style.transform = 'none';
    return;
  }
  const offset = ui.viewport.clientWidth / 2 - (card.offsetLeft + card.offsetWidth / 2);
  ui.track.style.transform = `translateX(${offset}px)`;
}

function select(index, { silent = false } = {}) {
  const total = state.games.length;
  if (!total) return;
  const next = Math.max(0, Math.min(index, total - 1));
  const direction = Math.sign(next - state.index);
  state.index = next;
  const game = state.games[next];

  [...ui.track.children].forEach((card, i) => {
    const active = i === next;
    card.classList.toggle('selected', active);
    card.setAttribute('aria-current', String(active));
    card.tabIndex = active ? 0 : -1;
  });

  ui.badge.textContent = game.controlLabel;
  ui.badge.className = `badge ${game.control}`;
  ui.title.textContent = game.title;
  ui.desc.textContent = game.description;
  ui.counter.textContent = `${next + 1} / ${total}`;
  ui.prev.disabled = next === 0;
  ui.next.disabled = next === total - 1;
  center();
  if (!silent && direction) sound.move(direction);
}

function move(step) {
  select(state.index + step);
}

function createCard(game, i) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'card';
  card.setAttribute('role', 'listitem');
  card.style.setProperty('--hue', game.hue);
  card.style.animationDelay = `${Math.min(i, 8) * 60}ms`;
  card.dataset.name = game.name;

  const badge = document.createElement('span');
  badge.className = `badge ${game.control}`;
  badge.textContent = game.controlLabel;

  const icon = document.createElement('span');
  icon.className = 'card-icon';
  icon.textContent = game.icon;
  icon.setAttribute('aria-hidden', 'true');

  const footer = document.createElement('span');
  footer.style.width = '100%';
  const title = document.createElement('span');
  title.className = 'card-title';
  title.style.display = 'block';
  title.textContent = game.title;
  footer.append(title);

  card.append(badge, icon, footer);
  card.addEventListener('click', () => {
    select(i);
    launch();
  });
  card.addEventListener('focus', () => {
    // Solo con teclado (Tab): con el mouse, mover la tarjeta antes del clic lo estropearía
    if (card.matches(':focus-visible')) select(i);
  });
  return card;
}

async function refreshLibrary(force = false) {
  const current = state.games[state.index]?.name;
  ui.refresh.disabled = true;
  ui.status.textContent = 'Sincronizando con GitHub…';

  try {
    const { games, source } = await loadGames({ force });
    state.games = games;
    ui.track.replaceChildren(...games.map(createCard));
    ui.play.disabled = games.length === 0;

    if (!games.length) {
      ui.badge.textContent = 'Biblioteca vacía';
      ui.badge.className = 'badge';
      ui.title.textContent = 'No hay juegos publicados';
      ui.desc.textContent = 'Activa GitHub Pages en tus repositorios y pulsa Actualizar.';
      ui.counter.textContent = '0 / 0';
      ui.prev.disabled = ui.next.disabled = true;
      center();
    } else {
      state.index = Math.max(0, games.findIndex((g) => g.name === current));
      select(state.index, { silent: true });
    }

    ui.status.textContent = {
      api: '● Conectado a GitHub',
      cache: '● Biblioteca guardada',
      respaldo: '⚠️ GitHub no respondió: lista de respaldo'
    }[source];
  } catch (error) {
    console.error(error);
    ui.status.textContent = '⚠️ Error al cargar los juegos';
  } finally {
    ui.refresh.disabled = false;
  }
}

// =========================================================
//  FLUJO DE CONSOLA: abrir y cerrar juegos
// =========================================================
let loaderTimer = 0;
let clockTimer = 0;

/** Sustituye el iframe por uno nuevo: destruye el juego anterior sin ensuciar el historial. */
function replaceFrame(url) {
  const fresh = ui.frame.cloneNode(false);
  fresh.removeAttribute('src');
  if (url) {
    fresh.src = url;
    fresh.addEventListener('load', () => {
      if (ui.frame !== fresh) return;
      clearTimeout(loaderTimer);
      ui.loader.hidden = true;
      fresh.focus();
      try { fresh.contentWindow.focus(); } catch { /* origen distinto en pruebas locales */ }
    });
  }
  ui.frame.replaceWith(fresh);
  ui.frame = fresh;
}

function suspendConsole() {
  hands.stop();        // 1º: libera la webcam antes de que el juego la pida
  background.pause();
  clearInterval(clockTimer);
}

function resumeConsole() {
  background.resize();
  background.start();
  startClock();
  if (state.wantsCamera) hands.start();
}

function launch() {
  const game = state.games[state.index];
  if (!game || state.inGame) return;
  state.inGame = true;

  sound.wake();
  sound.launch();
  suspendConsole();

  document.body.classList.add('in-game');
  ui.player.hidden = false;
  ui.loader.hidden = false;
  ui.loaderText.textContent = `Iniciando ${game.title}…`;
  replaceFrame(game.url);
  ui.frame.title = game.title;

  // Si el evento load tarda demasiado, se muestra el juego de todos modos
  loaderTimer = setTimeout(() => { ui.loader.hidden = true; }, 12000);
  sound.sleep();
}

function closeGame() {
  if (!state.inGame) return;
  state.inGame = false;
  clearTimeout(loaderTimer);

  if (document.fullscreenElement && document.fullscreenElement !== document.documentElement) {
    document.exitFullscreen().catch(() => {});
  }
  replaceFrame(null); // cierra el juego (y con él su cámara y audio)
  ui.player.hidden = true;
  document.body.classList.remove('in-game');

  sound.wake();
  sound.back();
  resumeConsole();
  center();
  ui.track.children[state.index]?.focus({ preventScroll: true });
}

// =========================================================
//  EVENTOS
// =========================================================
function updateCameraButton() {
  ui.camButton.setAttribute('aria-pressed', String(state.wantsCamera));
  ui.camButton.textContent = state.wantsCamera ? '✋ Mano activada' : '✋ Activar mano';
}

function startClock() {
  const tick = () => {
    ui.clock.textContent = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  };
  clearInterval(clockTimer);
  tick();
  clockTimer = setInterval(tick, 15000);
}

ui.play.addEventListener('click', launch);
ui.back.addEventListener('click', closeGame);
ui.prev.addEventListener('click', () => move(-1));
ui.next.addEventListener('click', () => move(1));
ui.refresh.addEventListener('click', () => refreshLibrary(true));

ui.sound.addEventListener('click', () => {
  const on = sound.toggle();
  ui.sound.textContent = on ? '🔊 Sonido' : '🔇 Silencio';
  ui.sound.setAttribute('aria-pressed', String(on));
  if (on) { sound.unlock(); sound.ready(); }
});

ui.fullscreen.addEventListener('click', () => {
  const action = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  action?.catch(() => { ui.status.textContent = '⚠️ Pantalla completa no disponible'; });
});

ui.camButton.addEventListener('click', () => {
  state.wantsCamera = !state.wantsCamera;
  updateCameraButton();
  if (state.wantsCamera) {
    sound.unlock();
    hands.start();
  } else {
    hands.stop();
  }
});

window.addEventListener('keydown', (event) => {
  if (state.inGame || event.altKey || event.ctrlKey || event.metaKey) return;
  const onOtherButton = event.target.closest?.('button:not(.card)');

  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    sound.unlock();
    move(event.key === 'ArrowRight' ? 1 : -1);
    ui.track.children[state.index]?.focus({ preventScroll: true });
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    select(event.key === 'Home' ? 0 : state.games.length - 1);
  } else if ((event.key === 'Enter' || event.key === ' ') && !onOtherButton) {
    event.preventDefault(); // evita un segundo "click" sobre la tarjeta enfocada
    if (!event.repeat) launch();
  }
});

let lastWheel = 0;
ui.viewport.addEventListener('wheel', (event) => {
  event.preventDefault();
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (Math.abs(delta) < 8 || performance.now() - lastWheel < 220) return;
  lastWheel = performance.now();
  move(Math.sign(delta));
}, { passive: false });

// El navegador solo permite audio tras una interacción real
window.addEventListener('pointerdown', () => { if (!state.inGame) sound.unlock(); });

window.addEventListener('resize', () => {
  if (state.inGame) return;
  background.resize();
  center();
});

// Pestaña oculta: todo en reposo
document.addEventListener('visibilitychange', () => {
  if (state.inGame) return;
  if (document.hidden) suspendConsole();
  else resumeConsole();
});

window.addEventListener('pagehide', () => hands.stop());
window.addEventListener('pageshow', (event) => {
  if (event.persisted && !state.inGame) resumeConsole();
});

// =========================================================
//  ARRANQUE
// =========================================================
startClock();
background.start();
background.init();
refreshLibrary();
