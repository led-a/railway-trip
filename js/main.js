import { parseTimeToSeconds, formatSecondsToTime } from "./utils.js";
import { TrainSimulator } from "./train.js";
import { Scenery } from "./scenery.js";
import { UI } from "./ui.js";
async function init() {
  const response = await fetch("data/timetable.json");
  const timetableData = await response.json();
  const sim = new TrainSimulator(timetableData);
  const scenery = new Scenery();
  const ui = new UI();
  let gameTimeSeconds = parseTimeToSeconds(timetableData.startTime);
  let timeScale = 10;
  let lastRenderedMinute = -1;
  function refreshStationBoard() {
    const departures = sim.getDeparturesAtCurrentStation(gameTimeSeconds);
    ui.renderTimetable(sim.currentStation, departures, (trainId) => {
      const boarded = sim.boardTrain(trainId, gameTimeSeconds);
      if (boarded) {
        ui.hideTimetable();
        ui.setAnnouncement(`${boarded.train.type} ${boarded.train.destination}行に乗車しました。${boarded.stop.departure}の発車までお待ちください。`);
      }
    });
  }
  ui.bindTimeScale((scale) => {
    timeScale = scale;
  });
  ui.bindSkip(() => {
    const targetSec = sim.getNextTargetTime(gameTimeSeconds);
    if (targetSec !== null && targetSec > gameTimeSeconds) {
      gameTimeSeconds = Math.max(gameTimeSeconds, targetSec - 3);
      lastRenderedMinute = -1;
    }
  });
  ui.bindChoice(
    () => {
      sim.stayOnTrain();
      ui.hideChoicePanel();
      const nextStop = sim.activeTrain.stops[sim.stopIndex + 1];
      ui.setAnnouncement(`そのまま乗車します。次は ${nextStop.name} に停まります。`);
    },
    () => {
      const stationName = sim.currentStation;
      sim.alightTrain();
      ui.hideChoicePanel();
      ui.setAnnouncement(`${stationName}駅で下車しました。乗り換える列車を選択してください。`);
      refreshStationBoard();
    }
  );
  ui.bindReset(() => {
    sim.reset();
    gameTimeSeconds = parseTimeToSeconds(timetableData.startTime);
    lastRenderedMinute = -1;
    ui.hideChoicePanel();
    ui.setAnnouncement("時刻表から乗車する列車を選択してください。");
    refreshStationBoard();
  });
  refreshStationBoard();
  let lastTime = performance.now();
  function gameLoop(now) {
    const deltaTime = (now - lastTime) / 1000;
    lastTime = now;
    if (sim.mode !== "arrived_choice") {
      gameTimeSeconds += deltaTime * timeScale;
    }
    const event = sim.update(gameTimeSeconds);
    if (event) {
      if (event.type === "depart") {
        ui.setAnnouncement(`${event.station.name}を発車しました。次は ${event.nextStation.name}（${event.nextStation.arrival}着）です。`);
      } else if (event.type === "arrive") {
        gameTimeSeconds = event.arrSec;
        ui.showChoicePanel(event.station.name, event.station.departure);
        ui.setAnnouncement(`まもなく ${event.station.name} に到着します。降りるか乗り続けるか選択してください。`);
      } else if (event.type === "terminal") {
        gameTimeSeconds = event.arrSec;
        ui.setAnnouncement(`終点、${event.station.name} に到着しました。乗り換える場合は時刻表から選択してください。`);
        refreshStationBoard();
      }
    }
    if (sim.mode === "station") {
      const currentMinute = Math.floor(gameTimeSeconds / 60);
      if (currentMinute !== lastRenderedMinute) {
        lastRenderedMinute = currentMinute;
        refreshStationBoard();
      }
    }
    scenery.update(sim.currentSpeed, deltaTime, sim.sceneryTheme);
    const canSkip = sim.getNextTargetTime(gameTimeSeconds) !== null && sim.mode !== "arrived_choice";
    ui.update(sim.getStatus(), formatSecondsToTime(gameTimeSeconds), sim.currentStation, canSkip);
    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
}
init();