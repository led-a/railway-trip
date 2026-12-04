const TUNNEL_THEMES = new Set(["urban_tunnel", "mountain", "alpine_tunnel"]);
const FIELD_THEMES = new Set(["rural", "rural_suburban"]);
const POLE_SPAN_WIDTH = 280;
const POLE_COUNT = 4;
const POLE_TOTAL_SPAN = POLE_SPAN_WIDTH * POLE_COUNT;
const TUNNEL_UNIT_SPAN = 160;
const TUNNEL_UNIT_COUNT = 8;
const TUNNEL_TOTAL_SPAN = TUNNEL_UNIT_SPAN * TUNNEL_UNIT_COUNT;
const FIELD_TILE_WIDTH = 320;
const FIELD_TILE_COUNT = 4;
const FIELD_TOTAL_SPAN = FIELD_TILE_WIDTH * FIELD_TILE_COUNT;

export class Scenery {
  constructor() {
    this.root = document.getElementById("scenery");
    this.seaLayer = document.getElementById("sea-layer");
    this.ridgeLayer = document.getElementById("ridge-layer");
    this.fieldLayer = document.getElementById("field-layer");
    this.farLayer = document.getElementById("far-layer");
    this.nearLayer = document.getElementById("near-layer");
    this.stationPlatform = document.getElementById("station-platform");
    this.passEffectLayer = document.getElementById("pass-effect-layer");
    this.catenarySystem = document.getElementById("catenary-system");
    this.catenarySpansLayer = document.getElementById("catenary-spans");
    this.polesLayer = document.getElementById("poles");
    this.ridgeItems = [];
    this.fieldTiles = [];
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
    return theme || "urban";
  }

