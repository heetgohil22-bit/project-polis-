// ─── CONFIGURATION ────────────────────────────────────────────────────────────
const CATS = {
  infrastructure: { label: 'Infrastructure', color: '#2B5B84', bg: '#E6EFF6', text: '#1D3F5E' },
  sanitation: { label: 'Sanitation', color: '#2E7D32', bg: '#E8F5E9', text: '#1B5E20' },
  safety: { label: 'Safety', color: '#C62828', bg: '#FDECEC', text: '#8E1C1C' },
  greenery: { label: 'Greenery', color: '#4D7C0F', bg: '#ECFCCB', text: '#365314' }
};

const QUICK_SYMBOLS = ['🚨', '🚧', '⚡', '💧', '🗑️', '🔥', '🌳', '✅'];

const HQ_LAT = 19.1050;
const HQ_LNG = 72.8500;
const CARTO_API_KEY = 'cb1_5ojk_1_6d7c5a373088f272b7118079';

const STYLE_PRESETS = {
  dark: `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json?key=${CARTO_API_KEY}`,
  street: `https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json?key=${CARTO_API_KEY}`,
  satellite: {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      'base-raster': {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: 'Tiles &copy; Esri'
      }
    },
    layers: [
      {
        id: 'base-raster-layer',
        type: 'raster',
        source: 'base-raster',
        minzoom: 0,
        maxzoom: 22
      }
    ]
  }
};

// ─── STATE ────────────────────────────────────────────────────────────────────
let state = { issues: [] };
let adminToken = localStorage.getItem('polis_admin_token') || null;
let currentFilter = 'ALL';
let radarScope = 'local'; // 'local' (5 km) or 'globe' (global 20,000 km)
let selectedIssueId = null;
let calloutDismissed = false;
let pinMode = false;
let selectedCatForm = 'infrastructure';
let selectedSymbolForm = '🚨';
let pendingCoord = null;
let dragCard = null;
let toastTimer = null;

// Edit modal state
let editSymbolVal = '🚨';
let editResources = [];

// MapLibre Globe & Live Tracking State
let map = null;
let mapLoaded = false;
let activeLayerKey = 'street';
let issueMarkers = [];
let hqMarker = null;
let userGpsMarker = null;
let userLivePos = null;
let gpsWatchId = null;
let hasCenteredOnGps = false;
let dispatchUnitMarker = null;

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function svgEl(tag) {
  return document.createElementNS('http://www.w3.org/2000/svg', tag);
}

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function getReferencePoint() {
  if (userLivePos) {
    return { lat: userLivePos.lat, lng: userLivePos.lng, label: 'YOU' };
  }
  return { lat: HQ_LAT, lng: HQ_LNG, label: 'HQ' };
}

function statusLabel(status) {
  if (status === 'inprogress') return 'In Progress';
  if (status === 'resolved') return 'Resolved';
  return 'Pending';
}

// ─── LIVE SYSTEM CLOCK ────────────────────────────────────────────────────────
function updateClock() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
  const dateStr = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: '2-digit',
    year: 'numeric'
  }).toUpperCase();
  document.getElementById('liveClock').textContent = `${timeStr} • ${dateStr}`;
}
setInterval(updateClock, 1000);
updateClock();

// ─── DIRECTION, BEARING & TIME FORMATTING ─────────────────────────────────────
function calculateDirectionAndDistance(lat2, lng2, ref = getReferencePoint()) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;

  const dLat = toRad(lat2 - ref.lat);
  const dLng = toRad(lng2 - ref.lng);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(ref.lat)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const distanceKmRaw = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceKm = distanceKmRaw >= 100 ? Math.round(distanceKmRaw) : Number(distanceKmRaw.toFixed(1));

  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(ref.lat)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(ref.lat)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  const bearing = Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);

  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const compass = directions[Math.round(bearing / 45) % 8];

  return { compass, bearing, distanceKm, distanceKmRaw, refLabel: ref.label };
}

function formatTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getResolutionDurationMins(raisedIso, resolvedIso) {
  if (!raisedIso || !resolvedIso) return null;
  return Math.max(1, Math.round((new Date(resolvedIso) - new Date(raisedIso)) / 60000));
}

function formatDurationBadge(raisedIso, resolvedIso) {
  const diffMins = getResolutionDurationMins(raisedIso, resolvedIso);
  if (!diffMins) return '';
  if (diffMins < 60) return `Resolved in ${diffMins}m`;
  const hrs = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return `Resolved in ${hrs}h ${mins}m`;
}

function formatEtaDisplay(etaVal, status) {
  if (status === 'resolved') return 'Complete';
  if (!etaVal || etaVal === 'Awaiting Dispatch') return 'Awaiting Dispatch';
  const etaDate = new Date(etaVal);
  if (isNaN(etaDate.getTime())) return etaVal;

  const diffMins = Math.round((etaDate - new Date()) / 60000);
  const timeStr = etaDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return diffMins > 0 ? `${timeStr} (${diffMins} min)` : `${timeStr} (Due Now)`;
}

