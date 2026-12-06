import fs from "node:fs";

const timetablePath = new URL("../data/timetable.json", import.meta.url);
const catalogPath = new URL("../data/stations.json", import.meta.url);
const distancesPath = new URL("../data/kippu-navi-distances-source.json", import.meta.url);
const timetable = JSON.parse(fs.readFileSync(timetablePath, "utf8"));
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
// For future distance refreshes, download the public distances.json from
// https://kippu-navi.com/data/downloads/distances.json to this path first.
if (!fs.existsSync(distancesPath)) {
  throw new Error(`Download the published distance JSON from https://kippu-navi.com/data/downloads/distances.json and save it as ${distancesPath.pathname}`);
}
const distanceSource = JSON.parse(fs.readFileSync(distancesPath, "utf8"));

const normalize = (name) => name.replace(/ヶ/g, "ケ").replace(/第２/g, "第2").trim();
const catalogStations = new Map();
for (const line of catalog.lines) {
  for (const station of line.stations || []) catalogStations.set(normalize(station.name), station);
}
const normalizeDistanceName = (name) => name
  .normalize("NFKC")
  .replace(/[（(][^）)]*[）)]/g, "")
  .replace(/ヶ/g, "ケ")
  .trim();

const sourceGroups = new Map();
for (const record of distanceSource.records || []) {
  const groupKey = `${record.lineName}|${record.kind}`;
  if (!sourceGroups.has(groupKey)) sourceGroups.set(groupKey, []);
  sourceGroups.get(groupKey).push(record);
}
for (const records of sourceGroups.values()) records.sort((a, b) => a.order - b.order);

const sourceEdges = new Map();
const distanceGraph = new Map();
const pairKey = (a, b) => [a, b].sort().join("\u0000");
function addGraphEdge(from, to, km) {
  if (!distanceGraph.has(from)) distanceGraph.set(from, []);
  distanceGraph.get(from).push([to, km]);
}
for (const records of sourceGroups.values()) {
  for (let i = 1; i < records.length; i += 1) {
    const from = normalizeDistanceName(records[i - 1].station);
    const to = normalizeDistanceName(records[i].station);
    const km = Math.abs(Number(records[i].eigyoDeciKm) - Number(records[i - 1].eigyoDeciKm)) / 10;
    if (!from || !to || !Number.isFinite(km) || km <= 0) continue;
    const key = pairKey(from, to);
    if (!sourceEdges.has(key)) sourceEdges.set(key, []);
    sourceEdges.get(key).push({ from, to, km, lineName: records[i].lineName });
    addGraphEdge(from, to, km);
    addGraphEdge(to, from, km);
  }
}

function sourceLineNameHints(line) {
  const aliases = {
    "上越新幹線(上越線)": ["上越線"],
    "宇都宮線": ["東北本線"],
    "京浜東北線": ["東北本線", "東海道本線"],
    "湘南新宿ライン": ["東北本線", "東海道本線", "横須賀線"],
    "上野東京ライン": ["東北本線", "東海道本線"],
    "埼京線": ["赤羽線", "東北本線"],
    "成田エクスプレス": ["総武本線", "東海道本線", "中央本線", "山手線", "成田線"],
    "仙石東北ライン": ["東北本線", "仙石線"]
  };
  const names = [line.name, ...(aliases[line.name] || [])];
  for (const part of line.name.split(/[（(]/).slice(1)) {
    const bracketName = part.replace(/[）)].*$/, "").trim();
    if (bracketName && !/[～~〜]/.test(bracketName)) names.push(bracketName);
  }
  const coreName = line.name.replace(/[（(].*$/, "").trim();
  if (coreName) names.push(coreName);
  return [...new Set(names)];
}

function sourceGraphDistance(start, end) {
  if (start === end) return 0;
  const distances = new Map([[start, 0]]);
  const visited = new Set();
  while (true) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const [station, distance] of distances) {
      if (!visited.has(station) && distance < nearestDistance) {
        nearest = station;
        nearestDistance = distance;
      }
    }
    if (nearest === null) return null;
    if (nearest === end) return nearestDistance;
    visited.add(nearest);
    for (const [next, segmentKm] of distanceGraph.get(nearest) || []) {
      const candidate = nearestDistance + segmentKm;
      if (candidate < (distances.get(next) ?? Infinity)) distances.set(next, candidate);
    }
  }
}

