import { getLineThemeColor, formatSignboardStationName } from "./utils.js";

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
    this.signboard = document.getElementById("station-signboard");
    this.signName = document.getElementById("sign-name");
    this.signHiragana = document.getElementById("sign-hiragana");
    this.signRomaji = document.getElementById("sign-romaji");
    this.signLineSquare = document.getElementById("sign-line-color");
    this.signPrevName = document.getElementById("sign-prev-name");
    this.signPrevRomaji = document.getElementById("sign-prev-romaji");
    this.signNextName = document.getElementById("sign-next-name");
    this.signNextRomaji = document.getElementById("sign-next-romaji");
    this.signPrevHiragana = document.getElementById("sign-prev-hiragana");
    this.signNextHiragana = document.getElementById("sign-next-hiragana");
    this.signCompanyMark = document.getElementById("sign-company-mark");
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
      return;
    }
    this.signboard.classList.remove("hidden");
    const signCompany = String(info.signCompany || "JR東日本");
    this.signboard.dataset.company = signCompany;
    const signDesignCompany = signCompany === "JR西日本" ? "JR西日本" : "JR東日本";
    const signDesignColor = info.signboardColor ||
      (signDesignCompany === "JR西日本" ? "#008b68" : "#0068b7");
    this.signboard.dataset.company = signCompany;
    this.signboard.dataset.signDesignCompany = signDesignCompany;
    this.signboard.classList.remove("sign-design-jr-east", "sign-design-jr-west");
    this.signboard.classList.toggle("company-jr-west", signCompany === "JR西日本");
    this.signboard.classList.toggle("company-jr-hokkaido", signCompany === "JR北海道");
    this.signboard.classList.toggle("company-jr-east", signCompany === "JR東日本");
    this.signboard.classList.add(signDesignCompany === "JR西日本"
      ? "sign-design-jr-west"
      : "sign-design-jr-east");
    // CSSクラスの競合・古いスタイルが残っても、会社別の帯色を確実に適用する。
    this.signboard.style.setProperty("--sign-band-color", signDesignColor);
    if (this.signCompanyMark) {
      const isJrCompany = /^JR/.test(signCompany);
      this.signCompanyMark.textContent = isJrCompany ? "JR" : "";
      this.signCompanyMark.hidden = !isJrCompany;
    }
    this.signboard.classList.toggle("through-line-change", Boolean(info.previousLineColor));
    this.signboard.classList.toggle("no-left-neighbor", !info.prevName);
    this.signboard.classList.toggle("no-right-neighbor", !info.nextName);
    this.signName.textContent = formatSignboardStationName(info.stationName);
    if (this.signHiragana) {
      this.signHiragana.textContent = info.stationHiragana || "";
    }
    if (this.signRomaji) {
      this.signRomaji.textContent = info.stationRomaji || "";
    }
    const signWidth = this.signboard.clientWidth || 460;
    const signScale = Math.min(1, signWidth / 460);
    const signTextWidth = Math.max(80, signWidth - 104 * signScale);
    const readingTextWidth = Math.max(58, (signTextWidth - 12 * signScale) / 2);
    this.fitSignText(this.signName, 40 * signScale, 11 * signScale, signTextWidth);
    this.fitSignText(this.signHiragana, 16 * signScale, 8 * signScale, readingTextWidth);
    this.fitSignText(this.signRomaji, 17 * signScale, 8 * signScale, readingTextWidth);
    if (this.signLineSquare) {
      this.signLineSquare.style.background = info.previousLineColor
        ? `linear-gradient(to right, ${info.previousLineColor} 0 50%, ${signDesignColor} 50% 100%)`
        : signDesignColor;
    }
    if (this.signPrevName) {
      this.signPrevName.textContent = info.prevName ? formatSignboardStationName(info.prevName) : "";
    }
    if (this.signPrevHiragana) {
      this.signPrevHiragana.textContent = info.prevHiragana || "";
    }
    if (this.signPrevRomaji) {
      this.signPrevRomaji.textContent = info.prevRomaji || "";
    }
    if (this.signNextName) {
      this.signNextName.textContent = info.nextName ? formatSignboardStationName(info.nextName) : "";
    }
    if (this.signNextHiragana) {
      this.signNextHiragana.textContent = info.nextHiragana || "";
    }
    if (this.signNextRomaji) {
      this.signNextRomaji.textContent = info.nextRomaji || "";
    }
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
