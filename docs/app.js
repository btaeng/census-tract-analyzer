// First and foremost, we initialize the map to look at the continental US
const map = L.map("map").setView([37.8, -96], 4);

// OpenStreetMap tiles
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

// Initialize view stack and data cache
const viewStack = ['national']; 
// The data cache is for storing data fetched from the server (located in the api folder) to avoid repeated fetches
const dataCache = {
  states: null,
  counties: {},
  tracts: {},
  statesIncome: null,
  countiesIncome: {},
  tractsIncome: {},
  statesAge: null,
  countiesAge: {},
  tractsAge: {}
};

const stateLayer = L.layerGroup().addTo(map);
const countyLayer = L.layerGroup().addTo(map);
const tractLayer = L.layerGroup().addTo(map);
const selectedTracts = new Set();
const tractLayersById = new Map();
let currentTractGeoJson = null;
const selectedCounties = new Set();
const countyLayersById = new Map();
let currentCountyGeoJson = null;

// The color cache is used to store colors for each ethnicity label
const colorCache = {};

let viewMode = 'mce';
let targetEthnicity = null;
let incomeMode = false;
let selectedIncomeType = 'median_household_income';
let ageMode = false;
let selectedAgeGroup = 'under_5';
let colorOverlayEnabled = true;

// This function determines style based on properties, view mode, and view level (state, county, tract)
function getFeatureStyle(feature, level) {
    const props = feature.properties;
    let id; 
    let data; 
    let incomeData;
    let ageData;

    if (level === 1) {
        id = props.STATEFP;
        data = dataCache.states[id];
        incomeData = dataCache.statesIncome ? dataCache.statesIncome[id] : null;
        ageData = dataCache.statesAge ? dataCache.statesAge[id] : null;
    } else if (level === 2) {
        id = viewStack[1] + props.COUNTYFP;
        data = dataCache.counties[viewStack[1]] ? dataCache.counties[viewStack[1]][id] : null;
        incomeData = dataCache.countiesIncome[viewStack[1]] ? dataCache.countiesIncome[viewStack[1]][id] : null;
        ageData = dataCache.countiesAge[viewStack[1]] ? dataCache.countiesAge[viewStack[1]][id] : null;
    } else if (level === 3) {
        id = viewStack[2] + props.TRACTCE;
        data = dataCache.tracts[viewStack[2]] ? dataCache.tracts[viewStack[2]][id] : null;
        incomeData = dataCache.tractsIncome[viewStack[2]] ? dataCache.tractsIncome[viewStack[2]][id] : null;
        ageData = dataCache.tractsAge[viewStack[2]] ? dataCache.tractsAge[viewStack[2]][id] : null;
    }

    if (!data) return { fillOpacity: 0, weight: 0 };

    let style;
    if (ageMode && ageData) {
        const ageCount = ageData[selectedAgeGroup];
        const totalPop = data.total_geo_pop || 1;
        const percentage = totalPop > 0 ? (ageCount / totalPop) * 100 : 0;
        style = {
            fillColor: getAgeHeatColor(percentage),
            fillOpacity: 0.85,
            color: "white",
            weight: 0.5
        };
    } else if (incomeMode && incomeData) {
        const income = incomeData[selectedIncomeType];
        style = {
            fillColor: getIncomeHeatColor(income),
            fillOpacity: 0.85,
            color: "white",
            weight: 0.5
        };
    } else if (viewMode === 'heatmap' && targetEthnicity) {
        const match = data.details.find(e => e.label === targetEthnicity);
        const pct = match ? match.percent_of_geo : 0;
        style = {
            fillColor: getHeatColor(targetEthnicity, pct),
            fillOpacity: 0.85,
            color: "white",
            weight: 0.5
        };
    } else {
        style = {
            fillColor: getDynamicColor(data.mce),
            fillOpacity: 0.6,
            color: "white",
            weight: level === 3 ? 0.3 : 1
        };
    }

    if (!colorOverlayEnabled) style.fillOpacity = 0;
    return style;
}

let currentMaxPct = 0;
let currentMaxIncome = 0;
let currentMaxAgePercentage = 0;

function getHeatColor(label, percentage) {
    const baseColor = getDynamicColor(label);
    const hue = baseColor.match(/\d+/)[0];
    const ratio = currentMaxPct > 0 ? (percentage / currentMaxPct) : 0;
    const lightness = 95 - (ratio * 65); 
    return `hsl(${hue}, 85%, ${lightness}%)`;
}

function getIncomeHeatColor(income) {
    if (!income) return "hsl(0, 0%, 85%)";
    const ratio = currentMaxIncome > 0 ? (income / currentMaxIncome) : 0;
    const lightness = 85 - (ratio * 65);
    return `hsl(120, 90%, ${lightness}%)`;
}

function getAgeHeatColor(percentage) {
    if (!percentage) return "hsl(0, 0%, 94%)";
    const ratio = currentMaxAgePercentage > 0 ? (percentage / currentMaxAgePercentage) : 0;
    const lightness = 80 - (ratio * 55);
    return `hsl(300, 100%, ${lightness}%)`;
}

function clearAllLayers() {
  [stateLayer, countyLayer, tractLayer].forEach(l => l.clearLayers());
}

function fillDatalist(listId, dataMap) {
  const list = document.getElementById(listId);
  list.innerHTML = "";
  const sorted = Object.entries(dataMap).sort((a, b) => a[1].name.localeCompare(b[1].name));
  
  sorted.forEach(([id, obj]) => {
    const opt = document.createElement("option");
    opt.value = obj.name;
    opt.dataset.id = id;
    list.appendChild(opt);
  });
}

function findAndZoom(layerGroup, propertyName, targetValue) {
  layerGroup.eachLayer(item => {
    if (item.eachLayer) {
      item.eachLayer(layer => {
        if (layer.feature && layer.feature.properties[propertyName] === targetValue) {
          map.fitBounds(layer.getBounds());
        }
      });
    } else if (item.feature && item.feature.properties[propertyName] === targetValue) {
      map.fitBounds(item.getBounds());
    }
  });
}

function getTractSelectionStyle() {
  return {
    color: "#e65c00",
    fillColor: "#ffbf00",
    fillOpacity: colorOverlayEnabled ? 0.8 : 0,
    weight: 2
  };
}

function getCountySelectionStyle() {
  return {
    color: "#e65c00",
    fillColor: "#ffbf00",
    fillOpacity: colorOverlayEnabled ? 0.8 : 0,
    weight: 2
  };
}

function updateCountyCombineControls() {
  const toggle = document.getElementById("combineCountiesToggle");
  const status = document.getElementById("combineCountyStatus");
  const clearButton = document.getElementById("clearCountySelection");
  const available = viewStack.length === 2;

  toggle.disabled = !available;
  clearButton.hidden = selectedCounties.size === 0;
  if (!available) {
    toggle.checked = false;
    status.textContent = "Select a state to combine counties.";
  } else if (selectedCounties.size > 0) {
    const countLabel = selectedCounties.size === 1 ? "county" : "counties";
    status.textContent = `${selectedCounties.size} ${countLabel} selected. Click to add or remove.`;
  } else {
    status.textContent = toggle.checked
      ? "Click counties on the map to combine them."
      : "Turn on to select multiple counties.";
  }
}

function clearCountySelection(restoreDetails = true) {
  selectedCounties.forEach(countyId => {
    const layer = countyLayersById.get(countyId);
    if (layer && currentCountyGeoJson) currentCountyGeoJson.resetStyle(layer);
  });
  selectedCounties.clear();
  updateCountyCombineControls();
  if (restoreDetails && viewStack.length === 2) showDetails(viewStack[1], "state");
}

