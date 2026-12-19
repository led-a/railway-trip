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
    this.trainStopsPanel = document.getElementById("train-stops-panel");
    this.trainStopsTitle = document.getElementById("train-stops-title");
    this.trainStopsMeta = document.getElementById("train-stops-meta");
    this.trainStopsContent = document.getElementById("train-stops-content");
    this.trainStopsList = document.getElementById("train-stops-list");
    this.trainStopsToggle = document.getElementById("btn-toggle-train-stops");
    this.trainStopsExpanded = false;
    this.activeTrainStopsKey = "";
    this.lastTrainStopsRenderKey = "";
    this.lastTrainStopsCurrentIndex = -1;
    this.trainStopsToggle?.addEventListener("click", () => {
      this.setTrainStopsExpanded(!this.trainStopsExpanded);
    });
    this.setTrainStopsExpanded(false);
  }
  bindTimeScale(callback) {
    const minScale = 0.25;
    const maxScale = 600;
    this.scaleButtons = document.querySelectorAll(".time-controls button[data-scale]");
    this.scaleRanges = document.querySelectorAll(".time-scale-slider input[type='range']");
    this.scaleValues = document.querySelectorAll(".time-scale-slider output");
    const maxPosition = Number(this.scaleRanges[0]?.max) || 1000;
    const scaleAt = (position) => minScale * (maxScale / minScale) ** (position / maxPosition);
    const positionAt = (scale) => maxPosition * Math.log(scale / minScale) / Math.log(maxScale / minScale);
    const formatScale = (scale) => `${Number(scale.toFixed(scale < 1 ? 2 : 1))}倍`;
    const update = (scale, source, sourceRange = null) => {
      const sliderPosition = String(positionAt(Math.max(minScale, Math.min(maxScale, scale))));
      this.scaleRanges.forEach((range) => {
        if (source !== "range" || range !== sourceRange) range.value = sliderPosition;
      });
      this.scaleValues.forEach((value) => {
        value.textContent = formatScale(scale);
      });
      this.scaleButtons.forEach((btn) => {
        const isActive = Number(btn.dataset.scale) === scale;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-pressed", String(isActive));
      });
      callback(scale);
    };
    this.scaleButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        update(Number(btn.dataset.scale), "button");
      });
    });
    this.scaleRanges.forEach((range) => {
      range.addEventListener("input", () => {
        update(scaleAt(Number(range.value)), "range", range);
      });
    });
    const initialPosition = String(positionAt(10));
    this.scaleRanges.forEach((range) => {
      range.value = initialPosition;
    });
    this.scaleValues.forEach((value) => {
      value.textContent = formatScale(10);
    });
    this.scaleButtons.forEach((btn) => {
      const isActive = Number(btn.dataset.scale) === 10;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });
  }
  bindSkip(callback) {
    this.skipButtons = document.querySelectorAll("#btn-skip, [data-skip-next]");
    this.skipButtons.forEach((button) => {
      button.addEventListener("click", callback);
    });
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
      const destinationLabel = item.destinationLabel ||
        `${item.train.origin ? `(${item.train.origin}始発) ` : ""}${item.train.destination}行き`;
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
        <td>${destinationLabel}</td>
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
        btn.addEventListener("click", () => onSelectTrain(item.train.id, item.stopIndex));
      }
      this.timetableBody.appendChild(tr);
    });
  }
  hideTimetable() {
    this.timetableBoard.classList.add("hidden");
  }
  setTrainStopsExpanded(expanded) {
    this.trainStopsExpanded = Boolean(expanded);
    this.trainStopsContent?.classList.toggle("hidden", !this.trainStopsExpanded);
    if (this.trainStopsToggle) {
      this.trainStopsToggle.textContent = this.trainStopsExpanded ? "折りたたむ" : "停車駅を表示";
      this.trainStopsToggle.setAttribute("aria-expanded", String(this.trainStopsExpanded));
    }
  }
  updateTrainStops(info) {
    if (!this.trainStopsPanel || !this.trainStopsList) return;
    const stops = Array.isArray(info?.stops) ? info.stops : [];
    if (!stops.length) {
      this.trainStopsPanel.classList.add("hidden");
      this.activeTrainStopsKey = "";
      this.lastTrainStopsRenderKey = "";
      this.lastTrainStopsCurrentIndex = -1;
      this.trainStopsList.replaceChildren();
      return;
    }

    this.trainStopsPanel.classList.remove("hidden");
    const trainKey = [info.trainId || "", info.lineName || "", info.trainLabel || ""].join("|");
    if (trainKey !== this.activeTrainStopsKey) {
      this.activeTrainStopsKey = trainKey;
      this.trainStopsExpanded = false;
      this.lastTrainStopsRenderKey = "";
      this.lastTrainStopsCurrentIndex = -1;
      this.setTrainStopsExpanded(false);
    }

    const currentIndex = Math.max(0, Math.min(stops.length - 1, Number(info.currentIndex) || 0));
    const nextIndex = Number.isInteger(info.nextIndex) ? info.nextIndex : -1;
    const loopCount = Math.max(0, Number(info.loopCount) || 0);
    const renderKey = [trainKey, currentIndex, nextIndex, info.mode || "", loopCount].join("|");
    if (this.trainStopsTitle) {
      this.trainStopsTitle.textContent = `停車駅一覧（${stops.length}駅）`;
    }
    if (this.trainStopsMeta) {
      const details = [info.lineName, info.trainLabel, info.circular ? `${loopCount + 1}周目` : ""].filter(Boolean);
      this.trainStopsMeta.textContent = details.join(" ・ ");
    }
    if (renderKey === this.lastTrainStopsRenderKey) return;
    const shouldScrollCurrent = this.trainStopsExpanded && currentIndex !== this.lastTrainStopsCurrentIndex;
    this.lastTrainStopsRenderKey = renderKey;
    this.lastTrainStopsCurrentIndex = currentIndex;

    const orderedStops = stops.map((stop, index) => ({ stop, index }));
    if (info.circular) {
      orderedStops.sort((a, b) =>
        ((a.index - currentIndex + stops.length) % stops.length) -
        ((b.index - currentIndex + stops.length) % stops.length)
      );
    }

    const fragment = document.createDocumentFragment();
    let currentRow = null;
    orderedStops.forEach(({ stop, index }) => {
      const isCurrent = index === currentIndex;
      const isNext = index === nextIndex;
      const isNextLap = Boolean(info.circular && index < currentIndex);
      let stateLabel = "予定";
      if (isCurrent) stateLabel = info.mode === "running" ? "発車済" : "停車中";
      else if (isNext) stateLabel = "次駅";
      else if (info.circular && isNextLap) stateLabel = "次周回";
      else if (index < currentIndex) stateLabel = "発車済";

      const item = document.createElement("li");
      item.className = "train-stop-item";
      if (isCurrent) {
        item.classList.add("is-current");
        item.setAttribute("aria-current", "location");
        currentRow = item;
      }
      if (isNext) item.classList.add("is-next");

      const status = document.createElement("span");
      status.className = "train-stop-status";
      status.textContent = stateLabel;

      const copy = document.createElement("span");
      copy.className = "train-stop-copy";
      const name = document.createElement("strong");
      name.className = "train-stop-name";
      name.textContent = String(stop?.name || "名称不明");
      copy.appendChild(name);
      if (stop?.lineName) {
        const line = document.createElement("small");
        line.className = "train-stop-line";
        line.textContent = String(stop.lineName);
        copy.appendChild(line);
      }

      const time = document.createElement("span");
      time.className = "train-stop-time";
      const timeParts = [];
      const arrival = String(stop?.arrival || "").trim();
      const departure = String(stop?.departure || "").trim();
      if (arrival) timeParts.push(`着 ${arrival.slice(0, 5)}`);
      if (departure) timeParts.push(`発 ${departure.slice(0, 5)}`);
      time.textContent = timeParts.join(" ・ ") || "時刻未設定";

      item.append(status, copy, time);
      fragment.appendChild(item);
    });
    this.trainStopsList.replaceChildren(fragment);
    if (shouldScrollCurrent && currentRow && typeof currentRow.scrollIntoView === "function") {
      currentRow.scrollIntoView({ block: "nearest" });
    }
  }
  update(status, formattedTime, canSkip, signboardInfo, dayNumber, journey, atStation, trainStopsInfo = null) {
    this.trainTitle.textContent = status.title;
    this.trainTitle.querySelector(".train-title-temporary")?.remove();
    if (status.isTemporary) {
      const temporaryBadge = document.createElement("span");
      temporaryBadge.className = "badge-temporary train-title-temporary";
      temporaryBadge.textContent = "臨時";
      temporaryBadge.title = "臨時列車";
      this.trainTitle.appendChild(temporaryBadge);
    }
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
    const skipButtons = this.skipButtons || document.querySelectorAll("#btn-skip, [data-skip-next]");
    skipButtons.forEach((button) => {
      button.disabled = !canSkip;
    });
    this.updateSignboard(signboardInfo);
    this.updateTrainStops(trainStopsInfo);
  }
}
