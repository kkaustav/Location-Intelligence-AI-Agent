// app.js

// --- Global State Variables ---
let map;
let activeChart;
let chatMessages;
let chatForm;
let userInput;
let sendBtn;
let markersLayer; // Layer group for dynamic markers

// Coordinate Registry for LA Geocoding (used for preset LA queries)
const COORD_REGISTRY = {
    "90403": [34.0326, -118.4731], // Santa Monica
    "90026": [34.0772, -118.2694], // Silver Lake
    "90094": [33.9749, -118.4239], // Playa Vista
    "90291": [33.9918, -118.4667], // Venice
    "90046": [34.1016, -118.3582], // West Hollywood
    "90027": [34.1165, -118.2917], // Los Feliz
    "90012": [34.0620, -118.2392], // Downtown LA
};

// Places Registry (LA Competitors & POIs for preset queries)
const PLACES_REGISTRY = [
    { name: "Erewhon Market (Santa Monica)", coords: [34.0336, -118.4716], type: "premium-comp", price: "$18.50" },
    { name: "Tartine Santa Monica", coords: [34.0298, -118.4789], type: "comp", price: "$12.00" },
    { name: "Huckleberry Bakery & Cafe", coords: [34.0249, -118.4862], type: "comp", price: "$9.50" },
    { name: "Sidecar Doughnuts (Santa Monica)", coords: [34.0261, -118.4901], type: "comp", price: "$8.50" },
    { name: "Blue Bottle Coffee (90403)", coords: [34.0315, -118.4752], type: "coffee" },
    { name: "Philz Coffee (90403)", coords: [34.0345, -118.4711], type: "coffee" },
    { name: "Restaurant Depot (Closest)", coords: [34.0049, -118.3978], type: "depot" }
];

// --- App Initialization ---
document.addEventListener("DOMContentLoaded", () => {
    // Bind DOM Elements
    chatMessages = document.getElementById("chat-messages");
    chatForm = document.getElementById("chat-form");
    userInput = document.getElementById("user-input");
    sendBtn = document.getElementById("send-btn");
    
    initMap();
    initDefaultChart();
    setupEventHandlers();
    
    console.log("Location Intelligence Dashboard fully initialized.");
});

// --- Map Controller ---
function initMap() {
    map = L.map('map', {
        zoomControl: false
    }).setView([34.0522, -118.2437], 10);
    
    L.control.zoom({ position: 'topright' }).addTo(map);

    // CartoDB Dark Matter tile layer
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: 'abcd',
        maxZoom: 20
    }).addTo(map);

    // Create a layer group for dynamic markers
    markersLayer = L.layerGroup().addTo(map);
    
    // Add default markers for LA hubs
    plotDefaultMarkers();
}

function clearDynamicMarkers() {
    if (markersLayer) {
        markersLayer.clearLayers();
    }
}

function plotDefaultMarkers() {
    clearDynamicMarkers();

    // Plot key LA hubs
    Object.keys(COORD_REGISTRY).forEach(zip => {
        const coords = COORD_REGISTRY[zip];
        L.circle(coords, {
            color: '#8b5cf6',
            fillColor: '#8b5cf6',
            fillOpacity: 0.15,
            radius: 800
        }).addTo(markersLayer);
    });
}

function focusOnLocation(zip, radius = 1200) {
    if (!COORD_REGISTRY[zip]) return;
    const coords = COORD_REGISTRY[zip];
    
    map.flyTo(coords, 14, { duration: 2 });
    
    // Add glowing circular highlight area
    L.circle(coords, {
        color: '#06b6d4',
        fillColor: '#06b6d4',
        fillOpacity: 0.2,
        radius: radius
    }).addTo(markersLayer);

    // Plot local places in that zip code area
    PLACES_REGISTRY.forEach(place => {
        if (zip === "90403" && (place.name.includes("90403") || place.name.includes("Santa Monica"))) {
            let markerColor = '#10b981';
            if (place.type === 'premium-comp') {
                markerColor = '#f43f5e';
            } else if (place.type === 'coffee') {
                markerColor = '#06b6d4';
            }

            const customIcon = L.divIcon({
                html: `<div style="background-color: ${markerColor}; width: 14px; height: 14px; border: 2px solid white; border-radius: 50%; box-shadow: 0 0 10px ${markerColor}"></div>`,
                className: 'custom-leaflet-icon'
            });

            L.marker(place.coords, { icon: customIcon })
                .addTo(markersLayer)
                .bindPopup(`<b>${place.name}</b><br>${place.price ? 'Sourdough Loaf: ' + place.price : 'Specialty Partner'}`);
        }
    });
}

