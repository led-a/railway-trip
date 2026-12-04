import { Train } from "./train.js";
import { Scenery } from "./scenery.js";
import { UI } from "./ui.js";
const SPEED_MESSAGES = {
  0: "停車中です。",
  40: "のんびりとした速度で景色を楽しんでいます。",
  80: "順調に走行しています。",
  120: "特急スピードで快走中です！"
};
function parseTimeToSeconds(timeStr) {
  const [h, m, s] = timeStr.split(":").map(Number);
  return h * 3600 + m * 60 + (s || 0);
}
function formatSecondsToTime(totalSeconds) {
  const sec = Math.floor(totalSeconds) % 86400;
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}
async function init() {
  const response = await fetch("data/timetable.json");
  const timetable = await response.json();
  const train = new Train(timetable.stations);
  const scenery = new Scenery("poles");
  const ui = new UI();
  ui.setLineName(timetable.lineName);
  let gameTimeSeconds = parseTimeToSeconds(timetable.startTime);
  const timeScale = 10;
  ui.bindSpeedButtons((speed) => {
    if (train.isFinished() && speed > 0) {
      gameTimeSeconds = parseTimeToSeconds(timetable.startTime);
    }
    train.setSpeed(speed);
    ui.setActiveButton(speed);
    ui.setAnnouncement(SPEED_MESSAGES[speed] || "");
  });
  let lastTime = performance.now();
  function gameLoop(now) {
    const deltaTime = (now - lastTime) / 1000;
    lastTime = now;
    const gameDeltaSeconds = deltaTime * timeScale;
    gameTimeSeconds += gameDeltaSeconds;
    const event = train.update(gameDeltaSeconds);
    if (event) {
      if (event.type === "terminal") {
        ui.setAnnouncement(`終点、${event.station.name} に到着しました（定刻 ${event.station.arrival}）。`);
        ui.setActiveButton(0);
      } else if (event.type === "arrive") {
        ui.setAnnouncement(`まもなく、${event.station.name} に到着いたします（定刻 ${event.station.arrival}）。`);
      }
    }
    scenery.update(train.currentSpeed, deltaTime);
    ui.update(train.getStatus(), formatSecondsToTime(gameTimeSeconds));
    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
}
init();