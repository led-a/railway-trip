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
    this.stayButton = document.getElementById("btn-stay");
    this.alightButton = document.getElementById("btn-alight");
    this.timetableBoard = document.getElementById("timetable-board");
    this.boardTitle = document.getElementById("board-title");
    this.timetableBody = document.getElementById("timetable-body");
    this.resetButton = document.getElementById("btn-reset");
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
  showChoicePanel(stationName, departureTime) {
    this.choiceMessage.textContent = `${stationName}駅に到着しました（発車 ${departureTime}）。どうしますか？`;
    this.choicePanel.classList.remove("hidden");
  }
  hideChoicePanel() {
    this.choicePanel.classList.add("hidden");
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
  renderTimetable(stationName, departures, onSelectTrain) {
    this.boardTitle.textContent = `${stationName}駅 発車時刻表`;
    this.timetableBody.innerHTML = "";
    this.timetableBoard.classList.remove("hidden");
    if (departures.length === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="5">この駅から出発する列車はありません。</td>`;
      this.timetableBody.appendChild(tr);
      return;
    }
    departures.forEach((item) => {
      const tr = document.createElement("tr");
      const badgeClass = this.getTypeBadgeClass(item.train.type);
      const stopsText = item.remainingStops.join("・");
      tr.innerHTML = `
        <td><span class="badge ${badgeClass}">${item.train.type}</span></td>
        <td><strong>${item.departure}</strong></td>
        <td>${item.train.destination}行</td>
        <td class="stops-preview">${stopsText}</td>
        <td><button class="btn-board" ${item.available ? "" : "disabled"}>${item.available ? "乗車する" : "発車済"}</button></td>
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
  update(status, formattedTime, currentStation, canSkip) {
    this.trainTitle.textContent = status.title;
    this.currentTime.textContent = formattedTime;
    this.stationBadge.textContent = `現在地: ${currentStation}`;
    this.routeDisplay.textContent = status.route;
    this.scheduleDisplay.textContent = status.schedule;
    this.distanceDisplay.textContent = `${status.remainingDistance.toFixed(1)} km`;
    this.speedDisplay.textContent = `${status.speed} km/h`;
    this.skipButton.disabled = !canSkip;
  }
}