// app.js

// --- Global State Variables ---
let mapEngine = "none"; // "google3d" | "leaflet"
let leafletMap = null;
let markersLayer = null;
let map3d = null;
let map3dClasses = {};
let map3dOverlays = [];
let is3DView = true;
let map3dStyle = "HYBRID"; // "HYBRID" | "ROADMAP"
let lastFocus = { lat: 34.0326, lng: -118.4731, label: "Santa Monica", radiusMeters: 3000 };
let pendingFocus = null;
let pendingResultMarkers = null;

let activeChart;
let chatMessages;
let chatForm;
let userInput;
let sendBtn;
let isDemoMode = false;
let selectedRadius = "3 km";
let conversationLog = [];

// Per-browser-tab session & user isolation
function createRandomId(prefix) {
    const rand = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}-${rand}`;
}

function getOrCreateStorageId(key, prefix) {
    let val = sessionStorage.getItem(key);
    if (!val) {
        val = createRandomId(prefix);
        sessionStorage.setItem(key, val);
    }
    return val;
}

let currentSessionId = getOrCreateStorageId("geo_session_id", "sess");
const currentUserId = getOrCreateStorageId("geo_user_id", "visitor");

const COORD_REGISTRY = {
    "90403": [34.0326, -118.4731],
    "90026": [34.0772, -118.2694],
    "90094": [33.9749, -118.4239],
    "90291": [33.9918, -118.4667],
    "90046": [34.1016, -118.3582],
    "90027": [34.1165, -118.2917],
    "90012": [34.0620, -118.2392],
};

// --- Markdown Rendering Helper ---
function renderMarkdown(rawText) {
    if (window.marked && window.DOMPurify) {
        const html = window.marked.parse(rawText, { gfm: true, breaks: true });
        const clean = window.DOMPurify.sanitize(html);
        const temp = document.createElement("div");
        temp.innerHTML = clean;
        temp.querySelectorAll("a").forEach(a => {
            a.setAttribute("target", "_blank");
            a.setAttribute("rel", "noopener noreferrer");
        });
        return temp.innerHTML;
    }
    return rawText
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>")
        .replace(/\n/g, "<br>");
}

// --- App Initialization ---
document.addEventListener("DOMContentLoaded", async () => {
    chatMessages = document.getElementById("chat-messages");
    chatForm = document.getElementById("chat-form");
    userInput = document.getElementById("user-input");
    sendBtn = document.getElementById("send-btn");

    initDefaultChart();
    setupEventHandlers();
    initUploadModule();
    initHistoryModule();

    const health = await checkRuntimeHealth();
    await initMapEngine(health?.maps_js_api_key || "");
    restoreHistoryFromUrl();

    console.log(`GeoIntel AI initialized [mapEngine=${mapEngine}].`);
});

async function checkRuntimeHealth() {
    try {
        const resp = await fetch("/health");
        if (!resp.ok) return null;
        const data = await resp.json();
        isDemoMode = Boolean(data.demo_mode);

        if (isDemoMode) {
            const badge = document.getElementById("demo-mode-badge");
            if (badge) badge.style.display = "inline-block";

            const notice = document.getElementById("upload-demo-notice");
            if (notice) notice.style.display = "block";
        }
        return data;
    } catch (e) {
        console.warn("Health check skipped:", e);
        return null;
    }
}

// =====================================================
// UNIFIED MAP ENGINE (GOOGLE MAPS 3D + LEAFLET FALLBACK)
// =====================================================

async function initMapEngine(mapsJsApiKey) {
    if (mapsJsApiKey && mapsJsApiKey.startsWith("AIza")) {
        const ok = await initGoogleMaps3D(mapsJsApiKey);
        if (ok) return;
        console.warn("Google Maps 3D unavailable; falling back to Leaflet.");
    }
    initLeafletFallback();
}

function loadGoogleMapsScript(apiKey) {
    return new Promise((resolve, reject) => {
        if (window.google && window.google.maps && window.google.maps.importLibrary) {
            resolve();
            return;
        }
        window.__onGoogleMapsReady = () => resolve();
        const script = document.createElement("script");
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=beta&loading=async&callback=__onGoogleMapsReady`;
        script.async = true;
        script.defer = true;
        script.onerror = () => reject(new Error("Failed to load Google Maps JS SDK"));
        document.head.appendChild(script);
    });
}

async function initGoogleMaps3D(apiKey) {
    try {
        await loadGoogleMapsScript(apiKey);
        const maps3d = await google.maps.importLibrary("maps3d");
        const { Map3DElement, Marker3DElement, Polygon3DElement } = maps3d;
        map3dClasses = { Map3DElement, Marker3DElement, Polygon3DElement };

        const container = document.getElementById("map");
        container.innerHTML = "";

        map3d = new Map3DElement({
            center: { lat: 34.0326, lng: -118.4731, altitude: 0 },
            range: 4500,
            tilt: 58,
            heading: 20,
            mode: map3dStyle,
        });
        map3d.colorScheme = "DARK";

        map3d.addEventListener("gmp-error", (ev) => {
            console.error("Google Map3DElement error:", ev);
            if (mapEngine !== "leaflet") initLeafletFallback();
        });

        container.appendChild(map3d);
        mapEngine = "google3d";

        setup3DToolbar();

        if (pendingFocus) {
            const target = pendingFocus;
            pendingFocus = null;
            focusMapOnCoords(target.lat, target.lng, target.label, target.radiusMeters);
        }
        if (pendingResultMarkers) {
            const pts = pendingResultMarkers;
            pendingResultMarkers = null;
            plotResultMarkersOnMap(pts);
        }
        return true;
    } catch (e) {
        console.error("Google Maps 3D init failed:", e);
        return false;
    }
}

