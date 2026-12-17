import { getStationHiragana } from "./utils.js";

const TUNNEL_THEMES = new Set([
  "urban_tunnel",
  "mountain",
  "alpine_tunnel",
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel",
  "rural_mountain_tunnel",
  "rural_tunnel",
  "shinkansen_tunnel",
  "shinkansen_rural_tunnel",
  "shinkansen_alpine_tunnel"
]);
const MULTI_TUNNEL_THEMES = new Set([
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel"
]);
const MOUNTAIN_STYLE_TUNNELS = new Set([
  "mountain",
  "alpine_tunnel",
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel",
  "rural_mountain_tunnel",
  "rural_tunnel",
  "shinkansen_tunnel",
  "shinkansen_rural_tunnel",
  "shinkansen_alpine_tunnel"
]);
const DYNAMIC_OUTDOOR_THEMES = new Set([
  "rural_mountain",
  "rural_tunnel",
  "rural_mountain_tunnel",
  "shinkansen_rural_mountain",
  "shinkansen_tunnel",
  "shinkansen_rural_tunnel"
]);
const SHINKANSEN_ELEVATED_THEMES = new Set([
  "shinkansen_rural_mountain",
  "shinkansen_tunnel",
  "shinkansen_rural_suburban",
  "shinkansen_rural_tunnel",
  "shinkansen_alpine_tunnel"
]);
const CONVENTIONAL_ELEVATED_THEMES = new Set([
  "elevated_urban",
  "elevated_mid_urban",
  "elevated_midrise_urban",
  "elevated_megacity",
  "elevated_suburban",
  "elevated_rural"
]);
const ELEVATED_THEMES = new Set([
  ...SHINKANSEN_ELEVATED_THEMES,
  ...CONVENTIONAL_ELEVATED_THEMES
]);

const SINGLE_TUNNEL_INTERVALS = [
  { enterStart: 0.14, exitStart: 0.78 }
];

const RURAL_MOUNTAIN_TUNNEL_INTERVALS = [
  { enterStart: 0.56, exitStart: 0.82 }
];

const RURAL_TUNNEL_INTERVALS = [
  { enterStart: 0.44, exitStart: 0.72 }
];

const MULTI_TUNNEL_INTERVALS = [
  { enterStart: 0.12, exitStart: 0.28 },
  { enterStart: 0.45, exitStart: 0.62 },
  { enterStart: 0.75, exitStart: 0.89 }
];

const POLE_SPAN_WIDTH = 280;
const POLE_COUNT = 4;
const POLE_TOTAL_SPAN = POLE_SPAN_WIDTH * POLE_COUNT;
const TUNNEL_UNIT_SPAN = 160;
const TUNNEL_UNIT_COUNT = 8;
const TUNNEL_TOTAL_SPAN = TUNNEL_UNIT_SPAN * TUNNEL_UNIT_COUNT;
// 遠景の走行距離スケール。近景の設備は視差分だけ追加で速く流す。
const WORLD_SCROLL_MULTIPLIER = 2.8;
const TRACKSIDE_SCROLL_MULTIPLIER = 1.5;
const RIDGE_SCROLL_MULTIPLIER = 0.25;
const FAR_SCROLL_MULTIPLIER = 0.45;
const NEAR_SCROLL_MULTIPLIER = 0.7;
const BASE_SCROLL_PX_PER_KMH = 0.8;
const PX_PER_KM = BASE_SCROLL_PX_PER_KMH * WORLD_SCROLL_MULTIPLIER * 3600;
const TRACKSIDE_PX_PER_KM = PX_PER_KM * TRACKSIDE_SCROLL_MULTIPLIER;
const TUNNEL_PX_PER_KM = TRACKSIDE_PX_PER_KM;
const SLOPE_WIDTH_PX = 520;
const SLOPE_WIDTH_KM = SLOPE_WIDTH_PX / TRACKSIDE_PX_PER_KM;
const PIER_SPACING_PX = 160;
const WALL_WIDTH_PX = 160;


function escapeTrainSvgText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function createStationTrainArtwork(vehicleType, lineColor, trainType, destination) {
  const designs = {
    commuter: {
      body: "#e0e7e9", roof: "#8d9da4", lower: "#aeb9bf", glass: "#24475b",
      stripe: lineColor, stripe2: "#f6f5ed", nose: "square",
      windowXs: [68, 205, 395, 585], windowWidth: 52, windowHeight: 30, windowY: 40, windowRadius: 5,
      doors: [132, 322, 512]
    },
    regional: {
      body: "#f1eadb", roof: "#a99f8e", lower: "#d5c9b5", glass: "#315267",
      stripe: lineColor, stripe2: "#f7f2e6", nose: "square",
      windowXs: [82, 250, 420, 590], windowWidth: 58, windowHeight: 31, windowY: 39, windowRadius: 5,
      doors: [155, 520]
    },
    limited_express: {
      body: "#f4f2e9", roof: "#aeb8bc", lower: "#d4d8d7", glass: "#193e52",
      stripe: lineColor, stripe2: "#c5a15f", nose: "express",
      windowXs: [72, 220, 370, 610], windowWidth: 66, windowHeight: 34, windowY: 39, windowRadius: 7,
      doors: [140, 548]
    },
    shinkansen: {
      body: "#f7f8f5", roof: "#aab6bd", lower: "#dfe4e6", glass: "#173b55",
      stripe: lineColor, stripe2: lineColor, nose: "shinkansen",
      windowXs: [188, 276, 364, 452], windowWidth: 52, windowHeight: 25, windowY: 44, windowRadius: 5,
      doors: [116, 548]
    },
    sightseeing: {
      body: "#e5e5d6", roof: "#52685a", lower: "#29483d", glass: "#182f35",
      stripe: "#315f48", stripe2: "#d7b56f", nose: "express",
      windowXs: [74, 230, 386, 520], windowWidth: 78, windowHeight: 43, windowY: 37, windowRadius: 10,
      doors: [145, 548]
    },
    sleeper: {
      body: "#253a55", roof: "#182b41", lower: "#17283b", glass: "#f3dca4",
      stripe: "#c9a35b", stripe2: "#f0d99e", nose: "square",
      windowXs: [76, 210, 344, 478, 590], windowWidth: 48, windowHeight: 25, windowY: 43, windowRadius: 4,
      doors: [145, 548]
    }
  };

  const design = designs[vehicleType] || designs.regional;
  const safeType = escapeTrainSvgText(trainType || "普通");
  const safeDestination = escapeTrainSvgText(destination || "行先");
  const id = "station-train-" + vehicleType.replace(/[^a-z0-9_-]/gi, "");

  // 新幹線は車体下部を持ち上げず、水平に近い高さのまま前方へ長く伸ばす。
  const bodyPath = design.nose === "shinkansen"
    ? "M24 45 Q24 26 57 26 H492 C594 26 683 34 727 52 Q750 62 750 78 L750 104 Q750 121 730 124 H57 Q24 124 24 105 Z"
    : design.nose === "express"
      ? "M24 40 Q24 25 50 25 H654 C695 25 722 39 738 62 Q746 75 738 88 C722 111 695 125 654 125 H50 Q24 125 24 110 Z"
      : "M24 34 Q24 23 45 23 H690 Q714 23 714 45 V105 Q714 127 690 127 H45 Q24 127 24 106 Z";

  const windowMarkup = design.windowXs.map((x) =>
    '<g>' +
      '<rect x="' + x + '" y="' + design.windowY + '" width="' + design.windowWidth + '" height="' + design.windowHeight + '" rx="' + design.windowRadius + '" fill="url(#' + id + '-glass)" stroke="' + design.roof + '" stroke-width="2"/>' +
      '<path d="M' + (x + 5) + ' ' + (design.windowY + 4) + ' H' + (x + design.windowWidth - 7) + '" stroke="#ffffff" stroke-opacity=".42" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M' + (x + 5) + ' ' + (design.windowY + design.windowHeight - 4) + ' H' + (x + design.windowWidth - 7) + '" stroke="#0d2535" stroke-opacity=".22" stroke-width="1"/>' +
    '</g>'
  ).join("");

  // 全形式に乗降ドアを描画。外枠下端をホーム高さ合わせの基準にする。
  const doorMarkup = design.doors.map((x) =>
    '<g class="train-svg-door">' +
      '<rect class="train-platform-alignment-edge" x="' + x + '" y="39" width="34" height="70" rx="2.5" fill="#354651" stroke="' + design.roof + '" stroke-width="1.8"/>' +
      '<rect x="' + (x + 2.5) + '" y="42" width="29" height="64" rx="1" fill="#e9edf0"/>' +
      '<rect class="train-svg-door-left" x="' + (x + 3.5) + '" y="43" width="12.5" height="62" fill="url(#' + id + '-body)" stroke="' + design.roof + '" stroke-width=".8"/>' +
      '<rect class="train-svg-door-right" x="' + (x + 18) + '" y="43" width="12.5" height="62" fill="url(#' + id + '-body)" stroke="' + design.roof + '" stroke-width=".8"/>' +
      '<path d="M' + (x + 17) + ' 43 V105" stroke="#65727b" stroke-width="1"/>' +
      '<path d="M' + (x + 4) + ' 100 H' + (x + 15) + ' M' + (x + 19) + ' 100 H' + (x + 30) + '" stroke="' + design.stripe + '" stroke-width="2" opacity=".8"/>' +
    '</g>'
  ).join("");

  const stripe = design.nose === "shinkansen"
    ? '<path d="M28 108 H736" fill="none" stroke="' + design.stripe + '" stroke-width="12" stroke-linecap="round"/>' +
      '<path d="M28 101 H728" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="1.5" stroke-linecap="round"/>'
    : '<path d="M28 84 H685" fill="none" stroke="' + design.stripe + '" stroke-width="9"/>' +
      '<path d="M28 79 H680" fill="none" stroke="' + design.stripe2 + '" stroke-width="2.5"/>';

  const cab = design.nose === "shinkansen"
    ? '<path d="M645 42 C681 45 714 57 738 72 Q742 75 738 79 C720 99 686 115 650 121 Q660 75 645 42 Z" fill="url(#' + id + '-glass)" stroke="' + design.roof + '" stroke-width="2"/>' +
      '<path d="M666 48 C697 52 720 62 735 74" fill="none" stroke="#ffffff" stroke-opacity=".42" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M668 101 C695 94 718 85 735 77" fill="none" stroke="#0b2435" stroke-opacity=".32" stroke-width="2"/>'
    : design.nose === "express"
      ? '<path d="M657 39 H690 Q716 40 731 63 Q738 75 731 87 Q716 110 690 111 H657 Z" fill="url(#' + id + '-glass)" stroke="' + design.roof + '" stroke-width="2"/>' +
        '<path d="M665 45 H690 Q711 47 724 67" fill="none" stroke="#ffffff" stroke-opacity=".38" stroke-width="2"/>'
      : '<path d="M660 39 H690 Q702 39 704 51 V74 H660 Z" fill="url(#' + id + '-glass)" stroke="' + design.roof + '" stroke-width="2"/>' +
        '<path d="M666 44 H690 Q696 44 698 51 V68 H666 Z" fill="#b8d1dc" fill-opacity=".24"/>';

  const roofDetails = design.nose === "shinkansen"
    ? '<path d="M64 28 H486 C586 28 662 36 705 51" fill="none" stroke="#ffffff" stroke-opacity=".78" stroke-width="2"/>' +
      '<path d="M84 31 H475" stroke="#c5cdd2" stroke-width="1" opacity=".8"/>' +
      '<rect x="245" y="26" width="104" height="5" rx="2.5" fill="' + design.roof + '" opacity=".5"/>' +
      '<rect x="365" y="26" width="74" height="4" rx="2" fill="' + design.roof + '" opacity=".42"/>'
    : '<path d="M48 26 H660" stroke="#ffffff" stroke-opacity=".62" stroke-width="2"/>';

  const bogies = [132, 586].map((x) =>
    '<g>' +
      '<path d="M' + (x - 26) + ' 116 H' + (x + 47) + ' L' + (x + 42) + ' 128 H' + (x - 21) + ' Z" fill="#343d44" stroke="#69747c" stroke-width="1.5"/>' +
      '<rect x="' + (x - 17) + '" y="119" width="54" height="5" rx="2" fill="#59636b"/>' +
      '<circle cx="' + x + '" cy="132" r="8" fill="#20272d" stroke="#78838a" stroke-width="2"/>' +
      '<circle cx="' + (x + 30) + '" cy="132" r="8" fill="#20272d" stroke="#78838a" stroke-width="2"/>' +
      '<circle cx="' + x + '" cy="132" r="2.5" fill="#aeb7bc"/>' +
      '<circle cx="' + (x + 30) + '" cy="132" r="2.5" fill="#aeb7bc"/>' +
    '</g>'
  ).join("");

  const destinationPanelX = design.nose === "shinkansen" ? 594 : 620;
  const headlightX = design.nose === "shinkansen" ? 739 : 704;

  return '<svg class="train-illustration" viewBox="0 0 760 150" role="img" aria-label="' + safeType + ' ' + safeDestination + '行の車両">' +
    '<defs>' +
      '<linearGradient id="' + id + '-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + design.body + '"/><stop offset="58%" stop-color="' + design.body + '"/><stop offset="100%" stop-color="' + design.lower + '"/></linearGradient>' +
      '<linearGradient id="' + id + '-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + design.glass + '"/><stop offset="100%" stop-color="#101d2a"/></linearGradient>' +
      '<linearGradient id="' + id + '-skirt" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#69747c"/><stop offset="100%" stop-color="#303941"/></linearGradient>' +
    '</defs>' +
    '<ellipse cx="380" cy="141" rx="340" ry="5" fill="#17212a" fill-opacity=".24"/>' +
    '<path d="' + bodyPath + '" fill="url(#' + id + '-body)" stroke="' + design.roof + '" stroke-width="2.5"/>' +
    roofDetails +
    '<path d="M38 111 H690" stroke="' + design.roof + '" stroke-opacity=".55" stroke-width="1.4"/>' +
    '<path d="M48 112 H680 V124 H48 Z" fill="url(#' + id + '-skirt)" opacity=".9"/>' +
    '<path d="M58 115 H690" stroke="#ffffff" stroke-opacity=".35" stroke-width="1"/>' +
    windowMarkup +
    stripe +
    doorMarkup +
    cab +
    '<rect x="' + destinationPanelX + '" y="29" width="42" height="15" rx="2" fill="#101820" stroke="' + design.roof + '" stroke-width="1"/>' +
    '<text x="' + (destinationPanelX + 21) + '" y="39.5" text-anchor="middle" font-size="7.5" font-weight="800" fill="#ffd77e">' + safeDestination + '</text>' +
    '<circle cx="' + headlightX + '" cy="91" r="5" fill="#fff5c4" stroke="#b7a77f" stroke-width="1"/>' +
    '<circle cx="' + (headlightX - 7) + '" cy="105" r="3.5" fill="#c44c45"/>' +
    bogies +
    '<text x="55" y="119" font-size="7" font-weight="800" letter-spacing="1.2" fill="' + (vehicleType === "sleeper" ? "#f4d99c" : "#45545d") + '">' + safeType + '</text>' +
  '</svg>';
}

