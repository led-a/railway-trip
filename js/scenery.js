const TUNNEL_THEMES = new Set([
  "urban_tunnel",
  "mountain",
  "alpine_tunnel",
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel"
]);
const MULTI_TUNNEL_THEMES = new Set([
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel"
]);
const MOUNTAIN_STYLE_TUNNELS = new Set([
  "mountain",
  "alpine_tunnel",
  "hillside_urban_tunnel",
  "hillside_suburban_tunnel"
]);

const SINGLE_TUNNEL_INTERVALS = [
  { enterStart: 0.08, enterEnd: 0.16, exitStart: 0.84, exitEnd: 0.92 }
];

// 横須賀線（北鎌倉〜久里浜）のような短いトンネルが連続する区間用
const MULTI_TUNNEL_INTERVALS = [
  { enterStart: 0.10, enterEnd: 0.15, exitStart: 0.27, exitEnd: 0.32 },
  { enterStart: 0.44, enterEnd: 0.49, exitStart: 0.61, exitEnd: 0.66 },
  { enterStart: 0.76, enterEnd: 0.81, exitStart: 0.89, exitEnd: 0.94 }
];

const POLE_SPAN_WIDTH = 280;
const POLE_COUNT = 4;
const POLE_TOTAL_SPAN = POLE_SPAN_WIDTH * POLE_COUNT;
const TUNNEL_UNIT_SPAN = 160;
const TUNNEL_UNIT_COUNT = 8;
const TUNNEL_TOTAL_SPAN = TUNNEL_UNIT_SPAN * TUNNEL_UNIT_COUNT;

export class Scenery {
  constructor() {
    this.root = document.getElementById("scenery");
    this.seaLayer = document.getElementById("sea-layer");
    this.ridgeLayer = document.getElementById("ridge-layer");
    this.farLayer = document.getElementById("far-layer");
    this.nearLayer = document.getElementById("near-layer");
    this.passEffectLayer = document.getElementById("pass-effect-layer");
    this.catenarySystem = document.getElementById("catenary-system");
    this.catenarySpansLayer = document.getElementById("catenary-spans");
    this.polesLayer = document.getElementById("poles");
    this.ridgeItems = [];
    this.farItems = [];
    this.nearItems = [];
    this.poles = [];
    this.catenarySpans = [];
    this.passUnits = [];
    this.tunnelOverlay = null;
    this.tunnelLights = [];
    this.tunnelPillars = [];
    this.tunnelScrollOffset = 0;
    this.initializedTheme = false;
    this.initElements();
  }

  isTunnelTheme(theme) {
    return TUNNEL_THEMES.has(theme);
  }