  applyItemTheme(el, baseClass, theme, index = 0) {
    const safeTheme = this.getOutdoorBaseTheme(theme);
    const isMixedHouse =
      safeTheme === "rural_suburban" &&
      (baseClass === "near-item" ? index % 2 === 1 : index % 3 === 1);
    el.className = `${baseClass} item-${safeTheme}${isMixedHouse ? " is-house" : ""}`;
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
    for (let i = 0; i < FIELD_TILE_COUNT; i++) {
      const el = document.createElement("div");
      const x = i * FIELD_TILE_WIDTH;
      el.className = "field-tile";
      el.style.transform = `translate3d(${x}px, 0, 0px)`;
      this.fieldLayer.appendChild(el);
      this.fieldTiles.push({ el, x });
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

  triggerPassStationEffect(stationName) {
    if (!stationName) return;
    if (this.passUnits.some((u) => u.name === stationName)) return;
    const unit = document.createElement("div");
    unit.className = "pass-station-unit";
    unit.innerHTML = `
      <div class="pass-platform-roof"></div>
      <div class="pass-platform-pillar" style="left:45px;"></div>
      <div class="pass-platform-pillar" style="left:285px;"></div>
      <div class="pass-signboard">
        <div class="pass-sign-tag">通過</div>
        <div class="pass-sign-name">${stationName}</div>
        <div class="pass-sign-band"></div>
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

  updateStationPlatform(env) {
    if (!this.stationPlatform) return;
    const frameWidth = this.root.clientWidth || 800;

    if (env.mode !== "running") {
      this.stationPlatform.classList.remove("hidden");
      this.stationPlatform.style.transform = "translate3d(0px, 0, 0px)";
      return;
    }

    const totalDist = env.segmentTotalDistance || 0;
    const remDist = env.remainingDistance || 0;
    const movedDist = Math.max(0, totalDist - remDist);
    const zoneKm = totalDist > 0 ? Math.min(0.22, totalDist * 0.42) : 0.2;

    if (zoneKm > 0 && movedDist < zoneKm) {
      const ratio = movedDist / zoneKm;
      const offsetX = -ratio * frameWidth;
      this.stationPlatform.classList.remove("hidden");
      this.stationPlatform.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0px)`;
    } else if (zoneKm > 0 && remDist < zoneKm) {
      const ratio = remDist / zoneKm;
      const offsetX = ratio * frameWidth;
      this.stationPlatform.classList.remove("hidden");
      this.stationPlatform.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0px)`;
    } else {
      this.stationPlatform.classList.add("hidden");
    }
  }

  updateTunnel(env, baseVelocity) {
    const segHasTunnel = this.isTunnelTheme(env.currScenery);
    const isMountainStyle = env.currScenery === "mountain" || env.currScenery === "alpine_tunnel";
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
      const enterStart = 0.08;
      const enterEnd = 0.16;
      const exitStart = 0.84;
      const exitEnd = 0.92;

      if (segHasTunnel) {
        if (env.currStationInTunnel) {
          leftPx = 0;
        } else if (p < enterStart) {
          leftPx = frameWidth;
        } else if (p < enterEnd) {
          leftPx = (1 - (p - enterStart) / (enterEnd - enterStart)) * frameWidth;
        } else {
          leftPx = 0;
        }

        if (env.nextStationInTunnel) {
          rightPx = frameWidth;
        } else if (p < exitStart) {
          rightPx = frameWidth;
        } else if (p < exitEnd) {
          rightPx = (1 - (p - exitStart) / (exitEnd - exitStart)) * frameWidth;
        } else {
          rightPx = 0;
        }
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

    if (leftPx > 0) {
      this.tunnelScrollOffset = 0;
      this.tunnelOverlay.style.borderLeftWidth = "16px";
    } else {
      this.tunnelOverlay.style.borderLeftWidth = "0px";
      if (baseVelocity > 0) {
        this.tunnelScrollOffset = (this.tunnelScrollOffset + baseVelocity * 1.4) % TUNNEL_TOTAL_SPAN;
      }
    }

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

  pickTransitionTheme(currOutdoor, nextOutdoor, ratio) {
    if (currOutdoor === nextOutdoor) return currOutdoor;
    if (ratio <= 0.15) return currOutdoor;
    if (ratio >= 0.85) return nextOutdoor;
    const blend = (ratio - 0.15) / 0.70;
    return Math.random() < blend ? nextOutdoor : currOutdoor;
  }

  update(speed, gameDeltaSeconds, env) {
    this.catenarySystem.classList.toggle("hidden", !env.electrified);
    const currOutdoor = this.getOutdoorBaseTheme(env.currScenery);
    const nextOutdoor = this.getOutdoorBaseTheme(env.nextScenery);
    this.syncInitialThemeOnce(currOutdoor);

    const ratio = env.transitionRatio !== undefined ? env.transitionRatio : env.progress;
    const isSeaActive = currOutdoor === "coastal" || (nextOutdoor === "coastal" && ratio > 0.45);
    this.seaLayer.classList.toggle("hidden", !isSeaActive);

    const isFieldActive =
      FIELD_THEMES.has(currOutdoor) || (FIELD_THEMES.has(nextOutdoor) && ratio > 0.35);
    this.fieldLayer.classList.toggle("hidden", !isFieldActive);

    this.updateStationPlatform(env);

    if (env.passingStation) {
      this.triggerPassStationEffect(env.passingStation);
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
        const chosenTheme = this.pickTransitionTheme(currOutdoor, nextOutdoor, ratio);
        if (item.theme !== chosenTheme) {
          item.theme = chosenTheme;
          this.applyItemTheme(item.el, "ridge-item", chosenTheme, item.index);
        }
      }
      item.el.style.transform = `translate3d(${item.x}px, 0, -90px) scale(1.18)`;
    });

    this.fieldTiles.forEach((tile) => {
      tile.x -= baseVelocity * 0.48;
      while (tile.x < -FIELD_TILE_WIDTH) {
        tile.x += FIELD_TOTAL_SPAN;
      }
      tile.el.style.transform = `translate3d(${tile.x}px, 0, 0px)`;
    });

    this.farItems.forEach((item) => {
      item.x -= baseVelocity * 0.28;
      while (item.x < -120) {
        item.x += 900;
        const chosenTheme = this.pickTransitionTheme(currOutdoor, nextOutdoor, ratio);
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
        const chosenTheme = this.pickTransitionTheme(currOutdoor, nextOutdoor, ratio);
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