export class Scenery {
  constructor() {
    this.root = document.getElementById("scenery");
    this.seaLayer = document.getElementById("sea-layer");
    this.ridgeLayer = document.getElementById("ridge-layer");
    this.farLayer = document.getElementById("far-layer");
    this.nearLayer = document.getElementById("near-layer");
    this.viaductLayer = document.getElementById("viaduct-layer");
    this.passEffectLayer = document.getElementById("pass-effect-layer");
    this.stationPlatform = document.getElementById("station-platform");
    this.stationTrainLayer = document.getElementById("station-train-layer");
    this.stationTrain = document.getElementById("station-train");
    this.trainDestLed = document.getElementById("train-dest-led");
    this.catenarySystem = document.getElementById("catenary-system");
    this.catenarySpansLayer = document.getElementById("catenary-spans");
    this.polesLayer = document.getElementById("poles");
    this.ridgeItems = [];
    this.farItems = [];
    this.nearItems = [];
    this.poles = [];
    this.catenarySpans = [];
    this.passUnits = [];
    this.lastPassingStation = null;
    this.tunnelOverlay = null;
    this.tunnelLights = [];
    this.tunnelPillars = [];
    this.viaductDeck = null;
    this.viaductPiers = [];
    this.viaductWalls = [];
    this.slopeUpEl = null;
    this.slopeDownEl = null;
    this.initializedTheme = false;
    this.initElements();
  }

  isTunnelTheme(theme) {
    return TUNNEL_THEMES.has(theme);
  }

  isElevatedTheme(theme) {
    return ELEVATED_THEMES.has(theme);
  }

  isShinkansenElevatedTheme(theme) {
    return SHINKANSEN_ELEVATED_THEMES.has(theme);
  }

  getOutdoorBaseTheme(theme) {
    if (theme === "elevated_megacity") return "megacity";
    if (theme === "urban_tunnel" || theme === "elevated_urban") {
      return "urban";
    }
    if (theme === "elevated_mid_urban") {
      return "mid_urban";
    }
    if (theme === "elevated_midrise_urban") {
      return "midrise_urban";
    }
    if (theme === "elevated_suburban") {
      return "suburban";
    }
    if (theme === "elevated_rural") {
      return "rural";
    }
    if (theme === "mountain" || theme === "alpine_tunnel") {
      return "alpine";
    }
    if (theme === "hillside_urban_tunnel") {
      return "hillside_urban";
    }
    if (theme === "hillside_suburban_tunnel") {
      return "hillside_suburban";
    }
    if (
      theme === "rural_mountain" ||
      theme === "rural_tunnel" ||
      theme === "rural_mountain_tunnel" ||
      theme === "shinkansen_rural_mountain" ||
      theme === "shinkansen_tunnel" ||
      theme === "shinkansen_rural_tunnel"
    ) {
      return "rural";
    }
    return theme || "urban";
  }

  getDynamicOutdoorTheme(theme, progress = 0) {
    const p = Number.isFinite(progress) ? progress : 0;

    // 田園・山間：田園 → 山間 → 谷間の田園 → 山間 → 麓の田園 と移り変わる
    if (theme === "rural_mountain" || theme === "shinkansen_rural_mountain") {
      if (p < 0.25) return "rural";
      if (p < 0.50) return "alpine";
      if (p < 0.70) return "rural";
      if (p < 0.90) return "alpine";
      return "rural";
    }

    // 田園・山間・トンネル：トンネル合間の明かり区間で山間と田園が交互に現れる
    if (
      theme === "rural_mountain_tunnel" ||
      theme === "shinkansen_tunnel" ||
      theme === "shinkansen_rural_tunnel"
    ) {
      if (p < 0.24) return "rural";
      if (p < 0.48) return "alpine";
      if (p < 0.66) return "rural";
      if (p < 0.88) return "alpine";
      return "rural";
    }

    // 田園・トンネル：基本は田園で、中盤のトンネル周辺のみ山間になる
    if (theme === "rural_tunnel") {
      return (p >= 0.32 && p <= 0.74) ? "alpine" : "rural";
    }

    if (theme === "shinkansen_alpine_tunnel") return "alpine";
    if (theme === "shinkansen_rural_suburban") return "rural_suburban";
    return this.getOutdoorBaseTheme(theme);
  }

  hasValidTunnelRatio(tunnelRatio) {
    return (
      tunnelRatio !== null &&
      tunnelRatio !== undefined &&
      tunnelRatio !== "" &&
      Number.isFinite(Number(tunnelRatio))
    );
  }

  buildAlternatingBaseIntervals(theme, segmentKm = null) {
    let splitCount = 3;
    if (Number.isFinite(segmentKm) && segmentKm > 0) {
      if (segmentKm < 1.2) splitCount = 2;
      else if (segmentKm < 2.8) splitCount = 3;
      else if (segmentKm < 5.5) splitCount = 4;
      else splitCount = 5;
    }

    // 後半に向けて山深くなるテーマ
    if (
      theme === "rural_mountain_tunnel" ||
      theme === "shinkansen_tunnel" ||
      theme === "shinkansen_rural_tunnel"
    ) {
      if (splitCount === 2) {
        return [
          { enterStart: 0.30, exitStart: 0.54 },
          { enterStart: 0.66, exitStart: 0.90 }
        ];
      }
      if (splitCount === 4) {
        return [
          { enterStart: 0.20, exitStart: 0.33 },
          { enterStart: 0.41, exitStart: 0.54 },
          { enterStart: 0.62, exitStart: 0.76 },
          { enterStart: 0.83, exitStart: 0.95 }
        ];
      }
      if (splitCount === 5) {
        return [
          { enterStart: 0.16, exitStart: 0.27 },
          { enterStart: 0.34, exitStart: 0.45 },
          { enterStart: 0.52, exitStart: 0.63 },
          { enterStart: 0.70, exitStart: 0.81 },
          { enterStart: 0.87, exitStart: 0.96 }
        ];
      }
      return [
        { enterStart: 0.26, exitStart: 0.42 },
        { enterStart: 0.52, exitStart: 0.68 },
        { enterStart: 0.77, exitStart: 0.92 }
      ];
    }

    // 中盤中心に山を越えるテーマ
    if (theme === "rural_tunnel") {
      if (splitCount === 2) {
        return [
          { enterStart: 0.22, exitStart: 0.44 },
          { enterStart: 0.56, exitStart: 0.78 }
        ];
      }
      if (splitCount === 4) {
        return [
          { enterStart: 0.15, exitStart: 0.27 },
          { enterStart: 0.36, exitStart: 0.49 },
          { enterStart: 0.58, exitStart: 0.71 },
          { enterStart: 0.80, exitStart: 0.91 }
        ];
      }
      if (splitCount === 5) {
        return [
          { enterStart: 0.12, exitStart: 0.23 },
          { enterStart: 0.30, exitStart: 0.41 },
          { enterStart: 0.48, exitStart: 0.59 },
          { enterStart: 0.66, exitStart: 0.77 },
          { enterStart: 0.83, exitStart: 0.93 }
        ];
      }
      return [
        { enterStart: 0.18, exitStart: 0.33 },
        { enterStart: 0.44, exitStart: 0.60 },
        { enterStart: 0.70, exitStart: 0.85 }
      ];
    }

    // 標準・都市・丘陵・山岳テーマ（区間全体で均等に交互配置）
    if (splitCount === 2) {
      return [
        { enterStart: 0.15, exitStart: 0.42 },
        { enterStart: 0.58, exitStart: 0.85 }
      ];
    }
    if (splitCount === 4) {
      return [
        { enterStart: 0.10, exitStart: 0.22 },
        { enterStart: 0.34, exitStart: 0.47 },
        { enterStart: 0.59, exitStart: 0.72 },
        { enterStart: 0.82, exitStart: 0.93 }
      ];
    }
    if (splitCount === 5) {
      return [
        { enterStart: 0.08, exitStart: 0.19 },
        { enterStart: 0.27, exitStart: 0.38 },
        { enterStart: 0.46, exitStart: 0.57 },
        { enterStart: 0.65, exitStart: 0.76 },
        { enterStart: 0.83, exitStart: 0.93 }
      ];
    }
    return [
      { enterStart: 0.12, exitStart: 0.28 },
      { enterStart: 0.43, exitStart: 0.60 },
      { enterStart: 0.74, exitStart: 0.89 }
    ];
  }