function setup3DToolbar() {
    const toolbar = document.getElementById("map-3d-toolbar");
    const toggle2d3dBtn = document.getElementById("toggle-2d-3d-btn");
    const toggle2d3dLabel = document.getElementById("toggle-2d-3d-label");
    const toggleStyleBtn = document.getElementById("toggle-map-style-btn");
    const toggleStyleLabel = document.getElementById("toggle-map-style-label");
    const orbitBtn = document.getElementById("orbit-map-btn");

    if (!toolbar) return;
    toolbar.style.display = "flex";
    toggle2d3dBtn.classList.add("active");

    toggle2d3dBtn.addEventListener("click", () => {
        if (!map3d) return;
        is3DView = !is3DView;
        toggle2d3dLabel.textContent = is3DView ? "3D" : "2D";
        toggle2d3dBtn.classList.toggle("active", is3DView);

        const targetRange = Math.max((lastFocus.radiusMeters || 3000) * (is3DView ? 1.5 : 2.3), 1800);
        try {
            map3d.flyCameraTo({
                endCamera: {
                    center: { lat: lastFocus.lat, lng: lastFocus.lng, altitude: 0 },
                    range: targetRange,
                    tilt: is3DView ? 58 : 0,
                    heading: is3DView ? 25 : 0,
                },
                durationMillis: 900,
            });
        } catch (_) {
            map3d.tilt = is3DView ? 58 : 0;
            map3d.heading = is3DView ? 25 : 0;
        }
    });

    toggleStyleBtn.addEventListener("click", () => {
        if (!map3d) return;
        map3dStyle = map3dStyle === "HYBRID" ? "ROADMAP" : "HYBRID";
        map3d.mode = map3dStyle;
        if (map3dStyle === "ROADMAP") {
            map3d.colorScheme = "DARK";
        }
        toggleStyleLabel.textContent = map3dStyle === "HYBRID" ? "Hybrid" : "Dark Road";
        toggleStyleBtn.classList.toggle("active", map3dStyle === "ROADMAP");
    });

    orbitBtn.addEventListener("click", () => {
        if (!map3d || typeof map3d.flyCameraAround !== "function") return;
        is3DView = true;
        toggle2d3dLabel.textContent = "3D";
        toggle2d3dBtn.classList.add("active");
        try {
            map3d.flyCameraAround({
                camera: {
                    center: { lat: lastFocus.lat, lng: lastFocus.lng, altitude: 0 },
                    range: Math.max((lastFocus.radiusMeters || 2500) * 1.4, 1800),
                    tilt: 60,
                    heading: 0,
                },
                durationMillis: 12000,
                repeatCount: 1,
            });
        } catch (e) {
            console.warn("Orbit animation skipped:", e);
        }
    });
}

function initLeafletFallback() {
    const toolbar = document.getElementById("map-3d-toolbar");
    if (toolbar) toolbar.style.display = "none";

    const container = document.getElementById("map");
    container.innerHTML = "";

    leafletMap = L.map("map", { zoomControl: false }).setView([20.0, 10.0], 2);
    L.control.zoom({ position: "topright" }).addTo(leafletMap);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19
    }).addTo(leafletMap);

    markersLayer = L.layerGroup().addTo(leafletMap);
    mapEngine = "leaflet";

    if (pendingFocus) {
        const target = pendingFocus;
        pendingFocus = null;
        focusMapOnCoords(target.lat, target.lng, target.label, target.radiusMeters);
    }
    if (pendingResultMarkers) {
        const pts = pendingResultMarkers;
        pendingResultMarkers = null;
        plotResultMarkersOnMap(pts);
    }
}

function clearDynamicMarkers() {
    if (mapEngine === "google3d") {
        map3dOverlays.forEach(el => {
            if (el && el.parentNode) el.remove();
        });
        map3dOverlays = [];
    } else if (markersLayer) {
        markersLayer.clearLayers();
    }
}

function buildCirclePolygonCoords(lat, lng, radiusMeters, steps = 48) {
    const coords = [];
    const earthRadius = 6378137;
    const latRad = (lat * Math.PI) / 180;
    const dLat = (radiusMeters / earthRadius) * (180 / Math.PI);
    const dLng = dLat / Math.max(Math.cos(latRad), 0.01);

    for (let i = 0; i <= steps; i++) {
        const theta = (2 * Math.PI * i) / steps;
        coords.push({
            lat: lat + dLat * Math.sin(theta),
            lng: lng + dLng * Math.cos(theta),
            altitude: 15,
        });
    }
    return coords;
}

function focusMapOnCoords(lat, lng, label = "Analyzed Location", radiusMeters = null) {
    const effectiveRadius = radiusMeters || (parseInt(selectedRadius, 10) * 1000) || 3000;
    lastFocus = { lat, lng, label, radiusMeters: effectiveRadius };

    if (mapEngine === "none") {
        pendingFocus = lastFocus;
        return;
    }

    clearDynamicMarkers();

    if (mapEngine === "google3d" && map3d) {
        const { Marker3DElement, Polygon3DElement } = map3dClasses;
        const flyRange = Math.max(effectiveRadius * (is3DView ? 1.5 : 2.3), 1800);

        try {
            map3d.flyCameraTo({
                endCamera: {
                    center: { lat, lng, altitude: 0 },
                    range: flyRange,
                    tilt: is3DView ? 58 : 0,
                    heading: is3DView ? 20 : 0,
                },
                durationMillis: 1500,
            });
        } catch (_) {
            map3d.center = { lat, lng, altitude: 0 };
            map3d.range = flyRange;
        }

        if (Marker3DElement) {
            const marker = new Marker3DElement({
                position: { lat, lng, altitude: 65 },
                altitudeMode: "RELATIVE_TO_GROUND",
                extruded: true,
                label: label.length > 32 ? label.slice(0, 30) + "…" : label,
            });
            map3d.append(marker);
            map3dOverlays.push(marker);
        }

        if (Polygon3DElement) {
            const circlePoly = new Polygon3DElement({
                strokeColor: "#06b6d4",
                strokeWidth: 3,
                fillColor: "#06b6d429",
                altitudeMode: "CLAMP_TO_GROUND",
                geodesic: true,
            });
            const ringPath = buildCirclePolygonCoords(lat, lng, Math.min(effectiveRadius, 6000));
            if ("path" in circlePoly) {
                circlePoly.path = ringPath;
            } else {
                circlePoly.outerCoordinates = ringPath;
            }
            map3d.append(circlePoly);
            map3dOverlays.push(circlePoly);
        }
        return;
    }

    if (leafletMap) {
        const zoom = effectiveRadius <= 1500 ? 14 : effectiveRadius <= 4000 ? 13 : 12;
        leafletMap.flyTo([lat, lng], zoom, { duration: 1.5 });

        L.circle([lat, lng], {
            color: "#06b6d4",
            fillColor: "#06b6d4",
            fillOpacity: 0.16,
            radius: Math.min(effectiveRadius, 6000),
        }).addTo(markersLayer);

        L.marker([lat, lng])
            .addTo(markersLayer)
            .bindPopup(`<b>${label}</b><br>📍 Radius: ${selectedRadius}`)
            .openPopup();
    }
}

function focusOnLocation(zip, radius = 1500) {
    if (!COORD_REGISTRY[zip]) return;
    const [lat, lng] = COORD_REGISTRY[zip];
    focusMapOnCoords(lat, lng, `ZIP ${zip}`, radius);
}