// ─── LIVE DEEP-SPACE STARFIELD & NEBULA CANVAS ────────────────────────────────
function initSpaceStarfield() {
  const canvas = document.getElementById('space-canvas');
  const stage = document.getElementById('map-stage');
  if (!canvas || !stage) return;

  const ctx = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let dpr = 1;

  const STAR_COUNT = 260;
  const stars = Array.from({ length: STAR_COUNT }, () => {
    const tintRoll = Math.random();
    const color = tintRoll > 0.85 ? '186, 230, 253' : (tintRoll > 0.7 ? '224, 231, 255' : '255, 255, 255');
    return {
      x: Math.random(),
      y: Math.random(),
      radius: 0.7 + Math.random() * 1.4,
      baseAlpha: 0.25 + Math.random() * 0.7,
      twinkleSpeed: 0.0008 + Math.random() * 0.0024,
      twinklePhase: Math.random() * Math.PI * 2,
      driftX: (Math.random() - 0.5) * 0.000012,
      driftY: (Math.random() - 0.5) * 0.000008,
      depth: 0.3 + Math.random() * 0.7,
      color
    };
  });

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = stage.clientWidth;
    height = stage.clientHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resize();
  window.addEventListener('resize', resize);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resize).observe(stage);
  }

  function renderFrame(ts) {
    if (width > 0 && height > 0) {
      ctx.clearRect(0, 0, width, height);

      // Slow-moving deep-blue / indigo nebula clouds & subtle atmospheric halo behind Earth
      const t = ts * 0.00018;
      const cx = width * 0.5 + Math.sin(t) * 28;
      const cy = height * 0.5 + Math.cos(t * 0.8) * 18;

      const nebula1 = ctx.createRadialGradient(cx, cy, 30, cx, cy, Math.max(width, height) * 0.48);
      nebula1.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
      nebula1.addColorStop(0.35, 'rgba(43, 91, 132, 0.12)');
      nebula1.addColorStop(0.7, 'rgba(30, 27, 75, 0.06)');
      nebula1.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = nebula1;
      ctx.fillRect(0, 0, width, height);

      const nx2 = width * 0.32 + Math.cos(t * 0.6) * 40;
      const ny2 = height * 0.38 + Math.sin(t * 0.5) * 25;
      const nebula2 = ctx.createRadialGradient(nx2, ny2, 10, nx2, ny2, Math.max(width, height) * 0.36);
      nebula2.addColorStop(0, 'rgba(67, 56, 202, 0.09)');
      nebula2.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = nebula2;
      ctx.fillRect(0, 0, width, height);

      // Subtle parallax from globe center if available
      let pxShift = 0;
      let pyShift = 0;
      if (map) {
        const c = map.getCenter();
        pxShift = -(c.lng / 180) * 18;
        pyShift = (c.lat / 90) * 12;
      }

      // Draw ~260 crisp twinkling & drifting stars
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.x = (s.x + s.driftX + 1) % 1;
        s.y = (s.y + s.driftY + 1) % 1;

        const sx = ((s.x * width + pxShift * s.depth) % width + width) % width;
        const sy = ((s.y * height + pyShift * s.depth) % height + height) % height;
        const twinkle = 0.55 + 0.45 * Math.sin(ts * s.twinkleSpeed + s.twinklePhase);
        const alpha = Math.min(1, s.baseAlpha * twinkle);

        ctx.beginPath();
        ctx.arc(sx, sy, s.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${s.color}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
    }

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
}

// ─── MAPLIBRE 3D GLOBE INITIALIZATION ─────────────────────────────────────────
function buildMapStyle(layerKey) {
  return STYLE_PRESETS[layerKey] || STYLE_PRESETS.street;
}

function initGlobeMap() {
  map = new maplibregl.Map({
    container: 'globe-map',
    center: [45, 20],
    zoom: 1.75,
    style: buildMapStyle('street'),
    canvasContextAttributes: { antialias: true, alpha: true }
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

  map.on('style.load', () => {
    mapLoaded = true;
    if (typeof map.setProjection === 'function') {
      map.setProjection({ type: 'globe' });
    }
    if (typeof map.setSky === 'function') {
      try {
        map.setSky({
          'sky-color': 'rgba(5, 7, 14, 0)',
          'horizon-color': 'rgba(56, 189, 248, 0.55)',
          'sky-horizon-blend': 0.55,
          'atmosphere-blend': [
            'interpolate', ['linear'], ['zoom'],
            0, 0.85,
            5, 0.85,
            7, 0
          ]
        });
      } catch (e) {
        // Ignore if style sky schema differs
      }
    }
    if (!map.getSource('dispatch-route-src')) {
      map.addSource('dispatch-route-src', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.addLayer({
        id: 'dispatch-route-layer',
        type: 'line',
        source: 'dispatch-route-src',
        paint: {
          'line-color': '#2B5B84',
          'line-width': 3,
          'line-dasharray': [2, 2],
          'line-opacity': 0.9
        }
      });
    }
    renderGlobeMarkers();
    updateLiveDispatchAndCallout();
  });

  // HQ Marker
  const hqEl = document.createElement('div');
  hqEl.className = 'hq-globe-badge';
  hqEl.textContent = 'HQ HUB';
  hqEl.title = 'Central Dispatch HQ (19.1050° N, 72.8500° E)';
  hqMarker = new maplibregl.Marker({ element: hqEl })
    .setLngLat([HQ_LNG, HQ_LAT])
    .addTo(map);

  // Drop pin on click
  map.on('click', (e) => {
    if (!pinMode) return;
    const lat = Number(e.lngLat.lat.toFixed(5));
    const lng = Number(e.lngLat.lng.toFixed(5));
    pendingCoord = { lat, lng };
    openSubmitForm(pendingCoord);
  });
}

function setMapLayer(layerKey) {
  if (!map || !STYLE_PRESETS[layerKey] || activeLayerKey === layerKey) return;
  activeLayerKey = layerKey;
  mapLoaded = false;
  map.setStyle(buildMapStyle(layerKey));
  document.querySelectorAll('.layer-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.layer === layerKey);
  });
}

function focusFullGlobe() {
  if (!map) return;
  map.flyTo({ center: [45, 20], zoom: 1.75, pitch: 0, bearing: 0, duration: 1100 });
}

function focusDispatchHQ() {
  if (!map) return;
  map.flyTo({ center: [HQ_LNG, HQ_LAT], zoom: 12.2, pitch: 25, duration: 1100 });
}

function flyToIssue(issue) {
  selectedIssueId = issue.id;
  calloutDismissed = false;
  if (map) {
    map.flyTo({ center: [issue.lng, issue.lat], zoom: 12.5, pitch: 20, duration: 1000 });
  }
  renderAll();
}

// ─── REAL-TIME LIVE GPS TRACKING ──────────────────────────────────────────────
function locateUserLive() {
  if (!navigator.geolocation) {
    showToast('Geolocation is not supported by your browser.');
    return;
  }

  const btn = document.getElementById('liveGpsBtn');
  btn.textContent = '📡 Locating...';

  if (gpsWatchId !== null && userLivePos) {
    if (map) map.flyTo({ center: [userLivePos.lng, userLivePos.lat], zoom: 14, duration: 900 });
    btn.textContent = '📍 GPS On';
    btn.classList.add('active-gps');
    return;
  }

  hasCenteredOnGps = false;
  gpsWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(5));
      const lng = Number(pos.coords.longitude.toFixed(5));
      userLivePos = { lat, lng };

      btn.textContent = '📍 GPS On';
      btn.classList.add('active-gps');

      if (map) {
        if (!userGpsMarker) {
          const el = document.createElement('div');
          el.className = 'user-gps-dot';
          el.title = 'Your Real-Time Live Location';
          userGpsMarker = new maplibregl.Marker({ element: el })
            .setLngLat([lng, lat])
            .addTo(map);
        } else {
          userGpsMarker.setLngLat([lng, lat]);
        }

        if (!hasCenteredOnGps) {
          hasCenteredOnGps = true;
          map.flyTo({ center: [lng, lat], zoom: 14, duration: 1000 });
          showToast('Live GPS locked to your current position.');
        }
      }

      renderRadar();
      renderFeed();
      updateLiveDispatchAndCallout();
    },
    (err) => {
      btn.textContent = '📍 My GPS';
      btn.classList.remove('active-gps');
      gpsWatchId = null;
      showToast(`GPS unavailable (${err.message}). Using Dispatch HQ.`);
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }
  );
}