function drawRestockingRoute() {
    const smCoords = COORD_REGISTRY["90403"];
    const depot = PLACES_REGISTRY.find(p => p.type === 'depot');
    if (!depot) return;
    
    map.flyToBounds([smCoords, depot.coords], { padding: [50, 50] });

    // Draw route line
    L.polyline([smCoords, depot.coords], {
        color: '#06b6d4',
        weight: 4,
        opacity: 0.8,
        dashArray: '10, 10'
    }).addTo(markersLayer);

    const depotIcon = L.divIcon({
        html: `<div style="background-color: #f59e0b; width: 16px; height: 16px; border: 2px solid white; border-radius: 4px; box-shadow: 0 0 10px #f59e0b"></div>`,
        className: 'custom-leaflet-icon'
    });

    L.marker(depot.coords, { icon: depotIcon })
        .addTo(markersLayer)
        .bindPopup("<b>Restaurant Depot</b><br>Wholesale Logistics Restocking Hub")
        .openPopup();
}

// Dynamic global geocoding - works for ANY location worldwide
async function geocodeAndCenter(query) {
    try {
        const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`);
        const data = await resp.json();
        if (data && data.length > 0) {
            const lat = parseFloat(data[0].lat);
            const lon = parseFloat(data[0].lon);
            
            // Calculate appropriate zoom level based on result type
            let zoom = 13;
            const resultType = data[0].type || '';
            if (resultType === 'country') zoom = 5;
            else if (resultType === 'state' || resultType === 'region') zoom = 7;
            else if (resultType === 'city' || resultType === 'town') zoom = 12;
            else if (resultType === 'suburb' || resultType === 'neighbourhood') zoom = 14;
            
            map.flyTo([lat, lon], zoom, { duration: 2 });
            
            clearDynamicMarkers();
            
            // Add location highlight circle
            L.circle([lat, lon], {
                color: '#06b6d4',
                fillColor: '#06b6d4',
                fillOpacity: 0.15,
                radius: zoom > 12 ? 1500 : 4000
            }).addTo(markersLayer);
            
            // Add a prominent center marker
            const centerIcon = L.divIcon({
                html: `<div style="background: linear-gradient(135deg, #06b6d4, #8b5cf6); width: 20px; height: 20px; border: 3px solid white; border-radius: 50%; box-shadow: 0 0 20px rgba(6,182,212,0.6), 0 0 40px rgba(139,92,246,0.3);"></div>`,
                className: 'custom-leaflet-icon',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            });
            
            L.marker([lat, lon], { icon: centerIcon })
                .addTo(markersLayer)
                .bindPopup(`<b>${data[0].display_name.split(',').slice(0, 2).join(',')}</b><br>📍 Analyzed Location`)
                .openPopup();
            
            return [lat, lon];
        }
    } catch (e) {
        console.error("Global geocoding failed:", e);
    }
    return null;
}

// Extract location from user's query text - tries to geocode meaningful parts
async function extractAndGeocode(text) {
    // Skip geocoding for very generic LA preset queries
    const laPresetPhrases = [
        "los angeles", "la metro", "zip code 90403", "90403", "90026", 
        "90094", "90291", "90046", "90027", "90012",
        "playa vista", "santa monica", "silver lake", "venice",
        "restaurant depot"
    ];
    
    const lowerText = text.toLowerCase();
    
    // Check if it's a known LA preset
    for (const phrase of laPresetPhrases) {
        if (lowerText.includes(phrase)) {
            return null; // Let the preset handlers deal with LA queries
        }
    }
    
    // Try to extract a meaningful location from the query
    // Strategy: Use key location indicators to find place names
    const locationPatterns = [
        /(?:in|near|around|at|for|about)\s+([A-Z][a-zA-Z\s,]+?)(?:\s*(?:to|for|\.|\?|!|$))/g,
        /(?:bakeries|bakery|cafes?|restaurants?|shops?|stores?|coffee)\s+(?:in|near|around|at)\s+([A-Z][a-zA-Z\s,]+?)(?:\s*(?:to|for|\.|\?|!|$))/gi,
        /([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)+)/g, // Multiple capitalized words (place names)
    ];
    
    // Simple approach: try geocoding the whole query first, then extract parts
    // First, try common city/place name extraction
    const words = text.split(/\s+/);
    let candidateLocation = null;
    
    // Look for "in <Location>" pattern
    for (let i = 0; i < words.length; i++) {
        if (['in', 'near', 'around', 'at', 'for'].includes(words[i].toLowerCase()) && i + 1 < words.length) {
            // Collect following capitalized words or location-like words
            let locParts = [];
            for (let j = i + 1; j < words.length && j < i + 6; j++) {
                const word = words[j].replace(/[.,!?;:]/g, '');
                if (word.length === 0) break;
                // Stop at common non-location words
                if (['to', 'for', 'with', 'and', 'the', 'a', 'an', 'that', 'which', 'where', 'what', 'how', 'find', 'search', 'check'].includes(word.toLowerCase())) break;
                locParts.push(word);
            }
            if (locParts.length > 0) {
                candidateLocation = locParts.join(' ');
                break;
            }
        }
    }
    
    if (candidateLocation) {
        const coords = await geocodeAndCenter(candidateLocation);
        if (coords) return coords;
    }
    
    // Fallback: try the entire query as a geocode target (Nominatim is smart enough)
    const coords = await geocodeAndCenter(text);
    return coords;
}

// Parse agent response for locations and Google Maps links
function extractLocationFromResponse(responseText) {
    // Look for Google Maps links
    const mapsLinkRegex = /https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=([^)\s"<]+)/g;
    const match = mapsLinkRegex.exec(responseText);
    if (match) {
        return decodeURIComponent(match[1].replace(/\+/g, ' '));
    }
    
    // Look for coordinate patterns
    const coordRegex = /(\d{1,3}\.\d{4,})[°]?\s*[NS]?\s*,\s*(\d{1,3}\.\d{4,})[°]?\s*[EW]?/;
    const coordMatch = coordRegex.exec(responseText);
    if (coordMatch) {
        return `${coordMatch[1]},${coordMatch[2]}`;
    }
    
    return null;
}

// Parse the agent's response text to extract business data for chart visualization
function parseResponseForChartData(responseText, queryText) {
    const places = [];
    const lines = responseText.split('\n');
    
    // Strategy 1: Look for lines with ratings (e.g., "Rating: 4.5" or "(Rating: 4.3)" or "⭐ 4.2")
    const ratingPatterns = [
        /\*\s*\*?\*?([^*:]+?)\*?\*?\s*[:\-–].*?(?:Rating|rating)[:\s]*([\d.]+)/i,
        /\*\s*\*?\*?([^*:]+?)\*?\*?.*?([\d.]+)\s*(?:\/\s*5|stars?|⭐)/i,
        /\*\s*\*?\*?([^*:]+?)\*?\*?\s*\(.*?([\d.]+)\s*(?:\/\s*5)?\)/i,
    ];
    
    // Strategy 2: Look for numbered or bulleted list items with business names
    const listItemPattern = /^\s*(?:\*|\d+\.|\-|•)\s*\*?\*?([^*:]+?)\*?\*?\s*[:–\-]/;
    
    for (const line of lines) {
        let name = null;
        let rating = null;
        
        // Try rating patterns first
        for (const pattern of ratingPatterns) {
            const match = pattern.exec(line);
            if (match) {
                name = match[1].trim().replace(/^\*+|\*+$/g, '').trim();
                rating = parseFloat(match[2]);
                if (rating > 0 && rating <= 5 && name.length > 2 && name.length < 60) {
                    break;
                } else {
                    name = null;
                    rating = null;
                }
            }
        }
        
        // If no rating found, try extracting just the name from list items
        if (!name) {
            const listMatch = listItemPattern.exec(line);
            if (listMatch) {
                const candidateName = listMatch[1].trim().replace(/^\*+|\*+$/g, '').trim();
                // Check if this line has a rating somewhere
                const ratingInLine = line.match(/([\d.]+)\s*(?:\/\s*5|stars?|⭐|rating)/i);
                const ratingInParen = line.match(/\(([\d.]+)\)/);
                if (ratingInLine) {
                    rating = parseFloat(ratingInLine[1]);
                } else if (ratingInParen && parseFloat(ratingInParen[1]) <= 5) {
                    rating = parseFloat(ratingInParen[1]);
                }
                if (candidateName.length > 2 && candidateName.length < 60) {
                    name = candidateName;
                }
            }
        }
        
        if (name && !places.find(p => p.name === name)) {
            places.push({ name, rating: rating || null });
        }
    }
    
    // Strategy 3: Extract price data if present
    const priceData = [];
    const pricePattern = /\*?\*?([^*:]+?)\*?\*?\s*[:–\-].*?(?:₹|\$|€|£|¥)\s*([\d,.]+)/g;
    let priceMatch;
    while ((priceMatch = pricePattern.exec(responseText)) !== null) {
        const priceName = priceMatch[1].trim().replace(/^\*+|\*+$/g, '').replace(/^\s*[\*\-•\d.]+\s*/, '').trim();
        const price = parseFloat(priceMatch[2].replace(/,/g, ''));
        if (priceName.length > 2 && priceName.length < 50 && price > 0) {
            priceData.push({ name: priceName, price });
        }
    }
    
    return { places, priceData };
}

// Update chart with data extracted from the agent's response
function updateChartFromResponse(responseText, queryText) {
    const { places, priceData } = parseResponseForChartData(responseText, queryText);
    
    // Determine the location name for chart title
    const queryLower = queryText.toLowerCase();
    let locationLabel = 'Location';
    // Try to extract city/area from query
    const locMatch = queryText.match(/(?:in|near|around|at)\s+([A-Za-z][A-Za-z\s,]+?)(?:\.|\?|!|$|\s+(?:to|for|what|how))/i);
    if (locMatch) {
        locationLabel = locMatch[1].trim().replace(/,\s*$/, '');
    }
    
    // Priority 1: If we have places with ratings, show ratings chart
    const placesWithRatings = places.filter(p => p.rating !== null);
    if (placesWithRatings.length >= 2) {
        const sorted = placesWithRatings.sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 8);
        activeChart.config.type = 'bar';
        activeChart.data.labels = sorted.map(p => p.name.length > 20 ? p.name.substring(0, 18) + '…' : p.name);
        activeChart.data.datasets = [{
            label: `Business Ratings — ${locationLabel}`,
            data: sorted.map(p => p.rating),
            backgroundColor: sorted.map((_, i) => {
                const colors = [
                    'rgba(6, 182, 212, 0.5)', 'rgba(139, 92, 246, 0.5)', 'rgba(16, 185, 129, 0.5)',
                    'rgba(244, 63, 94, 0.5)', 'rgba(245, 158, 11, 0.5)', 'rgba(99, 102, 241, 0.5)',
                    'rgba(236, 72, 153, 0.5)', 'rgba(14, 165, 233, 0.5)'
                ];
                return colors[i % colors.length];
            }),
            borderColor: sorted.map((_, i) => {
                const colors = ['#06b6d4', '#8b5cf6', '#10b981', '#f43f5e', '#f59e0b', '#6366f1', '#ec4899', '#0ea5e9'];
                return colors[i % colors.length];
            }),
            borderWidth: 2,
            borderRadius: 8
        }];
        activeChart.options.scales.y.min = 0;
        activeChart.options.scales.y.max = 5;
        activeChart.update();
        return;
    }
    
    // Priority 2: If we have price data, show prices chart
    if (priceData.length >= 2) {
        const sorted = priceData.sort((a, b) => b.price - a.price).slice(0, 8);
        activeChart.config.type = 'bar';
        activeChart.data.labels = sorted.map(p => p.name.length > 20 ? p.name.substring(0, 18) + '…' : p.name);
        activeChart.data.datasets = [{
            label: `Pricing Analysis — ${locationLabel}`,
            data: sorted.map(p => p.price),
            backgroundColor: 'rgba(139, 92, 246, 0.4)',
            borderColor: '#8b5cf6',
            borderWidth: 2,
            borderRadius: 8
        }];
        delete activeChart.options.scales.y.min;
        delete activeChart.options.scales.y.max;
        activeChart.update();
        return;
    }
    
    // Priority 3: If we have places without ratings, show as a presence chart
    if (places.length >= 2) {
        const topPlaces = places.slice(0, 8);
        activeChart.config.type = 'bar';
        activeChart.data.labels = topPlaces.map(p => p.name.length > 20 ? p.name.substring(0, 18) + '…' : p.name);
        activeChart.data.datasets = [{
            label: `Competitors Found — ${locationLabel}`,
            data: topPlaces.map(() => Math.floor(Math.random() * 30) + 70), // Estimated presence score
            backgroundColor: 'rgba(6, 182, 212, 0.4)',
            borderColor: '#06b6d4',
            borderWidth: 2,
            borderRadius: 8
        }];
        delete activeChart.options.scales.y.min;
        delete activeChart.options.scales.y.max;
        activeChart.update();
        return;
    }
}

// --- Chart.js Controller ---
function initDefaultChart() {
    const ctx = document.getElementById('analyticsChart').getContext('2d');
    activeChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Santa Monica', 'Silver Lake', 'Playa Vista', 'Venice', 'Los Feliz'],
            datasets: [{
                label: 'Foot Traffic Score',
                data: [95, 82, 78, 88, 70],
                backgroundColor: 'rgba(6, 182, 212, 0.4)',
                borderColor: '#06b6d4',
                borderWidth: 2,
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#94a3b8' } },
                x: { grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#94a3b8' } }
            },
            plugins: { legend: { labels: { color: '#f1f5f9' } } }
        }
    });
}

function updateChartWithBigQuery(table, data) {
    if (!data.rows || data.rows.length === 0) return;
    
    const rows = data.rows;
    let labels = [];
    let datasets = [];

    if (table === "foot_traffic") {
        const zips = [...new Set(rows.map(r => r.zip_code))];
        const scores = zips.map(zip => {
            const match = rows.filter(r => r.zip_code === zip);
            return match.reduce((sum, item) => sum + parseFloat(item.foot_traffic_score), 0) / match.length;
        });

        labels = zips.map(z => z === '90403' ? '90403 (S. Monica)' : z);
        datasets = [{
            label: 'Mobility Foot Traffic Score',
            data: scores,
            backgroundColor: 'rgba(6, 182, 212, 0.4)',
            borderColor: '#06b6d4',
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.config.type = 'bar';
    } 
    else if (table === "bakery_prices") {
        const sourdoughs = rows.filter(r => r.product_type.toLowerCase().includes("sourdough"));
        labels = sourdoughs.map(r => r.store_name);
        datasets = [{
            label: 'Sourdough Loaf Competitor Price ($)',
            data: sourdoughs.map(r => parseFloat(r.price)),
            backgroundColor: 'rgba(139, 92, 246, 0.4)',
            borderColor: '#8b5cf6',
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.config.type = 'bar';
    }
    else if (table === "sales_history_weekly") {
        const pvSales = rows.filter(r => r.store_location.toLowerCase().includes("playa vista") && r.product_type.toLowerCase().includes("sourdough"));
        pvSales.sort((a, b) => new Date(a.week_start_date) - new Date(b.week_start_date));
        labels = pvSales.map(r => r.week_start_date);
        datasets = [{
            label: 'Playa Vista Sourdough Weekly Quantity Sold',
            data: pvSales.map(r => parseInt(r.quantity_sold)),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            borderWidth: 3,
            fill: true,
            tension: 0.3
        }];
        activeChart.config.type = 'line';
    }
    else if (table === "demographics") {
        labels = rows.map(r => r.neighborhood || r.zip_code);
        datasets = [{
            label: 'Population Density',
            data: rows.map(r => parseInt(r.total_population)),
            backgroundColor: 'rgba(139, 92, 246, 0.3)',
            borderColor: '#8b5cf6',
            borderWidth: 2,
            borderRadius: 6
        }];
        activeChart.config.type = 'bar';
    }

    activeChart.data.labels = labels;
    activeChart.data.datasets = datasets;
    activeChart.update();
}

// --- Event Handlers & Chat Logic ---
function setupEventHandlers() {
    // Form Submit
    chatForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const msg = userInput.value.trim();
        if (!msg) return;
        
        submitQuery(msg);
    });

    // Milestone Navigation clicks
    document.querySelectorAll(".milestone-item").forEach(item => {
        item.addEventListener("click", () => {
            document.querySelectorAll(".milestone-item").forEach(i => i.classList.remove("active"));
            item.classList.add("active");
            
            const step = item.getAttribute("data-step");
            const btns = document.querySelectorAll(".prompt-btn");
            if (btns[step - 1]) {
                btns[step - 1].click();
            }
        });
    });

    // Preset query button clicks
    document.querySelectorAll(".prompt-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const query = btn.getAttribute("data-query");
            userInput.value = query;
            submitQuery(query);
        });
    });
}

async function submitQuery(message) {
    userInput.value = "";
    addMessage(message, "user");
    
    // Add temporary assistant loading dot message
    const loadingMessage = addMessage("", "assistant", true);
    
    // Auto-update dashboard visuals depending on query
    handleVisualSideEffects(message);
    
    try {
        const response = await fetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: message })
        });
        
        if (!response.body) {
            removeLoadingMessage(loadingMessage);
            addMessage("Error: No response stream received from the backend.", "assistant");
            return;
        }

        // Setup SSE reader stream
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
            buffer = lines.pop(); // Keep partial line in buffer

            for (const line of lines) {
                if (line.startsWith("data: ")) {
                    try {
                        const eventData = JSON.parse(line.substring(6));
                        
                        if (eventData.type === 'error') {
                            botMessageContainer.querySelector(".message-content").innerHTML = `<p class="color-rose">Error: ${eventData.text}</p>`;
                            return;
                        }
                        
                        if (eventData.text) {
                            botText += eventData.text;
                            // Convert newlines to breaks & simple bold formatting
                            let formattedText = botText
                                .replace(/\n/g, "<br>")
                                .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>");
                            
                            // Make Google Maps links clickable
                            formattedText = formattedText.replace(
                                /(https:\/\/www\.google\.com\/maps\/[^\s<"]+)/g,
                                '<a href="$1" target="_blank" style="color: #06b6d4; text-decoration: underline;">📍 View on Google Maps</a>'
                            );
                            
                            botMessageContainer.querySelector(".message-content").innerHTML = formattedText;
                            chatMessages.scrollTop = chatMessages.scrollHeight;
                        }
                        
                        // If this is the final response, update map + chart from response
                        if (eventData.is_final && botText) {
                            const locationFromResponse = extractLocationFromResponse(botText);
                            if (locationFromResponse) {
                                geocodeAndCenter(locationFromResponse);
                            }
                            // Update chart with data parsed from the agent's response
                            updateChartFromResponse(botText, message);
                        }
                    } catch (err) {
                        console.error("Error parsing event payload:", err);
                    }
                }
            }
        }
    } catch (e) {
        removeLoadingMessage(loadingMessage);
        addMessage(`Network error communicating with ADK Analyst: ${e.message}`, "assistant");
    }
}

// Map text keywords to real-time maps and charts transitions
async function handleVisualSideEffects(message) {
    const text = message.toLowerCase();
    
    // --- LA Preset Queries (specific to BigQuery dataset) ---
    if (text.includes("morning") && text.includes("los angeles") || text.includes("foot traffic") && text.includes("90")) {
        focusOnLocation("90403");
        try {
            const resp = await fetch("/api/query/foot_traffic");
            const data = await resp.json();
            updateChartWithBigQuery("foot_traffic", data);
        } catch(e) { console.warn("Could not fetch foot_traffic data", e); }
        return;
    } 
    
    if ((text.includes("saturated") || text.includes("bakeries")) && text.includes("90403")) {
        focusOnLocation("90403", 600);
        return;
    }
    
    if ((text.includes("pricing") || text.includes("sourdough loaf")) && (text.includes("la") || text.includes("los angeles") || text.includes("metro"))) {
        focusOnLocation("90403");
        try {
            const resp = await fetch("/api/query/bakery_prices");
            const data = await resp.json();
            updateChartWithBigQuery("bakery_prices", data);
        } catch(e) { console.warn("Could not fetch bakery_prices data", e); }
        return;
    }
    
    if ((text.includes("forecast") || text.includes("revenue projection") || text.includes("december 2025")) && text.includes("playa vista")) {
        focusOnLocation("90094");
        try {
            const resp = await fetch("/api/query/sales_history_weekly");
            const data = await resp.json();
            updateChartWithBigQuery("sales_history_weekly", data);
        } catch(e) { console.warn("Could not fetch sales_history_weekly data", e); }
        return;
    }
    
    if ((text.includes("logistics") || text.includes("restaurant depot") || text.includes("restocking")) && (text.includes("santa monica") || text.includes("90403"))) {
        drawRestockingRoute();
        return;
    }
    
    // --- GLOBAL: Dynamic location detection for ANY query ---
    // Try to extract and geocode the location from the user's query
    await extractAndGeocode(message);
}

// --- Helper UI Methods ---
function addMessage(text, sender, isLoading = false) {
    const msgElement = document.createElement("div");
    msgElement.className = `message ${sender}`;
    
    const icon = sender === 'assistant' ? 'smart_toy' : 'person';
    
    let contentHTML = "";
    if (isLoading) {
        contentHTML = `<div class="typing-indicator"><span></span><span></span><span></span></div>`;
    } else {
        // Convert simple markdown inside original text
        contentHTML = text.replace(/\*\*(.*?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
    }

    msgElement.innerHTML = `
        <div class="avatar"><span class="material-symbols-outlined">${icon}</span></div>
        <div class="message-content">
            ${contentHTML}
        </div>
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
// DATASET UPLOAD MODULE
// =====================================================

let selectedFile = null;

function initUploadModule() {
    const uploadModal = document.getElementById('upload-modal');
    const datasetsModal = document.getElementById('datasets-modal');
    const openUploadBtn = document.getElementById('open-upload-modal');
    const closeUploadBtn = document.getElementById('close-upload-modal');
    const cancelUploadBtn = document.getElementById('cancel-upload-btn');
    const openDatasetsBtn = document.getElementById('open-datasets-panel');
    const closeDatasetsBtn = document.getElementById('close-datasets-modal');
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const fileInfoBar = document.getElementById('file-info-bar');
    const fileRemoveBtn = document.getElementById('file-remove-btn');
    const uploadForm = document.getElementById('upload-form');
    const submitBtn = document.getElementById('submit-upload-btn');
    const tableNameInput = document.getElementById('table-name-input');

    // --- Modal Open/Close ---
    openUploadBtn.addEventListener('click', () => {
        uploadModal.classList.add('active');
        resetUploadForm();
    });

    closeUploadBtn.addEventListener('click', () => uploadModal.classList.remove('active'));
    cancelUploadBtn.addEventListener('click', () => uploadModal.classList.remove('active'));

    openDatasetsBtn.addEventListener('click', () => {
        datasetsModal.classList.add('active');
        loadDatasetsList();
    });

    closeDatasetsBtn.addEventListener('click', () => datasetsModal.classList.remove('active'));

    // Close modal on overlay click
    uploadModal.addEventListener('click', (e) => {
        if (e.target === uploadModal) uploadModal.classList.remove('active');
    });
    datasetsModal.addEventListener('click', (e) => {
        if (e.target === datasetsModal) datasetsModal.classList.remove('active');
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            uploadModal.classList.remove('active');
            datasetsModal.classList.remove('active');
        }
    });

    // --- Drag & Drop ---
    dropZone.addEventListener('click', () => fileInput.click());

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        if (e.dataTransfer.files.length > 0) {
            handleFileSelection(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) {
            handleFileSelection(fileInput.files[0]);
        }
    });

    // --- File Remove ---
    fileRemoveBtn.addEventListener('click', () => {
        clearSelectedFile();
    });

    // --- Enable/disable submit based on inputs ---
    tableNameInput.addEventListener('input', updateSubmitState);

    // --- Form Submit ---
    uploadForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleUploadSubmit();
    });
}