async function geocodeAndCenter(query) {
    try {
        const rawCoords = query.match(/^\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
        if (rawCoords) {
            const lat = parseFloat(rawCoords[1]);
            const lng = parseFloat(rawCoords[2]);
            focusMapOnCoords(lat, lng, (document.getElementById("location-input")?.value || "").trim() || "Analyzed Location");
            return [lat, lng];
        }

        const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`);
        const data = await resp.json();
        if (data && data.length > 0) {
            const lat = parseFloat(data[0].lat);
            const lng = parseFloat(data[0].lon);
            const shortLabel = data[0].display_name.split(",").slice(0, 2).join(",");
            focusMapOnCoords(lat, lng, shortLabel);
            return [lat, lng];
        }
    } catch (e) {
        console.error("Geocoding failed:", e);
    }
    return null;
}

async function extractAndGeocode(text) {
    const pinnedLocation = (document.getElementById("location-input")?.value || "").trim();
    if (pinnedLocation) {
        const coords = await geocodeAndCenter(pinnedLocation);
        if (coords) return coords;
    }

    const zipMatch = text.match(/\b(90403|90026|90094|90291|90046|90027|90012)\b/);
    if (zipMatch) {
        focusOnLocation(zipMatch[1]);
        return COORD_REGISTRY[zipMatch[1]];
    }

    const words = text.split(/\s+/);
    for (let i = 0; i < words.length; i++) {
        if (["in", "near", "around", "at", "for"].includes(words[i].toLowerCase()) && i + 1 < words.length) {
            let locParts = [];
            for (let j = i + 1; j < words.length && j < i + 6; j++) {
                const word = words[j].replace(/[.,!?;:]/g, "");
                if (!word) break;
                if (["to", "for", "with", "and", "the", "a", "an", "that", "which", "where", "what", "how", "using", "via", "table", "tables", "bigquery"].includes(word.toLowerCase())) break;
                locParts.push(word);
            }
            if (locParts.length > 0) {
                const coords = await geocodeAndCenter(locParts.join(" "));
                if (coords) return coords;
                break;
            }
        }
    }
    return null;
}

function parseLatLngFromText(str) {
    if (!str) return null;
    const cleanStr = str.replace(/[`*]/g, "");
    const m = cleanStr.match(/(?:lat(?:itude)?\s*[:=]?\s*)?(-?\d{1,2}\.\d{3,})\s*°?\s*([NS])?\s*[,;/]\s*(?:(?:lng|lon|long|longitude)\s*[:=]?\s*)?(-?\d{1,3}\.\d{3,})\s*°?\s*([EW])?/i);
    if (!m) return null;
    let lat = parseFloat(m[1]);
    let lng = parseFloat(m[3]);
    const ns = (m[2] || "").toUpperCase();
    const ew = (m[4] || "").toUpperCase();
    if (ns === "S" && lat > 0) lat = -lat;
    if (ew === "W" && lng > 0) lng = -lng;
    if (Number.isNaN(lat) || Number.isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
}

function extractLocationFromResponse(responseText) {
    const coords = parseLatLngFromText(responseText);
    if (coords) {
        return `${coords.lat},${coords.lng}`;
    }

    const areaMatch = responseText.match(/Area\s*\/\s*City:\s*([^\n]+)/i);
    if (areaMatch) {
        return areaMatch[1].replace(/\*\*/g, "").trim();
    }
    return null;
}

function plotResultMarkersOnMap(mapPoints, radiusMeters = null) {
    const validPoints = (mapPoints || []).filter(
        pt => typeof pt.lat === "number" && typeof pt.lng === "number"
    ).slice(0, 15);
    if (validPoints.length === 0) return;

    if (mapEngine === "none") {
        pendingResultMarkers = validPoints;
        return;
    }

    const avgLat = validPoints.reduce((sum, pt) => sum + pt.lat, 0) / validPoints.length;
    const avgLng = validPoints.reduce((sum, pt) => sum + pt.lng, 0) / validPoints.length;
    const effectiveRadius = radiusMeters || (parseInt(selectedRadius, 10) * 1000) || 3000;

    let maxDistMeters = 0;
    const cosLat = Math.max(Math.cos((avgLat * Math.PI) / 180), 0.01);
    for (const pt of validPoints) {
        const dLat = (pt.lat - avgLat) * 111320;
        const dLng = (pt.lng - avgLng) * 111320 * cosLat;
        maxDistMeters = Math.max(maxDistMeters, Math.hypot(dLat, dLng));
    }

    lastFocus = {
        lat: avgLat,
        lng: avgLng,
        label: (document.getElementById("location-input")?.value || "").trim() || validPoints[0].name,
        radiusMeters: effectiveRadius,
    };

    clearDynamicMarkers();

    if (mapEngine === "google3d" && map3d) {
        const { Marker3DElement, Polygon3DElement } = map3dClasses;
        const flyRange = Math.max(maxDistMeters * 3.4, 1500);

        try {
            map3d.flyCameraTo({
                endCamera: {
                    center: { lat: avgLat, lng: avgLng, altitude: 0 },
                    range: flyRange,
                    tilt: is3DView ? 58 : 0,
                    heading: is3DView ? 20 : 0,
                },
                durationMillis: 1500,
            });
        } catch (_) {
            map3d.center = { lat: avgLat, lng: avgLng, altitude: 0 };
            map3d.range = flyRange;
        }

        if (Polygon3DElement) {
            const circlePoly = new Polygon3DElement({
                strokeColor: "#06b6d4",
                strokeWidth: 3,
                fillColor: "#06b6d420",
                altitudeMode: "CLAMP_TO_GROUND",
                geodesic: true,
            });
            const ringPath = buildCirclePolygonCoords(avgLat, avgLng, Math.min(effectiveRadius, 6000));
            if ("path" in circlePoly) {
                circlePoly.path = ringPath;
            } else {
                circlePoly.outerCoordinates = ringPath;
            }
            map3d.append(circlePoly);
            map3dOverlays.push(circlePoly);
        }

        if (Marker3DElement) {
            validPoints.forEach((pt, idx) => {
                const shortName = pt.name.length > 26 ? pt.name.slice(0, 24) + "…" : pt.name;
                const pinLabel = pt.rating ? `${shortName} (${pt.rating.toFixed(1)}★)` : shortName;
                const marker = new Marker3DElement({
                    position: { lat: pt.lat, lng: pt.lng, altitude: 48 + (idx % 3) * 18 },
                    altitudeMode: "RELATIVE_TO_GROUND",
                    extruded: true,
                    label: pinLabel,
                });
                map3d.append(marker);
                map3dOverlays.push(marker);
            });
        }
        return;
    }

    if (leafletMap) {
        L.circle([avgLat, avgLng], {
            color: "#06b6d4",
            fillColor: "#06b6d4",
            fillOpacity: 0.14,
            radius: Math.min(effectiveRadius, 6000),
        }).addTo(markersLayer);

        const bounds = L.latLngBounds([]);
        validPoints.forEach(pt => {
            bounds.extend([pt.lat, pt.lng]);
            const ratingLine = pt.rating ? `<br>⭐ ${pt.rating.toFixed(1)} / 5` : "";
            L.marker([pt.lat, pt.lng])
                .addTo(markersLayer)
                .bindPopup(`<b>${pt.name}</b>${ratingLine}`);
        });
        if (validPoints.length > 1) {
            leafletMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
        } else {
            leafletMap.flyTo([avgLat, avgLng], 14, { duration: 1.5 });
        }
    }
}

// --- Clean Response Parser for Charts & Map Pins ---
function cleanLabel(raw) {
    return raw
        .replace(/\|/g, " - ")
        .replace(/\*\*/g, "")
        .replace(/^\s*[\d]+[.)]\s*/, "")
        .replace(/^\s*[-*•]\s*/, "")
        .replace(/\s+/g, " ")
        .trim();
}