// ─── GLOBAL PLACE SEARCH & REVERSE GEOCODING (NOMINATIM) ──────────────────────
document.getElementById('placeSearchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = document.getElementById('placeSearchInput').value.trim();
  if (!query || !map) return;

  try {
    showToast(`Searching "${query}" globally...`);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const results = await res.json();
    if (results && results.length > 0) {
      const place = results[0];
      const lat = parseFloat(place.lat);
      const lng = parseFloat(place.lon);
      map.flyTo({ center: [lng, lat], zoom: 12.5, duration: 1200 });
      showToast(`📍 ${place.display_name.split(',').slice(0, 3).join(', ')}`);
    } else {
      showToast('No matching location found.');
    }
  } catch {
    showToast('Global place search unavailable right now.');
  }
});

async function reverseGeocodeGlobal(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    const a = data.address || {};
    const parts = [
      a.road || a.neighbourhood || a.suburb || a.city || a.town || a.village,
      a.country
    ].filter(Boolean);
    return parts.length ? parts.join(', ') : (data.display_name ? data.display_name.split(',').slice(0, 2).join(', ') : null);
  } catch {
    return null;
  }
}

// ─── API SYNC & ADMIN AUTH ────────────────────────────────────────────────────
async function fetchComplaints() {
  try {
    const res = await fetch('/api/complaints');
    if (!res.ok) throw new Error('Failed to load issues');
    state.issues = await res.json();
    if (!selectedIssueId || !state.issues.some(i => i.id === selectedIssueId)) {
      const firstActive = state.issues.find(i => i.status === 'inprogress') || state.issues[0];
      selectedIssueId = firstActive ? firstActive.id : null;
    }
    renderAll();
  } catch (err) {
    console.error(err);
    showToast('Unable to reach server API.');
  }
}