function toggleCountySelection(countyId) {
  const layer = countyLayersById.get(countyId);
  if (selectedCounties.has(countyId)) {
    selectedCounties.delete(countyId);
    if (layer && currentCountyGeoJson) currentCountyGeoJson.resetStyle(layer);
  } else {
    selectedCounties.add(countyId);
    if (layer) layer.setStyle(getCountySelectionStyle());
  }

  updateCountyCombineControls();
  if (selectedCounties.size > 0) showCombinedCountyDetails();
  else if (viewStack.length === 2) showDetails(viewStack[1], "state");
}

function updateCombineControls() {
  const toggle = document.getElementById("combineTractsToggle");
  const status = document.getElementById("combineSelectionStatus");
  const clearButton = document.getElementById("clearTractSelection");
  const available = viewStack.length === 3 || viewStack.length === 4;

  toggle.disabled = !available;
  clearButton.hidden = selectedTracts.size === 0;
  if (!available) {
    toggle.checked = false;
    status.textContent = "Select a county to combine tracts.";
  } else if (selectedTracts.size > 0) {
    status.textContent = `${selectedTracts.size} tract${selectedTracts.size === 1 ? "" : "s"} selected. Click to add or remove.`;
  } else {
    status.textContent = toggle.checked
      ? "Click tracts on the map to combine them."
      : "Turn on to select multiple tracts.";
  }
}

function aggregateGeographies(geoIds, dataMap, ageDataMap, incomeDataMap, geographyType) {
  const labels = new Map();
  const ageData = {};
  let totalPopulation = 0;

  geoIds.forEach(geoId => {
    const geoData = dataMap[geoId];
    if (!geoData) return;

    totalPopulation += Number(geoData.total_geo_pop) || 0;
    geoData.details.forEach(detail => {
      const group = labels.get(detail.label) || { pop: 0, alonePopulation: 0 };
      const population = Number(detail.pop) || 0;
      group.pop += population;
      group.alonePopulation += population * (Number(detail.percent_alone) || 0) / 100;
      labels.set(detail.label, group);
    });

    const geoAge = ageDataMap[geoId];
    if (geoAge) {
      Object.entries(geoAge).forEach(([key, value]) => {
        if (key !== "name") ageData[key] = (ageData[key] || 0) + (Number(value) || 0);
      });
    }
  });

  const details = Array.from(labels, ([label, group]) => ({
    label,
    pop: group.pop,
    percent_alone: group.pop ? Math.round(group.alonePopulation / group.pop * 1000) / 10 : 0,
    percent_of_geo: totalPopulation ? Math.round(group.pop / totalPopulation * 1000) / 10 : 0
  })).sort((a, b) => b.pop - a.pop);
  const geographyName = geoIds.length === 1
    ? geographyType
    : geographyType === "county" ? "counties" : "tracts";

  return {
    data: {
      name: `Combined ${geoIds.length} ${geographyName}`,
      mce: details.length ? details[0].label : "No data",
      total_geo_pop: totalPopulation,
      details
    },
    ageData: Object.keys(ageData).length ? ageData : null,
    incomeData: geoIds.length === 1 ? incomeDataMap[geoIds[0]] || null : null,
    incomeNote: geoIds.length > 1
      ? `Median income is not combined because ${geographyType} medians cannot be added or averaged accurately.`
      : null
  };
}

function clearTractSelection(restoreDetails = true) {
  selectedTracts.forEach(tractId => {
    const layer = tractLayersById.get(tractId);
    if (layer && currentTractGeoJson) currentTractGeoJson.resetStyle(layer);
  });
  selectedTracts.clear();
  updateCombineControls();
  if (restoreDetails) restoreCurrentDetails();
}

function toggleTractSelection(tractId) {
  const layer = tractLayersById.get(tractId);
  if (selectedTracts.has(tractId)) {
    selectedTracts.delete(tractId);
    if (layer && currentTractGeoJson) currentTractGeoJson.resetStyle(layer);
  } else {
    selectedTracts.add(tractId);
    if (layer) layer.setStyle(getTractSelectionStyle());
  }

  updateCombineControls();
  if (selectedTracts.size > 0) showCombinedTractDetails();
  else restoreCurrentDetails();
}

function buildCombinedTractData() {
  const parentKey = viewStack[2];
  return aggregateGeographies(
    Array.from(selectedTracts),
    dataCache.tracts[parentKey] || {},
    dataCache.tractsAge[parentKey] || {},
    dataCache.tractsIncome[parentKey] || {},
    "tract"
  );
}

function buildCombinedCountyData() {
  const stateFips = viewStack[1];
  return aggregateGeographies(
    Array.from(selectedCounties),
    dataCache.counties[stateFips] || {},
    dataCache.countiesAge[stateFips] || {},
    dataCache.countiesIncome[stateFips] || {},
    "county"
  );
}

function showCombinedTractDetails() {
  const combined = buildCombinedTractData();
  showDetails(null, "tract", combined);
}

function showCombinedCountyDetails() {
  showDetails(null, "county", buildCombinedCountyData());
}

function restoreCurrentDetails() {
  if (viewStack.length === 4) showDetails(viewStack[3], "tract");
  else if (viewStack.length === 3) showDetails(viewStack[2], "county");
}

document.getElementById("stateSearch").addEventListener("input", async (e) => {
  const val = e.target.value;
  const list = document.getElementById("stateList");
  const opt = Array.from(list.options).find(o => o.value === val);

  if (opt) {
    const fips = opt.dataset.id;

    clearAllLayers();
    viewStack.length = 0;
    viewStack.push('national', fips);

    await loadCountyLevel(fips);
    
    syncSearchUI();
    updateBackButton();
    showDetails(fips, 'state');
  }
});

document.getElementById("countySearch").addEventListener("input", async (e) => {
  const val = e.target.value;
  const list = document.getElementById("countyList");
  const opt = Array.from(list.options).find(o => o.value === val);

  if (opt) {
    const coFips = opt.dataset.id;
    if (document.getElementById("combineCountiesToggle").checked) {
      findAndZoom(countyLayer, "COUNTYFP", coFips.slice(-3));
      toggleCountySelection(coFips);
      return;
    }

    const stFips = coFips.substring(0, 2);
    
    viewStack.length = 0;
    viewStack.push('national', stFips, coFips);

    await loadTractLevel(coFips);
    
    syncSearchUI();
    updateBackButton();
    showDetails(coFips, 'county');
  }
});

document.getElementById("tractSearch").addEventListener("input", (e) => {
  const val = e.target.value;
  const list = document.getElementById("tractList");
  const opt = Array.from(list.options).find(o => o.value === val);

  if (opt) {
    const tFips = opt.dataset.id;
    const tShortFips = tFips.slice(-6);

    if (document.getElementById("combineTractsToggle").checked) {
      findAndZoom(tractLayer, "TRACTCE", tShortFips);
      toggleTractSelection(tFips);
      return;
    }

    // Update stack
    if (viewStack.length === 4) viewStack[3] = tFips;
    else viewStack.push(tFips);

    // Zoom to existing shape
    findAndZoom(tractLayer, "TRACTCE", tShortFips);

    showDetails(tFips, 'tract');
    syncSearchUI();
  }
});

