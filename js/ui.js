import { cleanStationName } from "./utils.js";

export class UI {
  constructor() {
    this.trainTitle = document.getElementById("train-title");
    this.currentTime = document.getElementById("current-time");
    this.stationBadge = document.getElementById("current-station-badge");
    this.routeDisplay = document.getElementById("route-display");
    this.scheduleDisplay = document.getElementById("schedule-display");
    this.distanceDisplay = document.getElementById("distance-display");
    this.speedDisplay = document.getElementById("speed-display");
    this.announcement = document.getElementById("announcement");
    this.scaleButtons = document.querySelectorAll(".time-controls button[data-scale]");
    this.skipButton = document.getElementById("btn-skip");
    this.choicePanel = document.getElementById("choice-panel");
    this.choiceMessage = document.getElementById("choice-message");
    this.choiceNextStop = document.getElementById("choice-next-stop");
    this.stayButton = document.getElementById("btn-stay");
    this.alightButton = document.getElementById("btn-alight");
    this.timetableBoard = document.getElementById("timetable-board");
    this.boardTitle = document.getElementById("board-title");
    this.lineTabs = document.getElementById("line-tabs");
    this.directionTabs = document.getElementById("direction-tabs");
    this.timetableBody = document.getElementById("timetable-body");
    this.resetButton = document.getElementById("btn-reset");
    this.signboard = document.getElementById("station-signboard");
    this.signPrev = document.getElementById("sign-prev");
    this.signLine = document.getElementById("sign-line");
    this.signNext = document.getElementById("sign-next");
    this.signName = document.getElementById("sign-name");
  }

  bindTimeScale(callback) {
    this.scaleButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const scale = Number(btn.dataset.scale);
        this.scaleButtons.forEach((b) => b.classList.toggle("active", b === btn));
        callback(scale);
      });
    });
  }

  bindSkip(callback) {
    this.skipButton.addEventListener("click", callback);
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

  showChoicePanel(stationName, departureTime, nextStop) {
    this.choiceMessage.textContent = `${cleanStationName(stationName)}駅に到着しました（定刻発車 ${departureTime}）。どうしますか？`;
    if (this.choiceNextStop) {
      if (nextStop && nextStop.name) {
        const arrText = nextStop.arrival ? `（${nextStop.arrival}着）` : "";
        this.choiceNextStop.textContent = `次の停車駅: ${cleanStationName(nextStop.name)}駅${arrText}`;
        this.choiceNextStop.classList.remove("hidden");
      } else {
        this.choiceNextStop.textContent = "";
        this.choiceNextStop.classList.add("hidden");
      }
    }
    this.choicePanel.classList.remove("hidden");
  }

  hideChoicePanel() {
    this.choicePanel.classList.add("hidden");
  }

  updateSignboard(info) {
    if (!info || !info.visible) {
      this.signboard.classList.add("hidden");
      return;
    }
    this.signboard.classList.remove("hidden");
    this.signName.textContent = info.stationName;
    this.signLine.textContent = info.lineName || "";
    this.signPrev.textContent = info.prevName ? `◀ ${info.prevName}` : "";
    this.signNext.textContent = info.nextName ? `${info.nextName} ▶` : "";
  }

  getTypeBadgeClass(type) {
    if (type.includes("特急")) {
      return "badge-express";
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
      btn.className = "tab-btn" + (line.id === selectedLineId ? " active" : "");
      btn.textContent = line.name;
      btn.addEventListener("click", () => onSelectLine(line.id));
      this.lineTabs.appendChild(btn);
    });
    this.directionTabs.innerHTML = "";
    directions.forEach((dir) => {
      const btn = document.createElement("button");
      btn.className = "tab-btn" + (dir.id === selectedDirId ? " active" : "");
      btn.textContent = dir.name;
      btn.addEventListener("click", () => onSelectDirection(dir.id));
      this.directionTabs.appendChild(btn);
    });
  }

  renderTimetable(stationName, departures, onSelectTrain) {
    this.boardTitle.textContent = `${cleanStationName(stationName)}駅 発車時刻表`;
    this.timetableBody.innerHTML = "";
    this.timetableBoard.classList.remove("hidden");
    if (departures.length === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="6">この路線・方面の列車はありません。</td>`;
      this.timetableBody.appendChild(tr);
      return;
    }
    departures.forEach((item) => {
      const tr = document.createElement("tr");
      const displayType = item.activeType || item.train.type;
      const badgeClass = this.getTypeBadgeClass(displayType);
      const stopsText = item.remainingStops.join("・");
      const originLabel = item.train.origin ? `<span class="stops-preview">(${cleanStationName(item.train.origin)}始発)</span> ` : "";
      const noteLabel = item.train.note ? `<div class="stops-preview">※${item.train.note}</div>` : "";
      let buttonLabel = "到着前";
      if (item.boardState === "at_platform") {
        buttonLabel = "乗車する";
      } else if (item.boardState === "departed") {
        buttonLabel = "発車済";
      }
      tr.innerHTML = `
        <td><span class="badge ${badgeClass}">${displayType}</span></td>
        <td><strong>${item.departure}</strong></td>
        <td>${item.platform}</td>
        <td>${originLabel}${cleanStationName(item.train.destination)}行${noteLabel}</td>
        <td class="stops-preview">${stopsText}</td>
        <td><button class="btn-board" ${item.available ? "" : "disabled"}>${buttonLabel}</button></td>
      `;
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

  update(status, formattedTime, canSkip, signboardInfo) {
    this.trainTitle.textContent = status.title;
    this.currentTime.textContent = formattedTime;
    this.stationBadge.textContent = status.locationBadge;
    this.routeDisplay.textContent = status.route;
    this.scheduleDisplay.textContent = status.schedule;
    this.distanceDisplay.textContent = `${status.remainingDistance.toFixed(1)} km`;
    this.speedDisplay.textContent = status.speedText;
    this.skipButton.disabled = !canSkip;
    this.updateSignboard(signboardInfo);
  }
}