async function verifyAdminSession() {
  if (!adminToken) return;
  try {
    const res = await fetch('/api/admin/verify', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    if (!res.ok) {
      adminToken = null;
      localStorage.removeItem('polis_admin_token');
    }
  } catch {
    // Keep token on transient network error
  }
}

function updateAdminUI() {
  const isAdmin = Boolean(adminToken);
  const pill = document.getElementById('adminModePill');
  const authBtn = document.getElementById('adminToggleBtn');
  const drawerSub = document.getElementById('drawerAccessSub');

  if (isAdmin) {
    pill.textContent = '● ADMIN MODE ACTIVE';
    pill.className = 'mode-pill admin';
    authBtn.textContent = 'Admin: heetg34 • Logout';
    authBtn.classList.add('logged-in');
    if (drawerSub) drawerSub.textContent = 'Admin unlocked • Full edit, symbol, ETA & resolution control';
  } else {
    pill.textContent = '● PUBLIC READ-ONLY';
    pill.className = 'mode-pill public';
    authBtn.textContent = '🔒 Admin Login';
    authBtn.classList.remove('logged-in');
    if (drawerSub) drawerSub.textContent = 'Public read-only • Log in for Admin controls';
  }
}

// ─── SLIDE-OVER DRAWER CONTROLS ───────────────────────────────────────────────
function openRadarDrawer() {
  if (window.innerWidth < 1150) closeFeedDrawer();
  document.getElementById('radarDrawer').classList.add('open');
  document.getElementById('radarDrawer').setAttribute('aria-hidden', 'false');
  document.getElementById('radarDrawerBtn').classList.add('active');
}

function closeRadarDrawer() {
  document.getElementById('radarDrawer').classList.remove('open');
  document.getElementById('radarDrawer').setAttribute('aria-hidden', 'true');
  document.getElementById('radarDrawerBtn').classList.remove('active');
}

function toggleRadarDrawer() {
  const isOpen = document.getElementById('radarDrawer').classList.contains('open');
  if (isOpen) closeRadarDrawer();
  else openRadarDrawer();
}

function openFeedDrawer() {
  if (window.innerWidth < 1150) closeRadarDrawer();
  document.getElementById('feedDrawer').classList.add('open');
  document.getElementById('feedDrawer').setAttribute('aria-hidden', 'false');
  document.getElementById('feedDrawerBtn').classList.add('active');
}

function closeFeedDrawer() {
  document.getElementById('feedDrawer').classList.remove('open');
  document.getElementById('feedDrawer').setAttribute('aria-hidden', 'true');
  document.getElementById('feedDrawerBtn').classList.remove('active');
}

function toggleFeedDrawer() {
  const isOpen = document.getElementById('feedDrawer').classList.contains('open');
  if (isOpen) closeFeedDrawer();
  else openFeedDrawer();
}

// ─── GLOBE MARKERS & LIVE ROUTE / CALLOUT ─────────────────────────────────────
function renderGlobeMarkers() {
  if (!map) return;
  issueMarkers.forEach(m => m.remove());
  issueMarkers = [];

  state.issues.forEach(issue => {
    const statusColor = { new: '#C62828', inprogress: '#D97706', resolved: '#2E7D32' }[issue.status] || '#2B5B84';

    const wrap = document.createElement('div');
    wrap.className = 'globe-pin-wrap';
    wrap.style.color = statusColor;
    wrap.title = `${issue.symbol || '🚨'} ${issue.title} (${issue.location_name})`;
    wrap.innerHTML = `
      <div class="globe-pin-ring"></div>
      <div class="globe-pin-core">${esc(issue.symbol || '🚨')}</div>
    `;
    wrap.onclick = (ev) => {
      ev.stopPropagation();
      flyToIssue(issue);
    };

    const marker = new maplibregl.Marker({ element: wrap })
      .setLngLat([issue.lng, issue.lat])
      .addTo(map);
    issueMarkers.push(marker);
  });
}

function getTrackedIssue() {
  if (selectedIssueId) {
    const sel = state.issues.find(i => i.id === selectedIssueId);
    if (sel) return sel;
  }
  return state.issues.find(i => i.status === 'inprogress') || state.issues[0] || null;
}

function hideCallout() {
  calloutDismissed = true;
  document.getElementById('map-callout').classList.add('hidden');
}

function inspectCalloutIssue() {
  const issue = getTrackedIssue();
  if (!issue) return;
  if (adminToken) openEditModal(issue.id);
  else {
    showToast('Log in as Admin to edit metadata, ETA, or symbol.');
    openLoginModal();
  }
}

function updateLiveDispatchAndCallout() {
  const callout = document.getElementById('map-callout');
  const issue = getTrackedIssue();

  if (!issue) {
    callout.classList.add('hidden');
    if (dispatchUnitMarker) {
      dispatchUnitMarker.remove();
      dispatchUnitMarker = null;
    }
    if (map && mapLoaded && map.getSource('dispatch-route-src')) {
      map.getSource('dispatch-route-src').setData({ type: 'FeatureCollection', features: [] });
    }
    return;
  }

  const ref = getReferencePoint();
  const { compass, bearing, distanceKm } = calculateDirectionAndDistance(issue.lat, issue.lng, ref);

  // Progress & status text
  let progressPct = issue.status === 'resolved' ? 100 : 18;
  let statusText = issue.status === 'resolved' ? 'RESOLVED' : (issue.status === 'inprogress' ? 'EN ROUTE' : 'PENDING');

  if (issue.status === 'inprogress') {
    const etaDate = new Date(issue.eta);
    const raisedDate = new Date(issue.raised_at);
    if (!isNaN(etaDate.getTime())) {
      const span = Math.max(60000, etaDate.getTime() - raisedDate.getTime());
      const elapsed = Math.max(0, Date.now() - raisedDate.getTime());
      progressPct = Math.min(95, Math.max(15, Math.round((elapsed / span) * 100)));
    } else {
      progressPct = 55;
    }
  }

  if (!calloutDismissed) {
    callout.classList.remove('hidden');
    document.getElementById('co-title').textContent = `${issue.symbol || '🚨'} ${issue.title.toUpperCase()}`;
    document.getElementById('co-dir').textContent = `${compass} • ${bearing}° • ${distanceKm} km (from ${ref.label})`;
    document.getElementById('co-raised').textContent = formatTime(issue.raised_at);
    document.getElementById('co-eta').textContent = formatEtaDisplay(issue.eta, issue.status);
    document.getElementById('co-status').textContent = statusText;
    document.getElementById('co-progress').style.width = `${progressPct}%`;
    document.getElementById('co-loc').textContent = `📍 ${issue.location_name}`;
  }

  // Update GeoJSON route line & moving dispatch unit
  if (map && mapLoaded && map.getSource('dispatch-route-src')) {
    if (issue.status !== 'resolved') {
      map.getSource('dispatch-route-src').setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [ref.lng, ref.lat],
                [issue.lng, issue.lat]
              ]
            }
          }
        ]
      });
    } else {
      map.getSource('dispatch-route-src').setData({ type: 'FeatureCollection', features: [] });
    }

    if (issue.status === 'inprogress') {
      const sweep = ((Date.now() / 1000) % 20) / 20;
      const t = Math.min(0.95, Math.max(0.12, (progressPct / 100) * 0.85 + sweep * 0.12));
      const unitLat = ref.lat + (issue.lat - ref.lat) * t;
      const unitLng = ref.lng + (issue.lng - ref.lng) * t;

      if (!dispatchUnitMarker) {
        const uEl = document.createElement('div');
        uEl.className = 'dispatch-unit-marker';
        uEl.textContent = '🚐';
        uEl.title = 'Live En-Route Dispatch Unit';
        dispatchUnitMarker = new maplibregl.Marker({ element: uEl })
          .setLngLat([unitLng, unitLat])
          .addTo(map);
      } else {
        dispatchUnitMarker.setLngLat([unitLng, unitLat]);
      }
    } else if (dispatchUnitMarker) {
      dispatchUnitMarker.remove();
      dispatchUnitMarker = null;
    }
  }
}

// ─── POLAR SVG RADAR ──────────────────────────────────────────────────────────
function setRadarScope(scope) {
  radarScope = scope;
  document.querySelectorAll('.scope-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.scope === scope);
  });
  renderRadar();
}