function parseResponseForChartData(responseText) {
    const entries = new Map();
    const lines = responseText.split("\n");
    const metaLabelRe = /^(rating|ratings|volume|score|review|reviews|address|price|pricing|spend|reported|cost|maps|status|profile|coordinates|central|location|note|coverage|tier|direct|target|internal|live|summary|overview|conclusion|recommendation|strategy|white\s*space|key\s*takeaways?|market|insight|action|business|store|place|name|metric|rank|area|zip|competitor)/i;

    const upsertEntry = (rawName, patch) => {
        const name = cleanLabel(rawName);
        if (!name || name.length < 2 || metaLabelRe.test(name)) return;
        const existing = entries.get(name) || { name, rating: null, price: null, lat: null, lng: null };
        if (typeof patch.rating === "number" && existing.rating === null) existing.rating = patch.rating;
        if (typeof patch.price === "number" && existing.price === null) existing.price = patch.price;
        if (typeof patch.lat === "number" && typeof patch.lng === "number" && existing.lat === null) {
            existing.lat = patch.lat;
            existing.lng = patch.lng;
        }
        entries.set(name, existing);
    };

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) continue;
        if (/^\|[\s:\-|]+\|$/.test(trimmed)) continue;

        const cells = trimmed.slice(1, -1).split("|").map(c => cleanLabel(c));
        if (cells.length < 2) continue;

        const name = cells[0];
        if (!name || metaLabelRe.test(name)) continue;

        const rowText = cells.slice(1).join(" ");
        const ratingMatch = rowText.match(/(\d\.\d)\s*(?:★|⭐|\/\s*5|stars?)/i);
        const priceMatch = rowText.match(/(?:₹|\$|€|£|¥)\s*([\d,.]+)/);
        const coords = parseLatLngFromText(rowText);

        const patch = {};
        if (ratingMatch) {
            const rating = parseFloat(ratingMatch[1]);
            if (rating > 0 && rating <= 5) patch.rating = rating;
        }
        if (priceMatch) {
            const price = parseFloat(priceMatch[1].replace(/,/g, ""));
            if (price > 0) patch.price = price;
        }
        if (coords) {
            patch.lat = coords.lat;
            patch.lng = coords.lng;
        }
        if (Object.keys(patch).length > 0) {
            upsertEntry(name, patch);
        }
    }

    let currentHeadingName = null;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("|")) continue;

        const headingMatch = trimmed.match(/^(?:#{1,4}\s*)?(?:\*{0,2}\d+[.)]\s+\*{0,2}|#{2,4}\s+)([^\n]{3,90}?)\*{0,2}:?$/);
        if (headingMatch && !/(\d\.\d)\s*(?:★|⭐|\/\s*5|stars?)/i.test(trimmed) && !parseLatLngFromText(trimmed)) {
            const candidateHeading = cleanLabel(headingMatch[1]);
            if (candidateHeading && !metaLabelRe.test(candidateHeading)) {
                currentHeadingName = candidateHeading;
                continue;
            }
        }

        const inlineNameMatch = trimmed.match(/^[\*\-•\d.]+\s+\*{0,2}([^*:\n]{3,55})\*{0,2}\s*[:\-–]/);
        let activeName = currentHeadingName;
        if (inlineNameMatch) {
            const inlineLabel = cleanLabel(inlineNameMatch[1]);
            if (inlineLabel && !metaLabelRe.test(inlineLabel)) {
                activeName = inlineLabel;
            }
        }

        if (!activeName) continue;

        const coords = parseLatLngFromText(trimmed);
        const ratingMatch = trimmed.match(/(\d\.\d)\s*(?:★|⭐|\/\s*5|stars?)/i)
            || trimmed.match(/rating[^0-9\n]{0,20}(\d\.\d)\b/i);
        const priceMatch = trimmed.match(/(?:₹|\$|€|£|¥)\s*([\d,.]+)/);

        const patch = {};
        if (coords) {
            patch.lat = coords.lat;
            patch.lng = coords.lng;
        }
        if (ratingMatch) {
            const rating = parseFloat(ratingMatch[1]);
            if (rating > 0 && rating <= 5) patch.rating = rating;
        }
        if (priceMatch) {
            const price = parseFloat(priceMatch[1].replace(/,/g, ""));
            if (price > 0) patch.price = price;
        }
        if (Object.keys(patch).length > 0) {
            upsertEntry(activeName, patch);
        }
    }

    const all = Array.from(entries.values());
    return {
        places: all.filter(item => item.rating !== null),
        priceData: all.filter(item => item.price !== null),
        mapPoints: all.filter(item => item.lat !== null && item.lng !== null),
    };
}