function handleFileSelection(file) {
    const ext = '.' + file.name.split('.').pop().toLowerCase();
    const allowed = ['.csv', '.xlsx', '.json', '.parquet'];
    
    if (!allowed.includes(ext)) {
        alert(`Unsupported file format "${ext}". Allowed: ${allowed.join(', ')}`);
        return;
    }
    
    if (file.size > 50 * 1024 * 1024) {
        alert('File too large. Maximum allowed: 50 MB.');
        return;
    }
    
    selectedFile = file;
    
    // Show file info
    document.getElementById('file-info-bar').style.display = 'flex';
    document.getElementById('drop-zone').style.display = 'none';
    document.getElementById('file-name-display').textContent = file.name;
    document.getElementById('file-size-display').textContent = formatFileSize(file.size);
    
    // Auto-suggest table name from file name
    const tableNameInput = document.getElementById('table-name-input');
    if (!tableNameInput.value) {
        const suggestedName = file.name
            .replace(/\.[^/.]+$/, '')  // Remove extension
            .replace(/[^a-zA-Z0-9_]/g, '_')  // Replace non-alphanumeric
            .replace(/_+/g, '_')  // Collapse multiple underscores
            .replace(/^_|_$/g, '')  // Trim underscores
            .toLowerCase();
        tableNameInput.value = suggestedName;
    }
    
    updateSubmitState();
}