function renderRadar() {
  const svg = document.getElementById('polar-radar');
  if (!svg) return;
  svg.innerHTML = '';

  const cx = 160;
  const cy = 160;
  const maxR = 124;
  const ref = getReferencePoint();
  const maxKm = radarScope === 'globe' ? 18000 : 5;
  const ringSteps = radarScope === 'globe' ? ['6k km', '12k km', '18k km'] : ['1.5km', '3km', '5km'];

  // Outer backdrop circle
  const bg = svgEl('circle');
  bg.setAttribute('cx', cx);
  bg.setAttribute('cy', cy);
  bg.setAttribute('r', maxR);
  bg.setAttribute('fill', '#FAF9F6');
  bg.setAttribute('stroke', '#CFC8BC');
  bg.setAttribute('stroke-width', '1.2');
  svg.appendChild(bg);

  // Concentric rings
  [0.33, 0.66, 1].forEach((ratio, idx) => {
    const r = maxR * ratio;
    const c = svgEl('circle');
    c.setAttribute('cx', cx);
    c.setAttribute('cy', cy);
    c.setAttribute('r', r);
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke', '#E2DDD5');
    c.setAttribute('stroke-dasharray', idx < 2 ? '3 3' : 'none');
    svg.appendChild(c);

    const lbl = svgEl('text');
    lbl.setAttribute('x', cx + 4);
    lbl.setAttribute('y', cy - r + 11);
    lbl.setAttribute('fill', '#6E6A63');
    lbl.setAttribute('font-size', '9');
    lbl.textContent = ringSteps[idx];
    svg.appendChild(lbl);
  });

  // Crosshairs & degree ticks
  for (let deg = 0; deg < 360; deg += 30) {
    const rad = (deg - 90) * (Math.PI / 180);
    const x2 = cx + maxR * Math.cos(rad);
    const y2 = cy + maxR * Math.sin(rad);

    const line = svgEl('line');
    line.setAttribute('x1', cx);
    line.setAttribute('y1', cy);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    line.setAttribute('stroke', deg % 90 === 0 ? '#D7D1C6' : '#ECE7DE');
    svg.appendChild(line);

    const lx = cx + (maxR + 14) * Math.cos(rad);
    const ly = cy + (maxR + 14) * Math.sin(rad) + 3;
    const t = svgEl('text');
    t.setAttribute('x', lx);
    t.setAttribute('y', ly);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('fill', deg % 90 === 0 ? '#1C1B18' : '#6E6A63');
    t.setAttribute('font-size', deg % 90 === 0 ? '11' : '9.5');
    t.setAttribute('font-weight', deg % 90 === 0 ? '700' : '500');
    const cardinals = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    t.textContent = cardinals[deg] || String(deg);
    svg.appendChild(t);
  }

  // Center HQ / GPS label
  const hqDot = svgEl('circle');
  hqDot.setAttribute('cx', cx);
  hqDot.setAttribute('cy', cy);
  hqDot.setAttribute('r', '4.5');
  hqDot.setAttribute('fill', '#2B5B84');
  svg.appendChild(hqDot);

  const hqLbl = svgEl('text');
  hqLbl.setAttribute('x', cx);
  hqLbl.setAttribute('y', cy + 16);
  hqLbl.setAttribute('text-anchor', 'middle');
  hqLbl.setAttribute('fill', '#1C1B18');
  hqLbl.setAttribute('font-size', '10');
  hqLbl.setAttribute('font-weight', '700');
  hqLbl.textContent = ref.label;
  svg.appendChild(hqLbl);

  const coordLbl = svgEl('text');
  coordLbl.setAttribute('x', cx);
  coordLbl.setAttribute('y', cy + 27);
  coordLbl.setAttribute('text-anchor', 'middle');
  coordLbl.setAttribute('fill', '#6E6A63');
  coordLbl.setAttribute('font-size', '8.5');
  coordLbl.textContent = `(${ref.lat.toFixed(4)}°, ${ref.lng.toFixed(4)}°)`;
  svg.appendChild(coordLbl);

  // Plot issues
  const tracked = getTrackedIssue();
  state.issues.forEach(issue => {
    const { bearing, distanceKmRaw } = calculateDirectionAndDistance(issue.lat, issue.lng, ref);
    if (radarScope === 'local' && distanceKmRaw > 50) return;

    const r = Math.min(maxR - 8, Math.max(18, (distanceKmRaw / maxKm) * (maxR - 8)));
    const rad = (bearing - 90) * (Math.PI / 180);
    const px = cx + r * Math.cos(rad);
    const py = cy + r * Math.sin(rad);
    const color = { new: '#C62828', inprogress: '#D97706', resolved: '#2E7D32' }[issue.status] || '#2B5B84';

    // Bearing line to tracked issue
    if (tracked && tracked.id === issue.id) {
      const ray = svgEl('line');
      ray.setAttribute('x1', cx);
      ray.setAttribute('y1', cy);
      ray.setAttribute('x2', px);
      ray.setAttribute('y2', py);
      ray.setAttribute('stroke', '#2B5B84');
      ray.setAttribute('stroke-width', '1.6');
      ray.setAttribute('stroke-dasharray', '4 3');
      svg.appendChild(ray);
    }

    const g = svgEl('g');
    g.setAttribute('class', 'radar-dot-group');
    g.onclick = () => flyToIssue(issue);

    const halo = svgEl('circle');
    halo.setAttribute('cx', px);
    halo.setAttribute('cy', py);
    halo.setAttribute('r', '9');
    halo.setAttribute('fill', color);
    halo.setAttribute('opacity', '0.18');
    g.appendChild(halo);

    const dot = svgEl('circle');
    dot.setAttribute('cx', px);
    dot.setAttribute('cy', py);
    dot.setAttribute('r', '5');
    dot.setAttribute('fill', color);
    dot.setAttribute('stroke', '#FAF9F6');
    dot.setAttribute('stroke-width', '1.2');
    g.appendChild(dot);

    const lbl = svgEl('text');
    lbl.setAttribute('x', px + (px > cx ? -7 : 8));
    lbl.setAttribute('y', py + 3);
    lbl.setAttribute('text-anchor', px > cx ? 'end' : 'start');
    lbl.setAttribute('fill', '#1C1B18');
    lbl.setAttribute('font-size', '8.5');
    lbl.setAttribute('font-weight', '600');
    lbl.textContent = issue.title.length > 16 ? issue.title.slice(0, 15) + '…' : issue.title;
    g.appendChild(lbl);

    svg.appendChild(g);
  });
}