function updateChartFromResponse(responseText, queryText) {
    const parsed = parseResponseForChartData(responseText);
    const { places, priceData } = parsed;

    const pinnedLocation = (document.getElementById("location-input")?.value || "").trim();
    let locationLabel = pinnedLocation || "Analyzed Market";
    if (!pinnedLocation) {
        const locMatch = queryText.match(/(?:in|near|around|at)\s+([A-Za-z][A-Za-z\s,]+?)(?:\.|\?|!|$|\s+(?:to|for|what|how|using|via))/i);
        if (locMatch) locationLabel = locMatch[1].trim().replace(/,\s*$/, "");
    }

    if (places.length >= 2) {
        const sorted = [...places].sort((a, b) => b.rating - a.rating).slice(0, 8);
        activeChart.config.type = "bar";
        activeChart.data.labels = sorted.map(p => p.name.length > 22 ? p.name.substring(0, 20) + "…" : p.name);
        activeChart.data.datasets = [{
            label: `Verified Ratings — ${locationLabel}`,
            data: sorted.map(p => p.rating),
            backgroundColor: "rgba(6, 182, 212, 0.45)",
            borderColor: "#06b6d4",
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.options.scales.y.min = 0;
        activeChart.options.scales.y.max = 5;
        activeChart.update();
        return parsed;
    }

    if (priceData.length >= 2) {
        const sorted = [...priceData].sort((a, b) => b.price - a.price).slice(0, 8);
        activeChart.config.type = "bar";
        activeChart.data.labels = sorted.map(p => p.name.length > 22 ? p.name.substring(0, 20) + "…" : p.name);
        activeChart.data.datasets = [{
            label: `Price Benchmark — ${locationLabel}`,
            data: sorted.map(p => p.price),
            backgroundColor: "rgba(139, 92, 246, 0.45)",
            borderColor: "#8b5cf6",
            borderWidth: 2,
            borderRadius: 6
        }];
        delete activeChart.options.scales.y.min;
        delete activeChart.options.scales.y.max;
        activeChart.update();
    }
    return parsed;
}
// --- Chart.js Controller ---
function initDefaultChart() {
    const ctx = document.getElementById("analyticsChart").getContext("2d");
    activeChart = new Chart(ctx, {
        type: "bar",
        data: {
            labels: ["Run a query to populate metrics"],
            datasets: [{
                label: "Market Analytics Board",
                data: [0],
                backgroundColor: "rgba(6, 182, 212, 0.35)",
                borderColor: "#06b6d4",
                borderWidth: 2,
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { grid: { color: "rgba(255,255,255,0.06)" }, ticks: { color: "#94a3b8" } },
                x: { grid: { color: "rgba(255,255,255,0.06)" }, ticks: { color: "#94a3b8" } }
            },
            plugins: { legend: { labels: { color: "#f1f5f9" } } }
        }
    });
}

function updateChartWithBigQuery(table, data) {
    if (!data.rows || data.rows.length === 0) return;
    const rows = data.rows;
    let labels = [];
    let datasets = [];

    if (table === "foot_traffic") {
        const grouped = {};
        rows.forEach(r => {
            const z = String(r.zip_code);
            const score = parseFloat(r.morning_foot_traffic_score ?? r.foot_traffic_score ?? 0);
            if (!grouped[z]) grouped[z] = [];
            if (!Number.isNaN(score)) grouped[z].push(score);
        });
        const ranked = Object.entries(grouped)
            .map(([zip, vals]) => ({
                zip,
                avg: vals.reduce((a, b) => a + b, 0) / vals.length
            }))
            .sort((a, b) => b.avg - a.avg)
            .slice(0, 10);

        labels = ranked.map(item => item.zip);
        datasets = [{
            label: "Top 10 ZIP Codes by Foot Traffic Score",
            data: ranked.map(item => Number(item.avg.toFixed(1))),
            backgroundColor: "rgba(6, 182, 212, 0.45)",
            borderColor: "#06b6d4",
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.config.type = "bar";
    } else if (table === "bakery_prices") {
        const top = rows.slice(0, 10);
        labels = top.map(r => r.store_name || r.product_type || "Item");
        datasets = [{
            label: "Competitor Price ($)",
            data: top.map(r => parseFloat(r.price || 0)),
            backgroundColor: "rgba(139, 92, 246, 0.45)",
            borderColor: "#8b5cf6",
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.config.type = "bar";
    } else if (table === "sales_history_weekly") {
        const sorted = [...rows]
            .sort((a, b) => new Date(a.week_start_date) - new Date(b.week_start_date))
            .slice(-12);
        labels = sorted.map(r => r.week_start_date);
        datasets = [{
            label: "Weekly Units Sold",
            data: sorted.map(r => parseInt(r.quantity_sold || 0, 10)),
            borderColor: "#10b981",
            backgroundColor: "rgba(16, 185, 129, 0.1)",
            borderWidth: 3,
            fill: true,
            tension: 0.3
        }];
        activeChart.config.type = "line";
    } else if (table === "demographics") {
        const top = [...rows]
            .sort((a, b) => parseInt(b.total_population || 0, 10) - parseInt(a.total_population || 0, 10))
            .slice(0, 10);
        labels = top.map(r => r.neighborhood || r.zip_code);
        datasets = [{
            label: "Top 10 Areas by Population",
            data: top.map(r => parseInt(r.total_population || 0, 10)),
            backgroundColor: "rgba(139, 92, 246, 0.35)",
            borderColor: "#8b5cf6",
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.config.type = "bar";
    } else {
        return;
    }

    delete activeChart.options.scales.y.min;
    delete activeChart.options.scales.y.max;
    activeChart.data.labels = labels;
    activeChart.data.datasets = datasets;
    activeChart.update();
}

// --- Event Handlers & User Controls ---
function setupEventHandlers() {
    chatForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const msg = userInput.value.trim();
        if (!msg) return;
        submitQuery(msg);
    });

    const pinBtn = document.getElementById("pin-location-btn");
    const locInput = document.getElementById("location-input");
    if (pinBtn && locInput) {
        pinBtn.addEventListener("click", () => {
            const loc = locInput.value.trim();
            if (loc) geocodeAndCenter(loc);
        });
        locInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                const loc = locInput.value.trim();
                if (loc) geocodeAndCenter(loc);
            }
        });
    }

    document.querySelectorAll(".radius-pill").forEach(pill => {
        pill.addEventListener("click", () => {
            document.querySelectorAll(".radius-pill").forEach(p => p.classList.remove("active"));
            pill.classList.add("active");
            selectedRadius = pill.getAttribute("data-radius") || "3 km";
            if (lastFocus) {
                focusMapOnCoords(lastFocus.lat, lastFocus.lng, lastFocus.label, parseInt(selectedRadius, 10) * 1000);
            }
        });
    });

    const newSessionBtn = document.getElementById("new-session-btn");
    if (newSessionBtn) {
        newSessionBtn.addEventListener("click", () => {
            currentSessionId = createRandomId("sess");
            sessionStorage.setItem("geo_session_id", currentSessionId);
            conversationLog = [];
            clearDynamicMarkers();
            chatMessages.innerHTML = "";
            addMessage("Started a fresh analysis session. Set your target location/controls on the left or ask a new question below.", "assistant");
        });
    }

    const exportBtn = document.getElementById("export-report-btn");
    if (exportBtn) {
        exportBtn.addEventListener("click", () => {
            if (conversationLog.length === 0) {
                alert("Run at least one analysis query before exporting a brief.");
                return;
            }
            const md = [
                "# GeoIntel AI — Site-Selection & Market Brief",
                `_Exported: ${new Date().toLocaleString()}_\n`,
                ...conversationLog.map(turn => `## ${turn.role === "user" ? "Query" : "Analysis"}\n\n${turn.text}\n`)
            ].join("\n---\n\n");

            const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `geointel-brief-${new Date().toISOString().slice(0, 10)}.md`;
            a.click();
            URL.revokeObjectURL(url);
        });
    }
}

function buildEnrichedPrompt(rawMessage) {
    const location = (document.getElementById("location-input")?.value || "").trim();
    const vertical = document.getElementById("vertical-select")?.value || "Any";
    const scope = document.getElementById("scope-select")?.value || "hybrid";

    const hints = [];
    if (location) hints.push(`Target Location: ${location}`);
    if (vertical !== "Any") hints.push(`Business Vertical: ${vertical}`);
    if (selectedRadius) hints.push(`Preferred Search Radius: ${selectedRadius}`);
    if (scope === "maps") hints.push("Data Scope Constraint: Use live Google Maps MCP only; skip internal BigQuery tables.");
    if (scope === "bigquery") hints.push("Data Scope Constraint: Use internal BigQuery MCP tables only; skip Google Maps calls.");

    if (hints.length === 0) return rawMessage;
    return `${rawMessage}\n\n[User Control Preferences — ${hints.join(" | ")}]`;
}

async function submitQuery(message) {
    userInput.value = "";
    addMessage(message, "user");
    conversationLog.push({ role: "user", text: message });

    const loadingMessage = addMessage("", "assistant", true);
    handleVisualSideEffects(message);

    try {
        const response = await fetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                message: buildEnrichedPrompt(message),
                session_id: currentSessionId,
                user_id: currentUserId
            })
        });

        if (!response.ok) {
            removeLoadingMessage(loadingMessage);
            let errText = `HTTP ${response.status}`;
            try {
                const errJson = await response.json();
                errText = errJson.detail || errText;
            } catch (_) {}
            addMessage(`Request blocked: ${errText}`, "assistant");
            return;
        }

        if (!response.body) {
            removeLoadingMessage(loadingMessage);
            addMessage("Error: No response stream received from the backend.", "assistant");
            return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let botText = "";

        removeLoadingMessage(loadingMessage);
        const botMessageContainer = addMessage("", "assistant");

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();

            for (const line of lines) {
                if (line.startsWith("data: ")) {
                    try {
                        const eventData = JSON.parse(line.substring(6));

                        if (eventData.session_id) {
                            currentSessionId = eventData.session_id;
                            sessionStorage.setItem("geo_session_id", currentSessionId);
                        }

                        if (eventData.type === "error") {
                            botMessageContainer.querySelector(".message-content").innerHTML = `<p class="color-rose">Error: ${eventData.text}</p>`;
                            return;
                        }

                        if (eventData.text) {
                            botText += eventData.text;
                            botMessageContainer.querySelector(".message-content").innerHTML = renderMarkdown(botText);
                            chatMessages.scrollTop = chatMessages.scrollHeight;
                        }

                        if (eventData.is_final && botText) {
                            conversationLog.push({ role: "assistant", text: botText });
                            saveQueryToHistory({
                                query: message,
                                response: botText,
                                location: (document.getElementById("location-input")?.value || "").trim(),
                                vertical: document.getElementById("vertical-select")?.value || "Any",
                                scope: document.getElementById("scope-select")?.value || "hybrid",
                                radius: selectedRadius,
                            });
                            const parsed = updateChartFromResponse(botText, message);
                            if (parsed.mapPoints && parsed.mapPoints.length > 0) {
                                plotResultMarkersOnMap(parsed.mapPoints);
                            } else {
                                const locationFromResponse = extractLocationFromResponse(botText);
                                if (locationFromResponse) {
                                    geocodeAndCenter(locationFromResponse);
                                }
                            }
                        }
                    } catch (err) {
                        console.error("Error parsing event payload:", err);
                    }
                }
            }
        }
    } catch (e) {
        removeLoadingMessage(loadingMessage);
        addMessage(`Network error communicating with Copilot: ${e.message}`, "assistant");
    }
}