  getOutdoorBaseTheme(theme) {
    if (theme === "urban_tunnel") {
      return "urban";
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
    return theme || "urban";
  }

  applyItemTheme(el, baseClass, theme, index = 0) {
    const safeTheme = this.getOutdoorBaseTheme(theme);
    let modifier = "";
    if (safeTheme === "rural_suburban" && index % 3 === 1) {
      modifier = " is-house";
    } else if (safeTheme === "hillside_urban") {
      if (baseClass === "far-item") {
        // 中景は緑の山・丘と市街地の建物が混在
        modifier = index % 3 === 0 ? " is-building" : " is-hill";
      } else if (baseClass === "near-item") {
        // 近景は市街地の住宅・ビルと線路際の緑の崖・木々が混在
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
        // 中景は緑の山・丘が主体で、所々に斜面の住宅が点在
        modifier = index % 4 === 1 ? " is-house" : " is-hill";
      } else if (baseClass === "near-item") {
        // 近景は一戸建て住宅と緑の斜面・木々が交互に並ぶ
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
    if (this.passUnits.some((u) => u.name === stationName)) return;
    const unit = document.createElement("div");
    unit.className = "pass-station-unit";
    const romajiHtml = stationRomaji ? `<div class="pass-sign-romaji">${stationRomaji}</div>` : "";
    unit.innerHTML = `
      <div class="pass-platform-roof"></div>
      <div class="pass-platform-pillar" style="left:45px;"></div>
      <div class="pass-platform-pillar" style="left:285px;"></div>
      <div class="pass-signboard">
        <div class="pass-sign-header">通過 PASS</div>
        <div class="pass-sign-name">${stationName}</div>
        ${romajiHtml}
        <div class="pass-sign-band" style="background-color:${lineColor};"></div>
      </div>
    `;
    const startX = 860;
    unit.style.transform = `translate3d(${startX}px, 0, 0px)`;
    this.passEffectLayer.appendChild(unit);
    this.passUnits.push({ el: unit, x: startX, name: stationName });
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

  computeTunnelBoundsFromIntervals(p, intervals, currStationInTunnel, nextStationInTunnel, frameWidth) {
    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      const isFirst = i === 0;
      const isLast = i === intervals.length - 1;
      const effectiveStart = isFirst && currStationInTunnel ? 0 : iv.enterStart;
      const effectiveEnd = isLast && nextStationInTunnel ? 1.01 : iv.exitEnd;

      if (p >= effectiveStart && p <= effectiveEnd) {
        let leftPx = 0;
        let rightPx = frameWidth;

        if (!(isFirst && currStationInTunnel) && p < iv.enterEnd) {
          const span = Math.max(0.001, iv.enterEnd - iv.enterStart);
          leftPx = (1 - (p - iv.enterStart) / span) * frameWidth;
        }

        if (!(isLast && nextStationInTunnel) && p > iv.exitStart) {
          const span = Math.max(0.001, iv.exitEnd - iv.exitStart);
          rightPx = (1 - (p - iv.exitStart) / span) * frameWidth;
        }

        return { leftPx, rightPx };
      }
    }
    return { leftPx: frameWidth, rightPx: frameWidth };
  }

  updateTunnel(env, baseVelocity) {
    const segHasTunnel = this.isTunnelTheme(env.currScenery);
    const isMountainStyle = MOUNTAIN_STYLE_TUNNELS.has(env.currScenery);
    this.tunnelOverlay.classList.toggle("tunnel-mountain", isMountainStyle);

    const frameWidth = this.root.clientWidth || 800;
    let leftPx = frameWidth;
    let rightPx = frameWidth;

    if (env.mode !== "running") {
      if (env.currStationInTunnel) {
        leftPx = 0;
        rightPx = frameWidth;
      }
    } else if (segHasTunnel || env.currStationInTunnel || env.nextStationInTunnel) {
      const p = env.progress;
      if (segHasTunnel) {
        const intervals = MULTI_TUNNEL_THEMES.has(env.currScenery)
          ? MULTI_TUNNEL_INTERVALS
          : SINGLE_TUNNEL_INTERVALS;
        const bounds = this.computeTunnelBoundsFromIntervals(
          p,
          intervals,
          env.currStationInTunnel,
          env.nextStationInTunnel,
          frameWidth
        );
        leftPx = bounds.leftPx;
        rightPx = bounds.rightPx;
      } else {
        if (env.currStationInTunnel && p < 0.12) {
          leftPx = 0;
          rightPx = (1 - p / 0.12) * frameWidth;
        } else if (env.nextStationInTunnel && p > 0.88) {
          leftPx = (1 - (p - 0.88) / 0.12) * frameWidth;
          rightPx = frameWidth;
        }
      }
    }

    const widthPx = Math.max(0, rightPx - leftPx);
    if (widthPx <= 1) {
      this.tunnelOverlay.classList.add("hidden");
      this.tunnelScrollOffset = 0;
      return;
    }

    this.tunnelOverlay.classList.remove("hidden");
    this.tunnelOverlay.style.left = `${leftPx}px`;
    this.tunnelOverlay.style.width = `${widthPx}px`;

    // 入口(leftPx > 0)に入るときは坑口枠そのものが左へ流れるため、
    // 内部の柱・電灯をトンネル左端(leftPx)からの相対固定位置に保つと枠と完全同期する
    if (leftPx > 0) {
      this.tunnelScrollOffset = 0;
      this.tunnelOverlay.style.borderLeftWidth = "16px";
    } else {
      this.tunnelOverlay.style.borderLeftWidth = "0px";
      if (baseVelocity > 0) {
        this.tunnelScrollOffset = (this.tunnelScrollOffset + baseVelocity * 1.4) % TUNNEL_TOTAL_SPAN;
      }
    }

    // 出口(rightPx < frameWidth)から抜けるときのみ右端の坑口枠を表示
    if (rightPx < frameWidth) {
      this.tunnelOverlay.style.borderRightWidth = "16px";
    } else {
      this.tunnelOverlay.style.borderRightWidth = "0px";
    }

    this.tunnelPillars.forEach((pil) => {
      let relX = (pil.basePos - this.tunnelScrollOffset) % TUNNEL_TOTAL_SPAN;
      if (relX < -40) relX += TUNNEL_TOTAL_SPAN;
      pil.el.style.left = `${relX}px`;
    });

    this.tunnelLights.forEach((l) => {
      let relX = (l.basePos - this.tunnelScrollOffset) % TUNNEL_TOTAL_SPAN;
      if (relX < -50) relX += TUNNEL_TOTAL_SPAN;
      l.el.style.left = `${relX}px`;
    });
  }

  update(speed, gameDeltaSeconds, env) {
    this.catenarySystem.classList.toggle("hidden", !env.electrified);
    const currOutdoor = this.getOutdoorBaseTheme(env.currScenery);
    const nextOutdoor = this.getOutdoorBaseTheme(env.nextScenery);
    this.syncInitialThemeOnce(currOutdoor);
    const p = env.progress;
    const isSeaActive = currOutdoor === "coastal" || (nextOutdoor === "coastal" && p > 0.45);
    this.seaLayer.classList.toggle("hidden", !isSeaActive);

    if (env.passingStation) {
      this.triggerPassStationEffect(env.passingStation, env.passingStationRomaji, env.activeLineColor);
    }

    if (speed <= 0 || gameDeltaSeconds <= 0) {
      this.updateTunnel(env, 0);
      return;
    }

    const baseVelocity = speed * 0.42 * gameDeltaSeconds;
    this.updateTunnel(env, baseVelocity);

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
        const chosenTheme = p >= 0.4 ? nextOutdoor : currOutdoor;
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
        const chosenTheme = p >= 0.45 ? nextOutdoor : currOutdoor;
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
        const chosenTheme = p >= 0.5 ? nextOutdoor : currOutdoor;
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