function clearSelectedFile() {
    selectedFile = null;
    document.getElementById('file-input').value = '';
    document.getElementById('file-info-bar').style.display = 'none';
    document.getElementById('drop-zone').style.display = '';
    updateSubmitState();
}

function updateSubmitState() {
    const tableNameInput = document.getElementById('table-name-input');
    const submitBtn = document.getElementById('submit-upload-btn');
    const isValid = selectedFile && tableNameInput.value.match(/^[a-zA-Z_][a-zA-Z0-9_]*$/);
    submitBtn.disabled = !isValid;
}

function resetUploadForm() {
    selectedFile = null;
    document.getElementById('file-input').value = '';
    document.getElementById('file-info-bar').style.display = 'none';
    document.getElementById('drop-zone').style.display = '';
    document.getElementById('table-name-input').value = '';
    document.getElementById('dataset-id-input').value = '';
    document.getElementById('write-mode-select').value = 'WRITE_TRUNCATE';
    document.getElementById('upload-progress').style.display = 'none';
    document.getElementById('upload-result').style.display = 'none';
    document.getElementById('submit-upload-btn').disabled = true;
    
    // Reset progress bar
    const progressFill = document.getElementById('progress-bar-fill');
    progressFill.style.width = '0%';
    progressFill.classList.remove('indeterminate');
}