function sourceSegmentDistance(line, fromName, toName) {
  const from = normalizeDistanceName(fromName);
  const to = normalizeDistanceName(toName);
  const candidates = sourceEdges.get(pairKey(from, to)) || [];
  if (candidates.length) {
    const hints = sourceLineNameHints(line);
    candidates.sort((a, b) => {
      const aRank = hints.indexOf(a.lineName);
      const bRank = hints.indexOf(b.lineName);
      return (aRank < 0 ? 999 : aRank) - (bRank < 0 ? 999 : bRank);
    });
    return { km: candidates[0].km, method: "published-adjacent-km" };
  }
  const km = sourceGraphDistance(from, to);
  return km === null ? null : { km, method: "sum-of-published-adjacent-km" };
}

// Alias readings for timetable entries that are absent from the JR East-only catalog
// (including the Hokkaido Shinkansen extension and variant station spellings).
const aliases = {
  "鷹ノ巣": ["たかのす", "Takanosu"],
  "四ツ谷": ["よつや", "Yotsuya"],
  "市ケ谷": ["いちがや", "Ichigaya"],
  "空港第２ビル": ["くうこうだいにびる", "Narita Airport Terminal 2·3"],
  "成田空港": ["なりたくうこう", "Narita Airport"],
  "鹿島サッカースタジアム": ["かしまさっかーすたじあむ", "Kashima Soccer Stadium"],
  "奥津軽いまべつ": ["おくつがるいまべつ", "Oku-Tsugaru-Imabetsu"],
  "木古内": ["きこない", "Kikonai"],
  "新函館北斗": ["しんはこだてほくと", "Shin-Hakodate-Hokuto"]
};

function estimateMaxSpeed(line) {
  if (/新幹線/.test(line.name)) {
    if (/東北/.test(line.name)) return 320;
    if (/北海道/.test(line.name)) return 260;
    if (/上越/.test(line.name)) return 240;
    return 260;
  }
  if (/成田エクスプレス|中央本線|東海道本線|高崎線|宇都宮線|常磐線|総武本線/.test(line.name)) return 120;
  if (/東北本線|奥羽本線|羽越本線|上越線|信越本線|外房線|内房線/.test(line.name)) return 110;
  if (/山手|京浜東北|中央線|南武|横浜|埼京|京葉|武蔵野|横須賀|湘南新宿|上野東京/.test(line.name)) return 100;
  return 95;
}

// The catalog merges the Rifu spur into the Tohoku Main Line. Split it into its own
// route while preserving station metadata and keeping Iwakiri as the branch origin.
const tohoku = timetable.lines.find((line) => line.id === "jreast-11231");
if (tohoku && !timetable.lines.some((line) => line.id === "jreast-rifu")) {
  const iwakiri = tohoku.stations.findIndex((station) => station.name === "岩切");
  const newRifu = tohoku.stations.findIndex((station) => station.name === "新利府");
  const rifu = tohoku.stations.findIndex((station) => station.name === "利府");
  if (iwakiri >= 0 && newRifu === iwakiri + 1 && rifu === newRifu + 1) {
    const branch = [tohoku.stations[iwakiri], tohoku.stations[newRifu], tohoku.stations[rifu]]
      .map((station, index) => ({
        ...station,
        distance: index === 0 ? 0 : null,
        distanceIsEstimate: true
      }));
    tohoku.stations.splice(newRifu, 2);
    const dirTemplate = tohoku.directions || [];
    const directions = dirTemplate.map((direction) => ({
      ...direction,
      stationLabels: Object.fromEntries(branch.map((station) => [station.name,
        direction.stationLabels?.[station.name] || direction.name]))
    }));
    for (const direction of tohoku.directions || []) {
      delete direction.stationLabels?.["新利府"];
      delete direction.stationLabels?.["利府"];
    }
    timetable.lines.push({
      id: "jreast-rifu",
      name: "利府線",
      stations: branch,
      directions,
      branchOf: "jreast-11231",
      distanceDataQuality: "estimate"
    });
  }
}

for (const line of timetable.lines) {
  if (line.id === "jreast-rifu") {
    for (const direction of line.directions || []) {
      direction.stationLabels = Object.fromEntries(line.stations.map((station) => [
        station.name,
        direction.stationLabels?.[station.name] || direction.name
      ]));
    }
  }
  if (line.id === "jreast-11231") {
    for (const direction of line.directions || []) {
      delete direction.stationLabels?.["新利府"];
      delete direction.stationLabels?.["利府"];
    }
  }
}

