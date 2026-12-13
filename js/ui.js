import { getLineThemeColor, formatSignboardStationName } from "./utils.js";

// 会社ごとに駅名標テンプレートを割り当てる。
// JR東日本は変更履歴に残る旧デザイン、JR西日本は独立した緑帯デザイン。
const SIGNBOARD_DESIGN_BY_COMPANY = Object.freeze({
  "JR東日本": "jr-east",
  "JR西日本": "jr-west",
  // 専用デザインを追加するまではJR東日本テンプレートを暫定使用。
  "JR北海道": "jr-east",
  "JR東海": "jr-east",
  "JR四国": "jr-east",
  "JR九州": "jr-east"
});

export class UI {
  constructor() {
    this.trainTitle = document.getElementById("train-title");
    this.currentTime = document.getElementById("current-time");
    this.currentDay = document.getElementById("current-day");
    this.restButton = document.getElementById("btn-rest");
    this.energyBar = document.getElementById("condition-energy");
    this.energyValue = document.getElementById("condition-energy-value");
    this.fatigueBar = document.getElementById("condition-fatigue");
    this.fatigueValue = document.getElementById("condition-fatigue-value");
    this.fulfillmentBar = document.getElementById("condition-fulfillment");
    this.fulfillmentValue = document.getElementById("condition-fulfillment-value");
    this.visitsValue = document.getElementById("condition-visits");
    this.distanceValue = document.getElementById("condition-distance");
    this.vehicleTypeValue = document.getElementById("condition-vehicle-type");
    this.stationBadge = document.getElementById("current-station-badge");
    this.routeDisplay = document.getElementById("route-display");
    this.scheduleDisplay = document.getElementById("schedule-display");
    this.distanceDisplay = document.getElementById("distance-display");
    this.distanceLabel = document.getElementById("distance-label");
    this.distanceSubdisplay = document.getElementById("distance-subdisplay");
    this.speedDisplay = document.getElementById("speed-display");
    this.announcement = document.getElementById("announcement");
    this.scaleButtons = document.querySelectorAll(".time-controls button[data-scale]");
    this.scaleRange = document.getElementById("time-scale-range");
    this.scaleValue = document.getElementById("time-scale-value");
    this.skipButton = document.getElementById("btn-skip");
    this.choicePanel = document.getElementById("choice-panel");
    this.choiceMessage = document.getElementById("choice-message");
    this.stayButton = document.getElementById("btn-stay");
    this.alightButton = document.getElementById("btn-alight");
    this.timetableBoard = document.getElementById("timetable-board");
    this.boardTitle = document.getElementById("board-title");
    this.lineTabs = document.getElementById("line-tabs");
    this.directionTabs = document.getElementById("direction-tabs");
    this.timetableBody = document.getElementById("timetable-body");
    this.resetButton = document.getElementById("btn-reset");
    this.signboard = document.getElementById("station-signboard-layer");
    this.signboardEast = document.getElementById("station-signboard");
    this.signboardWest = this.signboard?.querySelector(".signboard-design-jr-west");
  }
  bindTimeScale(callback) {
    const minScale = 0.25;
    const maxScale = 600;
    const maxPosition = Number(this.scaleRange?.max) || 1000;
    const scaleAt = (position) => minScale * (maxScale / minScale) ** (position / maxPosition);
    const positionAt = (scale) => maxPosition * Math.log(scale / minScale) / Math.log(maxScale / minScale);
    const formatScale = (scale) => `${Number(scale.toFixed(scale < 1 ? 2 : 1))}倍`;
    const update = (scale, source) => {
      if (this.scaleRange && source !== "range") {
        this.scaleRange.value = String(positionAt(Math.max(minScale, Math.min(maxScale, scale))));
      }
      if (this.scaleValue) this.scaleValue.textContent = formatScale(scale);
      this.scaleButtons.forEach((btn) => {
        const isActive = Number(btn.dataset.scale) === scale;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-pressed", String(isActive));
      });
      callback(scale);
    };
    this.scaleButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const scale = Number(btn.dataset.scale);
        update(scale, "button");
      });
    });
    if (this.scaleRange) {
      this.scaleRange.addEventListener("input", () => update(scaleAt(Number(this.scaleRange.value)), "range"));
      this.scaleRange.value = String(positionAt(10));
    }
    if (this.scaleValue) this.scaleValue.textContent = formatScale(10);
  }
  bindSkip(callback) {
    this.skipButton.addEventListener("click", callback);
  }
  bindRest(callback) {
    this.restButton?.addEventListener("click", callback);
  }
  bindChoice(onStay, onAlight) {
    this.stayButton.addEventListener("click", onStay);
    this.alightButton.addEventListener("click", onAlight);
  }
  bindReset(callback) {
    this.resetButton.addEventListener("click", callback);
  }
  setAnnouncement(message) {
    this.announcement.textContent = message;
  }
  showChoicePanel(stationName, departureTime) {
    this.choiceMessage.textContent = `${stationName}駅に到着しました（定刻発車 ${departureTime}）。どうしますか？`;
    this.choicePanel.classList.remove("hidden");
  }
  hideChoicePanel() {
    this.choicePanel.classList.add("hidden");
  }
  fitSignText(element, baseSize, minSize, availableWidth) {
    if (!element) return;
    const value = element.textContent || "";
    const width = Math.max(40, Math.floor(availableWidth));
    const cacheKey = value + "|" + width + "|" + baseSize;
    if (element.dataset.signFitKey === cacheKey) return;
    element.dataset.signFitKey = cacheKey;

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return;
    const style = window.getComputedStyle(element);
    const family = style.fontFamily || "sans-serif";
    const weight = style.fontWeight || "700";
    const letterSpacing = Number.parseFloat(style.letterSpacing) || 0;
    const characters = Array.from(value).length;
    let size = baseSize;
    context.font = weight + " " + size + "px " + family;
    const measured = context.measureText(value).width + Math.max(0, characters - 1) * letterSpacing;
    if (measured > width) {
      size = Math.max(minSize, baseSize * width / Math.max(1, measured));
    }
    element.style.fontSize = size.toFixed(2) + "px";
    // 幅は親のグリッド列に追従させ、測定用のpx幅を要素へ固定しない。
    element.style.maxWidth = "100%";
    element.style.minWidth = "0";
    element.style.whiteSpace = "nowrap";
  }

  updateSignboard(info) {
    if (!info || !info.visible) {
      this.signboard.classList.add("hidden");
      this.signboardEast?.classList.add("hidden");
      this.signboardWest?.classList.add("hidden");
      return;
    }

    const signCompany = String(info.signCompany || "JR東日本");
    const requestedDesign = String(info.signboardDesign || "");
    const signDesign = ["jr-east", "jr-west"].includes(requestedDesign)
      ? requestedDesign
      : (SIGNBOARD_DESIGN_BY_COMPANY[signCompany] || "jr-east");

    this.signboard.classList.remove("hidden");
    this.signboard.dataset.company = signCompany;
    this.signboard.dataset.signDesign = signDesign;
    this.signboardEast?.classList.toggle("hidden", signDesign !== "jr-east");
    this.signboardWest?.classList.toggle("hidden", signDesign !== "jr-west");

    const activeBoard = signDesign === "jr-west" ? this.signboardWest : this.signboardEast;
    if (!activeBoard) return;

    const setField = (field, value) => {
      activeBoard.querySelectorAll(`[data-sign-field="${field}"]`).forEach((element) => {
        element.textContent = value == null ? "" : String(value);
      });
    };

    setField("station-name", formatSignboardStationName(info.stationName));
    setField("station-hiragana", info.stationHiragana || "");
    setField("station-romaji", info.stationRomaji || "");
    setField("prev-name", info.prevName ? formatSignboardStationName(info.prevName) : "");
    setField("prev-hiragana", info.prevHiragana || "");
    setField("prev-romaji", info.prevRomaji || "");
    setField("next-name", info.nextName ? formatSignboardStationName(info.nextName) : "");
    setField("next-hiragana", info.nextHiragana || "");
    setField("next-romaji", info.nextRomaji || "");

    activeBoard.classList.toggle("through-line-change", Boolean(info.previousLineColor));
    activeBoard.classList.toggle("no-left-neighbor", !info.prevName);
    activeBoard.classList.toggle("no-right-neighbor", !info.nextName);

    if (signDesign === "jr-east") {
      // Git履歴の旧ロジックを復元。中央の四角に現路線色、
      // 路線変更駅では上下半分に旧路線色も表示する。
      const lineColor = info.signboardColor || info.lineColor || getLineThemeColor(info.lineName);
      const lineSquare = activeBoard.querySelector('[data-sign-field="jr-east-line-color"]');
      if (lineSquare) {
        lineSquare.style.background = info.previousLineColor
          ? `linear-gradient(to bottom, ${lineColor} 0 50%, ${info.previousLineColor} 50% 100%)`
          : lineColor;
      }

      const signWidth = activeBoard.clientWidth || 460;
      const signScale = Math.min(1, signWidth / 460);
      const signTextWidth = signWidth - 48 * signScale;
      this.fitSignText(activeBoard.querySelector('[data-sign-field="station-name"]'), 40 * signScale, 11 * signScale, signTextWidth);
      this.fitSignText(activeBoard.querySelector('[data-sign-field="station-hiragana"]'), 16 * signScale, 8 * signScale, signTextWidth);
      this.fitSignText(activeBoard.querySelector('[data-sign-field="station-romaji"]'), 17 * signScale, 8 * signScale, signTextWidth);
      return;
    }

    // JR西日本テンプレート専用の文字フィット。東日本側の寸法には影響させない。
    const signWidth = activeBoard.clientWidth || 520;
    const signScale = Math.min(1, signWidth / 520);
    const signTextWidth = Math.max(80, signWidth - 104 * signScale);
    this.fitSignText(activeBoard.querySelector('[data-sign-field="station-name"]'), 40 * signScale, 11 * signScale, signTextWidth);
    this.fitSignText(activeBoard.querySelector('[data-sign-field="station-hiragana"]'), 16 * signScale, 8 * signScale, signTextWidth / 2);
    this.fitSignText(activeBoard.querySelector('[data-sign-field="station-romaji"]'), 17 * signScale, 8 * signScale, signTextWidth / 2);
  }
  getTypeBadgeClass(type) {
    if (type.includes("特急")) {
      return "badge-express";
    }
    if (type.includes("特別快速") || type.includes("通勤快速") || type.includes("アクティー") || type.includes("アーバン")) {
      return "badge-commuter-rapid";
    }
    if (type.includes("快速")) {
      return "badge-rapid";
    }
    return "badge-local";
  }
  renderSelectors(lines, selectedLineId, directions, selectedDirId, onSelectLine, onSelectDirection) {
    this.lineTabs.innerHTML = "";
    lines.forEach((line) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const lineColor = getLineThemeColor(line.name);
      const isSelected = line.id === selectedLineId;
      btn.className = "tab-btn line-tab-btn" + (isSelected ? " active" : "");
      btn.setAttribute("aria-pressed", String(isSelected));
      btn.innerHTML = `<span class="line-dot" style="background-color:${lineColor};"></span>${line.name}`;
      btn.addEventListener("click", () => onSelectLine(line.id));
      this.lineTabs.appendChild(btn);
    });
    this.directionTabs.innerHTML = "";
    directions.forEach((dir) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isSelected = dir.id === selectedDirId;
      btn.className = "tab-btn" + (isSelected ? " active" : "");
      btn.setAttribute("aria-pressed", String(isSelected));
      btn.textContent = dir.name;
      btn.addEventListener("click", () => onSelectDirection(dir.id));
      this.directionTabs.appendChild(btn);
    });
  }
  renderTimetable(stationName, departures, onSelectTrain) {
    this.boardTitle.textContent = `${stationName}駅 路線・方面`;
    this.timetableBody.innerHTML = "";
    this.timetableBoard.classList.remove("hidden");
    if (departures.length === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="6">駅・方面データのみです。時刻表と列車データは収録していません。</td>`;
      this.timetableBody.appendChild(tr);
      return;
    }
    departures.forEach((item) => {
      const tr = document.createElement("tr");
      const departureType = item.stop.type || item.train.type;
      const badgeClass = this.getTypeBadgeClass(departureType);
      const stopsText = item.remainingStops.join("・");
      const originLabel = item.train.origin ? `<span class="stops-preview">(${item.train.origin}始発)</span> ` : "";
      let buttonLabel = "到着前";
      if (item.boardState === "approaching") {
        buttonLabel = "入線中";
      } else if (item.boardState === "at_platform") {
        buttonLabel = "乗車する";
      } else if (item.boardState === "departed") {
        buttonLabel = "発車済";
      }
      tr.innerHTML = `
        <td><span class="badge ${badgeClass}">${departureType}</span>${item.train.isTemporary ? '<span class="badge-temporary" title="臨時列車">臨時</span>' : ""}</td>
        <td><strong>${item.departureDisplay || item.departure}</strong></td>
        <td><span class="platform-num">${item.platform}</span></td>
        <td>${originLabel}${item.train.destination}行</td>
        <td class="stops-preview">${stopsText}</td>
        <td><button type="button" class="btn-board" ${item.available ? "" : "disabled"}>${buttonLabel}</button></td>
      `;
      const changesAhead = (item.train.typeChanges || [])
        .filter((change) => {
          const changeIndex = item.train.stops.findIndex((stop) => stop.name === change.station);
          return changeIndex > item.stopIndex;
        });
      if (changesAhead.length > 0) {
        const detail = document.createElement("small");
        detail.className = "departure-type-change";
        changesAhead.forEach((change, index) => {
          if (index > 0) detail.append(" / ");
          detail.append(`${change.station}から`);
          const nextType = document.createElement("strong");
          nextType.className = "departure-type-change-name";
          nextType.textContent = change.toType;
          detail.appendChild(nextType);
        });
        tr.children[0].appendChild(detail);
      }
      const btn = tr.querySelector("button");
      if (item.available) {
        btn.addEventListener("click", () => onSelectTrain(item.train.id));
      }
      this.timetableBody.appendChild(tr);
    });
  }
  hideTimetable() {
    this.timetableBoard.classList.add("hidden");
  }
  update(status, formattedTime, canSkip, signboardInfo, dayNumber, journey, atStation) {
    this.trainTitle.textContent = status.title;
    this.currentTime.textContent = formattedTime;
    if (this.currentDay) this.currentDay.textContent = `${dayNumber}日目`;
    if (this.restButton) this.restButton.disabled = !atStation;
    if (journey) {
      const updateMetric = (bar, valueEl, value) => {
        const bounded = Math.max(0, Math.min(100, Math.round(value)));
        if (bar) bar.value = bounded;
        if (valueEl) valueEl.value = `${bounded}`;
      };
      updateMetric(this.energyBar, this.energyValue, journey.energy);
      updateMetric(this.fatigueBar, this.fatigueValue, journey.fatigue);
      updateMetric(this.fulfillmentBar, this.fulfillmentValue, journey.fulfillment);
      if (this.visitsValue) this.visitsValue.textContent = `${journey.visits}駅`;
      if (this.distanceValue) this.distanceValue.textContent = `${journey.distanceKm.toFixed(1)} km`;
      const vehicleNames = {
        commuter: "通勤型",
        regional: "近郊型",
        limited_express: "特急型",
        shinkansen: "新幹線型",
        sightseeing: "観光型",
        sleeper: "寝台型"
      };
      if (this.vehicleTypeValue) this.vehicleTypeValue.textContent = journey.onTrain ? (vehicleNames[journey.vehicleType] || "近郊型") : "未乗車";
    }
    this.stationBadge.textContent = status.locationBadge;
    this.routeDisplay.textContent = status.route;
    this.scheduleDisplay.textContent = status.schedule;
    if (status.nextPassingStation) {
      if (this.distanceLabel) {
        this.distanceLabel.textContent = `${status.nextPassingStation.name}駅（通過）まで`;
      }
      this.distanceDisplay.textContent = `${status.nextPassingStation.distanceKm.toFixed(1)} km`;
      if (this.distanceSubdisplay) {
        this.distanceSubdisplay.textContent = `次の停車駅まで ${status.remainingDistance.toFixed(1)} km`;
      }
    } else {
      if (this.distanceLabel) this.distanceLabel.textContent = "次駅まで残り";
      this.distanceDisplay.textContent = `${status.remainingDistance.toFixed(1)} km`;
      if (this.distanceSubdisplay) this.distanceSubdisplay.textContent = "";
    }
    this.speedDisplay.textContent = status.speedText;
    this.skipButton.disabled = !canSkip;
    this.updateSignboard(signboardInfo);
  }
}
