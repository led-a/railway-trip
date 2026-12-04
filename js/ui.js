export class UI {
  constructor() {
    this.lineName = document.getElementById("line-name");
    this.currentTime = document.getElementById("current-time");
    this.routeDisplay = document.getElementById("route-display");
    this.scheduleDisplay = document.getElementById("schedule-display");
    this.distanceDisplay = document.getElementById("distance-display");
    this.speedDisplay = document.getElementById("speed-display");
    this.announcement = document.getElementById("announcement");
    this.buttons = document.querySelectorAll(".controls button");
  }
  setLineName(name) {
    this.lineName.textContent = name;
  }
  bindSpeedButtons(callback) {
    this.buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const speed = Number(btn.dataset.speed);
        callback(speed);
      });
    });
  }
  setActiveButton(speed) {
    this.buttons.forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.speed) === speed);
    });
  }
  setAnnouncement(message) {
    this.announcement.textContent = message;
  }
  update(status, formattedTime) {
    this.currentTime.textContent = formattedTime;
    this.routeDisplay.textContent = status.route;
    this.scheduleDisplay.textContent = status.schedule;
    this.distanceDisplay.textContent = `${status.remainingDistance.toFixed(1)} km`;
    this.speedDisplay.textContent = `${status.speed} km/h`;
  }
}