async function handleVisualSideEffects(message) {
    const text = message.toLowerCase();

    if (text.includes("foot_traffic") || text.includes("foot traffic")) {
        try {
            const resp = await fetch("/api/query/foot_traffic");
            if (resp.ok) updateChartWithBigQuery("foot_traffic", await resp.json());
        } catch (e) { console.warn("Could not fetch foot_traffic", e); }
    } else if (text.includes("bakery_prices")) {
        try {
            const resp = await fetch("/api/query/bakery_prices");
            if (resp.ok) updateChartWithBigQuery("bakery_prices", await resp.json());
        } catch (e) { console.warn("Could not fetch bakery_prices", e); }
    } else if (text.includes("sales_history_weekly")) {
        try {
            const resp = await fetch("/api/query/sales_history_weekly");
            if (resp.ok) updateChartWithBigQuery("sales_history_weekly", await resp.json());
        } catch (e) { console.warn("Could not fetch sales_history_weekly", e); }
    } else if (text.includes("demographics")) {
        try {
            const resp = await fetch("/api/query/demographics");
            if (resp.ok) updateChartWithBigQuery("demographics", await resp.json());
        } catch (e) { console.warn("Could not fetch demographics", e); }
    }

    await extractAndGeocode(message);
}

function addMessage(text, sender, isLoading = false) {
    const msgElement = document.createElement("div");
    msgElement.className = `message ${sender}`;

    const icon = sender === "assistant" ? "smart_toy" : "person";
    const contentHTML = isLoading
        ? `<div class="typing-indicator"><span></span><span></span><span></span></div>`
        : renderMarkdown(text);

    msgElement.innerHTML = `
        <div class="avatar"><span class="material-symbols-outlined">${icon}</span></div>
        <div class="message-content">${contentHTML}</div>
    `;

    chatMessages.appendChild(msgElement);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return msgElement;
}

function removeLoadingMessage(element) {
    if (element && element.parentNode) {
        element.parentNode.removeChild(element);
    }
}

// =====================================================
// DATASET UPLOAD & EXPLORER MODULE
// =====================================================

let selectedFile = null;

function initUploadModule() {
    const uploadModal = document.getElementById("upload-modal");
    const datasetsModal = document.getElementById("datasets-modal");
    const openUploadBtn = document.getElementById("open-upload-modal");
    const closeUploadBtn = document.getElementById("close-upload-modal");
    const cancelUploadBtn = document.getElementById("cancel-upload-btn");
    const openDatasetsBtn = document.getElementById("open-datasets-panel");
    const closeDatasetsBtn = document.getElementById("close-datasets-modal");
    const dropZone = document.getElementById("drop-zone");
    const fileInput = document.getElementById("file-input");
    const fileRemoveBtn = document.getElementById("file-remove-btn");
    const uploadForm = document.getElementById("upload-form");
    const tableNameInput = document.getElementById("table-name-input");

    openUploadBtn.addEventListener("click", () => {
        uploadModal.classList.add("active");
        resetUploadForm();
    });

    closeUploadBtn.addEventListener("click", () => uploadModal.classList.remove("active"));
    cancelUploadBtn.addEventListener("click", () => uploadModal.classList.remove("active"));

    openDatasetsBtn.addEventListener("click", () => {
        datasetsModal.classList.add("active");
        loadDatasetsList();
    });

    closeDatasetsBtn.addEventListener("click", () => datasetsModal.classList.remove("active"));

    uploadModal.addEventListener("click", (e) => {
        if (e.target === uploadModal) uploadModal.classList.remove("active");
    });
    datasetsModal.addEventListener("click", (e) => {
        if (e.target === datasetsModal) datasetsModal.classList.remove("active");
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            uploadModal.classList.remove("active");
            datasetsModal.classList.remove("active");
        }
    });

    dropZone.addEventListener("click", () => {
        if (!isDemoMode) fileInput.click();
    });

    dropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (!isDemoMode) dropZone.classList.add("drag-over");
    });

    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));

    dropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropZone.classList.remove("drag-over");
        if (!isDemoMode && e.dataTransfer.files.length > 0) {
            handleFileSelection(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener("change", () => {
        if (fileInput.files.length > 0) handleFileSelection(fileInput.files[0]);
    });

    fileRemoveBtn.addEventListener("click", clearSelectedFile);
    tableNameInput.addEventListener("input", updateSubmitState);

    uploadForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await handleUploadSubmit();
    });
}