function handleVisibility() {
  const zoom = map.getZoom();
  const level = viewStack.length;

  const SHAPE_THRESHOLD = 2;

  if (zoom < SHAPE_THRESHOLD) {
    [stateLayer, countyLayer, tractLayer].forEach(l => map.removeLayer(l));
  } else {
    if (level === 1) { map.addLayer(stateLayer); map.removeLayer(countyLayer); map.removeLayer(tractLayer); }
    if (level === 2) { map.addLayer(countyLayer); map.removeLayer(stateLayer); map.removeLayer(tractLayer); }
    if (level === 3) { map.addLayer(tractLayer); map.removeLayer(stateLayer); map.removeLayer(countyLayer); }
  }
}

map.on("zoomend", handleVisibility);

function getDynamicColor(label) {
  if (colorCache[label]) return colorCache[label];

  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = label.charCodeAt(i) + ((hash << 5) - hash);
  }

  const hue = Math.abs(hash * 137.508) % 360; 

  const color = `hsl(${hue}, 75%, 45%)`;
  colorCache[label] = color;
  return color;
}

function updateBackButton() {
  const btn = document.getElementById("backButton");
  btn.style.display = viewStack.length > 1 ? "block" : "none";
}

function syncSearchUI() {
  const sIn = document.getElementById("stateSearch");
  const cIn = document.getElementById("countySearch");
  const tIn = document.getElementById("tractSearch");
  const level = viewStack.length;

  if (level === 1) {
    sIn.value = "";
    cIn.value = ""; cIn.disabled = true; cIn.placeholder = "Select a state first...";
    tIn.value = ""; tIn.disabled = true; tIn.placeholder = "Select a county first...";
  } else if (level === 2) {
    const stateFips = viewStack[1];
    const stateData = dataCache.states[stateFips];
    sIn.value = stateData ? stateData.name : stateFips;
    cIn.value = ""; cIn.disabled = false; cIn.placeholder = "Search County...";
    tIn.value = ""; tIn.disabled = true; tIn.placeholder = "Select a county first...";
  } else if (level === 3) {
    const stateFips = viewStack[1];
    const countyFullFips = viewStack[2];
    const stateData = dataCache.states[stateFips];
    const countyData = dataCache.counties[stateFips] ? dataCache.counties[stateFips][countyFullFips] : null;
    
    sIn.value = stateData ? stateData.name : stateFips;
    cIn.value = countyData ? countyData.name : countyFullFips;
    
    cIn.disabled = false;
    tIn.value = ""; tIn.disabled = false; tIn.placeholder = "Search Tract...";
  } else if (level === 4) {
    const stateFips = viewStack[1];
    const countyFullFips = viewStack[2];
    const tractFullFips = viewStack[3];

    const stateData = dataCache.states[stateFips];
    const countyData = dataCache.counties[stateFips] ? dataCache.counties[stateFips][countyFullFips] : null;
    const tractData = dataCache.tracts[countyFullFips] ? dataCache.tracts[countyFullFips][tractFullFips] : null;

    sIn.value = stateData ? stateData.name : stateFips;
    cIn.value = countyData ? countyData.name : countyFullFips;
    tIn.value = tractData ? tractData.name : tractFullFips;

    cIn.disabled = false;
    tIn.disabled = false;
  }

  updateCombineControls();
  updateCountyCombineControls();
}

async function goBack() {
  clearCountySelection(false);
  viewStack.pop();
  const target = viewStack[viewStack.length - 1];

  [stateLayer, countyLayer, tractLayer].forEach(l => l.clearLayers());

  if (target === 'national') {
    initStateMap();
    map.setView([37.8, -96], 4);
  } else if (target.length === 2) {
    await loadCountyLevel(target);
  } else if (target.length === 5) {
    await loadTractLevel(target);
  }
  
  updateBackButton();
  handleVisibility();
  syncSearchUI();
  
  if (target === 'national') {
    document.getElementById("infoPanel").classList.add("hidden");
  } else if (target.length === 2) {
    showDetails(target, 'state');
  } else if (target.length === 5) {
    showDetails(target, 'county');
  }
}

document.getElementById("backButton").addEventListener("click", goBack);

async function getCachedData(endpoint, cacheKey, cacheType) {
  if (cacheType === 'states' && dataCache.states) return dataCache.states;
  if (cacheType === 'counties' && dataCache.counties[cacheKey]) return dataCache.counties[cacheKey];
  if (cacheType === 'tracts' && dataCache.tracts[cacheKey]) return dataCache.tracts[cacheKey];

  let localPath = "";
  if (cacheType === 'states') localPath = "api/states.json";
  if (cacheType === 'counties') localPath = `api/counties/${cacheKey}.json`;
  if (cacheType === 'tracts') localPath = `api/tracts/${cacheKey}.json`;

  const resp = await fetch(localPath);
  const data = await resp.json();

  if (cacheType === 'states') dataCache.states = data;
  if (cacheType === 'counties') dataCache.counties[cacheKey] = data;
  if (cacheType === 'tracts') dataCache.tracts[cacheKey] = data;

  return data;
}

async function getCachedIncomeData(cacheKey, cacheType) {
  if (cacheType === 'states' && dataCache.statesIncome) return dataCache.statesIncome;
  if (cacheType === 'counties' && dataCache.countiesIncome[cacheKey]) return dataCache.countiesIncome[cacheKey];
  if (cacheType === 'tracts' && dataCache.tractsIncome[cacheKey]) return dataCache.tractsIncome[cacheKey];

  let localPath = "";
  if (cacheType === 'states') localPath = "api/income/states.json";
  if (cacheType === 'counties') localPath = `api/income/counties/${cacheKey}.json`;
  if (cacheType === 'tracts') localPath = `api/income/tracts/${cacheKey}.json`;

  try {
    const resp = await fetch(localPath);
    const data = await resp.json();

    if (cacheType === 'states') dataCache.statesIncome = data;
    if (cacheType === 'counties') dataCache.countiesIncome[cacheKey] = data;
    if (cacheType === 'tracts') dataCache.tractsIncome[cacheKey] = data;

    return data;
  } catch (e) {
    console.log("Income data not available for", cacheKey);
    return {};
  }
}

async function getCachedAgeData(cacheKey, cacheType) {
  if (cacheType === 'states' && dataCache.statesAge) return dataCache.statesAge;
  if (cacheType === 'counties' && dataCache.countiesAge[cacheKey]) return dataCache.countiesAge[cacheKey];
  if (cacheType === 'tracts' && dataCache.tractsAge[cacheKey]) return dataCache.tractsAge[cacheKey];

  let localPath = "";
  if (cacheType === 'states') localPath = "api/age/states.json";
  if (cacheType === 'counties') localPath = `api/age/counties/${cacheKey}.json`;
  if (cacheType === 'tracts') localPath = `api/age/tracts/${cacheKey}.json`;

  try {
    const resp = await fetch(localPath);
    const data = await resp.json();

    if (cacheType === 'states') dataCache.statesAge = data;
    if (cacheType === 'counties') dataCache.countiesAge[cacheKey] = data;
    if (cacheType === 'tracts') dataCache.tractsAge[cacheKey] = data;

    return data;
  } catch (e) {
    console.log("Age data not available for", cacheKey);
    return {};
  }
}

function updateEthnicityList(detailsArray) {
    const list = document.getElementById("ethList");
    const uniqueEthnicities = new Set();
    
    detailsArray.forEach(geoEntry => {
        if (geoEntry.details) {
            geoEntry.details.forEach(group => uniqueEthnicities.add(group.label));
        }
    });

    list.innerHTML = "";
    Array.from(uniqueEthnicities).sort().forEach(eth => {
        const opt = document.createElement("option");
        opt.value = eth;
        list.appendChild(opt);
    });
}