  getTunnelIntervals(theme, tunnelRatio = null, segmentKm = null) {
    const baseIntervals = this.buildAlternatingBaseIntervals(theme, segmentKm);

    if (!this.hasValidTunnelRatio(tunnelRatio)) {
      return this.isTunnelTheme(theme) ? baseIntervals : [];
    }

    const ratio = Math.max(0, Math.min(100, Number(tunnelRatio))) / 100;
    if (ratio <= 0) return [];
    if (ratio >= 1) return [{ enterStart: 0, exitStart: 1 }];

    // 80%以上は交互分割せず、合計割合そのままの長さの1本トンネルにする
    if (ratio >= 0.8) {
      const first = baseIntervals[0];
      const last = baseIntervals[baseIntervals.length - 1];
      const origCenter = (first.enterStart + last.exitStart) * 0.5;
      let enterStart = origCenter - ratio * 0.5;
      let exitStart = origCenter + ratio * 0.5;
      if (enterStart < 0) {
        exitStart -= enterStart;
        enterStart = 0;
      }
      if (exitStart > 1) {
        enterStart -= exitStart - 1;
        exitStart = 1;
      }
      return [{
        enterStart: Math.max(0, enterStart),
        exitStart: Math.min(1, exitStart)
      }];
    }

    // 80%未満はトンネル合計=ratio、明かり風景合計=(1-ratio)になるよう厳密に比例配分する
    const origTunnelTotal = baseIntervals.reduce(
      (sum, iv) => sum + Math.max(0, iv.exitStart - iv.enterStart),
      0
    );
    const origOpenTotal = Math.max(0, 1 - origTunnelTotal);
    if (origTunnelTotal <= 0 || origOpenTotal <= 0) {
      return [{ enterStart: 0, exitStart: ratio }];
    }

    const tunnelScale = ratio / origTunnelTotal;
    const openScale = (1 - ratio) / origOpenTotal;
    const result = [];
    let cursor = 0;

    for (let i = 0; i < baseIntervals.length; i++) {
      const iv = baseIntervals[i];
      const prevEnd = i === 0 ? 0 : baseIntervals[i - 1].exitStart;
      const openBefore = Math.max(0, iv.enterStart - prevEnd) * openScale;
      const tunnelLen = Math.max(0, iv.exitStart - iv.enterStart) * tunnelScale;

      const enterStart = cursor + openBefore;
      const exitStart = enterStart + tunnelLen;
      if (exitStart > enterStart) {
        result.push({
          enterStart,
          exitStart
        });
      }
      cursor = exitStart;
    }

    return result;
  }

  applyItemTheme(el, baseClass, theme, index = 0) {
    const safeTheme = this.getOutdoorBaseTheme(theme);
    let modifier = "";
    if (safeTheme === "rural_suburban" && index % 3 === 1) {
      modifier = " is-house";
    } else if (safeTheme === "megacity") {
      if (baseClass === "far-item") modifier = index % 4 === 0 ? " is-mega-tower" : (index % 3 === 0 ? " is-office" : " is-building");
      else if (baseClass === "near-item") modifier = index % 3 === 0 ? " is-mega-tower" : (index % 2 === 0 ? " is-office" : " is-building");
    } else if (safeTheme === "midrise_urban") {
      if (baseClass === "far-item") {
        modifier = index % 3 === 0 ? " is-apartment" : " is-building";
      } else if (baseClass === "near-item") {
        modifier = index % 3 === 0 ? " is-apartment" : (index % 2 === 0 ? " is-mansion" : " is-building");
      }
    } else if (safeTheme === "hillside_urban") {
      if (baseClass === "far-item") {
        modifier = index % 3 === 0 ? " is-building" : " is-hill";
      } else if (baseClass === "near-item") {
        if (index % 3 === 1) {
          modifier = " is-greenery";
        } else if (index % 2 === 0) {
          modifier = " is-house";
        } else {
          modifier = " is-building";
        }
      }
    } else if (safeTheme === "hillside_suburban") {
      if (baseClass === "far-item") {
        modifier = index % 4 === 1 ? " is-house" : " is-hill";
      } else if (baseClass === "near-item") {
        modifier = index % 2 === 0 ? " is-house" : " is-greenery";
      }
    }
    el.className = `${baseClass} item-${safeTheme}${modifier}`;
  }