function handleFileSelection(file) {
    const ext = "." + file.name.split(".").pop().toLowerCase();
    const allowed = [".csv", ".xlsx", ".json", ".parquet"];

    if (!allowed.includes(ext)) {
        alert(`Unsupported file format "${ext}". Allowed: ${allowed.join(", ")}`);
        return;
    }

    if (file.size > 30 * 1024 * 1024) {
        alert("File too large. Maximum allowed: 30 MB (Cloud Run request payload limit).");
        return;
    }

    selectedFile = file;

    document.getElementById("file-info-bar").style.display = "flex";
    document.getElementById("drop-zone").style.display = "none";
    document.getElementById("file-name-display").textContent = file.name;
    document.getElementById("file-size-display").textContent = formatFileSize(file.size);

    const tableNameInput = document.getElementById("table-name-input");
    if (!tableNameInput.value) {
        tableNameInput.value = file.name
            .replace(/\.[^/.]+$/, "")
            .replace(/[^a-zA-Z0-9_]/g, "_")
            .replace(/_+/g, "_")
            .replace(/^_|_$/g, "")
            .toLowerCase();
    }

    updateSubmitState();
}

function clearSelectedFile() {
    selectedFile = null;
    document.getElementById("file-input").value = "";
    document.getElementById("file-info-bar").style.display = "none";
    document.getElementById("drop-zone").style.display = "";
    updateSubmitState();
}

function updateSubmitState() {
    const tableNameInput = document.getElementById("table-name-input");
    const submitBtn = document.getElementById("submit-upload-btn");
    const isValid = !isDemoMode && selectedFile && tableNameInput.value.match(/^[a-zA-Z_][a-zA-Z0-9_]*$/);
    submitBtn.disabled = !isValid;
}

function resetUploadForm() {
    selectedFile = null;
    document.getElementById("file-input").value = "";
    document.getElementById("file-info-bar").style.display = "none";
    document.getElementById("drop-zone").style.display = "";
    document.getElementById("table-name-input").value = "";
    document.getElementById("dataset-id-input").value = "";
    document.getElementById("write-mode-select").value = "WRITE_TRUNCATE";
    document.getElementById("upload-progress").style.display = "none";
    document.getElementById("upload-result").style.display = "none";
    document.getElementById("submit-upload-btn").disabled = true;

    const progressFill = document.getElementById("progress-bar-fill");
    progressFill.style.width = "0%";
    progressFill.classList.remove("indeterminate");
}

async function handleUploadSubmit() {
    if (isDemoMode || !selectedFile) return;

    const tableName = document.getElementById("table-name-input").value;
    const datasetId = document.getElementById("dataset-id-input").value;
    const writeMode = document.getElementById("write-mode-select").value;

    const submitBtn = document.getElementById("submit-upload-btn");
    const progressDiv = document.getElementById("upload-progress");
    const progressFill = document.getElementById("progress-bar-fill");
    const progressText = document.getElementById("progress-text");
    const resultDiv = document.getElementById("upload-result");

    submitBtn.disabled = true;
    progressDiv.style.display = "block";
    resultDiv.style.display = "none";
    progressFill.classList.add("indeterminate");
    progressText.textContent = `Uploading ${selectedFile.name} to BigQuery...`;

    try {
        const formData = new FormData();
        formData.append("file", selectedFile);
        formData.append("table_name", tableName);
        if (datasetId) formData.append("dataset_id", datasetId);
        formData.append("write_mode", writeMode);

        const response = await fetch("/api/upload", { method: "POST", body: formData });
        const data = await response.json();
        progressFill.classList.remove("indeterminate");

        if (response.ok && data.status === "success") {
            progressFill.style.width = "100%";
            progressText.textContent = "Upload complete!";

            resultDiv.style.display = "block";
            resultDiv.className = "upload-result success";
            resultDiv.innerHTML = `
                <strong>✅ ${data.message}</strong>
                <div class="result-table">
                    <div>📋 Table: ${data.details.table}</div>
                    <div>📊 Rows uploaded: ${data.details.rows_uploaded.toLocaleString()}</div>
                    <div>📁 Columns: ${data.details.columns.join(", ")}</div>
                    <div>📦 Total rows in table: ${data.details.total_rows_in_table.toLocaleString()}</div>
                    <div>💾 File: ${data.details.file_name} (${data.details.file_format})</div>
                </div>
            `;

            addMessage(
                `Uploaded **${selectedFile.name}** to BigQuery table \`${data.details.table}\` (**${data.details.rows_uploaded.toLocaleString()}** rows, **${data.details.columns.length}** columns). You can now query it directly.`,
                "assistant"
            );
        } else {
            progressFill.style.width = "100%";
            progressFill.style.background = "var(--color-rose)";
            progressText.textContent = "Upload failed";
            resultDiv.style.display = "block";
            resultDiv.className = "upload-result error";
            resultDiv.innerHTML = `<strong>❌ Upload failed</strong><br>${data.detail || "Unknown error"}`;
        }
    } catch (e) {
        progressFill.classList.remove("indeterminate");
        progressFill.style.width = "100%";
        progressFill.style.background = "var(--color-rose)";
        resultDiv.style.display = "block";
        resultDiv.className = "upload-result error";
        resultDiv.innerHTML = `<strong>❌ Network error</strong><br>${e.message}`;
    }
}