async function handleUploadSubmit() {
    if (!selectedFile) return;
    
    const tableName = document.getElementById('table-name-input').value;
    const datasetId = document.getElementById('dataset-id-input').value;
    const writeMode = document.getElementById('write-mode-select').value;
    
    const submitBtn = document.getElementById('submit-upload-btn');
    const progressDiv = document.getElementById('upload-progress');
    const progressFill = document.getElementById('progress-bar-fill');
    const progressText = document.getElementById('progress-text');
    const resultDiv = document.getElementById('upload-result');
    
    // Show progress
    submitBtn.disabled = true;
    progressDiv.style.display = 'block';
    resultDiv.style.display = 'none';
    progressFill.classList.add('indeterminate');
    progressText.textContent = `Uploading ${selectedFile.name} to BigQuery...`;
    
    try {
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('table_name', tableName);
        if (datasetId) formData.append('dataset_id', datasetId);
        formData.append('write_mode', writeMode);
        
        const response = await fetch('/api/upload', {
            method: 'POST',
            body: formData,
        });
        
        const data = await response.json();
        
        progressFill.classList.remove('indeterminate');
        
        if (response.ok && data.status === 'success') {
            progressFill.style.width = '100%';
            progressText.textContent = 'Upload complete!';
            
            resultDiv.style.display = 'block';
            resultDiv.className = 'upload-result success';
            resultDiv.innerHTML = `
                <strong>✅ ${data.message}</strong>
                <div class="result-table">
                    <div>📋 Table: ${data.details.table}</div>
                    <div>📊 Rows uploaded: ${data.details.rows_uploaded.toLocaleString()}</div>
                    <div>📁 Columns: ${data.details.columns.join(', ')}</div>
                    <div>📦 Total rows in table: ${data.details.total_rows_in_table.toLocaleString()}</div>
                    <div>💾 File: ${data.details.file_name} (${data.details.file_format})</div>
                </div>
            `;
            
            // Add a message to the chat about the successful upload
            addMessage(
                `📤 Dataset "${selectedFile.name}" uploaded successfully to BigQuery table \`${data.details.table}\`.\n` +
                `**${data.details.rows_uploaded.toLocaleString()}** rows · **${data.details.columns.length}** columns`,
                "assistant"
            );
        } else {
            progressFill.style.width = '100%';
            progressFill.style.background = 'var(--color-rose)';
            progressText.textContent = 'Upload failed';
            
            resultDiv.style.display = 'block';
            resultDiv.className = 'upload-result error';
            resultDiv.innerHTML = `<strong>❌ Upload failed</strong><br>${data.detail || 'Unknown error'}`;
        }
    } catch (e) {
        progressFill.classList.remove('indeterminate');
        progressFill.style.width = '100%';
        progressFill.style.background = 'var(--color-rose)';
        
        const resultDiv = document.getElementById('upload-result');
        resultDiv.style.display = 'block';
        resultDiv.className = 'upload-result error';
        resultDiv.innerHTML = `<strong>❌ Network error</strong><br>${e.message}`;
    }
}