  createSimpleCatenarySvg() {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "catenary-span-svg");
    svg.setAttribute("viewBox", "0 0 280 60");
    const messenger = document.createElementNS(svgNS, "path");
    messenger.setAttribute("d", "M 0 12 Q 140 31 280 12");
    messenger.setAttribute("fill", "none");
    messenger.setAttribute("stroke", "rgba(58, 52, 44, 0.7)");
    messenger.setAttribute("stroke-width", "1.7");
    svg.appendChild(messenger);
    const contact = document.createElementNS(svgNS, "line");
    contact.setAttribute("x1", "0");
    contact.setAttribute("y1", "33");
    contact.setAttribute("x2", "280");
    contact.setAttribute("y2", "33");
    contact.setAttribute("stroke", "rgba(48, 43, 36, 0.8)");
    contact.setAttribute("stroke-width", "2");
    svg.appendChild(contact);
    const dropperXs = [35, 70, 105, 140, 175, 210, 245];
    dropperXs.forEach((dx) => {
      const t = dx / 280;
      const topY = (1 - t) * (1 - t) * 12 + 2 * (1 - t) * t * 31 + t * t * 12;
      const dropper = document.createElementNS(svgNS, "line");
      dropper.setAttribute("x1", String(dx));
      dropper.setAttribute("y1", topY.toFixed(1));
      dropper.setAttribute("x2", String(dx));
      dropper.setAttribute("y2", "33");
      dropper.setAttribute("stroke", "rgba(68, 62, 54, 0.55)");
      dropper.setAttribute("stroke-width", "1.1");
      svg.appendChild(dropper);
    });
    return svg;
  }

  createSlopeSvg(direction, isShinkansen) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    const slopeHeight = isShinkansen ? 84 : 76;
    const trackTopY = slopeHeight - 26;
    svg.setAttribute("class", "viaduct-slope-svg");
    svg.setAttribute("viewBox", `0 0 360 ${slopeHeight}`);
    svg.setAttribute("preserveAspectRatio", "none");

    // 高架側の上端を側壁の上端へ、地上側を線路面へ接続する。
    const deckTopHigh = 0;
    const deckTopLow = trackTopY;
    const deckBottomHigh = trackTopY;
    const deckBottomLow = slopeHeight;

    const x0 = 0;
    const x1 = 360;
    const yTopLeft = direction === "up" ? deckTopLow : deckTopHigh;
    const yTopRight = direction === "up" ? deckTopHigh : deckTopLow;
    const yBotLeft = direction === "up" ? deckBottomLow : deckBottomHigh;
    const yBotRight = direction === "up" ? deckBottomHigh : deckBottomLow;

    const wall = document.createElementNS(svgNS, "polygon");
    wall.setAttribute("points", `${x0},${yTopLeft} ${x1},${yTopRight} ${x1},${yBotRight} ${x0},${yBotLeft}`);
    wall.setAttribute("fill", isShinkansen ? "#dce2e8" : "#b4bac2");
    wall.setAttribute("stroke", "#6b7178");
    wall.setAttribute("stroke-width", "1.5");
    svg.appendChild(wall);

    const topCap = document.createElementNS(svgNS, "line");
    topCap.setAttribute("x1", String(x0));
    topCap.setAttribute("y1", String(yTopLeft));
    topCap.setAttribute("x2", String(x1));
    topCap.setAttribute("y2", String(yTopRight));
    topCap.setAttribute("stroke", isShinkansen ? "#ffffff" : "#e3e6ea");
    topCap.setAttribute("stroke-width", "3");
    svg.appendChild(topCap);

    if (isShinkansen) {
      const band = document.createElementNS(svgNS, "line");
      band.setAttribute("x1", String(x0));
      band.setAttribute("y1", String(yTopLeft + 7));
      band.setAttribute("x2", String(x1));
      band.setAttribute("y2", String(yTopRight + 7));
      band.setAttribute("stroke", "#5f8799");
      band.setAttribute("stroke-width", "3.5");
      svg.appendChild(band);
    }

    [90, 180, 270].forEach((px) => {
      const t = px / 360;
      const yT = yTopLeft + (yTopRight - yTopLeft) * t;
      const yB = yBotLeft + (yBotRight - yBotLeft) * t;
      const joint = document.createElementNS(svgNS, "line");
      joint.setAttribute("x1", String(px));
      joint.setAttribute("y1", yT.toFixed(1));
      joint.setAttribute("x2", String(px));
      joint.setAttribute("y2", yB.toFixed(1));
      joint.setAttribute("stroke", "rgba(85, 92, 100, 0.45)");
      joint.setAttribute("stroke-width", "1.4");
      svg.appendChild(joint);

      if ((direction === "up" && px >= 180) || (direction === "down" && px <= 180)) {
        const pier = document.createElementNS(svgNS, "rect");
        pier.setAttribute("x", String(px - 10));
        pier.setAttribute("y", yB.toFixed(1));
        pier.setAttribute("width", isShinkansen ? "24" : "20");
        pier.setAttribute("height", String(Math.max(0, 64 - yB)));
        pier.setAttribute("fill", "#8c939c");
        pier.setAttribute("stroke", "#636970");
        pier.setAttribute("stroke-width", "1");
        svg.appendChild(pier);
      }
    });

    return svg;
  }

  initElements() {
    for (let i = 0; i < 6; i++) {
      const el = document.createElement("div");
      const x = i * 190;
      const width = 220 + (i % 3) * 45;
      const height = 95 + ((i * 23) % 45);
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.transform = `translate3d(${x}px, 0, -90px) scale(1.18)`;
      this.applyItemTheme(el, "ridge-item", "urban", i);
      this.ridgeLayer.appendChild(el);
      this.ridgeItems.push({ el, x, theme: "urban", index: i });
    }
    for (let i = 0; i < 12; i++) {
      const el = document.createElement("div");
      const x = i * 75;
      const width = 48 + (i % 3) * 18;
      const height = 72 + ((i * 29) % 68);
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.transform = `translate3d(${x}px, 0, -40px) scale(1.08)`;
      this.applyItemTheme(el, "far-item", "urban", i);
      this.farLayer.appendChild(el);
      this.farItems.push({ el, x, theme: "urban", index: i });
    }
    for (let i = 0; i < 10; i++) {
      const el = document.createElement("div");
      const x = i * 95;
      const width = 54 + (i % 4) * 15;
      const height = 46 + ((i * 37) % 62);
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.transform = `translate3d(${x}px, 0, 0px)`;
      this.applyItemTheme(el, "near-item", "urban", i);
      this.nearLayer.appendChild(el);
      this.nearItems.push({ el, x, theme: "urban", index: i });
    }

    if (this.viaductLayer) {
      this.viaductDeck = document.createElement("div");
      this.viaductDeck.className = "viaduct-deck-segment";
      this.viaductLayer.appendChild(this.viaductDeck);

      this.viaductDeck2 = document.createElement("div");
      this.viaductDeck2.className = "viaduct-deck-segment hidden";
      this.viaductLayer.appendChild(this.viaductDeck2);

      for (let i = 0; i < 8; i++) {
        const pier = document.createElement("div");
        pier.className = "viaduct-pier";
        this.viaductLayer.appendChild(pier);
        this.viaductPiers.push({ el: pier, basePos: i * PIER_SPACING_PX });
      }
      for (let i = 0; i < 10; i++) {
        const wall = document.createElement("div");
        wall.className = "viaduct-side-wall";
        this.viaductLayer.appendChild(wall);
        this.viaductWalls.push({ el: wall, basePos: i * WALL_WIDTH_PX });
      }

      this.slopeUpEl = document.createElement("div");
      this.slopeUpEl.className = "viaduct-slope-unit hidden";
      this.viaductLayer.appendChild(this.slopeUpEl);

      this.slopeDownEl = document.createElement("div");
      this.slopeDownEl.className = "viaduct-slope-unit hidden";
      this.viaductLayer.appendChild(this.slopeDownEl);
    }

    for (let i = 0; i < POLE_COUNT; i++) {
      const x = i * POLE_SPAN_WIDTH;
      const poleEl = document.createElement("div");
      poleEl.className = "pole";
      // 架線を保持する腕金・碍子・斜材を独立パーツとして描画する。
      // 疑似要素だけに頼らず、車両や高架レイヤーの変更でも部材が消えないようにする。
      poleEl.innerHTML = `
        <span class="pole-crossarm" aria-hidden="true"></span>
        <span class="pole-lower-arm" aria-hidden="true"></span>
        <span class="pole-stay" aria-hidden="true"></span>
        <span class="pole-insulator" aria-hidden="true"></span>
        <span class="pole-wire-seat" aria-hidden="true"></span>
      `;
      poleEl.style.transform = `translate3d(${x}px, 0, 0px)`;
      this.polesLayer.appendChild(poleEl);
      this.poles.push({ el: poleEl, x });
      const spanSvg = this.createSimpleCatenarySvg();
      spanSvg.style.transform = `translate3d(${x}px, 0, 0px)`;
      this.catenarySpansLayer.appendChild(spanSvg);
      this.catenarySpans.push({ el: spanSvg, x });
    }
    this.tunnelOverlay = document.createElement("div");
    this.tunnelOverlay.className = "tunnel-overlay hidden";
    for (let i = 0; i < TUNNEL_UNIT_COUNT; i++) {
      const basePos = i * TUNNEL_UNIT_SPAN;
      const pillar = document.createElement("div");
      pillar.className = "tunnel-pillar";
      this.tunnelOverlay.appendChild(pillar);
      this.tunnelPillars.push({ el: pillar, basePos });
      const light = document.createElement("div");
      light.className = "tunnel-light";
      this.tunnelOverlay.appendChild(light);
      this.tunnelLights.push({ el: light, basePos: basePos + 55 });
    }
    this.root.appendChild(this.tunnelOverlay);

    const existingStyle = document.getElementById("scenery-smooth-transitions");
    if (existingStyle) existingStyle.remove();

    const style = document.createElement("style");
    style.id = "scenery-smooth-transitions";
    style.textContent = `
      #scenery {
        --platform-deck-height: 42px;
        --platform-roof-top: 26px;
        --platform-roof-height: 14px;
      }
      @media (max-width: 640px) {
        #scenery {
          --platform-deck-height: 40px;
        }
      }
      #scenery #ridge-layer,
      #scenery #far-layer,
      #scenery #near-layer,
      #scenery #sea-layer,
      #scenery #poles,
      #scenery #catenary-system {
        transition: transform 0.65s ease-out, bottom 0.65s ease-out, filter 0.5s ease-out, opacity 0.5s ease-out;
      }
      #scenery .tunnel-overlay {
        transition: box-shadow 0.35s ease-out;
      }

      /* 1. 奥行き（z-index）の統一 */
      #scenery #sea-layer,
      #scenery #ridge-layer {
        z-index: 1 !important;
      }
      #scenery #far-layer,
      #scenery #near-layer {
        z-index: 2 !important;
      }
      #scenery .tunnel-overlay {
        z-index: 3 !important;
      }
      /* 架線レイヤー自体を近景より前に固定する。
         親が auto だと、モバイルSafariで子レイヤーの3D合成順が
         近景より後ろに回ることがある。 */
      #scenery #catenary-system,
      #scenery.has-viaduct #catenary-system {
        position: absolute !important;
        z-index: 4 !important;
      }
      #scenery #catenary-spans {
        z-index: 4 !important;
      }
      #scenery #poles {
        z-index: 5 !important;
      }
      #scenery #viaduct-layer,
      #scenery .track-bed {
        z-index: 6 !important;
      }
      #scenery #station-train-layer {
        z-index: 7 !important;
      }
      #scenery #pass-effect-layer,
      #scenery #station-platform {
        z-index: 8 !important;
      }
      #scenery #station-signboard {
        z-index: 20 !important;
      }

      /* 2. 停車駅ホームの配置（下端は画面一番下、上端は列車のドア下限、屋根中央はトロリ線） */
      #scenery #station-platform,
      #scenery.is-elevated #station-platform,
      #scenery.is-shinkansen-elevated #station-platform {
        top: 0 !important;
        bottom: 0 !important;
        height: 100% !important;
        overflow: visible !important;
      }
      #scenery #station-platform .platform-deck {
        top: auto !important;
        bottom: 0 !important;
        height: var(--platform-deck-height) !important;
      }
      #scenery #station-platform .platform-roof {
        top: var(--platform-roof-top) !important;
        bottom: auto !important;
        height: var(--platform-roof-height) !important;
      }
      #scenery #station-platform .platform-pillars {
        top: calc(var(--platform-roof-top) + var(--platform-roof-height)) !important;
        bottom: var(--platform-deck-height) !important;
        height: auto !important;
      }

      /* 3. 通過駅ホームの配置 */
      #scenery #pass-effect-layer,
      #scenery.is-elevated #pass-effect-layer,
      #scenery.is-shinkansen-elevated #pass-effect-layer,
      #scenery .pass-station-unit {
        top: 0 !important;
        bottom: 0 !important;
        height: 100% !important;
        overflow: visible !important;
      }
      #scenery .pass-platform-roof {
        top: calc(var(--platform-roof-top) + 1px) !important;
        bottom: auto !important;
        height: 12px !important;
      }
      #scenery .pass-platform-pillar {
        top: calc(var(--platform-roof-top) + 13px) !important;
        bottom: 26px !important;
        height: auto !important;
      }
      #scenery .pass-signboard {
        top: calc(var(--platform-roof-top) + 18px) !important;
        left: 55px !important;
        bottom: auto !important;
        overflow: visible !important;
      }
      #scenery .pass-signboard::before,
      #scenery .pass-signboard::after {
        content: "";
        position: absolute;
        top: -8px;
        width: 3px;
        height: 8px;
        background-color: #4a4640;
      }
      #scenery .pass-signboard::before {
        left: 24px;
      }
      #scenery .pass-signboard::after {
        right: 24px;
      }

      /* 4. トンネル内でも電化区間なら架線・架線柱をトンネルより前に表示し、明かり区間の高架橋も維持 */
      #scenery.is-in-tunnel #viaduct-layer:not(.hidden) {
        visibility: visible !important;
      }
      #scenery.is-in-tunnel #catenary-system:not(.hidden),
      #scenery.is-in-tunnel #poles {
        display: block !important;
        visibility: visible !important;
        opacity: 1 !important;
      }
      /* 高架橋の桁の目地線・側壁の縦縞サイズを固定し、幅変化時の点滅・高速移動を防ぐ */
      #scenery .viaduct-deck-segment::before {
        background-size: 60px 100% !important;
      }
      #scenery .viaduct-deck-segment.is-shinkansen::before {
        background-size: 48px 100% !important;
      }
      #scenery .viaduct-side-wall {
        background-size: 31px 100% !important;
      }
      #scenery .viaduct-side-wall.is-shinkansen {
        background-size: 34px 100% !important;
      }
    `;
    document.head.appendChild(style);
    this.syncPlatformRoofHeight();
    this.syncPlatformDeckHeight();
    this.isFullyInsideTunnel = false;
  }

  syncPlatformRoofHeight() {
    if (!this.root || !this.catenarySpans?.length) return;
    const sampleSvg = this.catenarySpans[0].el;
    const sceneryRect = this.root.getBoundingClientRect();
    const svgRect = sampleSvg.getBoundingClientRect();

    if (sceneryRect.height <= 0 || svgRect.height <= 0) return;

    // トロリ線（viewBox y=33/60）の画面上端からの位置に、屋根（高さ14px）の中心を合わせる
    const trolleyFromTop = (svgRect.top - sceneryRect.top) + svgRect.height * (33 / 60);
    const roofHeight = 14;
    const targetTop = Math.max(4, Math.round(trolleyFromTop - roofHeight * 0.5));

    if (this.lastPlatformRoofTop !== targetTop) {
      this.lastPlatformRoofTop = targetTop;
      this.root.style.setProperty("--platform-roof-top", `${targetTop}px`);
    }
  }

  syncPlatformDeckHeight() {
    if (!this.root || !this.stationTrain || !this.stationTrainLayer) return;
    if (this.stationTrainLayer.classList.contains("hidden")) return;

    const sceneryRect = this.root.getBoundingClientRect();
    const platformRect = this.stationPlatform.getBoundingClientRect();
    if (sceneryRect.height <= 0 || platformRect.height <= 0) return;

    // SVG化後の実際のドア下端を使う。旧HTML用の .train-door は現在の車両には存在しない。
    const doorEl = this.stationTrain.querySelector(".train-platform-alignment-edge");
    if (!doorEl) return;

    const doorRect = doorEl.getBoundingClientRect();
    if (doorRect.height <= 0) return;

    // ホーム床面の上端をドアの下端に一致させる。
    const targetDeckHeight = Math.max(1, Math.round(platformRect.bottom - doorRect.bottom));
    if (this.lastPlatformDeckHeight !== targetDeckHeight) {
      this.lastPlatformDeckHeight = targetDeckHeight;
      this.root.style.setProperty("--platform-deck-height", `${targetDeckHeight}px`);
    }
  }

  triggerPassStationEffect(stationName, stationRomaji = "", lineColor = "#6b8e78") {
    if (!stationName) return;
    const unit = document.createElement("div");
    unit.className = "pass-station-unit";
    const hiragana = getStationHiragana(stationName);
    const escapeHtml = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const safeName = escapeHtml(stationName);
    const safeHiragana = escapeHtml(hiragana);
    const safeRomaji = escapeHtml(stationRomaji);
    const nameFontSize = Math.max(8.5, Math.min(21, 212 / Math.max(1, Array.from(stationName).length * 1.08)));
    const romajiHtml = stationRomaji ? `<div class="pass-sign-romaji">${safeRomaji}</div>` : "";
    unit.innerHTML = `
      <div class="pass-platform-roof"></div>
      <div class="pass-platform-pillar" style="left:45px;"></div>
      <div class="pass-platform-pillar" style="left:285px;"></div>
      <div class="pass-signboard" aria-label="${safeName}駅">
        <div class="pass-sign-name" style="font-size:${nameFontSize.toFixed(1)}px;">${safeName}</div>
        <div class="pass-sign-hiragana">${safeHiragana}</div>
        <div class="pass-sign-band" style="--pass-line-color:${lineColor};"><span class="pass-sign-line-square"></span></div>
        ${romajiHtml}
      </div>
    `;
    const startX = 860;
    unit.style.transform = `translate3d(${startX}px, 0, 0px)`;
    this.passEffectLayer.appendChild(unit);
    this.passUnits.push({ el: unit, x: startX, name: stationName });
  }

  updateStationTrain(stationTrain) {
    if (!this.stationTrainLayer || !this.stationTrain) return;
    if (!stationTrain || !stationTrain.visible) {
      this.stationTrainLayer.classList.add("hidden");
      return;
    }

    this.stationTrainLayer.classList.remove("hidden");
    const frameWidth = this.root.clientWidth || 800;
    const offsetX = stationTrain.positionRatio * frameWidth;
    const vehicleType = stationTrain.vehicleType || "regional";
    const lineColor = /^#[0-9a-f]{6}$/i.test(stationTrain.lineColor || "")
      ? stationTrain.lineColor
      : "#6b8e78";

    this.stationTrain.style.setProperty("--train-line-color", lineColor);
    this.stationTrain.style.setProperty("--door-open", stationTrain.doorOpenRatio.toFixed(3));
    this.stationTrain.style.transform = `translate3d(calc(-50% + ${offsetX.toFixed(1)}px), 0, 0px)`;

    this.stationTrain.classList.remove(
      "is-commuter", "is-regional", "is-limited_express",
      "is-shinkansen", "is-sightseeing", "is-sleeper"
    );
    this.stationTrain.classList.add("is-" + vehicleType);

    if (
      this.stationTrain.dataset.vehicleType !== vehicleType ||
      !this.stationTrain.querySelector(".train-illustration")
    ) {
      this.stationTrain.dataset.vehicleType = vehicleType;
      this.stationTrain.innerHTML = createStationTrainArtwork(
        vehicleType,
        lineColor,
        stationTrain.trainType,
        stationTrain.destination
      );
    }

    this.syncPlatformDeckHeight();
  }

  updatePlatform(env) {
    if (!this.stationPlatform) return;
    this.syncPlatformRoofHeight();
    this.syncPlatformDeckHeight();
    const frameWidth = this.root.clientWidth || 800;

    if (env.mode === "station" || env.mode === "dwelling" || env.mode === "arrived_choice") {
      this.stationPlatform.classList.remove("hidden");
      this.stationPlatform.style.transform = "translate3d(0px, 0, 0px)";
      return;
    }

    if (env.mode === "running") {
      const rem = env.remainingDistance ?? Infinity;
      const trav = env.traveledDistance ?? Infinity;
      const visibleDistanceKm = frameWidth / TRACKSIDE_PX_PER_KM;

      if (rem <= visibleDistanceKm && rem <= trav) {
        const x = Math.max(0, Math.min(frameWidth, rem * TRACKSIDE_PX_PER_KM));
        this.stationPlatform.classList.remove("hidden");
        this.stationPlatform.style.transform = `translate3d(${x}px, 0, 0px)`;
        return;
      }

      if (trav <= visibleDistanceKm) {
        const x = -Math.max(0, Math.min(frameWidth, trav * TRACKSIDE_PX_PER_KM));
        this.stationPlatform.classList.remove("hidden");
        this.stationPlatform.style.transform = `translate3d(${x}px, 0, 0px)`;
        return;
      }
    }

    this.stationPlatform.classList.add("hidden");
  }

  syncInitialThemeOnce(theme) {
    if (this.initializedTheme) return;
    this.initializedTheme = true;
    const baseTheme = this.getOutdoorBaseTheme(theme);
    this.ridgeItems.forEach((item) => {
      item.theme = baseTheme;
      this.applyItemTheme(item.el, "ridge-item", baseTheme, item.index);
    });
    this.farItems.forEach((item) => {
      item.theme = baseTheme;
      this.applyItemTheme(item.el, "far-item", baseTheme, item.index);
    });
    this.nearItems.forEach((item) => {
      item.theme = baseTheme;
      this.applyItemTheme(item.el, "near-item", baseTheme, item.index);
    });
  }

  /**
   * 地上⇔高架の切り替わりスロープと高架橋の描画
   * 近景用空間スケール (TRACKSIDE_PX_PER_KM) でスロープと高架構造を一緒に動かす
   */
  getStationAroundTheme(stationObj) {
    if (!stationObj || !stationObj.stationAroundOnly) return null;
    return stationObj.stationAroundScenery || stationObj.scenery || null;
  }

  resolveOutdoorThemeAtKm(env, targetKm, totalKm, isSpawn = false) {
    const passStations = env.passingStations || [];
    const startAroundTheme =
      env.currStationAroundOnly && env.currStationAroundScenery
        ? env.currStationAroundScenery
        : null;
    const endAroundTheme =
      env.nextStationAroundOnly && env.nextStationAroundScenery
        ? env.nextStationAroundScenery
        : null;
    const runningBaseTheme = env.currBaseScenery || env.currScenery;

    if (env.mode !== "running") {
      return this.getDynamicOutdoorTheme(startAroundTheme || runningBaseTheme, 0);
    }

    if (!isSpawn && env.passingStationScenery) {
      return this.getDynamicOutdoorTheme(env.passingStationScenery, 0);
    }

    const frameWidth = this.root?.clientWidth || 800;
    const viewportKm = frameWidth / TRACKSIDE_PX_PER_KM;

    // 1. 出発駅の「駅周辺のみ」範囲
    const departSpanKm = Math.min(totalKm * 0.28, viewportKm + 0.03);
    if (startAroundTheme && targetKm <= departSpanKm) {
      return this.getDynamicOutdoorTheme(startAroundTheme, 0);
    }

    // 2. 通過駅の「駅周辺のみ」範囲
    for (const ps of passStations) {
      const psAround = this.getStationAroundTheme(ps);
      if (!psAround) continue;
      const psKm = ps.progress * totalKm;
      const halfSpanKm = Math.min(0.45, Math.max(0.28, totalKm * 0.14));
      if (Math.abs(targetKm - psKm) <= halfSpanKm) {
        return this.getDynamicOutdoorTheme(psAround, 0);
      }
    }

    // 3. 到着駅の「駅周辺のみ」範囲
    const arriveSpanKm = Math.min(totalKm * 0.28, viewportKm + 0.04);
    if (endAroundTheme && totalKm - targetKm <= arriveSpanKm) {
      return this.getDynamicOutdoorTheme(endAroundTheme, 0);
    }

    // 4. 上記以外の区間本体（通過駅ごとの区間風景を含む）
    let activeTheme = runningBaseTheme;
    let subStartKm = 0;
    let subEndKm = passStations.length > 0 ? passStations[0].progress * totalKm : totalKm;

    for (let i = 0; i < passStations.length; i++) {
      const psKm = passStations[i].progress * totalKm;
      if (targetKm < psKm) break;
      subStartKm = psKm;
      subEndKm = i + 1 < passStations.length ? passStations[i + 1].progress * totalKm : totalKm;
      activeTheme = passStations[i].baseScenery || passStations[i].scenery || activeTheme;
    }

    const localP =
      subEndKm > subStartKm
        ? Math.max(0, Math.min(1, (targetKm - subStartKm) / (subEndKm - subStartKm)))
        : (env.progress ?? 0);

    if (DYNAMIC_OUTDOOR_THEMES.has(activeTheme)) {
      return this.getDynamicOutdoorTheme(activeTheme, localP);
    }

    const currOutdoor = this.getDynamicOutdoorTheme(activeTheme, localP);
    if (passStations.length === 0 && !endAroundTheme) {
      const nextOutdoor = this.getDynamicOutdoorTheme(env.nextBaseScenery || env.nextScenery, 0);
      return localP >= 0.45 ? nextOutdoor : currOutdoor;
    }
    return currOutdoor;
  }

  /**
   * 地上⇔高架の切り替わりスロープと高架橋の描画
   * 近景用空間スケール (TRACKSIDE_PX_PER_KM) でスロープと高架構造を一緒に動かす
   */
  getSegmentTunnelIntervalsKm(env, totalKm, frameWidth = 800) {
    const baseCurrTheme = env.currBaseScenery || env.currScenery;
    const hasCurrRatio = this.hasValidTunnelRatio(env.currTunnelRatio);
    const segHasTunnel = hasCurrRatio
      ? Number(env.currTunnelRatio) > 0
      : this.isTunnelTheme(baseCurrTheme);

    const passStations = env.passingStations || [];
    const intervals = [];
    const firstSegmentEnd = passStations.length > 0 ? Math.max(0, passStations[0].progress) : 1;

    if (segHasTunnel && firstSegmentEnd > 0) {
      const firstSegmentKm = totalKm * firstSegmentEnd;
      const baseIntervals = this.getTunnelIntervals(baseCurrTheme, env.currTunnelRatio, firstSegmentKm);
      baseIntervals.forEach((interval, index) => {
        const enterStart = interval.enterStart * firstSegmentEnd;
        const exitStart = interval.exitStart * firstSegmentEnd;
        intervals.push({
          enterStart,
          exitStart,
          hasCustomRatio: hasCurrRatio,
          continuousFromStart: index === 0 && Boolean(env.currStationInTunnel),
          continuousToEnd: passStations.length === 0 && index === baseIntervals.length - 1 && Boolean(env.nextStationInTunnel)
        });
      });
    }

    passStations.forEach((station, idx) => {
      const theme = station.baseScenery || station.scenery;
      const isLastPass = idx === passStations.length - 1;
      if (station.stationInTunnel) {
        const radius = Math.min(0.5, totalKm * 0.25) / totalKm;
        intervals.push({
          enterStart: Math.max(0, station.progress - radius),
          exitStart: Math.min(1, station.progress + radius),
          hasCustomRatio: false,
          continuousFromStart: false,
          continuousToEnd: false
        });
      }
      const stationHasRatio = this.hasValidTunnelRatio(station.tunnelRatio);
      const stationHasTunnel = stationHasRatio
        ? Number(station.tunnelRatio) > 0
        : this.isTunnelTheme(theme);
      if (!stationHasTunnel) return;

      const stationSpan = Math.max(0, station.nextProgress - station.progress);
      if (stationSpan <= 0) return;

      const passIntervals = this.getTunnelIntervals(theme, station.tunnelRatio, totalKm * stationSpan);
      passIntervals.forEach((interval, intervalIdx) => {
        intervals.push({
          enterStart: station.progress + stationSpan * interval.enterStart,
          exitStart: station.progress + stationSpan * interval.exitStart,
          hasCustomRatio: stationHasRatio,
          continuousFromStart: false,
          continuousToEnd: isLastPass && intervalIdx === passIntervals.length - 1 && Boolean(env.nextStationInTunnel)
        });
      });
    });

    if (env.currStationInTunnel) {
      const exitKm = Math.min(totalKm * 0.4, 0.28);
      intervals.push({
        enterStart: 0,
        exitStart: exitKm / totalKm,
        hasCustomRatio: false,
        continuousFromStart: true,
        continuousToEnd: false
      });
    }
    if (env.nextStationInTunnel) {
      const enterKm = Math.max(totalKm * 0.6, totalKm - 0.28);
      intervals.push({
        enterStart: enterKm / totalKm,
        exitStart: 1,
        hasCustomRatio: false,
        continuousFromStart: false,
        continuousToEnd: true
      });
    }

    if (intervals.length === 0) return [];

    intervals.sort((a, b) => a.enterStart - b.enterStart);
    const mergedIntervals = [];
    for (const iv of intervals) {
      if (iv.exitStart <= iv.enterStart && !iv.continuousFromStart && !iv.continuousToEnd) continue;
      const prev = mergedIntervals[mergedIntervals.length - 1];
      if (prev && iv.enterStart <= prev.exitStart + 1e-6) {
        prev.exitStart = Math.max(prev.exitStart, iv.exitStart);
        prev.hasCustomRatio = prev.hasCustomRatio || iv.hasCustomRatio;
        prev.continuousFromStart = prev.continuousFromStart || iv.continuousFromStart;
        prev.continuousToEnd = prev.continuousToEnd || iv.continuousToEnd;
      } else {
        mergedIntervals.push({ ...iv });
      }
    }

    const minTunnelKm = Math.max(0.45, (frameWidth * 1.15) / TUNNEL_PX_PER_KM);
    let resolvedIntervals = mergedIntervals.map((iv) => {
      let enterKm = iv.continuousFromStart ? 0 : iv.enterStart * totalKm;
      let exitKm = iv.continuousToEnd ? totalKm : iv.exitStart * totalKm;

      if (
        !iv.hasCustomRatio &&
        !iv.continuousFromStart &&
        !iv.continuousToEnd &&
        exitKm - enterKm < minTunnelKm &&
        totalKm > minTunnelKm * 1.2
      ) {
        const midKm = (enterKm + exitKm) * 0.5;
        enterKm = Math.max(0.05, midKm - minTunnelKm * 0.5);
        exitKm = Math.min(totalKm - 0.05, enterKm + minTunnelKm);
      }

      return {
        ...iv,
        enterKm,
        exitKm
      };
    });

    // 通過駅に「駅周辺のみ」の地上・高架風景が設定されている場合、画面幅以上の明かり区間を確保してトンネルが2重に重ならないようにする
    const minOpenAirHalfKm = Math.max(0.22, ((frameWidth + 140) / TUNNEL_PX_PER_KM) * 0.5);
    for (const ps of passStations) {
      if (ps.stationInTunnel) continue;
      const psAround = this.getStationAroundTheme(ps);
      if (!psAround) continue;

      const psKm = ps.progress * totalKm;
      const clearStart = Math.max(0.02, psKm - minOpenAirHalfKm);
      const clearEnd = Math.min(totalKm - 0.02, psKm + minOpenAirHalfKm);
      if (clearEnd <= clearStart) continue;

      const nextResolved = [];
      for (const iv of resolvedIntervals) {
        if (clearEnd <= iv.enterKm || clearStart >= iv.exitKm) {
          nextResolved.push(iv);
        } else {
          if (clearStart > iv.enterKm + 0.04) {
            nextResolved.push({
              ...iv,
              exitKm: clearStart,
              exitStart: clearStart / totalKm,
              continuousToEnd: false
            });
          }
          if (clearEnd < iv.exitKm - 0.04) {
            nextResolved.push({
              ...iv,
              enterKm: clearEnd,
              enterStart: clearEnd / totalKm,
              continuousFromStart: false
            });
          }
        }
      }
      resolvedIntervals = nextResolved;
    }

    return resolvedIntervals;
  }

  updateViaduct(env) {
    if (!this.viaductLayer || !this.viaductDeck) return;
    if (!this.viaductDeck2) {
      this.viaductDeck2 = document.createElement("div");
      this.viaductDeck2.className = "viaduct-deck-segment hidden";
      this.viaductLayer.appendChild(this.viaductDeck2);
    }

    const frameWidth = this.root.clientWidth || 800;
    const startAroundTheme =
      env.currStationAroundOnly && env.currStationAroundScenery
        ? env.currStationAroundScenery
        : null;
    const endAroundTheme =
      env.nextStationAroundOnly && env.nextStationAroundScenery
        ? env.nextStationAroundScenery
        : null;

    if (env.mode !== "running") {
      const stationTheme = startAroundTheme || env.currBaseScenery || env.currScenery;
      // トンネル駅に停車中は高架橋を表示しない
      const isElevatedStation = !env.currStationInTunnel && this.isElevatedTheme(stationTheme);
      const isShinkansen = this.isShinkansenElevatedTheme(stationTheme);
      this.root.classList.toggle("is-elevated", isElevatedStation);
      this.root.classList.toggle("is-shinkansen-elevated", isElevatedStation && isShinkansen);
      this.root.classList.toggle("has-viaduct", isElevatedStation);
      this.slopeUpEl.classList.add("hidden");
      this.slopeDownEl.classList.add("hidden");
      this.viaductDeck2.classList.add("hidden");

      if (!isElevatedStation) {
        this.viaductLayer.classList.add("hidden");
        return;
      }

      this.viaductLayer.classList.remove("hidden");
      this.viaductLayer.style.clipPath = "none";
      this.viaductDeck.classList.remove("hidden");
      this.viaductDeck.classList.toggle("is-shinkansen", isShinkansen);
      this.viaductDeck.style.left = "0px";
      this.viaductDeck.style.width = `${frameWidth}px`;
      this.viaductPiers.forEach((p, idx) => {
        p.el.classList.toggle("is-shinkansen", isShinkansen);
        p.el.classList.remove("hidden");
        p.el.style.left = `${idx * PIER_SPACING_PX + 40}px`;
      });
      this.viaductWalls.forEach((wall) => {
        wall.el.classList.toggle("is-shinkansen", isShinkansen);
        wall.el.classList.remove("hidden");
        wall.el.style.width = `${WALL_WIDTH_PX}px`;
        wall.el.style.backgroundPositionX = "0px";
        wall.el.style.left = `${wall.basePos}px`;
      });
      return;
    }

    const totalKm = Math.max(0.05, env.segmentTotalDistance || 1.0);
    const traveledKm = Math.max(0, Math.min(totalKm, env.traveledDistance ?? (env.progress * totalKm)));
    const baseScenery = env.currBaseScenery || env.currScenery;
    const passStations = env.passingStations || [];

    // 次の区間(nextScenery)に引きずられて現在の高架が新幹線高さへ急変しないよう、現在走行中の区間テーマで判定する
    let activeSegmentTheme = baseScenery;
    for (const ps of passStations) {
      if (traveledKm >= ps.progress * totalKm) {
        activeSegmentTheme = ps.baseScenery || ps.scenery || activeSegmentTheme;
      }
    }
    const isShinkansen =
      this.isShinkansenElevatedTheme(activeSegmentTheme) ||
      this.isShinkansenElevatedTheme(baseScenery) ||
      this.isShinkansenElevatedTheme(startAroundTheme);

    const segElevated = this.isElevatedTheme(baseScenery);

    // 駅周辺のみの設定があるときだけ駅側を独自の高さにし、未設定なら現在の駅間と同じ高さに揃える
    const startIsElevated = env.currStationInTunnel
      ? false
      : (startAroundTheme ? this.isElevatedTheme(startAroundTheme) : segElevated);

    const viewportKm = frameWidth / TRACKSIDE_PX_PER_KM;
    const tunnelIntervals = this.getSegmentTunnelIntervalsKm(env, totalKm, frameWidth);
    const hasTunnels = tunnelIntervals.length > 0;
    const firstTunnelKm = hasTunnels ? tunnelIntervals[0].enterKm : totalKm;
    const lastTunnelKm = hasTunnels ? tunnelIntervals[tunnelIntervals.length - 1].exitKm : 0;

    const rawElevatedSpans = [];

    if (passStations.length === 0) {
      const endIsElevated = env.nextStationInTunnel
        ? false
        : (endAroundTheme ? this.isElevatedTheme(endAroundTheme) : segElevated);

      const startMarginKm = Math.min(totalKm * 0.28, viewportKm + 0.03);
      const endMarginKm = Math.min(totalKm * 0.28, viewportKm + 0.04);
      const usableKm = Math.max(0.02, totalKm - startMarginKm - endMarginKm);

      if (!startIsElevated && !segElevated && endIsElevated) {
        const slopeKm = Math.min(SLOPE_WIDTH_KM, usableKm * 0.85);
        rawElevatedSpans.push({
          startKm: totalKm - endMarginKm,
          endKm: totalKm,
          hasUpSlope: true,
          upSlopeKm: slopeKm,
          hasDownSlope: false,
          downSlopeKm: 0
        });
      } else if (startIsElevated && !segElevated && !endIsElevated) {
        const slopeKm = Math.min(SLOPE_WIDTH_KM, usableKm * 0.85);
        rawElevatedSpans.push({
          startKm: 0,
          endKm: startMarginKm,
          hasUpSlope: false,
          upSlopeKm: 0,
          hasDownSlope: true,
          downSlopeKm: slopeKm
        });
      } else if (startIsElevated && !segElevated && endIsElevated) {
        const slopeKm = Math.min(SLOPE_WIDTH_KM, usableKm * 0.42);
        rawElevatedSpans.push({
          startKm: 0,
          endKm: startMarginKm,
          hasUpSlope: false,
          upSlopeKm: 0,
          hasDownSlope: true,
          downSlopeKm: slopeKm
        });
        rawElevatedSpans.push({
          startKm: totalKm - endMarginKm,
          endKm: totalKm,
          hasUpSlope: true,
          upSlopeKm: slopeKm,
          hasDownSlope: false,
          downSlopeKm: 0
        });
      } else if (segElevated) {
        const needUp = !startIsElevated;
        const needDown = !endIsElevated;
        const slopeLimitFactor = needUp && needDown ? 0.42 : 0.85;
        let upSlopeKm = needUp ? Math.min(SLOPE_WIDTH_KM, usableKm * slopeLimitFactor) : 0;
        let downSlopeKm = needDown ? Math.min(SLOPE_WIDTH_KM, usableKm * slopeLimitFactor) : 0;

        let elevStartKm = needUp ? startMarginKm + upSlopeKm : 0;
        let elevEndKm = needDown ? totalKm - endMarginKm - downSlopeKm : totalKm;

        if (hasTunnels) {
          const leadKm = Math.min(0.22, totalKm * 0.08);
          if (needUp && !env.currStationInTunnel && elevStartKm > firstTunnelKm - leadKm) {
            elevStartKm = Math.max(0.04, firstTunnelKm - leadKm);
            upSlopeKm = Math.max(0.02, Math.min(upSlopeKm, elevStartKm * 0.85));
          }
          if (needDown && !env.nextStationInTunnel && elevEndKm < lastTunnelKm + leadKm) {
            elevEndKm = Math.min(totalKm - 0.04, lastTunnelKm + leadKm);
            downSlopeKm = Math.max(0.02, Math.min(downSlopeKm, (totalKm - elevEndKm) * 0.85));
          }
          // トンネル駅発着の場合はトンネルを抜けてから高架へ接続する
          if (env.currStationInTunnel) {
            const minStartAfterPortal = tunnelIntervals[0].exitKm + upSlopeKm + 0.04;
            if (elevStartKm < minStartAfterPortal) {
              elevStartKm = minStartAfterPortal;
            }
          }
          if (env.nextStationInTunnel) {
            const maxEndBeforePortal = tunnelIntervals[tunnelIntervals.length - 1].enterKm - downSlopeKm - 0.04;
            if (elevEndKm > maxEndBeforePortal) {
              elevEndKm = maxEndBeforePortal;
            }
          }
        }

        if (elevEndKm >= elevStartKm) {
          rawElevatedSpans.push({
            startKm: elevStartKm,
            endKm: elevEndKm,
            hasUpSlope: needUp,
            upSlopeKm,
            hasDownSlope: needDown,
            downSlopeKm
          });
        }
      }
    } else {
      let subSegments = [];
      let prevKm = 0;
      let prevTheme = baseScenery;

      for (const ps of passStations) {
        const boundaryKm = Math.max(prevKm, Math.min(totalKm, ps.progress * totalKm));
        if (boundaryKm > prevKm) {
          subSegments.push({
            startKm: prevKm,
            endKm: boundaryKm,
            elevated: this.isElevatedTheme(prevTheme)
          });
        }
        prevKm = boundaryKm;
        prevTheme = ps.baseScenery || ps.scenery || prevTheme;
      }
      if (totalKm > prevKm) {
        subSegments.push({
          startKm: prevKm,
          endKm: totalKm,
          elevated: this.isElevatedTheme(prevTheme)
        });
      }

      // 通過駅の「駅周辺のみ」の高架／地上設定を駅の前後に反映する
      for (const ps of passStations) {
        const aroundTheme = this.getStationAroundTheme(ps);
        if (!aroundTheme) continue;
        const aroundElevated = this.isElevatedTheme(aroundTheme);
        const centerKm = ps.progress * totalKm;
        const halfSpanKm = Math.min(0.45, Math.max(0.28, totalKm * 0.14));
        const aStart = Math.max(0.02, centerKm - halfSpanKm);
        const aEnd = Math.min(totalKm - 0.02, centerKm + halfSpanKm);
        if (aEnd <= aStart) continue;

        const nextSubs = [];
        for (const seg of subSegments) {
          if (aEnd <= seg.startKm || aStart >= seg.endKm) {
            nextSubs.push(seg);
          } else {
            if (aStart > seg.startKm) {
              nextSubs.push({ startKm: seg.startKm, endKm: aStart, elevated: seg.elevated });
            }
            nextSubs.push({ startKm: aStart, endKm: aEnd, elevated: aroundElevated });
            if (aEnd < seg.endKm) {
              nextSubs.push({ startKm: aEnd, endKm: seg.endKm, elevated: seg.elevated });
            }
          }
        }
        subSegments = nextSubs;
      }

      // 通過駅が「トンネル駅」の場合は、その駅周辺を高架対象から除外する
      for (const ps of passStations) {
        if (!ps.stationInTunnel) continue;
        const centerKm = ps.progress * totalKm;
        const radiusKm = Math.min(0.5, totalKm * 0.25);
        const tStart = Math.max(0, centerKm - radiusKm);
        const tEnd = Math.min(totalKm, centerKm + radiusKm);
        if (tEnd <= tStart) continue;

        const nextSubs = [];
        for (const seg of subSegments) {
          if (tEnd <= seg.startKm || tStart >= seg.endKm) {
            nextSubs.push(seg);
          } else {
            if (tStart > seg.startKm) {
              nextSubs.push({ startKm: seg.startKm, endKm: tStart, elevated: seg.elevated });
            }
            nextSubs.push({ startKm: tStart, endKm: tEnd, elevated: false });
            if (tEnd < seg.endKm) {
              nextSubs.push({ startKm: tEnd, endKm: seg.endKm, elevated: seg.elevated });
            }
          }
        }
        subSegments = nextSubs;
      }

      const lastSegElevated =
        subSegments.length > 0 ? subSegments[subSegments.length - 1].elevated : segElevated;
      const endIsElevated = env.nextStationInTunnel
        ? false
        : (endAroundTheme ? this.isElevatedTheme(endAroundTheme) : lastSegElevated);

      if (subSegments.length > 0 && startIsElevated !== subSegments[0].elevated) {
        const cutKm = Math.min(subSegments[0].endKm * 0.6, viewportKm + 0.03);
        if (cutKm > 0.01) {
          subSegments.unshift({ startKm: 0, endKm: cutKm, elevated: startIsElevated });
          subSegments[1].startKm = cutKm;
        }
      }
      if (subSegments.length > 0 && endIsElevated !== subSegments[subSegments.length - 1].elevated) {
        const last = subSegments[subSegments.length - 1];
        const cutKm = Math.max(last.startKm + (last.endKm - last.startKm) * 0.4, totalKm - (viewportKm + 0.04));
        if (cutKm < totalKm - 0.01) {
          last.endKm = cutKm;
          subSegments.push({ startKm: cutKm, endKm: totalKm, elevated: endIsElevated });
        }
      }

      // 極端に短い区間（スロープ幅未満）を隣接区間へ統合してスロープ崩れを防ぐ
      const minSubKm = SLOPE_WIDTH_KM * 1.25;
      const mergedSubs = [];
      for (const seg of subSegments) {
        if (seg.endKm <= seg.startKm + 1e-5) continue;
        const prev = mergedSubs[mergedSubs.length - 1];
        if (prev && prev.elevated === seg.elevated) {
          prev.endKm = seg.endKm;
        } else if (prev && seg.endKm - seg.startKm < minSubKm && seg.endKm < totalKm - 0.01) {
          prev.endKm = seg.endKm;
        } else {
          mergedSubs.push({ ...seg });
        }
      }

      for (const seg of mergedSubs) {
        if (!seg.elevated) continue;
        const prev = rawElevatedSpans[rawElevatedSpans.length - 1];
        if (prev && Math.abs(prev.endKm - seg.startKm) < 1e-5) {
          prev.endKm = seg.endKm;
        } else {
          rawElevatedSpans.push({ startKm: seg.startKm, endKm: seg.endKm });
        }
      }

      rawElevatedSpans.forEach((span) => {
        const spanLen = Math.max(0.01, span.endKm - span.startKm);
        const hasUpSlope = span.startKm > 0.001;
        const hasDownSlope = span.endKm < totalKm - 0.001;
        const factor = hasUpSlope && hasDownSlope ? 0.42 : 0.85;
        const upSlopeKm = hasUpSlope ? Math.min(SLOPE_WIDTH_KM, spanLen * factor) : 0;
        const downSlopeKm = hasDownSlope ? Math.min(SLOPE_WIDTH_KM, spanLen * factor) : 0;

        if (hasUpSlope) span.startKm += upSlopeKm * 0.5;
        if (hasDownSlope) span.endKm -= downSlopeKm * 0.5;
        span.hasUpSlope = hasUpSlope;
        span.upSlopeKm = upSlopeKm;
        span.hasDownSlope = hasDownSlope;
        span.downSlopeKm = downSlopeKm;
      });
    }

    // 複数の高架区間が同時に画面内に映ってもすべて描画できるよう収集する
    const visibleDeckRanges = [];
    let isCurrentlyOnElevated = false;
    const viewerX = frameWidth * 0.25;

    let showUpSlope = false;
    let upSlopeLeftPx = 0;
    let upSlopeWidthPx = SLOPE_WIDTH_PX;

    let showDownSlope = false;
    let downSlopeLeftPx = 0;
    let downSlopeWidthPx = SLOPE_WIDTH_PX;

    for (const span of rawElevatedSpans) {
      const sPx = span.startKm === 0 ? -10000 : (span.startKm - traveledKm) * TRACKSIDE_PX_PER_KM;
      const ePx = span.endKm >= totalKm ? frameWidth + 10000 : (span.endKm - traveledKm) * TRACKSIDE_PX_PER_KM;
      const upW = (span.upSlopeKm || 0) * TRACKSIDE_PX_PER_KM;
      const downW = (span.downSlopeKm || 0) * TRACKSIDE_PX_PER_KM;
      const upLeft = span.hasUpSlope ? sPx - upW : sPx;
      const downRight = span.hasDownSlope ? ePx + downW : ePx;

      const slopeMidStartPx = span.hasUpSlope ? sPx - upW * 0.5 : sPx;
      const slopeMidEndPx = span.hasDownSlope ? ePx + downW * 0.5 : ePx;
      if (slopeMidStartPx <= viewerX && slopeMidEndPx >= viewerX) {
        isCurrentlyOnElevated = true;
      }

      if (downRight > 0 && upLeft < frameWidth) {
        const dLeft = Math.max(0, sPx);
        const dRight = Math.min(frameWidth, ePx);
        if (dRight > dLeft) {
          visibleDeckRanges.push({ left: dLeft, right: dRight });
        }

        if (!showUpSlope && span.hasUpSlope && upLeft < frameWidth && sPx > 0) {
          showUpSlope = true;
          upSlopeLeftPx = upLeft;
          upSlopeWidthPx = upW;
        }
        if (!showDownSlope && span.hasDownSlope && ePx < frameWidth && downRight > 0) {
          showDownSlope = true;
          downSlopeLeftPx = ePx;
          downSlopeWidthPx = downW;
        }
      }
    }

    if (showUpSlope) {
      const key = isShinkansen ? "up_shinkansen" : "up_conv";
      if (this.slopeUpEl.dataset.slopeKey !== key) {
        this.slopeUpEl.dataset.slopeKey = key;
        this.slopeUpEl.innerHTML = "";
        this.slopeUpEl.appendChild(this.createSlopeSvg("up", isShinkansen));
      }
      this.slopeUpEl.style.width = `${upSlopeWidthPx.toFixed(1)}px`;
      this.slopeUpEl.style.height = `${isShinkansen ? 84 : 76}px`;
      this.slopeUpEl.classList.remove("hidden");
      this.slopeUpEl.style.transform = `translate3d(${upSlopeLeftPx.toFixed(1)}px, 0, 0px)`;
    } else {
      this.slopeUpEl.classList.add("hidden");
    }

    if (showDownSlope) {
      const key = isShinkansen ? "down_shinkansen" : "down_conv";
      if (this.slopeDownEl.dataset.slopeKey !== key) {
        this.slopeDownEl.dataset.slopeKey = key;
        this.slopeDownEl.innerHTML = "";
        this.slopeDownEl.appendChild(this.createSlopeSvg("down", isShinkansen));
      }
      this.slopeDownEl.style.width = `${downSlopeWidthPx.toFixed(1)}px`;
      this.slopeDownEl.style.height = `${isShinkansen ? 84 : 76}px`;
      this.slopeDownEl.classList.remove("hidden");
      this.slopeDownEl.style.transform = `translate3d(${downSlopeLeftPx.toFixed(1)}px, 0, 0px)`;
    } else {
      this.slopeDownEl.classList.add("hidden");
    }

    // 画面内でトンネルになっていない明かり区間を算出
    let openAirIntervals = [{ left: 0, right: frameWidth }];
    for (const iv of tunnelIntervals) {
      const tLeft = iv.continuousFromStart ? -10000 : (iv.enterKm - traveledKm) * TUNNEL_PX_PER_KM;
      const tRight = iv.continuousToEnd ? frameWidth + 10000 : (iv.exitKm - traveledKm) * TUNNEL_PX_PER_KM;
      if (tRight <= tLeft) continue;

      const nextIntervals = [];
      for (const seg of openAirIntervals) {
        if (tRight <= seg.left || tLeft >= seg.right) {
          nextIntervals.push(seg);
        } else {
          if (tLeft > seg.left) {
            nextIntervals.push({ left: seg.left, right: tLeft });
          }
          if (tRight < seg.right) {
            nextIntervals.push({ left: tRight, right: seg.right });
          }
        }
      }
      openAirIntervals = nextIntervals;
    }
    openAirIntervals = openAirIntervals.filter((seg) => seg.right - seg.left > 0.5);

    const hasViaduct = (visibleDeckRanges.length > 0 || showUpSlope || showDownSlope) && openAirIntervals.length > 0;
    this.root.classList.toggle("is-elevated", isCurrentlyOnElevated);
    this.root.classList.toggle("is-shinkansen-elevated", isCurrentlyOnElevated && isShinkansen);
    this.root.classList.toggle("has-viaduct", hasViaduct);

    if (!hasViaduct) {
      this.viaductLayer.classList.add("hidden");
      this.viaductLayer.style.clipPath = "none";
      this.viaductDeck.classList.add("hidden");
      this.viaductDeck2.classList.add("hidden");
      return;
    }

    this.viaductLayer.classList.remove("hidden");

    if (
      openAirIntervals.length === 1 &&
      openAirIntervals[0].left <= 0.1 &&
      openAirIntervals[0].right >= frameWidth - 0.1
    ) {
      this.viaductLayer.style.clipPath = "none";
    } else {
      const polyPoints = [];
      for (const seg of openAirIntervals) {
        const l = seg.left.toFixed(1);
        const r = seg.right.toFixed(1);
        polyPoints.push(`${l}px 0px`, `${r}px 0px`, `${r}px 100%`, `${l}px 100%`, `${l}px 0px`);
      }
      this.viaductLayer.style.clipPath = `polygon(${polyPoints.join(", ")})`;
    }

    const worldScrollPx = traveledKm * TRACKSIDE_PX_PER_KM;
    const deckJointSpan = isShinkansen ? 48 : 60;

    const applyDeckRange = (deckEl, range) => {
      if (!deckEl) return;
      if (!range) {
        deckEl.classList.add("hidden");
        return;
      }
      deckEl.classList.remove("hidden");
      deckEl.classList.toggle("is-shinkansen", isShinkansen);
      deckEl.style.left = `${range.left.toFixed(1)}px`;
      deckEl.style.width = `${(range.right - range.left).toFixed(1)}px`;
      const deckWorldOriginPx = worldScrollPx + range.left;
      const deckJointOffset = -((deckWorldOriginPx % deckJointSpan + deckJointSpan) % deckJointSpan);
      deckEl.style.setProperty("--deck-pattern-offset", `${deckJointOffset.toFixed(1)}px`);
    };

    applyDeckRange(this.viaductDeck, visibleDeckRanges[0] || null);
    applyDeckRange(this.viaductDeck2, visibleDeckRanges[1] || null);

    if (visibleDeckRanges.length > 0) {
      const pierWidth = isShinkansen ? 28 : 22;
      const pierTotalSpan = PIER_SPACING_PX * this.viaductPiers.length;
      this.viaductPiers.forEach((p) => {
        p.el.classList.toggle("is-shinkansen", isShinkansen);
        let relX = (p.basePos - worldScrollPx) % pierTotalSpan;
        if (relX < -40) relX += pierTotalSpan;
        const inRange = visibleDeckRanges.some(
          (r) => relX >= r.left && relX + pierWidth <= r.right
        );
        if (inRange) {
          p.el.classList.remove("hidden");
          p.el.style.left = `${relX.toFixed(1)}px`;
        } else {
          p.el.classList.add("hidden");
        }
      });

      // 側壁がスロープへはみ出さないよう、高架デッキの範囲 [r.left, r.right] で切り揃える
      const wallTotalSpan = WALL_WIDTH_PX * this.viaductWalls.length;
      this.viaductWalls.forEach((wall) => {
        wall.el.classList.toggle("is-shinkansen", isShinkansen);
        let relX = (wall.basePos - worldScrollPx) % wallTotalSpan;
        if (relX < -WALL_WIDTH_PX) relX += wallTotalSpan;
        const wallRight = relX + WALL_WIDTH_PX;
        let clippedRange = null;
        for (const r of visibleDeckRanges) {
          const left = Math.max(relX, r.left);
          const right = Math.min(wallRight, r.right);
          if (right - left > 0.5) {
            clippedRange = { left, right };
            break;
          }
        }
        if (clippedRange) {
          wall.el.classList.remove("hidden");
          wall.el.style.left = `${clippedRange.left.toFixed(1)}px`;
          wall.el.style.width = `${(clippedRange.right - clippedRange.left).toFixed(1)}px`;
          wall.el.style.backgroundPositionX = `${-(clippedRange.left - relX).toFixed(1)}px`;
        } else {
          wall.el.classList.add("hidden");
        }
      });
    } else {
      this.viaductPiers.forEach((p) => p.el.classList.add("hidden"));
      this.viaductWalls.forEach((wall) => wall.el.classList.add("hidden"));
    }
  }

  /**
   * トンネル枠（左右入口・出口）および内部電灯・支柱の更新
   * 入口・出口・内部設備を架線柱と同じ TUNNEL_PX_PER_KM で配置するため、
   * 枠と電灯が完全に同じ速度で流れてくる
   */
  computeTunnelBoundsByDistance(traveledKm, totalKm, intervals, currStationInTunnel, nextStationInTunnel, frameWidth) {
    const portalFramePx = 18;

    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      const isFirst = i === 0;
      const isLast = i === intervals.length - 1;
      const continuousFromStart = iv.continuousFromStart ?? (isFirst && currStationInTunnel);
      const continuousToEnd = iv.continuousToEnd ?? (isLast && nextStationInTunnel);

      const enterKm = iv.enterKm ?? (continuousFromStart ? 0 : iv.enterStart * totalKm);
      const exitKm = iv.exitKm ?? (continuousToEnd ? totalKm : iv.exitStart * totalKm);

      const rawLeftPx = continuousFromStart ? -10000 : (enterKm - traveledKm) * TUNNEL_PX_PER_KM;
      const rawRightPx = continuousToEnd ? frameWidth + 10000 : (exitKm - traveledKm) * TUNNEL_PX_PER_KM;

      if (rawRightPx > -portalFramePx && rawLeftPx < frameWidth + portalFramePx) {
        const minLeftPx = continuousFromStart ? 0 : -portalFramePx;
        const maxRightPx = continuousToEnd ? frameWidth : frameWidth + portalFramePx;
        const leftPx = Math.max(minLeftPx, rawLeftPx);
        const rightPx = Math.min(maxRightPx, rawRightPx);

        return {
          rawLeftPx,
          rawRightPx,
          leftPx,
          rightPx,
          continuousFromStart,
          continuousToEnd,
          tunnelOriginPx: continuousFromStart ? -traveledKm * TUNNEL_PX_PER_KM : rawLeftPx
        };
      }
    }

    return {
      rawLeftPx: frameWidth,
      rawRightPx: frameWidth,
      leftPx: frameWidth,
      rightPx: frameWidth,
      continuousFromStart: false,
      continuousToEnd: false,
      tunnelOriginPx: frameWidth
    };
  }

  updateTunnel(env) {
    const baseCurrTheme = env.currBaseScenery || env.currScenery;
    const passStations = env.passingStations || [];

    const isMountainStyle =
      MOUNTAIN_STYLE_TUNNELS.has(baseCurrTheme) ||
      passStations.some((station) => {
        const theme = station.baseScenery || station.scenery;
        return MOUNTAIN_STYLE_TUNNELS.has(theme);
      });
    this.tunnelOverlay.classList.toggle("tunnel-mountain", isMountainStyle);

    const frameWidth = this.root.clientWidth || 800;
    const portalFramePx = 18;
    let rawLeftPx = frameWidth;
    let rawRightPx = frameWidth;
    let leftPx = frameWidth;
    let rightPx = frameWidth;
    let continuousFromStart = false;
    let continuousToEnd = false;
    let tunnelOriginPx = frameWidth;

    if (env.mode !== "running") {
      if (env.currStationInTunnel) {
        rawLeftPx = -10000;
        rawRightPx = frameWidth + 10000;
        leftPx = 0;
        rightPx = frameWidth;
        continuousFromStart = true;
        continuousToEnd = true;
        tunnelOriginPx = 0;
      }
    } else {
      const totalKm = Math.max(0.05, env.segmentTotalDistance || 1.0);
      const traveledKm = Math.max(0, Math.min(totalKm, env.traveledDistance ?? (env.progress * totalKm)));
      const mergedIntervals = this.getSegmentTunnelIntervalsKm(env, totalKm, frameWidth);

      if (mergedIntervals.length > 0) {
        const bounds = this.computeTunnelBoundsByDistance(
          traveledKm,
          totalKm,
          mergedIntervals,
          false,
          false,
          frameWidth
        );
        rawLeftPx = bounds.rawLeftPx;
        rawRightPx = bounds.rawRightPx;
        leftPx = bounds.leftPx;
        rightPx = bounds.rightPx;
        continuousFromStart = bounds.continuousFromStart;
        continuousToEnd = bounds.continuousToEnd;
        tunnelOriginPx = bounds.tunnelOriginPx;
      }
    }

    const widthPx = Math.max(0, rightPx - leftPx);
    const viewerX = frameWidth * 0.25;
    const isViewerInTunnel = widthPx > 1 && rawLeftPx <= viewerX && rawRightPx >= viewerX;
    this.isFullyInsideTunnel =
      widthPx > 1 && rawLeftPx <= -portalFramePx && rawRightPx >= frameWidth + portalFramePx;
    this.root.classList.toggle("is-in-tunnel", isViewerInTunnel);

    if (widthPx <= 1) {
      this.tunnelOverlay.classList.add("hidden");
      this.tunnelOverlay.style.boxShadow = "none";
      return;
    }

    // トンネル通過中はボーダー幅を途中で 0px に切り替えない（padding-box基準点の18pxワープを防ぐ）
    const hasEntrancePortal = !continuousFromStart;
    const hasExitPortal = !continuousToEnd;
    const minBorderWidth = (hasEntrancePortal ? portalFramePx : 0) + (hasExitPortal ? portalFramePx : 0);

    this.tunnelOverlay.classList.remove("hidden");
    this.tunnelOverlay.style.left = `${leftPx.toFixed(1)}px`;
    this.tunnelOverlay.style.width = `${Math.max(widthPx, minBorderWidth).toFixed(1)}px`;
    this.tunnelOverlay.style.borderLeftWidth = hasEntrancePortal ? `${portalFramePx}px` : "0px";
    this.tunnelOverlay.style.borderRightWidth = hasExitPortal ? `${portalFramePx}px` : "0px";

    const portalShadows = [];
    if (hasEntrancePortal && rawLeftPx > -portalFramePx) {
      portalShadows.push("inset 36px 0 32px -12px rgba(0, 0, 0, 0.65)");
    }
    if (hasExitPortal && rawRightPx < frameWidth + portalFramePx) {
      portalShadows.push("inset -42px 0 36px -10px rgba(255, 250, 235, 0.28)");
    }
    this.tunnelOverlay.style.boxShadow = portalShadows.length > 0 ? portalShadows.join(", ") : "none";

    const insideOffsetPx = leftPx - tunnelOriginPx;
    const phase = ((insideOffsetPx % TUNNEL_TOTAL_SPAN) + TUNNEL_TOTAL_SPAN) % TUNNEL_TOTAL_SPAN;

    this.tunnelPillars.forEach((pil) => {
      let relX = (pil.basePos - phase) % TUNNEL_TOTAL_SPAN;
      if (relX < -40) relX += TUNNEL_TOTAL_SPAN;
      pil.el.style.left = `${relX.toFixed(1)}px`;
    });

    this.tunnelLights.forEach((l) => {
      let relX = (l.basePos - phase) % TUNNEL_TOTAL_SPAN;
      if (relX < -50) relX += TUNNEL_TOTAL_SPAN;
      l.el.style.left = `${relX.toFixed(1)}px`;
    });
  }

  update(speed, gameDeltaSeconds, env, stationTrain = null) {
    this.catenarySystem.classList.toggle("hidden", !env.electrified);
    const totalKm = Math.max(0.05, env.segmentTotalDistance || 1.0);
    const traveledKm = Math.max(0, Math.min(totalKm, env.traveledDistance ?? ((env.progress ?? 0) * totalKm)));
    const spawnLookaheadKm = 0.18;

    const currentOutdoor = this.resolveOutdoorThemeAtKm(env, traveledKm, totalKm, false);
    const spawnOutdoor = this.resolveOutdoorThemeAtKm(
      env,
      Math.min(totalKm, traveledKm + spawnLookaheadKm),
      totalKm,
      true
    );

    this.syncInitialThemeOnce(currentOutdoor);
    if (this.activeOutdoorTheme !== currentOutdoor) {
      this.activeOutdoorTheme = currentOutdoor;
      // 駅停車中またはトンネルで完全に外が見えないときだけ即時反映し、走行中は画面外から順次切り替える
      if (env.mode !== "running" || this.isFullyInsideTunnel) {
        this.ridgeItems.forEach((item) => {
          item.theme = currentOutdoor;
          this.applyItemTheme(item.el, "ridge-item", currentOutdoor, item.index);
        });
        this.farItems.forEach((item) => {
          item.theme = currentOutdoor;
          this.applyItemTheme(item.el, "far-item", currentOutdoor, item.index);
        });
        this.nearItems.forEach((item) => {
          item.theme = currentOutdoor;
          this.applyItemTheme(item.el, "near-item", currentOutdoor, item.index);
        });
      }
    }

    const isSeaActive = currentOutdoor === "coastal" || spawnOutdoor === "coastal";
    this.seaLayer.classList.toggle("hidden", !isSeaActive);

    this.updatePlatform(env);
    this.updateStationTrain(stationTrain);

    if (env.passingStation && env.passingStation !== this.lastPassingStation) {
      this.triggerPassStationEffect(env.passingStation, env.passingStationRomaji, env.activeLineColor);
    }
    this.lastPassingStation = env.passingStation || null;

    if (speed <= 0 || gameDeltaSeconds <= 0) {
      this.updateTunnel(env);
      this.updateViaduct(env);
      return;
    }

    const baseVelocity = speed * BASE_SCROLL_PX_PER_KMH * gameDeltaSeconds;
    const worldVelocity = baseVelocity * WORLD_SCROLL_MULTIPLIER;
    const tracksideVelocity = worldVelocity * TRACKSIDE_SCROLL_MULTIPLIER;
    this.updateTunnel(env);
    this.updateViaduct(env);

    for (let i = this.passUnits.length - 1; i >= 0; i--) {
      const u = this.passUnits[i];
      // 通過駅設備は線路脇の実距離物なので、架線柱と同じ空間速度で流す。
      u.x -= tracksideVelocity;
      if (u.x < -400) {
        u.el.remove();
        this.passUnits.splice(i, 1);
      } else {
        u.el.style.transform = `translate3d(${u.x}px, 0, 0px)`;
      }
    }

    this.ridgeItems.forEach((item) => {
      item.x -= worldVelocity * RIDGE_SCROLL_MULTIPLIER;
      while (item.x < -260) {
        item.x += 1140;
        if (item.theme !== spawnOutdoor) {
          item.theme = spawnOutdoor;
          this.applyItemTheme(item.el, "ridge-item", spawnOutdoor, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, -90px) scale(1.18)`;
    });

    this.farItems.forEach((item) => {
      item.x -= worldVelocity * FAR_SCROLL_MULTIPLIER;
      while (item.x < -120) {
        item.x += 900;
        if (item.theme !== spawnOutdoor) {
          item.theme = spawnOutdoor;
          this.applyItemTheme(item.el, "far-item", spawnOutdoor, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, -40px) scale(1.08)`;
    });

    this.nearItems.forEach((item) => {
      item.x -= worldVelocity * NEAR_SCROLL_MULTIPLIER;
      while (item.x < -120) {
        item.x += 950;
        if (item.theme !== spawnOutdoor) {
          item.theme = spawnOutdoor;
          this.applyItemTheme(item.el, "near-item", spawnOutdoor, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, 0px)`;
    });

    const poleStep = tracksideVelocity;
    this.poles.forEach((pole) => {
      pole.x -= poleStep;
      while (pole.x < -40) {
        pole.x += POLE_TOTAL_SPAN;
      }
      pole.el.style.transform = `translate3d(${pole.x}px, 0, 0px)`;
    });

    this.catenarySpans.forEach((span) => {
      span.x -= poleStep;
      while (span.x < -POLE_SPAN_WIDTH - 40) {
        span.x += POLE_TOTAL_SPAN;
      }
      span.el.style.transform = `translate3d(${span.x}px, 0, 0px)`;
    });
  }
}