const catalogTohoku = catalog.lines.find((line) => line.id === "jreast-11231");
if (catalogTohoku && !catalog.lines.some((line) => line.id === "jreast-rifu")) {
  const iwakiri = catalogTohoku.stations.findIndex((station) => station.name === "岩切");
  const newRifu = catalogTohoku.stations.findIndex((station) => station.name === "新利府");
  const rifu = catalogTohoku.stations.findIndex((station) => station.name === "利府");
  if (iwakiri >= 0 && newRifu === iwakiri + 1 && rifu === newRifu + 1) {
    const branch = [catalogTohoku.stations[iwakiri], catalogTohoku.stations[newRifu], catalogTohoku.stations[rifu]];
    catalogTohoku.stations.splice(newRifu, 2);
    catalog.lines.push({
      id: "jreast-rifu",
      sourceCode: catalogTohoku.sourceCode,
      name: "利府線",
      stations: branch,
      branchOf: "jreast-11231",
      directions: (catalogTohoku.directions || []).map((direction) => ({
        ...direction,
        stationLabels: Object.fromEntries(branch.map((station) => [
          station.name,
          direction.stationLabels?.[station.name] || direction.name
        ]))
      }))
    });
  }
}

for (const line of timetable.lines) {
  const catalogLine = catalog.lines.find((candidate) => candidate.id === line.id);
  const lookup = new Map((catalogLine?.stations || []).map((station) => [normalize(station.name), station]));
  const maxSpeed = estimateMaxSpeed(line);
  let cumulativeDistance = 0;
  const segmentMethods = [];
  line.stations = line.stations.map((station, index) => {
    const lookupStation = lookup.get(normalize(station.name)) || catalogStations.get(normalize(station.name));
    const reading = aliases[station.name];
    if (index > 0) {
      const segment = sourceSegmentDistance(line, line.stations[index - 1].name, station.name);
      if (!segment || !Number.isFinite(segment.km)) {
        throw new Error(`No published distance path found: ${line.name} ${line.stations[index - 1].name} → ${station.name}`);
      }
      cumulativeDistance = Number((cumulativeDistance + segment.km).toFixed(1));
      segmentMethods.push(segment.method);
    }
    const distanceSourceMethod = index === 0 ? "origin" : segmentMethods.at(-1);
    return {
      ...station,
      ...(lookupStation?.hiragana ? { hiragana: lookupStation.hiragana } : {}),
      ...(lookupStation?.romaji ? { romaji: lookupStation.romaji } : {}),
      ...(reading ? { hiragana: reading[0], romaji: reading[1] } : {}),
      distance: cumulativeDistance,
      distanceIsEstimate: false,
      distanceSourceMethod,
      maxSpeed: station.maxSpeedIsEstimate !== true && Number.isFinite(station.maxSpeed) && station.maxSpeed !== 100
        ? station.maxSpeed
        : maxSpeed,
      maxSpeedIsEstimate: true
    };
  });
  line.distanceDataQuality = "published-business-km";
  line.distanceOriginStation = line.stations[0]?.name || "";
  if (line.circular && line.stations.length > 1) {
    const closingSegment = sourceSegmentDistance(line, line.stations.at(-1).name, line.stations[0].name);
    if (!closingSegment) throw new Error(`No published loop distance found: ${line.name}`);
    line.loopDistance = Number((cumulativeDistance + closingSegment.km).toFixed(1));
  }
}

timetable.stationDataNotes = {
  distance: "station.distance is cumulative business km from the first station, sourced from the published station-distance tables and summed between adjacent stations. distanceSourceMethod distinguishes direct published adjacent-station values from sums across intervening source stations. These are business kilometers, not geometric track lengths.",
  maxSpeed: "station.maxSpeed is km/h. Values marked maxSpeedIsEstimate are route-class estimates, not verified line speed limits.",
  source: "Station names and readings are merged from data/stations.json. Distance source: きっぷナビ station-distance data, sourced from JR時刻表 2025年10月号; source revision " + distanceSource.revision + ". https://kippu-navi.com/data/guide"
};

fs.writeFileSync(timetablePath, `${JSON.stringify(timetable, null, 2)}\n`, "utf8");
fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