async function initStateMap() {
  try {
    const geoResp = await fetch("static/data/us-states.geojson");
    const statesGeo = await geoResp.json();
    const mceData = await getCachedData("/api/states-mce", null, 'states');
    await getCachedIncomeData(null, 'states');
    await getCachedAgeData(null, 'states');
    fillDatalist("stateList", mceData);
    updateEthnicityList(Object.values(mceData));

    const geojson = L.geoJSON(statesGeo, {
      style: (feature) => getFeatureStyle(feature, 1),
      onEachFeature: (feature, layer) => {
        const name = feature.properties.NAME;
        const stateFips = feature.properties.STATEFP;
        const stateData = mceData[stateFips];
        layer.bindTooltip(`${name || 'Tract '+feature.properties.TRACTCE} (${stateData.mce})`, {
          sticky: true,
          direction: 'top',
          className: 'geo-tooltip'
        });
        if (!stateData) return;

        layer.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          viewStack.push(stateFips);
          syncSearchUI();
          updateBackButton();
          map.fitBounds(e.target.getBounds());
          loadCountyLevel(stateFips);
          showDetails(stateFips, 'state');
        });
        layer.on('mouseover', function (e) {
          this.setStyle({
            weight: 3,
            color: '#00ffff',
            fillOpacity: colorOverlayEnabled ? 0.8 : 0
          });
          this.bringToFront();
        });
        layer.on('mouseout', function (e) {
          geojson.resetStyle(this);
        });
      }
    }).addTo(stateLayer);
    handleVisibility();
  } catch (err) {
    console.error("Initialization failed:", err);
  }
}

async function loadCountyLevel(stateFips) {
  try {
    clearTractSelection(false);
    clearCountySelection(false);
    countyLayersById.clear();
    currentCountyGeoJson = null;
    countyLayer.clearLayers();
    stateLayer.clearLayers();

    const geoResp = await fetch(`static/data/counties/${stateFips}.geojson`);
    if (!geoResp.ok) throw new Error("GeoJSON file not found on server");
    const countiesGeo = await geoResp.json();
    const mceData = await getCachedData(`/api/counties-mce?state=${stateFips}`, stateFips, 'counties');
    await getCachedIncomeData(stateFips, 'counties');
    await getCachedAgeData(stateFips, 'counties');
    fillDatalist("countyList", mceData);
    updateEthnicityList(Object.values(mceData));

    const geojson = L.geoJSON(countiesGeo, {
      style: (feature) => getFeatureStyle(feature, 2),
      onEachFeature: (feature, layer) => {
        const name = feature.properties.NAME;
        const shortCo = String(feature.properties.COUNTYFP).padStart(3, '0');
        const fullCoID = stateFips + shortCo; 
        const countyData = mceData[fullCoID];

        layer.bindTooltip(`${name || 'Tract '+feature.properties.TRACTCE} (${countyData.mce})`, {
          sticky: true,
          direction: 'top',
          className: 'geo-tooltip'
        });
        if (!countyData) return;

        countyLayersById.set(fullCoID, layer);
        layer.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (document.getElementById("combineCountiesToggle").checked) {
            toggleCountySelection(fullCoID);
            return;
          }
          viewStack.push(fullCoID);
          syncSearchUI();
          updateBackButton();
          map.fitBounds(e.target.getBounds());
          loadTractLevel(fullCoID);
          showDetails(fullCoID, 'county');
        });
        layer.on('mouseover', function (e) {
          this.setStyle({
            weight: 3,
            color: '#00ffff',
            fillOpacity: colorOverlayEnabled ? 0.8 : 0
          });
          this.bringToFront();
        });
        layer.on('mouseout', function (e) {
          if (selectedCounties.has(fullCoID)) this.setStyle(getCountySelectionStyle());
          else geojson.resetStyle(this);
        });
      }
    }).addTo(countyLayer);
    currentCountyGeoJson = geojson;
    map.fitBounds(geojson.getBounds());
    handleVisibility();
  } catch (err) {
    console.error("Failed to load counties:", err);
  }
}

async function loadTractLevel(coFips) {
  try {
    clearCountySelection(false);
    countyLayersById.clear();
    currentCountyGeoJson = null;
    clearTractSelection(false);
    tractLayersById.clear();
    currentTractGeoJson = null;
    tractLayer.clearLayers();
    countyLayer.clearLayers();
    
    const geoid = coFips;
    const geoResp = await fetch(`static/data/tracts/${geoid}.geojson`);
    const tractsGeo = await geoResp.json();
    const mceData = await getCachedData(`/api/tracts-mce?county=${coFips}`, coFips, 'tracts');
    await getCachedIncomeData(coFips, 'tracts');
    await getCachedAgeData(coFips, 'tracts');
    fillDatalist("tractList", mceData);
    updateEthnicityList(Object.values(mceData));

    const geojson = L.geoJSON(tractsGeo, {
      style: (f) => getFeatureStyle(f, 3),
      onEachFeature: (f, layer) => {
        const parentKey = viewStack[2];
        const shortTract = String(f.properties.TRACTCE).padStart(6, '0');
        const fullTractID = parentKey + shortTract;
        const tractData = mceData[fullTractID];
        const mceLabel = tractData ? ` (${tractData.mce})` : " (No Data)";
        layer.bindTooltip(`${f.properties.NAME || 'Tract ' + shortTract}${mceLabel}`, {
          sticky: true,
          direction: 'top',
          className: 'geo-tooltip'
        });
        if (!tractData) return;

        tractLayersById.set(fullTractID, layer);
        layer.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (document.getElementById("combineTractsToggle").checked) {
            toggleTractSelection(fullTractID);
            return;
          }
          if (viewStack.length === 4) {
            viewStack[3] = fullTractID;
          } else {
            viewStack.push(fullTractID);
          }
          updateBackButton();
          map.fitBounds(e.target.getBounds());
          showDetails(fullTractID, 'tract');
        });
        layer.on('mouseover', function (e) {
          this.setStyle({
            weight: 3,
            color: '#00ffff',
            fillOpacity: colorOverlayEnabled ? 0.8 : 0
          });
          this.bringToFront();
        });
        layer.on('mouseout', function (e) {
          if (selectedTracts.has(fullTractID)) this.setStyle(getTractSelectionStyle());
          else geojson.resetStyle(this);
        });
      }
    }).addTo(tractLayer);
    currentTractGeoJson = geojson;
    map.fitBounds(geojson.getBounds());
    handleVisibility();
  } catch (err) {
    console.error("Tract load failed", err);
  }
}