// ─── DISPATCH FEED (RIGHT COLUMN) ─────────────────────────────────────────────
function renderFeed() {
  const newCount = state.issues.filter(i => i.status === 'new').length;
  const progCount = state.issues.filter(i => i.status === 'inprogress').length;
  const resCount = state.issues.filter(i => i.status === 'resolved').length;

  document.getElementById('f-cnt-new').textContent = newCount;
  document.getElementById('f-cnt-inprogress').textContent = progCount;
  document.getElementById('f-cnt-resolved').textContent = resCount;

  const feed = document.getElementById('dispatchFeed');
  feed.innerHTML = '';

  const filtered = currentFilter === 'ALL'
    ? state.issues
    : state.issues.filter(i => i.status === currentFilter);

  const isAdmin = Boolean(adminToken);

  filtered.forEach(issue => {
    const { compass, bearing, distanceKm } = calculateDirectionAndDistance(issue.lat, issue.lng);
    const pillClass = `pill-${issue.status}`;
    const etaStr = formatEtaDisplay(issue.eta, issue.status);
    const resolvedRight = issue.resolved_at
      ? `${formatTime(issue.resolved_at)} (${formatDurationBadge(issue.raised_at, issue.resolved_at)})`
      : statusLabel(issue.status);

    const card = document.createElement('article');
    card.className = `feed-card status-${issue.status}${selectedIssueId === issue.id ? ' selected' : ''}`;
    card.onclick = () => flyToIssue(issue);

    card.innerHTML = `
      <div class="fc-top">
        <div class="fc-title-wrap">
          <div class="fc-sym">${esc(issue.symbol || '🚨')}</div>
          <div>
            <div class="fc-title">${esc(issue.title)}</div>
            <div class="fc-loc">&#128205; ${esc(issue.location_name)}</div>
          </div>
        </div>
        <div class="fc-right-pills">
          <button type="button" class="upvote-mini" onclick="upvoteIssue(${issue.id}, event)">&#9650; ${issue.upvotes}</button>
          <span class="status-pill ${pillClass}">${statusLabel(issue.status)}</span>
        </div>
      </div>

      <div class="fc-tele-grid">
        <div><span>DIRECTION:</span> <strong>${compass} (${bearing}°) &bull; ${distanceKm} km</strong></div>
        <div><span>RAISED:</span> <strong>${formatTime(issue.raised_at)}</strong></div>
        <div><span>ETA:</span> <strong class="num-accent">${esc(etaStr)}</strong></div>
        <div><span>${issue.resolved_at ? 'RESOLVED' : 'STATUS'}:</span> <strong class="${issue.resolved_at ? 'num-sage' : ''}">${esc(resolvedRight)}</strong></div>
      </div>

      ${isAdmin ? `
        <div class="fc-admin-row" onclick="event.stopPropagation()">
          <button type="button" class="fc-btn" onclick="openEditModal(${issue.id})">Edit Details</button>
          <button type="button" class="fc-btn" onclick="openEditModal(${issue.id}, true)">Set ETA</button>
          ${issue.status !== 'resolved'
            ? `<button type="button" class="fc-btn resolve" onclick="quickResolve(${issue.id})">Mark Resolved</button>`
            : `<button type="button" class="fc-btn" onclick="quickReopen(${issue.id})">Reopen</button>`
          }
        </div>
        <div class="fc-sym-strip" onclick="event.stopPropagation()">
          ${QUICK_SYMBOLS.map(sym => `
            <button type="button" class="fc-sym-chip ${issue.symbol === sym ? 'active' : ''}"
              onclick="quickChangeSymbol(${issue.id}, '${sym}')">${sym}</button>
          `).join('')}
        </div>
      ` : ''}
    `;

    feed.appendChild(card);
  });
}

// ─── KANBAN VIEW ──────────────────────────────────────────────────────────────
function renderKanban() {
  ['new', 'inprogress', 'resolved'].forEach(s => {
    const col = document.getElementById('cards-' + s);
    col.innerHTML = '';
    const sorted = state.issues
      .filter(i => i.status === s)
      .sort((a, b) => b.upvotes - a.upvotes);
    sorted.forEach(issue => renderKanbanCard(issue, col));
    document.getElementById('cnt-' + s).textContent = sorted.length;
  });
}

function renderKanbanCard(issue, container) {
  const cat = CATS[issue.category] || CATS.infrastructure;
  const { compass, bearing, distanceKm } = calculateDirectionAndDistance(issue.lat, issue.lng);
  const timeFoot = issue.resolved_at
    ? `✅ ${formatDurationBadge(issue.raised_at, issue.resolved_at)}`
    : `🚐 ${formatEtaDisplay(issue.eta, issue.status)}`;

  const d = document.createElement('div');
  d.className = 'k-card';
  d.setAttribute('draggable', 'true');
  d.dataset.id = issue.id;
  d.innerHTML = `
    <div class="k-card-top">
      <div class="k-card-sym">${esc(issue.symbol || '🚨')}</div>
      <div>
        <div class="k-card-title">${esc(issue.title || 'Untitled')}</div>
        <div class="k-card-loc">📍 ${esc(issue.location_name)}</div>
      </div>
    </div>
    <div class="k-card-meta">
      <span class="cat-badge" style="background:${cat.bg};color:${cat.text}">${cat.label}</span>
      <span class="tele-pill">🧭 ${compass} ${bearing}° • ${distanceKm} km</span>
      <button type="button" class="upvote-mini" onclick="upvoteIssue(${issue.id}, event)">▲ ${issue.upvotes}</button>
    </div>
    ${issue.description ? `<div class="k-card-desc">${esc(issue.description)}</div>` : ''}
    <div class="k-card-time">
      <span>🕒 Raised ${formatTime(issue.raised_at)}</span>
      <span>${esc(timeFoot)}</span>
    </div>
  `;

  d.ondragstart = e => {
    dragCard = issue.id;
    setTimeout(() => d.classList.add('dragging'), 0);
    e.dataTransfer.effectAllowed = 'move';
  };
  d.ondragend = () => {
    d.classList.remove('dragging');
    dragCard = null;
    document.querySelectorAll('.drop-zone-highlight').forEach(el => el.classList.remove('drop-zone-highlight'));
  };
  d.onclick = () => {
    if (!dragCard) {
      switchView('command');
      setTimeout(() => flyToIssue(issue), 80);
    }
  };
  container.appendChild(d);
}

function colDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  e.currentTarget.classList.add('drop-zone-highlight');
}

function colDragLeave(e) {
  e.currentTarget.classList.remove('drop-zone-highlight');
}

async function colDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove('drop-zone-highlight');
  if (!dragCard) return;

  const newStatus = e.currentTarget.dataset.status;
  const issue = state.issues.find(i => i.id === dragCard);
  if (!issue || issue.status === newStatus) return;

  if (!adminToken) {
    showToast('Admin login required to change issue status.');
    openLoginModal();
    return;
  }

  await updateIssueAdmin(issue.id, { status: newStatus });
}

// ─── METRICS ──────────────────────────────────────────────────────────────────
function updateMetrics() {
  const total = state.issues.length;
  const resolvedList = state.issues.filter(i => i.status === 'resolved');
  const resolved = resolvedList.length;
  const active = total - resolved;
  const pct = total ? Math.round((resolved / total) * 100) : 0;

  document.getElementById('m-active').textContent = active;
  document.getElementById('m-resolved').textContent = resolved;
  document.getElementById('m-rate').textContent = `${pct}%`;

  const feedCountEl = document.getElementById('feedBtnCount');
  if (feedCountEl) feedCountEl.textContent = active;

  document.getElementById('r-active').textContent = active;
  document.getElementById('r-resolved').textContent = resolved;

  const durations = resolvedList
    .map(i => getResolutionDurationMins(i.raised_at, i.resolved_at))
    .filter(Boolean);
  const avgMins = durations.length
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : null;
  document.getElementById('r-avg-res').textContent = avgMins ? `${avgMins} MIN` : '—';
}