async function loadDatasetsList() {
    const content = document.getElementById("datasets-content");
    content.innerHTML = '<div class="typing-indicator" style="padding: 40px; display: flex; justify-content: center;"><span></span><span></span><span></span></div>';

    try {
        const response = await fetch("/api/datasets");
        const data = await response.json();
        const readOnly = Boolean(isDemoMode || data.demo_mode);

        if (!data.tables || data.tables.length === 0) {
            content.innerHTML = `
                <div class="datasets-empty">
                    <span class="material-symbols-outlined">inbox</span>
                    <p>No tables found in dataset <strong>${data.dataset}</strong></p>
                </div>
            `;
            return;
        }

        let html = `
            <p style="font-size: 0.75rem; color: var(--color-text-dark); margin-bottom: 16px;">
                Dataset: <strong style="color: var(--color-cyan);">${data.dataset}</strong> · ${data.tables.length} table(s)
                ${readOnly ? ' · <span style="color:#fcd34d;">Read-Only Demo Mode</span>' : ""}
            </p>
            <table class="datasets-table">
                <thead>
                    <tr>
                        <th>Table Name</th>
                        <th>Rows</th>
                        <th>Size</th>
                        <th>Modified</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
        `;

        for (const table of data.tables) {
            const modified = table.modified ? new Date(table.modified).toLocaleDateString() : "-";
            html += `
                <tr>
                    <td class="table-name">${table.table_id}</td>
                    <td class="table-meta">${(table.num_rows || 0).toLocaleString()}</td>
                    <td class="table-meta">${formatFileSize(table.num_bytes || 0)}</td>
                    <td class="table-meta">${modified}</td>
                    <td>
                        <button class="query-table-btn" onclick="queryTableFromModal('${table.table_id}')">Analyze</button>
                        ${readOnly ? "" : `
                        <button class="delete-table-btn" onclick="deleteTable('${table.table_id}')">
                            <span class="material-symbols-outlined" style="font-size: 14px;">delete</span>
                            Delete
                        </button>`}
                    </td>
                </tr>
            `;
        }

        html += "</tbody></table>";
        content.innerHTML = html;
    } catch (e) {
        content.innerHTML = `
            <div class="upload-result error" style="margin: 0;">
                <strong>❌ Failed to load tables</strong><br>${e.message}
            </div>
        `;
    }
}

function queryTableFromModal(tableName) {
    document.getElementById("datasets-modal").classList.remove("active");
    submitQuery(`Summarize the schema, key metrics, and top insights from the BigQuery table '${tableName}'.`);
}

async function deleteTable(tableName) {
    if (isDemoMode) return;
    if (!confirm(`Are you sure you want to delete the table "${tableName}"? This action cannot be undone.`)) return;

    try {
        const response = await fetch(`/api/datasets/${tableName}`, { method: "DELETE" });
        const data = await response.json();

        if (response.ok) {
            addMessage(`Table \`${tableName}\` has been deleted from BigQuery.`, "assistant");
            loadDatasetsList();
        } else {
            alert(`Failed to delete: ${data.detail}`);
        }
    } catch (e) {
        alert(`Error: ${e.message}`);
    }
}

function formatFileSize(bytes) {
    if (bytes === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + " " + units[i];
}

// =====================================================
// QUERY HISTORY MODULE (TOP 10 · OPENS IN NEW TAB)
// =====================================================

const HISTORY_STORAGE_KEY = "geointel_query_history";
const MAX_HISTORY_ITEMS = 10;

function getQueryHistory() {
    try {
        const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function saveQueryToHistory({ query, response, location, vertical, scope, radius }) {
    if (!query || !response) return;

    const history = getQueryHistory();
    const normalizedQuery = query.trim().toLowerCase();
    const normalizedLoc = (location || "").trim().toLowerCase();

    const filtered = history.filter(
        item =>
            !(item.query.trim().toLowerCase() === normalizedQuery &&
              (item.location || "").trim().toLowerCase() === normalizedLoc)
    );

    const entry = {
        id: createRandomId("hist"),
        query: query.trim(),
        response,
        location: (location || "").trim(),
        vertical: vertical || "Any",
        scope: scope || "hybrid",
        radius: radius || "3 km",
        timestamp: new Date().toISOString(),
    };

    const updated = [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS);
    try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
        console.warn("Could not save query history to localStorage:", e);
    }
    renderHistoryList();
}

function renderHistoryList() {
    const listEl = document.getElementById("history-list");
    const countEl = document.getElementById("history-count");
    const clearBtn = document.getElementById("history-clear-btn");
    if (!listEl || !countEl) return;

    const history = getQueryHistory();
    countEl.textContent = String(history.length);

    if (history.length === 0) {
        listEl.innerHTML = `<p class="history-empty">No saved searches yet.</p>`;
        if (clearBtn) clearBtn.style.display = "none";
        return;
    }

    if (clearBtn) clearBtn.style.display = "inline-block";

    listEl.innerHTML = "";
    history.forEach(item => {
        const link = document.createElement("a");
        link.className = "history-item";
        link.href = `/?history=${encodeURIComponent(item.id)}`;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.title = "Open saved analysis in a new tab";

        const timeLabel = new Date(item.timestamp).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
        });
        const metaParts = [item.location, item.vertical !== "Any" ? item.vertical : "", timeLabel].filter(Boolean);

        link.innerHTML = `
            <div class="history-item-top">
                <span class="history-item-query"></span>
                <span class="material-symbols-outlined" style="font-size: 14px; color: #38bdf8; flex-shrink: 0;">open_in_new</span>
            </div>
            <span class="history-item-meta"></span>
        `;
        link.querySelector(".history-item-query").textContent = item.query;
        link.querySelector(".history-item-meta").textContent = metaParts.join(" · ");
        listEl.appendChild(link);
    });
}

function initHistoryModule() {
    const toggleBtn = document.getElementById("history-toggle");
    const drawer = document.getElementById("history-drawer");
    const clearBtn = document.getElementById("history-clear-btn");

    if (toggleBtn && drawer) {
        toggleBtn.addEventListener("click", () => {
            const isOpen = toggleBtn.getAttribute("aria-expanded") === "true";
            toggleBtn.setAttribute("aria-expanded", String(!isOpen));
            drawer.style.display = isOpen ? "none" : "flex";
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            if (!confirm("Clear your saved top 10 search history?")) return;
            localStorage.removeItem(HISTORY_STORAGE_KEY);
            renderHistoryList();
        });
    }

    window.addEventListener("storage", (e) => {
        if (e.key === HISTORY_STORAGE_KEY) {
            renderHistoryList();
        }
    });

    renderHistoryList();
}

function restoreHistoryFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const historyId = params.get("history");
    if (!historyId) return;

    const item = getQueryHistory().find(entry => entry.id === historyId);
    if (!item) return;

    const locInput = document.getElementById("location-input");
    const verticalSelect = document.getElementById("vertical-select");
    const scopeSelect = document.getElementById("scope-select");

    if (locInput && item.location) locInput.value = item.location;
    if (verticalSelect && item.vertical) verticalSelect.value = item.vertical;
    if (scopeSelect && item.scope) scopeSelect.value = item.scope;
    if (item.radius) {
        selectedRadius = item.radius;
        document.querySelectorAll(".radius-pill").forEach(pill => {
            pill.classList.toggle("active", pill.getAttribute("data-radius") === item.radius);
        });
    }

    chatMessages.innerHTML = "";
    addMessage(item.query, "user");
    addMessage(item.response, "assistant");
    conversationLog = [
        { role: "user", text: item.query },
        { role: "assistant", text: item.response },
    ];

    const parsed = updateChartFromResponse(item.response, item.query);
    if (parsed.mapPoints && parsed.mapPoints.length > 0) {
        plotResultMarkersOnMap(parsed.mapPoints);
    } else {
        const locTarget = item.location || extractLocationFromResponse(item.response);
        if (locTarget) geocodeAndCenter(locTarget);
    }
}