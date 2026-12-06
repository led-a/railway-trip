import { getStationHiragana } from "./utils.js";

const TUNNEL_THEMES = new Set([
  "urban_tunnel",
  "mountain",
  "alpine_tunnel",
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel",
  "rural_mountain_tunnel",
  "rural_tunnel",
  "shinkansen_tunnel"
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
  "shinkansen_tunnel"
]);
const DYNAMIC_OUTDOOR_THEMES = new Set([
  "rural_mountain",
  "rural_tunnel",
  "rural_mountain_tunnel",
  "shinkansen_rural_mountain",
  "shinkansen_tunnel"
]);
const SHINKANSEN_ELEVATED_THEMES = new Set([
  "shinkansen_rural_mountain",
  "shinkansen_tunnel"
]);
const CONVENTIONAL_ELEVATED_THEMES = new Set([
  "elevated_urban",
  "elevated_mid_urban",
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
const PLATFORM_VISIBLE_DISTANCE_KM = 0.28;

// 架線柱・電灯の移動速度 (baseVelocity * 1.4 = speed * 0.42 * 1.4 * dt) と
// 実際の走行距離 (speed / 3600 * dt) の厳密な比率 (px / km)
const PX_PER_KM = 0.42 * 1.4 * 3600;
const SLOPE_WIDTH_PX = 360;
const SLOPE_WIDTH_KM = SLOPE_WIDTH_PX / PX_PER_KM;
const PIER_SPACING_PX = 160;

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
    if (theme === "urban_tunnel" || theme === "elevated_urban") {
      return "urban";
    }
    if (theme === "elevated_mid_urban") {
      return "mid_urban";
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
      theme === "shinkansen_tunnel"
    ) {
      return "rural";
    }
    return theme || "urban";
  }

  getDynamicOutdoorTheme(theme, progress = 0) {
    const p = Number.isFinite(progress) ? progress : 0;
    if (theme === "rural_mountain" || theme === "shinkansen_rural_mountain") {
      return p < 0.48 ? "rural" : "alpine";
    }
    if (theme === "rural_mountain_tunnel" || theme === "shinkansen_tunnel") {
      return p < 0.36 ? "rural" : "alpine";
    }
    if (theme === "rural_tunnel") {
      return (p >= 0.35 && p <= 0.84) ? "alpine" : "rural";
    }
    return this.getOutdoorBaseTheme(theme);
  }

  getTunnelIntervals(theme) {
    if (theme === "rural_mountain_tunnel" || theme === "shinkansen_tunnel") {
      return RURAL_MOUNTAIN_TUNNEL_INTERVALS;
    }
    if (theme === "rural_tunnel") {
      return RURAL_TUNNEL_INTERVALS;
    }
    if (MULTI_TUNNEL_THEMES.has(theme)) {
      return MULTI_TUNNEL_INTERVALS;
    }
    return SINGLE_TUNNEL_INTERVALS;
  }

  applyItemTheme(el, baseClass, theme, index = 0) {
    const safeTheme = this.getOutdoorBaseTheme(theme);
    let modifier = "";
    if (safeTheme === "rural_suburban" && index % 3 === 1) {
      modifier = " is-house";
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
    svg.setAttribute("class", "viaduct-slope-svg");
    svg.setAttribute("viewBox", "0 0 360 64");
    svg.setAttribute("preserveAspectRatio", "none");

    const deckTopHigh = isShinkansen ? 8 : 16;
    const deckTopLow = 38;
    const deckBottomHigh = 38;
    const deckBottomLow = 64;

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

      for (let i = 0; i < 8; i++) {
        const pier = document.createElement("div");
        pier.className = "viaduct-pier";
        this.viaductLayer.appendChild(pier);
        this.viaductPiers.push({ el: pier, basePos: i * PIER_SPACING_PX });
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
  }

  triggerPassStationEffect(stationName, stationRomaji = "", lineColor = "#6b8e78") {
    if (!stationName) return;
    const unit = document.createElement("div");
    unit.className = "pass-station-unit";
    const hiragana = getStationHiragana(stationName);
    const romajiHtml = stationRomaji ? `<div class="pass-sign-romaji">${stationRomaji}</div>` : "";
    unit.innerHTML = `
      <div class="pass-platform-roof"></div>
      <div class="pass-platform-pillar" style="left:45px;"></div>
      <div class="pass-platform-pillar" style="left:285px;"></div>
      <div class="pass-signboard">
        <div class="pass-sign-name">${stationName}</div>
        <div class="pass-sign-hiragana">${hiragana}</div>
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

    this.stationTrain.style.setProperty("--train-line-color", stationTrain.lineColor || "#6b8e78");
    this.stationTrain.style.setProperty("--door-open", stationTrain.doorOpenRatio.toFixed(3));
    this.stationTrain.style.transform = `translate3d(calc(-50% + ${offsetX.toFixed(1)}px), 0, 0px)`;

    if (this.trainDestLed) {
      this.trainDestLed.textContent = stationTrain.trainType || "普通";
    }
  }

  updatePlatform(env) {
    if (!this.stationPlatform) return;
    const frameWidth = this.root.clientWidth || 800;

    if (env.mode === "station" || env.mode === "dwelling" || env.mode === "arrived_choice") {
      this.stationPlatform.classList.remove("hidden");
      this.stationPlatform.style.transform = "translate3d(0px, 0, 0px)";
      return;
    }

    if (env.mode === "running") {
      const rem = env.remainingDistance ?? Infinity;
      const trav = env.traveledDistance ?? Infinity;

      if (rem <= PLATFORM_VISIBLE_DISTANCE_KM && rem <= trav) {
        const ratio = Math.max(0, Math.min(1, rem / PLATFORM_VISIBLE_DISTANCE_KM));
        const x = ratio * frameWidth;
        this.stationPlatform.classList.remove("hidden");
        this.stationPlatform.style.transform = `translate3d(${x}px, 0, 0px)`;
        return;
      }

      if (trav <= PLATFORM_VISIBLE_DISTANCE_KM) {
        const ratio = Math.max(0, Math.min(1, trav / PLATFORM_VISIBLE_DISTANCE_KM));
        const x = -ratio * frameWidth;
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
   * 空間スケール (PX_PER_KM) でスクロールさせることで、架線柱・電灯と速度を完全一致させる
   */
  updateViaduct(env) {
    if (!this.viaductLayer || !this.viaductDeck) return;
    const frameWidth = this.root.clientWidth || 800;

    if (env.mode !== "running") {
      const isElevatedStation = this.isElevatedTheme(env.currScenery);
      const isShinkansen = this.isShinkansenElevatedTheme(env.currScenery);
      this.root.classList.toggle("is-elevated", isElevatedStation);
      this.root.classList.toggle("is-shinkansen-elevated", isShinkansen);
      this.slopeUpEl.classList.add("hidden");
      this.slopeDownEl.classList.add("hidden");

      if (!isElevatedStation) {
        this.viaductLayer.classList.add("hidden");
        return;
      }

      this.viaductLayer.classList.remove("hidden");
      this.viaductDeck.classList.toggle("is-shinkansen", isShinkansen);
      this.viaductDeck.style.left = "0px";
      this.viaductDeck.style.width = `${frameWidth}px`;
      this.viaductPiers.forEach((p, idx) => {
        p.el.classList.toggle("is-shinkansen", isShinkansen);
        p.el.classList.remove("hidden");
        p.el.style.left = `${idx * PIER_SPACING_PX + 40}px`;
      });
      return;
    }

    const totalKm = Math.max(0.05, env.segmentTotalDistance || 1.0);
    const traveledKm = Math.max(0, Math.min(totalKm, env.traveledDistance ?? (env.progress * totalKm)));
    const baseScenery = env.currBaseScenery || env.currScenery;
    const segElevated = this.isElevatedTheme(baseScenery);
    const isShinkansen = this.isShinkansenElevatedTheme(baseScenery) ||
      this.isShinkansenElevatedTheme(env.currScenery) ||
      this.isShinkansenElevatedTheme(env.nextScenery);

    // 発車直後の状態（駅周辺が地上かつ区間が高架なら上りスロープ）
    const startIsElevated = env.currStationAroundOnly
      ? this.isElevatedTheme(env.currStationAroundScenery)
      : (env.prevScenery ? this.isElevatedTheme(env.prevScenery) : false);

    // 次駅進入時の状態（次駅周辺が地上かつ区間が高架なら下りスロープ）
    const endIsElevated = env.nextStationAroundOnly
      ? this.isElevatedTheme(env.nextStationAroundScenery)
      : this.isElevatedTheme(env.nextBaseScenery || env.nextScenery);

    const hasUpSlope = !startIsElevated && segElevated;
    const hasDownSlope = segElevated && !endIsElevated;
    const hasPrevDownSlope = startIsElevated && !segElevated;

    const minSlopeSpanKm = SLOPE_WIDTH_KM;
    const upStartKm = Math.min(totalKm * 0.25, Math.max(0.06, totalKm * 0.08));
    const upEndKm = upStartKm + minSlopeSpanKm;

    const downEndKm = Math.max(totalKm * 0.75, totalKm - Math.max(0.06, totalKm * 0.08));
    const downStartKm = Math.max(upEndKm + 0.05, downEndKm - minSlopeSpanKm);

    const prevDownStartKm = Math.min(totalKm * 0.2, 0.05);
    const prevDownEndKm = prevDownStartKm + minSlopeSpanKm;

    let elevStartPx = -10000;
    let elevEndPx = frameWidth + 10000;

    let showUpSlope = false;
    let upSlopeLeftPx = 0;
    let showDownSlope = false;
    let downSlopeLeftPx = 0;

    if (segElevated) {
      if (hasUpSlope) {
        upSlopeLeftPx = (upStartKm - traveledKm) * PX_PER_KM;
        elevStartPx = upSlopeLeftPx + SLOPE_WIDTH_PX;
        if (upSlopeLeftPx < frameWidth && elevStartPx > 0) {
          showUpSlope = true;
        }
      }
      if (hasDownSlope) {
        downSlopeLeftPx = (downStartKm - traveledKm) * PX_PER_KM;
        elevEndPx = downSlopeLeftPx;
        if (downSlopeLeftPx < frameWidth && downSlopeLeftPx + SLOPE_WIDTH_PX > 0) {
          showDownSlope = true;
        }
      }
    } else if (hasPrevDownSlope) {
      downSlopeLeftPx = (prevDownStartKm - traveledKm) * PX_PER_KM;
      elevStartPx = -10000;
      elevEndPx = downSlopeLeftPx;
      if (downSlopeLeftPx < frameWidth && downSlopeLeftPx + SLOPE_WIDTH_PX > 0) {
        showDownSlope = true;
      }
    } else {
      elevStartPx = frameWidth + 10000;
      elevEndPx = -10000;
    }

    if (showUpSlope) {
      const key = isShinkansen ? "up_shinkansen" : "up_conv";
      if (this.slopeUpEl.dataset.slopeKey !== key) {
        this.slopeUpEl.dataset.slopeKey = key;
        this.slopeUpEl.innerHTML = "";
        this.slopeUpEl.appendChild(this.createSlopeSvg("up", isShinkansen));
      }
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
      this.slopeDownEl.classList.remove("hidden");
      this.slopeDownEl.style.transform = `translate3d(${downSlopeLeftPx.toFixed(1)}px, 0, 0px)`;
    } else {
      this.slopeDownEl.classList.add("hidden");
    }

    const deckLeft = Math.max(0, elevStartPx);
    const deckRight = Math.min(frameWidth, elevEndPx);
    const deckWidth = Math.max(0, deckRight - deckLeft);

    const isCurrentlyOnElevated = deckWidth > frameWidth * 0.35;
    this.root.classList.toggle("is-elevated", isCurrentlyOnElevated);
    this.root.classList.toggle("is-shinkansen-elevated", isCurrentlyOnElevated && isShinkansen);

    if (deckWidth <= 0 && !showUpSlope && !showDownSlope) {
      this.viaductLayer.classList.add("hidden");
      return;
    }

    this.viaductLayer.classList.remove("hidden");
    if (deckWidth > 0) {
      this.viaductDeck.classList.remove("hidden");
      this.viaductDeck.classList.toggle("is-shinkansen", isShinkansen);
      this.viaductDeck.style.left = `${deckLeft.toFixed(1)}px`;
      this.viaductDeck.style.width = `${deckWidth.toFixed(1)}px`;

      const worldScrollPx = traveledKm * PX_PER_KM;
      const pierTotalSpan = PIER_SPACING_PX * this.viaductPiers.length;
      this.viaductPiers.forEach((p) => {
        p.el.classList.toggle("is-shinkansen", isShinkansen);
        let relX = (p.basePos - worldScrollPx) % pierTotalSpan;
        if (relX < -40) relX += pierTotalSpan;
        if (relX >= deckLeft - 10 && relX <= deckRight - 14) {
          p.el.classList.remove("hidden");
          p.el.style.left = `${relX.toFixed(1)}px`;
        } else {
          p.el.classList.add("hidden");
        }
      });
    } else {
      this.viaductDeck.classList.add("hidden");
      this.viaductPiers.forEach((p) => p.el.classList.add("hidden"));
    }
  }

  /**
   * トンネル枠（左右入口・出口）および内部電灯・支柱の更新
   * 両者とも同一の空間スケール (PX_PER_KM = 2116.8 px/km) でスクロールするため、
   * 枠と電灯が完全に同じ速度で流れてくる
   */
  computeTunnelBoundsByDistance(traveledKm, totalKm, intervals, currStationInTunnel, nextStationInTunnel, frameWidth) {
    const minTunnelKm = Math.max(0.45, (frameWidth * 1.15) / PX_PER_KM);

    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      const isFirst = i === 0;
      const isLast = i === intervals.length - 1;
      const continuousFromStart = isFirst && currStationInTunnel;
      const continuousToEnd = isLast && nextStationInTunnel;

      let enterKm = continuousFromStart ? 0 : iv.enterStart * totalKm;
      let exitKm = continuousToEnd ? totalKm : iv.exitStart * totalKm;

      if (!continuousFromStart && !continuousToEnd && exitKm - enterKm < minTunnelKm && totalKm > minTunnelKm * 1.2) {
        const midKm = (enterKm + exitKm) * 0.5;
        enterKm = Math.max(0.05, midKm - minTunnelKm * 0.5);
        exitKm = Math.min(totalKm - 0.05, enterKm + minTunnelKm);
      }

      const rawLeftPx = continuousFromStart ? -10000 : (enterKm - traveledKm) * PX_PER_KM;
      const rawRightPx = continuousToEnd ? frameWidth + 10000 : (exitKm - traveledKm) * PX_PER_KM;

      if (rawRightPx > 0 && rawLeftPx < frameWidth) {
        return {
          rawLeftPx,
          rawRightPx,
          leftPx: Math.max(0, rawLeftPx),
          rightPx: Math.min(frameWidth, rawRightPx),
          tunnelOriginPx: continuousFromStart ? -traveledKm * PX_PER_KM : rawLeftPx
        };
      }
    }

    return {
      rawLeftPx: frameWidth,
      rawRightPx: frameWidth,
      leftPx: frameWidth,
      rightPx: frameWidth,
      tunnelOriginPx: frameWidth
    };
  }

  updateTunnel(env) {
    const segHasTunnel = this.isTunnelTheme(env.currScenery);
    const isMountainStyle = MOUNTAIN_STYLE_TUNNELS.has(env.currScenery);
    this.tunnelOverlay.classList.toggle("tunnel-mountain", isMountainStyle);

    const frameWidth = this.root.clientWidth || 800;
    let rawLeftPx = frameWidth;
    let rawRightPx = frameWidth;
    let leftPx = frameWidth;
    let rightPx = frameWidth;
    let tunnelOriginPx = frameWidth;

    if (env.mode !== "running") {
      if (env.currStationInTunnel) {
        rawLeftPx = -10000;
        rawRightPx = frameWidth + 10000;
        leftPx = 0;
        rightPx = frameWidth;
        tunnelOriginPx = 0;
      }
    } else if (segHasTunnel || env.currStationInTunnel || env.nextStationInTunnel) {
      const totalKm = Math.max(0.05, env.segmentTotalDistance || 1.0);
      const traveledKm = Math.max(0, Math.min(totalKm, env.traveledDistance ?? (env.progress * totalKm)));

      if (segHasTunnel) {
        const intervals = this.getTunnelIntervals(env.currScenery);
        const bounds = this.computeTunnelBoundsByDistance(
          traveledKm,
          totalKm,
          intervals,
          env.currStationInTunnel,
          env.nextStationInTunnel,
          frameWidth
        );
        rawLeftPx = bounds.rawLeftPx;
        rawRightPx = bounds.rawRightPx;
        leftPx = bounds.leftPx;
        rightPx = bounds.rightPx;
        tunnelOriginPx = bounds.tunnelOriginPx;
      } else if (env.currStationInTunnel) {
        const exitKm = Math.min(totalKm * 0.4, 0.28);
        rawLeftPx = -10000;
        rawRightPx = (exitKm - traveledKm) * PX_PER_KM;
        leftPx = 0;
        rightPx = Math.max(0, Math.min(frameWidth, rawRightPx));
        tunnelOriginPx = -traveledKm * PX_PER_KM;
      } else if (env.nextStationInTunnel) {
        const enterKm = Math.max(totalKm * 0.6, totalKm - 0.28);
        rawLeftPx = (enterKm - traveledKm) * PX_PER_KM;
        rawRightPx = frameWidth + 10000;
        leftPx = Math.max(0, Math.min(frameWidth, rawLeftPx));
        rightPx = frameWidth;
        tunnelOriginPx = rawLeftPx;
      }
    }

    const widthPx = Math.max(0, rightPx - leftPx);
    if (widthPx <= 1) {
      this.tunnelOverlay.classList.add("hidden");
      return;
    }

    this.tunnelOverlay.classList.remove("hidden");
    this.tunnelOverlay.style.left = `${leftPx.toFixed(1)}px`;
    this.tunnelOverlay.style.width = `${widthPx.toFixed(1)}px`;

    this.tunnelOverlay.style.borderLeftWidth = rawLeftPx > 0 ? "18px" : "0px";
    this.tunnelOverlay.style.borderRightWidth = rawRightPx < frameWidth ? "18px" : "0px";

    // トンネル入口基準座標 (tunnelOriginPx) から現在のオーバーレイ左端 (leftPx) までの距離を位相に使うことで、
    // 入口枠・電灯・支柱・出口枠が1pxのズレもなく完全同一速度でスクロールする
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
    const p = env.progress ?? 0;
    const isCurrDynamic = DYNAMIC_OUTDOOR_THEMES.has(env.currScenery);
    const currOutdoor = this.getDynamicOutdoorTheme(env.currScenery, p);
    const nextOutdoor = this.getDynamicOutdoorTheme(env.nextScenery, 0);
    this.syncInitialThemeOnce(currOutdoor);
    const isSeaActive = currOutdoor === "coastal" || (nextOutdoor === "coastal" && p > 0.45);
    this.seaLayer.classList.toggle("hidden", !isSeaActive);

    this.updatePlatform(env);
    this.updateStationTrain(stationTrain);
    this.updateViaduct(env);

    if (env.passingStation && env.passingStation !== this.lastPassingStation) {
      this.triggerPassStationEffect(env.passingStation, env.passingStationRomaji, env.activeLineColor);
    }
    this.lastPassingStation = env.passingStation || null;

    if (speed <= 0 || gameDeltaSeconds <= 0) {
      this.updateTunnel(env);
      return;
    }

    const baseVelocity = speed * 0.42 * gameDeltaSeconds;
    this.updateTunnel(env);

    for (let i = this.passUnits.length - 1; i >= 0; i--) {
      const u = this.passUnits[i];
      u.x -= baseVelocity * 1.35;
      if (u.x < -400) {
        u.el.remove();
        this.passUnits.splice(i, 1);
      } else {
        u.el.style.transform = `translate3d(${u.x}px, 0, 0px)`;
      }
    }

    this.ridgeItems.forEach((item) => {
      item.x -= baseVelocity * 0.1;
      while (item.x < -260) {
        item.x += 1140;
        const chosenTheme = isCurrDynamic
          ? (p >= 0.92 ? nextOutdoor : currOutdoor)
          : (p >= 0.4 ? nextOutdoor : currOutdoor);
        if (item.theme !== chosenTheme) {
          item.theme = chosenTheme;
          this.applyItemTheme(item.el, "ridge-item", chosenTheme, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, -90px) scale(1.18)`;
    });

    this.farItems.forEach((item) => {
      item.x -= baseVelocity * 0.28;
      while (item.x < -120) {
        item.x += 900;
        const chosenTheme = isCurrDynamic
          ? (p >= 0.94 ? nextOutdoor : currOutdoor)
          : (p >= 0.45 ? nextOutdoor : currOutdoor);
        if (item.theme !== chosenTheme) {
          item.theme = chosenTheme;
          this.applyItemTheme(item.el, "far-item", chosenTheme, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, -40px) scale(1.08)`;
    });

    this.nearItems.forEach((item) => {
      item.x -= baseVelocity * 0.68;
      while (item.x < -120) {
        item.x += 950;
        const chosenTheme = isCurrDynamic
          ? (p >= 0.96 ? nextOutdoor : currOutdoor)
          : (p >= 0.5 ? nextOutdoor : currOutdoor);
        if (item.theme !== chosenTheme) {
          item.theme = chosenTheme;
          this.applyItemTheme(item.el, "near-item", chosenTheme, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, 0px)`;
    });

    const poleStep = baseVelocity * 1.4;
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