// ─── PUBLIC ACTIONS (UPVOTE & SUBMIT) ─────────────────────────────────────────
async function upvoteIssue(id, e) {
  if (e) e.stopPropagation();
  const res = await fetch(`/api/complaints/${id}/upvote`, { method: 'POST' });
  if (res.ok) {
    const updated = await res.json();
    const idx = state.issues.findIndex(i => i.id === id);
    if (idx !== -1) state.issues[idx] = updated;
    renderAll();
  }
}

function togglePinMode() {
  pinMode = !pinMode;
  const btn = document.getElementById('add-pin-btn');
  btn.textContent = pinMode ? '✕ Cancel Pin' : '+ Drop Pin';
  btn.classList.toggle('active', pinMode);
  document.getElementById('map-stage').classList.toggle('pinning', pinMode);
  if (pinMode) {
    showToast('Click anywhere on the globe to drop an incident pin.');
  }
}

function buildFormCatChips() {
  const c = document.getElementById('f-cat-chips');
  c.innerHTML = '';
  Object.entries(CATS).forEach(([k, v]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    const sel = selectedCatForm === k;
    btn.style.background = sel ? v.bg : 'transparent';
    btn.style.color = sel ? v.text : 'var(--text-secondary)';
    btn.style.borderColor = sel ? v.color : 'var(--border-subtle)';
    btn.textContent = v.label;
    btn.onclick = () => {
      selectedCatForm = k;
      buildFormCatChips();
    };
    c.appendChild(btn);
  });
}

document.querySelectorAll('#f-symbol-chips .sym-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#f-symbol-chips .sym-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedSymbolForm = btn.dataset.sym;
  });
});

async function openSubmitForm(coords = null) {
  buildFormCatChips();
  document.getElementById('f-title').value = '';
  document.getElementById('f-desc').value = '';

  const center = map ? map.getCenter() : { lat: HQ_LAT, lng: HQ_LNG };
  const chosen = coords || {
    lat: Number(center.lat.toFixed(5)),
    lng: Number(center.lng.toFixed(5))
  };
  pendingCoord = chosen;

  document.getElementById('f-lat').value = chosen.lat;
  document.getElementById('f-lng').value = chosen.lng;
  document.getElementById('f-location').value = 'Resolving global address...';
  document.getElementById('submit-overlay').classList.remove('hidden');

  const resolvedAddr = await reverseGeocodeGlobal(chosen.lat, chosen.lng);
  if (document.getElementById('f-location').value === 'Resolving global address...') {
    document.getElementById('f-location').value = resolvedAddr || `Pin (${chosen.lat}, ${chosen.lng})`;
  }
}

function closeSubmitForm() {
  document.getElementById('submit-overlay').classList.add('hidden');
}

function useLiveLocationInForm() {
  if (!navigator.geolocation) {
    showToast('Geolocation not supported.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(5));
      const lng = Number(pos.coords.longitude.toFixed(5));
      pendingCoord = { lat, lng };
      document.getElementById('f-lat').value = lat;
      document.getElementById('f-lng').value = lng;
      document.getElementById('f-location').value = 'Fetching your address...';
      const addr = await reverseGeocodeGlobal(lat, lng);
      document.getElementById('f-location').value = addr || `GPS (${lat}, ${lng})`;
      if (map) map.flyTo({ center: [lng, lat], zoom: 14, duration: 900 });
    },
    (err) => showToast(`Could not get live GPS: ${err.message}`),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function submitIssue() {
  const title = document.getElementById('f-title').value.trim();
  const locationName = document.getElementById('f-location').value.trim();
  if (!title) {
    alert('Please enter a title for the issue.');
    return;
  }

  const lat = parseFloat(document.getElementById('f-lat').value);
  const lng = parseFloat(document.getElementById('f-lng').value);

  const payload = {
    title,
    description: document.getElementById('f-desc').value.trim(),
    location_name: locationName || 'Global Pin',
    category: selectedCatForm,
    symbol: selectedSymbolForm,
    lat: Number.isFinite(lat) ? lat : HQ_LAT,
    lng: Number.isFinite(lng) ? lng : HQ_LNG
  };

  const res = await fetch('/api/complaints', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const err = await res.json();
    alert(err.error || 'Failed to submit issue.');
    return;
  }

  const created = await res.json();
  state.issues.unshift(created);
  closeSubmitForm();
  if (pinMode) togglePinMode();
  pendingCoord = null;
  flyToIssue(created);
  showToast('Incident logged onto Global Dispatch.');
}

// ─── ADMIN INLINE & MODAL EDIT ACTIONS ────────────────────────────────────────
async function updateIssueAdmin(id, payload) {
  const res = await fetch(`/api/complaints/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`
    },
    body: JSON.stringify(payload)
  });

  if (res.status === 401 || res.status === 403) {
    adminToken = null;
    localStorage.removeItem('polis_admin_token');
    updateAdminUI();
    renderAll();
    showToast('Admin session expired. Please log in again.');
    openLoginModal();
    return false;
  }

  if (!res.ok) {
    const err = await res.json();
    showToast(err.error || 'Failed to update incident.');
    return false;
  }

  const updated = await res.json();
  const idx = state.issues.findIndex(i => i.id === id);
  if (idx !== -1) state.issues[idx] = updated;
  renderAll();
  return true;
}

async function quickChangeSymbol(id, sym) {
  if (!adminToken) return;
  const ok = await updateIssueAdmin(id, { symbol: sym });
  if (ok) showToast(`Symbol updated to ${sym}`);
}

async function quickResolve(id) {
  if (!adminToken) return;
  const ok = await updateIssueAdmin(id, { status: 'resolved', eta: 'Complete', symbol: '✅' });
  if (ok) showToast('Incident marked Resolved & timestamp locked.');
}

async function quickReopen(id) {
  if (!adminToken) return;
  const ok = await updateIssueAdmin(id, { status: 'inprogress', eta: 'Awaiting Dispatch' });
  if (ok) showToast('Incident reopened to In Progress.');
}