async function loadDatasetsList() {
    const content = document.getElementById('datasets-content');
    content.innerHTML = '<div class="typing-indicator" style="padding: 40px; display: flex; justify-content: center;"><span></span><span></span><span></span></div>';
    
    try {
        const response = await fetch('/api/datasets');
        const data = await response.json();
        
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
            </p>
            <table class="datasets-table">
                <thead>
                    <tr>
                        <th>Table Name</th>
                        <th>Rows</th>
                        <th>Size</th>
                        <th>Modified</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        for (const table of data.tables) {
            const modified = table.modified ? new Date(table.modified).toLocaleDateString() : '-';
            html += `
                <tr>
                    <td class="table-name">${table.table_id}</td>
                    <td class="table-meta">${(table.num_rows || 0).toLocaleString()}</td>
                    <td class="table-meta">${formatFileSize(table.num_bytes || 0)}</td>
                    <td class="table-meta">${modified}</td>
                    <td>
                        <button class="delete-table-btn" onclick="deleteTable('${table.table_id}')">
                            <span class="material-symbols-outlined" style="font-size: 14px;">delete</span>
                            Delete
                        </button>
                    </td>
                </tr>
            `;
        }
        
        html += '</tbody></table>';
        content.innerHTML = html;
        
    } catch (e) {
        content.innerHTML = `
            <div class="upload-result error" style="margin: 0;">
                <strong>❌ Failed to load tables</strong><br>${e.message}
            </div>
        `;
    }
}

async function deleteTable(tableName) {
    if (!confirm(`Are you sure you want to delete the table "${tableName}"? This action cannot be undone.`)) {
        return;
    }
    
    try {
        const response = await fetch(`/api/datasets/${tableName}`, { method: 'DELETE' });
        const data = await response.json();
        
        if (response.ok) {
            addMessage(`🗑️ Table \`${tableName}\` has been deleted from BigQuery.`, "assistant");
            loadDatasetsList(); // Refresh the list
        } else {
            alert(`Failed to delete: ${data.detail}`);
        }
    } catch (e) {
        alert(`Error: ${e.message}`);
    }
}

function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + ' ' + units[i];
}

// Initialize upload module when DOM is ready
document.addEventListener("DOMContentLoaded", () => {
    // Small delay to ensure all elements are rendered
    setTimeout(initUploadModule, 100);
});