function showDetails(geoId, type, combinedData = null) {
    const panel = document.getElementById("infoPanel");
    const content = document.getElementById("statsContent");
    
    let data;
    let incomeData;
    let ageData;
    if (combinedData) {
      data = combinedData.data;
      incomeData = combinedData.incomeData;
      ageData = combinedData.ageData;
    } else if (type === 'state') {
      data = dataCache.states[geoId];
      incomeData = dataCache.statesIncome ? dataCache.statesIncome[geoId] : null;
      ageData = dataCache.statesAge ? dataCache.statesAge[geoId] : null;
    } else if (type === 'county') {
      data = dataCache.counties[viewStack[1]][geoId];
      incomeData = dataCache.countiesIncome[viewStack[1]] ? dataCache.countiesIncome[viewStack[1]][geoId] : null;
      ageData = dataCache.countiesAge[viewStack[1]] ? dataCache.countiesAge[viewStack[1]][geoId] : null;
    } else if (type === 'tract') {
        const parentKey = viewStack[2]; 
        if (dataCache.tracts[parentKey]) {
            data = dataCache.tracts[parentKey][geoId];
            incomeData = dataCache.tractsIncome[parentKey] ? dataCache.tractsIncome[parentKey][geoId] : null;
            ageData = dataCache.tractsAge[parentKey] ? dataCache.tractsAge[parentKey][geoId] : null;
        }
    }

    if (!data) {
      console.error(`Data not found for ${type}: ${geoId} in parent ${viewStack[2]}`);
      return;
    }

    panel.classList.remove("hidden");
    
    // Reset to details tab
    document.getElementById("statsContent").style.display = "block";
    document.getElementById("rankingsContent").style.display = "none";
    document.getElementById("incomeRankingsContent").style.display = "none";
    document.getElementById("ageRankingsContent").style.display = "none";
    document.querySelectorAll(".tab-button").forEach(b => b.classList.remove("active"));
    document.querySelector("[data-tab='details']").classList.add("active");
    
    // Show tabs if appropriate
    const level = viewStack.length;
    const ethRankingsTab = document.getElementById("ethRankingsTab");
    const incomeRankingsTab = document.getElementById("incomeRankingsTab");
    const ageRankingsTab = document.getElementById("ageRankingsTab");
    
    if (combinedData) {
        document.getElementById("tabContainer").style.display = "none";
    } else if (level === 2 || level === 3) {
        if (ageMode) {
            document.getElementById("tabContainer").style.display = "flex";
            ethRankingsTab.style.display = "none";
            incomeRankingsTab.style.display = "none";
            ageRankingsTab.style.display = "block";
        } else if (incomeMode) {
            document.getElementById("tabContainer").style.display = "flex";
            ethRankingsTab.style.display = "none";
            incomeRankingsTab.style.display = "block";
            ageRankingsTab.style.display = "none";
        } else if (viewMode === 'heatmap' && targetEthnicity) {
            document.getElementById("tabContainer").style.display = "flex";
            ethRankingsTab.style.display = "block";
            incomeRankingsTab.style.display = "none";
            ageRankingsTab.style.display = "none";
        } else {
            document.getElementById("tabContainer").style.display = "none";
        }
    } else {
        document.getElementById("tabContainer").style.display = "none";
    }
    
    const ageGroupLabels = {
        "under_5": "Under 5",
        "age_5_9": "5-9",
        "age_10_14": "10-14",
        "age_15_19": "15-19",
        "age_20_24": "20-24",
        "age_25_29": "25-29",
        "age_30_34": "30-34",
        "age_35_39": "35-39",
        "age_40_44": "40-44",
        "age_45_49": "45-49",
        "age_50_54": "50-54",
        "age_55_59": "55-59",
        "age_60_64": "60-64",
        "age_65_69": "65-69",
        "age_70_74": "70-74",
        "age_75_79": "75-79",
        "age_80_84": "80-84",
        "age_85_plus": "85+"
    };
    
    let ageHtml = "";
    if (ageData) {
        const totalPopulation = data.total_geo_pop || 1;
        const ageTableRows = Object.entries(ageGroupLabels).map(([key, label]) => {
            const count = ageData[key] || 0;
            const percentage = totalPopulation > 0 ? ((count / totalPopulation) * 100).toFixed(1) : 'N/A';
            return `<tr><td>${label}</td><td>${count.toLocaleString()}</td><td>${percentage}%</td></tr>`;
        }).join('');
        
        ageHtml = `
            <div style="margin-bottom: 15px; padding: 10px; background: #f0f0f0; border-radius: 4px;">
                <h3 style="margin-top: 0; margin-bottom: 8px; font-size: 0.95em;">Age Data</h3>
                <table style="font-size: 0.9em;">
                    <thead>
                        <tr><th>Age Group</th><th>Population</th><th>% of Geo</th></tr>
                    </thead>
                    <tbody>
                        ${ageTableRows}
                    </tbody>
                </table>
            </div>
        `;
    }
    
    let incomeHtml = "";
    if (incomeData) {
        const hhi = incomeData.median_household_income ? `$${incomeData.median_household_income.toLocaleString()}` : "N/A";
        const mfi = incomeData.median_family_income ? `$${incomeData.median_family_income.toLocaleString()}` : "N/A";
        const pci = incomeData.per_capita_income ? `$${incomeData.per_capita_income.toLocaleString()}` : "N/A";
        incomeHtml = `
            <div style="margin-bottom: 15px; padding: 10px; background: #f0f0f0; border-radius: 4px;">
                <h3 style="margin-top: 0; margin-bottom: 8px; font-size: 0.95em;">Income Data</h3>
                <table style="font-size: 0.9em;">
                    <tr><td><strong>Median Household Income:</strong></td><td>${hhi}</td></tr>
                    <tr><td><strong>Median Family Income:</strong></td><td>${mfi}</td></tr>
                    <tr><td><strong>Per Capita Income:</strong></td><td>${pci}</td></tr>
                </table>
            </div>
        `;
    } else if (combinedData && combinedData.incomeNote) {
        incomeHtml = `
            <p style="margin-bottom: 15px; color: #666;">
                ${combinedData.incomeNote}
            </p>
        `;
    }
    
    const totalPopulation = data.total_geo_pop || 0;
    
    content.innerHTML = `
        <h2 style="margin-top:0; font-size:1.2em;">${data.name}</h2>
        <p style="margin-top:-10px; color:#666;">Dominant: ${data.mce}</p>
        <p style="margin-top:-5px; color:#666;">Total Population: ${totalPopulation.toLocaleString()}</p>
        ${ageHtml}
        ${incomeHtml}
        <h3 style="margin-top: 15px; margin-bottom: 8px; font-size: 0.95em;">Ethnicity Data</h3>
        <table>
            <thead>
                <tr><th>Group</th><th>Pop</th><th>% Alone</th><th>% of Geo</th></tr>
            </thead>
            <tbody>
                ${data.details.map(e => `
                    <tr>
                        <td class="clickable-eth" onclick="triggerHeatmap('${e.label}')" style="cursor:pointer; color:blue; text-decoration:underline;">${e.label}</td>
                        <td>${e.pop.toLocaleString()}</td>
                        <td>${e.percent_alone}%</td>
                        <td>${totalPopulation > 0 ? ((e.pop / totalPopulation) * 100).toFixed(1) : 'N/A'}%</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

function zoomToGeography(geoId, level) {
    let layerGroup;
    let propertyName;
    
    if (level === 2) {
        layerGroup = countyLayer;
        propertyName = 'COUNTYFP';
        const countyFips = geoId.substring(2, 5);
        findAndZoom(layerGroup, propertyName, countyFips);
    } else if (level === 3) {
        layerGroup = tractLayer;
        propertyName = 'TRACTCE';
        const tractCE = geoId.slice(-6);
        findAndZoom(layerGroup, propertyName, tractCE);
    }
}

function showRankings() {
    const level = viewStack.length;
    if (level !== 2 && level !== 3) return; // Only show rankings at state/county level
    
    const rankingsContent = document.getElementById("rankingsContent");
    let dataMap;
    
    if (level === 2) {
        dataMap = dataCache.counties[viewStack[1]];
    } else if (level === 3) {
        dataMap = dataCache.tracts[viewStack[2]];
    }
    
    if (!dataMap || !targetEthnicity) return;
    
    // Build array of geographies with sorted percentages
    const rankings = Object.entries(dataMap).map(([id, data]) => {
        const match = data.details.find(e => e.label === targetEthnicity);
        return {
            id: id,
            name: data.name,
            percentage: match ? match.percent_of_geo : 0,
            percent_alone: match ? match.percent_alone : 0,
            population: match ? match.pop : 0
        };
    }).sort((a, b) => b.percentage - a.percentage);
    
    rankingsContent.innerHTML = `
        <h3 style="margin-top:0; font-size:1.1em;">${targetEthnicity}</h3>
        <p style="margin-top:-10px; color:#666;">Ranked by % of geography</p>
        <table>
            <thead>
                <tr>
                    <th class="sort-col" data-col="name">Geography</th>
                    <th class="sort-col" data-col="percentage">% of Geo</th>
                    <th class="sort-col" data-col="percent_alone">% Alone</th>
                    <th class="sort-col" data-col="population">Pop</th>
                </tr>
            </thead>
            <tbody>
                ${rankings.map(r => `
                    <tr>
                        <td class="clickable-geog" onclick="zoomToGeography('${r.id}', ${level})" style="cursor:pointer; color:blue; text-decoration:underline;">${r.name}</td>
                        <td>${r.percentage}%</td>
                        <td>${r.percent_alone}%</td>
                        <td>${r.population.toLocaleString()}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    // Attach sort handlers
    rankingsContent.querySelectorAll('.sort-col').forEach(th => {
        th.addEventListener('click', (e) => sortTable(e.target));
    });
}

function sortTable(header) {
    const table = header.closest('table');
    const col = header.dataset.col;
    const tbody = table.querySelector('tbody');
    const rows = Array.from(tbody.querySelectorAll('tr'));
    
    // Determine sort direction
    const isAsc = header.classList.contains('sort-asc');
    
    // Clear all sort indicators
    table.querySelectorAll('th').forEach(h => {
        h.classList.remove('sort-asc', 'sort-desc');
    });
    
    // Sort rows
    rows.sort((a, b) => {
        let aVal, bVal;
        const cellIndex = Array.from(a.cells).indexOf(a.cells[Array.from(header.parentElement.cells).indexOf(header)]);
        
        aVal = a.cells[cellIndex].textContent.trim();
        bVal = b.cells[cellIndex].textContent.trim();
        
        // Try to parse as number (remove % and all commas)
        const aNum = parseFloat(aVal.replace('%', '').replace(/,/g, '').replace('$', ''));
        const bNum = parseFloat(bVal.replace('%', '').replace(/,/g, '').replace('$', ''));
        
        if (!isNaN(aNum) && !isNaN(bNum)) {
            return isAsc ? aNum - bNum : bNum - aNum;
        }
        
        // String comparison
        return isAsc ? bVal.localeCompare(aVal) : aVal.localeCompare(bVal);
    });
    
    // Update header styling
    header.classList.add(isAsc ? 'sort-desc' : 'sort-asc');
    
    // Reorder rows
    rows.forEach(row => tbody.appendChild(row));
}

function showIncomeRankings() {
    const level = viewStack.length;
    if (level !== 2 && level !== 3) return; // Only show rankings at state/county level
    
    const incomeRankingsContent = document.getElementById("incomeRankingsContent");
    let incomeDataMap;
    
    if (level === 2) {
        incomeDataMap = dataCache.countiesIncome[viewStack[1]];
    } else if (level === 3) {
        incomeDataMap = dataCache.tractsIncome[viewStack[2]];
    }
    
    if (!incomeDataMap) return;
    
    // Get label for selected income type
    const incomeLabel = selectedIncomeType === 'median_household_income' ? 'Median Household Income' : 
                        selectedIncomeType === 'median_family_income' ? 'Median Family Income' : 'Per Capita Income';
    
    // Build array of geographies with sorted income values
    const rankings = Object.entries(incomeDataMap).map(([id, data]) => {
        return {
            id: id,
            name: data.name,
            income: data[selectedIncomeType] || 0
        };
    }).filter(r => r.income > 0).sort((a, b) => b.income - a.income);
    
    incomeRankingsContent.innerHTML = `
        <h3 style="margin-top:0; font-size:1.1em;">${incomeLabel}</h3>
        <p style="margin-top:-10px; color:#666;">Ranked by income</p>
        <table>
            <thead>
                <tr>
                    <th class="sort-col" data-col="name">Geography</th>
                    <th class="sort-col" data-col="income">Income</th>
                </tr>
            </thead>
            <tbody>
                ${rankings.map(r => `
                    <tr>
                        <td class="clickable-geog" onclick="zoomToGeography('${r.id}', ${level})" style="cursor:pointer; color:blue; text-decoration:underline;">${r.name}</td>
                        <td>$${r.income.toLocaleString()}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    // Attach sort handlers
    incomeRankingsContent.querySelectorAll('.sort-col').forEach(th => {
        th.addEventListener('click', (e) => sortTable(e.target));
    });
}

function showAgeRankings() {
    const level = viewStack.length;
    if (level !== 2 && level !== 3) return; // Only show rankings at county/tract level
    
    const ageRankingsContent = document.getElementById("ageRankingsContent");
    let ageDataMap;
    let dataMap;
    
    if (level === 2) {
        ageDataMap = dataCache.countiesAge[viewStack[1]];
        dataMap = dataCache.counties[viewStack[1]];
    } else if (level === 3) {
        ageDataMap = dataCache.tractsAge[viewStack[2]];
        dataMap = dataCache.tracts[viewStack[2]];
    }
    
    if (!ageDataMap || !dataMap) return;
    
    const ageGroupLabels = {
        "under_5": "Under 5",
        "age_5_9": "5-9",
        "age_10_14": "10-14",
        "age_15_19": "15-19",
        "age_20_24": "20-24",
        "age_25_29": "25-29",
        "age_30_34": "30-34",
        "age_35_39": "35-39",
        "age_40_44": "40-44",
        "age_45_49": "45-49",
        "age_50_54": "50-54",
        "age_55_59": "55-59",
        "age_60_64": "60-64",
        "age_65_69": "65-69",
        "age_70_74": "70-74",
        "age_75_79": "75-79",
        "age_80_84": "80-84",
        "age_85_plus": "85+"
    };
    
    const ageLabel = ageGroupLabels[selectedAgeGroup] || selectedAgeGroup;
    
    // Build array of geographies with sorted age counts
    const rankings = Object.entries(ageDataMap).map(([id, ageData]) => {
        const geoData = dataMap[id];
        if (!geoData) return null;  // Skip if no MCE data for this geoid
        const count = ageData[selectedAgeGroup] || 0;
        const totalPop = geoData.total_geo_pop || 1;
        const percentage = totalPop > 0 ? ((count / totalPop) * 100).toFixed(1) : 0;
        return {
            id: id,
            name: geoData.name,
            count: count,
            percentage: percentage
        };
    }).filter(r => r && r.count > 0).sort((a, b) => b.count - a.count);
    
    ageRankingsContent.innerHTML = `
        <h3 style="margin-top:0; font-size:1.1em;">${ageLabel}</h3>
        <p style="margin-top:-10px; color:#666;">Ranked by population</p>
        <table>
            <thead>
                <tr>
                    <th class="sort-col" data-col="name">Geography</th>
                    <th class="sort-col" data-col="count">Count</th>
                    <th class="sort-col" data-col="percentage">% of Geo</th>
                </tr>
            </thead>
            <tbody>
                ${rankings.map(r => `
                    <tr>
                        <td class="clickable-geog" onclick="zoomToGeography('${r.id}', ${level})" style="cursor:pointer; color:blue; text-decoration:underline;">${r.name}</td>
                        <td>${r.count.toLocaleString()}</td>
                        <td>${r.percentage}%</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    // Attach sort handlers
    ageRankingsContent.querySelectorAll('.sort-col').forEach(th => {
        th.addEventListener('click', (e) => sortTable(e.target));
    });
}

function updateMapStyles() {
    const level = Math.min(viewStack.length, 3);
    let activeLayerGroup;
    let dataMap;
    let incomeDataMap;
    let ageDataMap;
    
    if (level === 1) { 
        activeLayerGroup = stateLayer; 
        dataMap = dataCache.states;
        incomeDataMap = dataCache.statesIncome;
        ageDataMap = dataCache.statesAge;
    } else if (level === 2) { 
        activeLayerGroup = countyLayer; 
        dataMap = dataCache.counties[viewStack[1]];
        incomeDataMap = dataCache.countiesIncome[viewStack[1]];
        ageDataMap = dataCache.countiesAge[viewStack[1]];
    } else if (level === 3) { 
        activeLayerGroup = tractLayer; 
        dataMap = dataCache.tracts[viewStack[2]];
        incomeDataMap = dataCache.tractsIncome[viewStack[2]];
        ageDataMap = dataCache.tractsAge[viewStack[2]];
    }

    if (!dataMap) return;

    if (viewMode === 'heatmap' && targetEthnicity) {
        let max = 0;
        Object.values(dataMap).forEach(geo => {
            const match = geo.details.find(e => e.label === targetEthnicity);
            if (match && match.percent_of_geo > max) max = match.percent_of_geo;
        });
        currentMaxPct = max;
    } else if (ageMode && ageDataMap) {
        let max = 0;
        const totalPopData = dataMap;
        Object.keys(ageDataMap).forEach(id => {
            const geoData = totalPopData[id];
            if (!geoData) return;  // Skip if no MCE data for this geoid
            const ageCount = ageDataMap[id][selectedAgeGroup];
            const totalPop = geoData.total_geo_pop || 1;
            if (totalPop > 0 && ageCount) {
                const pct = (ageCount / totalPop) * 100;
                if (pct > max) max = pct;
            }
        });
        currentMaxAgePercentage = max;
    } else if (incomeMode && incomeDataMap) {
        let max = 0;
        Object.values(incomeDataMap).forEach(geo => {
            const income = geo[selectedIncomeType];
            if (income && income > max) max = income;
        });
        currentMaxIncome = max;
    }
    
    activeLayerGroup.eachLayer(geojson => {
        if (geojson.setStyle) {
            geojson.eachLayer(layer => {
                const props = layer.feature.properties;
                let id;
                if (level === 1) id = props.STATEFP;
                else if (level === 2) id = viewStack[1] + props.COUNTYFP;
                else if (level === 3) id = viewStack[2] + props.TRACTCE;
                const data = dataMap[id];
                if (!data) return;

                layer.setStyle(getFeatureStyle(layer.feature, level));
                if (level === 2 && selectedCounties.has(id)) {
                    layer.setStyle(getCountySelectionStyle());
                }
                if (level === 3 && selectedTracts.has(id)) {
                    layer.setStyle(getTractSelectionStyle());
                }

                let tooltipContent = props.NAME || `Tract ${props.TRACTCE}`;
                if (ageMode && ageDataMap && ageDataMap[id]) {
                    const ageGroupLabels = {
                        "under_5": "Under 5",
                        "age_5_9": "5-9",
                        "age_10_14": "10-14",
                        "age_15_19": "15-19",
                        "age_20_24": "20-24",
                        "age_25_29": "25-29",
                        "age_30_34": "30-34",
                        "age_35_39": "35-39",
                        "age_40_44": "40-44",
                        "age_45_49": "45-49",
                        "age_50_54": "50-54",
                        "age_55_59": "55-59",
                        "age_60_64": "60-64",
                        "age_65_69": "65-69",
                        "age_70_74": "70-74",
                        "age_75_79": "75-79",
                        "age_80_84": "80-84",
                        "age_85_plus": "85+"
                    };
                    const ageLabel = ageGroupLabels[selectedAgeGroup] || selectedAgeGroup;
                    const count = ageDataMap[id][selectedAgeGroup] || 0;
                    const totalPop = data.total_geo_pop || 1;
                    const percentage = totalPop > 0 ? ((count / totalPop) * 100).toFixed(1) : 0;
                    tooltipContent += `: ${ageLabel} ${percentage}%`;
                } else if (incomeMode && incomeDataMap && incomeDataMap[id]) {
                    const income = incomeDataMap[id][selectedIncomeType];
                    const label = selectedIncomeType === 'median_household_income' ? 'HH Income' : 
                                  selectedIncomeType === 'median_family_income' ? 'Family Income' : 'Per Capita';
                    tooltipContent += income ? `: $${income.toLocaleString()}` : `: N/A`;
                } else if (viewMode === 'heatmap' && targetEthnicity) {
                    const match = data.details.find(e => e.label === targetEthnicity);
                    const pct = match ? match.percent_of_geo : 0;
                    tooltipContent += `: ${pct}%`;
                } else {
                    tooltipContent += ` (${data.mce})`;
                }
                layer.setTooltipContent(tooltipContent);
            });
        }
    });
}

document.getElementById("ethSearch").addEventListener("input", (e) => {
    const val = e.target.value;
    const list = document.getElementById("ethList");
    const exists = Array.from(list.options).some(opt => opt.value === val);

    if (exists) {
        targetEthnicity = val;
        viewMode = 'heatmap';
        incomeMode = false;
        ageMode = false;
        document.getElementById("incomeToggle").checked = false;
        document.getElementById("incomeTypeSelect").style.display = "none";
        document.getElementById("ageToggle").checked = false;
        document.getElementById("ageGroupSelect").style.display = "none";
        document.getElementById("clearHeatmap").style.display = "block";
        updateMapStyles();
        handleVisibility();
        
        // Show rankings tab if at state or county level
        const level = viewStack.length;
        if (level === 2 || level === 3) {
            document.getElementById("tabContainer").style.display = "flex";
            document.getElementById("ethRankingsTab").style.display = "block";
            document.getElementById("incomeRankingsTab").style.display = "none";
            document.getElementById("ageRankingsTab").style.display = "none";
            showRankings();
        }
    }
});

document.getElementById("clearHeatmap").onclick = () => {
    viewMode = 'mce';
    targetEthnicity = null;
    document.getElementById("ethSearch").value = "";
    document.getElementById("clearHeatmap").style.display = "none";
    document.getElementById("incomeRankingsContent").style.display = "none";
    document.getElementById("ageRankingsContent").style.display = "none";
    if (!incomeMode && !ageMode) {
        document.getElementById("tabContainer").style.display = "none";
    }
    document.getElementById("rankingsContent").style.display = "none";
    document.getElementById("statsContent").style.display = "block";
    document.querySelectorAll(".tab-button").forEach(b => b.classList.remove("active"));
    document.querySelector("[data-tab='details']").classList.add("active");
    updateMapStyles();
    handleVisibility();
};

window.triggerHeatmap = (label) => {
    document.getElementById("ethSearch").value = label;
    targetEthnicity = label;
    viewMode = 'heatmap';
    incomeMode = false;
    ageMode = false;
    document.getElementById("incomeToggle").checked = false;
    document.getElementById("incomeTypeSelect").style.display = "none";
    document.getElementById("ageToggle").checked = false;
    document.getElementById("ageGroupSelect").style.display = "none";
    document.getElementById("clearHeatmap").style.display = "block";
    updateMapStyles();
    handleVisibility();
    
    // Show rankings tab if at state or county level
    const level = viewStack.length;
    if (level === 2 || level === 3) {
        document.getElementById("tabContainer").style.display = "flex";
        document.getElementById("ethRankingsTab").style.display = "block";
        document.getElementById("incomeRankingsTab").style.display = "none";
        document.getElementById("ageRankingsTab").style.display = "none";
        showRankings();
    }
};

document.getElementById("incomeToggle").addEventListener("change", async (e) => {
    incomeMode = e.target.checked;
    const select = document.getElementById("incomeTypeSelect");
    select.style.display = incomeMode ? "block" : "none";
    
    if (incomeMode) {
        // Disable other modes
        ageMode = false;
        viewMode = 'mce';
        document.getElementById("ageToggle").checked = false;
        document.getElementById("ageGroupSelect").style.display = "none";
        document.getElementById("ethSearch").value = "";
        
        // Load income data if not already loaded
        const level = viewStack.length;
        if (level >= 1) {
            await getCachedIncomeData(null, 'states');
        }
        if (level >= 2) {
            const stFips = viewStack[1];
            await getCachedIncomeData(stFips, 'counties');
        }
        if (level >= 3) {
            const coFips = viewStack[2];
            await getCachedIncomeData(coFips, 'tracts');
        }
        
        // Calculate max income for heatmap scaling
        updateMaxIncomeValue();
        
        // Show income rankings if at appropriate level
        if (level === 2 || level === 3) {
            document.getElementById("incomeRankingsTab").style.display = "block";
            document.getElementById("ethRankingsTab").style.display = "none";
            document.getElementById("tabContainer").style.display = "flex";
            showIncomeRankings();
        }
    }
    
    updateMapStyles();
    handleVisibility();
});

document.getElementById("incomeTypeSelect").addEventListener("change", (e) => {
    selectedIncomeType = e.target.value;
    updateMaxIncomeValue();
    updateMapStyles();
    handleVisibility();
    
    // Update income rankings if visible
    const level = viewStack.length;
    if ((level === 2 || level === 3) && document.getElementById("incomeRankingsContent").style.display !== "none") {
        showIncomeRankings();
    }
});

document.getElementById("ageToggle").addEventListener("change", async (e) => {
    ageMode = e.target.checked;
    const select = document.getElementById("ageGroupSelect");
    select.style.display = ageMode ? "block" : "none";
    
    if (ageMode) {
        // Disable other modes
        incomeMode = false;
        viewMode = 'mce';
        document.getElementById("incomeToggle").checked = false;
        document.getElementById("incomeTypeSelect").style.display = "none";
        document.getElementById("ethSearch").value = "";
        
        // Load age data if not already loaded
        const level = viewStack.length;
        if (level >= 1) {
            await getCachedAgeData(null, 'states');
        }
        if (level >= 2) {
            const stFips = viewStack[1];
            await getCachedAgeData(stFips, 'counties');
        }
        if (level >= 3) {
            const coFips = viewStack[2];
            await getCachedAgeData(coFips, 'tracts');
        }
        
        // Show age rankings if at appropriate level
        if (level === 2 || level === 3) {
            document.getElementById("ageRankingsTab").style.display = "block";
            document.getElementById("ethRankingsTab").style.display = "none";
            document.getElementById("incomeRankingsTab").style.display = "none";
            document.getElementById("tabContainer").style.display = "flex";
            showAgeRankings();
        }
    }
    
    updateMapStyles();
    handleVisibility();
});

document.getElementById("ageGroupSelect").addEventListener("change", (e) => {
    selectedAgeGroup = e.target.value;
    updateMapStyles();
    handleVisibility();
    
    // Update age rankings if visible
    const level = viewStack.length;
    if ((level === 2 || level === 3) && document.getElementById("ageRankingsContent").style.display !== "none") {
        showAgeRankings();
    }
});

function updateMaxIncomeValue() {
    let max = 0;
    const level = viewStack.length;
    
    if (level === 1 && dataCache.statesIncome) {
        Object.values(dataCache.statesIncome).forEach(d => {
            const val = d[selectedIncomeType];
            if (val && val > max) max = val;
        });
    } else if (level === 2 && dataCache.countiesIncome[viewStack[1]]) {
        Object.values(dataCache.countiesIncome[viewStack[1]]).forEach(d => {
            const val = d[selectedIncomeType];
            if (val && val > max) max = val;
        });
    } else if (level === 3 && dataCache.tractsIncome[viewStack[2]]) {
        Object.values(dataCache.tractsIncome[viewStack[2]]).forEach(d => {
            const val = d[selectedIncomeType];
            if (val && val > max) max = val;
        });
    }
    
    currentMaxIncome = max;
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("colorOverlayToggle").addEventListener("change", (e) => {
        colorOverlayEnabled = e.target.checked;
        updateMapStyles();
    });

    updateCombineControls();
    updateCountyCombineControls();
    document.getElementById("combineTractsToggle").addEventListener("change", (e) => {
        if (!e.target.checked) clearTractSelection();
        else updateCombineControls();
    });
    document.getElementById("clearTractSelection").addEventListener("click", () => {
        clearTractSelection();
    });
    document.getElementById("combineCountiesToggle").addEventListener("change", (e) => {
        if (!e.target.checked) clearCountySelection();
        else updateCountyCombineControls();
    });
    document.getElementById("clearCountySelection").addEventListener("click", () => {
        clearCountySelection();
    });

    document.getElementById("togglePanel").addEventListener("click", (e) => {
        e.stopPropagation();
        const panel = document.getElementById("infoPanel");
        const btn = document.getElementById("togglePanel");
        panel.classList.toggle("collapsed");
        btn.textContent = panel.classList.contains("collapsed") ? "+" : "−";
    });

    document.getElementById("closePanel").addEventListener("click", (e) => {
        e.stopPropagation();
        document.getElementById("infoPanel").classList.add("hidden");
    });

    // Tab switching functionality
    document.querySelectorAll(".tab-button").forEach(button => {
        button.addEventListener("click", (e) => {
            const tab = e.target.dataset.tab;
            const statsContent = document.getElementById("statsContent");
            const rankingsContent = document.getElementById("rankingsContent");
            const incomeRankingsContent = document.getElementById("incomeRankingsContent");
            const ageRankingsContent = document.getElementById("ageRankingsContent");
            
            // Update button states
            document.querySelectorAll(".tab-button").forEach(b => b.classList.remove("active"));
            e.target.classList.add("active");
            
            // Update content visibility
            if (tab === "details") {
                statsContent.style.display = "block";
                rankingsContent.style.display = "none";
                incomeRankingsContent.style.display = "none";
                ageRankingsContent.style.display = "none";
            } else if (tab === "rankings") {
                statsContent.style.display = "none";
                rankingsContent.style.display = "block";
                incomeRankingsContent.style.display = "none";
                ageRankingsContent.style.display = "none";
            } else if (tab === "incomeRankings") {
                statsContent.style.display = "none";
                rankingsContent.style.display = "none";
                incomeRankingsContent.style.display = "block";
                ageRankingsContent.style.display = "none";
            } else if (tab === "ageRankings") {
                statsContent.style.display = "none";
                rankingsContent.style.display = "none";
                incomeRankingsContent.style.display = "none";
                ageRankingsContent.style.display = "block";
            }
        });
    });

    initStateMap();
});