function openEditModal(id, focusEta = false) {
  if (!adminToken) {
    openLoginModal();
    return;
  }
  const issue = state.issues.find(i => i.id === id);
  if (!issue) return;

  editSymbolVal = issue.symbol || '🚨';
  editResources = [...(issue.resources || [])];

  document.getElementById('e-id').value = issue.id;
  document.getElementById('e-title').value = issue.title || '';
  document.getElementById('e-location').value = issue.location_name || '';
  document.getElementById('e-desc').value = issue.description || '';
  document.getElementById('e-category').value = issue.category || 'infrastructure';
  document.getElementById('e-status').value = issue.status || 'new';
  document.getElementById('e-eta').value = issue.eta || '';
  document.getElementById('e-eta-mins').value = '';

  document.querySelectorAll('#e-symbol-chips .sym-btn').forEach(btn => {
    btn.classList.toggle('selected', btn.dataset.sym === editSymbolVal);
    btn.onclick = () => {
      editSymbolVal = btn.dataset.sym;
      document.querySelectorAll('#e-symbol-chips .sym-btn').forEach(b =>
        b.classList.toggle('selected', b.dataset.sym === editSymbolVal)
      );
    };
  });

  renderEditResources();
  document.getElementById('editModal').classList.remove('hidden');
  if (focusEta) setTimeout(() => document.getElementById('e-eta-mins').focus(), 60);
}

function closeEditModal() {
  document.getElementById('editModal').classList.add('hidden');
}

function renderEditResources() {
  const box = document.getElementById('e-resources');
  box.innerHTML = '';
  editResources.forEach((r, idx) => {
    const row = document.createElement('div');
    row.className = 'resource-item';
    row.innerHTML = `<span>${esc(r)}</span><button type="button" class="res-rm" onclick="removeEditResource(${idx})">✕</button>`;
    box.appendChild(row);
  });
}

function addEditResource() {
  const url = prompt('Enter a URL or reference note:');
  if (!url || !url.trim()) return;
  editResources.push(url.trim());
  renderEditResources();
}

function removeEditResource(idx) {
  editResources.splice(idx, 1);
  renderEditResources();
}

function applyEditEta() {
  const mins = parseInt(document.getElementById('e-eta-mins').value, 10);
  if (!isNaN(mins) && mins > 0) {
    document.getElementById('e-eta').value = new Date(Date.now() + mins * 60000).toISOString();
    if (document.getElementById('e-status').value === 'new') {
      document.getElementById('e-status').value = 'inprogress';
    }
    showToast(`ETA staged for +${mins} minutes.`);
  }
}

document.getElementById('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Number(document.getElementById('e-id').value);
  const payload = {
    symbol: editSymbolVal,
    title: document.getElementById('e-title').value.trim(),
    location_name: document.getElementById('e-location').value.trim(),
    description: document.getElementById('e-desc').value.trim(),
    category: document.getElementById('e-category').value,
    status: document.getElementById('e-status').value,
    eta: document.getElementById('e-eta').value.trim() || 'Awaiting Dispatch',
    resources: editResources
  };

  const ok = await updateIssueAdmin(id, payload);
  if (ok) {
    closeEditModal();
    showToast('Incident updated by Admin.');
  }
});

async function deleteEditIssue() {
  const id = Number(document.getElementById('e-id').value);
  if (!id || !adminToken) return;
  if (!confirm('Delete this incident permanently?')) return;

  const res = await fetch(`/api/complaints/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });

  if (res.ok) {
    state.issues = state.issues.filter(i => i.id !== id);
    if (selectedIssueId === id) selectedIssueId = null;
    closeEditModal();
    renderAll();
    showToast('Incident deleted.');
  } else {
    showToast('Unable to delete incident.');
  }
}

// ─── LOGIN / LOGOUT & MODAL CONTROLS ──────────────────────────────────────────
function openLoginModal() {
  const errBox = document.getElementById('loginError');
  errBox.textContent = '';
  errBox.classList.add('hidden');
  document.getElementById('loginModal').classList.remove('hidden');
}

function closeLoginModal() {
  document.getElementById('loginModal').classList.add('hidden');
}

function modalBackdropClick(e, modalId) {
  if (e.target === document.getElementById(modalId)) {
    document.getElementById(modalId).classList.add('hidden');
  }
}

document.getElementById('adminToggleBtn').addEventListener('click', () => {
  if (adminToken) {
    adminToken = null;
    localStorage.removeItem('polis_admin_token');
    updateAdminUI();
    renderAll();
    showToast('Logged out of Admin mode.');
  } else {
    openLoginModal();
  }
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('loginError');
  errBox.textContent = '';
  errBox.classList.add('hidden');

  const username = document.getElementById('adminUser').value.trim();
  const password = document.getElementById('adminPass').value;

  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await res.json();
  if (res.ok) {
    adminToken = data.token;
    localStorage.setItem('polis_admin_token', adminToken);
    closeLoginModal();
    e.target.reset();
    updateAdminUI();
    renderAll();
    showToast('Admin controls unlocked.');
  } else {
    errBox.textContent = data.error || 'The provided username or password is wrong.';
    errBox.classList.remove('hidden');
    document.getElementById('adminPass').value = '';
  }
});

document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderFeed();
  });
});

document.getElementById('openRaiseModalBtn').addEventListener('click', () => {
  openSubmitForm();
});

document.getElementById('initMapBtn').addEventListener('click', () => {
  document.getElementById('intro-overlay').style.display = 'none';
  if (map) map.resize();
});

// ─── VIEW SWITCH & RENDER ─────────────────────────────────────────────────────
function switchView(v) {
  document.getElementById('command-view').classList.toggle('active', v === 'command');
  document.getElementById('kanban-view').classList.toggle('active', v === 'kanban');
  document.getElementById('btn-command').classList.toggle('active', v === 'command');
  document.getElementById('btn-kanban').classList.toggle('active', v === 'kanban');
  if (v === 'command' && map) {
    setTimeout(() => map.resize(), 60);
  }
}

function renderAll() {
  renderGlobeMarkers();
  renderRadar();
  renderFeed();
  renderKanban();
  updateMetrics();
  updateLiveDispatchAndCallout();
}

// ─── INIT ─────────────────────────────────────────────────────────────────────
(async function init() {
  initSpaceStarfield();
  initGlobeMap();
  await verifyAdminSession();
  updateAdminUI();
  await fetchComplaints();

  setInterval(updateLiveDispatchAndCallout, 1000);
  setInterval(fetchComplaints, 30000);
})();
