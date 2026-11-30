// =========================================================
//  games.js · Biblioteca conectada a la API pública de GitHub
// =========================================================

export const GITHUB_USER = 'masdiu9965';

const API_URL = `https://api.github.com/users/${GITHUB_USER}/repos`;
const CACHE_KEY = 'masdiu-launcher-repos-v1';
const CACHE_TTL = 10 * 60 * 1000; // 10 min (la API sin token permite 60 peticiones/hora)

// Juegos que se controlan con teclado y mouse
const KEYBOARD_GAMES = new Set(['arcade', 'futbol-3d', 'futbol-pixeleado']);

// Nombres que nunca deben aparecer (el propio launcher)
const LAUNCHER_NAMES = new Set([
  'arcade-launcher',
  'arcade-launcher-3d',
  'masdiu-arcade-launcher',
  'masdiu-launcher',
  'launcher',
  `${GITHUB_USER}.github.io`
]);

// Respaldo por si GitHub no responde (repos con Pages al 30/11/2026)
const FALLBACK_REPOS = [
  'arcade', 'boxeo-3d', 'corte-neon-3D', 'delantero-virtual', 'Futbol-3D',
  'Futbol-pixeleado', 'Particulas-3D', 'particulas-3d-interactivas', 'portero-virtual'
].map((name) => ({ name, has_pages: true, description: null, pushed_at: null }));

// Icono según palabras del nombre (gana la primera coincidencia)
const ICONS = [
  [/portero/i, '🧤'],
  [/delantero/i, '🥅'],
  [/futbol|fútbol|soccer/i, '⚽'],
  [/boxeo|box/i, '🥊'],
  [/corte|ninja|espada/i, '⚔️'],
  [/particula|partícula/i, '✨'],
  [/kaiju|monstruo|dino/i, '🦖'],
  [/kinect|sport|deporte/i, '🏆'],
  [/carrera|race|auto/i, '🏎️'],
  [/arcade/i, '🕹️']
];

/** Nombre del repo donde está publicado el launcher (si corre en GitHub Pages). */
function ownRepoName() {
  if (location.hostname.toLowerCase() !== `${GITHUB_USER}.github.io`) return '';
  const first = location.pathname.split('/').filter(Boolean)[0] || '';
  return first.includes('.html') ? '' : decodeURIComponent(first).toLowerCase();
}

function prettyTitle(name) {
  return name
    .replace(/[-_]+/g, ' ')
    .replace(/\b3d\b/gi, '3D')
    .replace(/(^|\s)(\p{L})/gu, (_, space, letter) => space + letter.toUpperCase());
}

/** Color estable derivado del nombre, para el brillo neón de cada tarjeta. */
function hueFor(name) {
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)) % 360;
  return hash;
}

function toGame(repo) {
  const isKeyboard = KEYBOARD_GAMES.has(repo.name.toLowerCase());
  const match = ICONS.find(([pattern]) => pattern.test(repo.name));
  return {
    name: repo.name,
    title: prettyTitle(repo.name),
    description: repo.description || (isKeyboard
      ? 'Prepara el teclado y el mouse.'
      : 'Colócate frente a la cámara y juega moviéndote.'),
    control: isKeyboard ? 'keyboard' : 'camera',
    controlLabel: isKeyboard ? '🎮 Teclado / Mouse' : '📷 Cámara / Movimiento',
    icon: match ? match[1] : '🎯',
    hue: hueFor(repo.name),
    pushedAt: repo.pushed_at || '',
    url: `https://${GITHUB_USER}.github.io/${repo.name}/`
  };
}

function buildLibrary(repos) {
  const own = ownRepoName();
  return repos
    .filter((repo) => {
      const name = repo.name.toLowerCase();
      return repo.has_pages === true && name !== own && !LAUNCHER_NAMES.has(name);
    })
    .map(toGame)
    // Los actualizados más recientemente van primero
    .sort((a, b) => b.pushedAt.localeCompare(a.pushedAt) || a.title.localeCompare(b.title));
}

function readCache() {
  try {
    const data = JSON.parse(localStorage.getItem(CACHE_KEY));
    return data && Array.isArray(data.repos) ? data : null;
  } catch {
    return null;
  }
}

function writeCache(repos) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ time: Date.now(), repos }));
  } catch {
    /* almacenamiento bloqueado o lleno: se continúa sin caché */
  }
}

async function fetchAllRepos() {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(`${API_URL}?per_page=100&page=${page}`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`GitHub respondió ${response.status}`);
      const batch = await response.json();
      if (!Array.isArray(batch)) throw new Error('Respuesta inesperada de GitHub');
      // Solo se guarda lo necesario
      for (const { name, has_pages, description, pushed_at } of batch) {
        all.push({ name, has_pages, description, pushed_at });
      }
      if (batch.length < 100) break;
    } finally {
      clearTimeout(timeout);
    }
  }
  return all;
}

/**
 * Devuelve { games, source } donde source es 'api', 'cache' o 'respaldo'.
 * Con force = true ignora la caché vigente.
 */
export async function loadGames({ force = false } = {}) {
  const cache = readCache();

  if (!force && cache && Date.now() - cache.time < CACHE_TTL) {
    return { games: buildLibrary(cache.repos), source: 'cache' };
  }

  try {
    const repos = await fetchAllRepos();
    writeCache(repos);
    return { games: buildLibrary(repos), source: 'api' };
  } catch (error) {
    console.warn('No se pudo consultar GitHub:', error);
    if (cache) return { games: buildLibrary(cache.repos), source: 'cache' };
    return { games: buildLibrary(FALLBACK_REPOS), source: 'respaldo' };
  }
}
