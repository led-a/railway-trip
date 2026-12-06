import { parseTimeToSeconds, formatSecondsToTime, registerStationInfo } from "./utils.js";
import { TrainSimulator } from "./train.js";
import { Scenery } from "./scenery.js";
import { UI } from "./ui.js";
async function init() {
  const response = await fetch("data/timetable.json");
  const stationData = await response.json();
  registerStationInfo(stationData.lines.flatMap((line) => line.stations || []));
  const sim = new TrainSimulator(stationData);
  const scenery = new Scenery();
  const ui = new UI();
  let gameTimeSeconds = 0;
  let timeScale = 10;
  let lastRenderedStateKey = "";
  let selectedLineId = null;
  let selectedDirId = null;
  function syncSelectionState() {
    const availLines = sim.getAvailableLinesAtCurrentStation();
    if (availLines.length === 0) {
      selectedLineId = null;
      selectedDirId = null;
      return;
    }
    if (!availLines.some((l) => l.id === selectedLineId)) {
      selectedLineId = availLines[0].id;
    }
    const availDirs = sim.getAvailableDirections(selectedLineId);
    if (availDirs.length === 0) {
      selectedDirId = null;
      return;
    }
    if (!availDirs.some((d) => d.id === selectedDirId)) {
      const dirWithDepartures = availDirs.find(
        (d) => sim.getDepartures(selectedLineId, d.id, gameTimeSeconds).length > 0
      );
      selectedDirId = dirWithDepartures ? dirWithDepartures.id : availDirs[0].id;
    }
  }
  function buildBoardStateKey(departures) {
    return `${sim.currentStation}_${selectedLineId}_${selectedDirId}_` + departures.map((d) => d.boardState).join(",");
  }
  function refreshStationBoard() {
    syncSelectionState();
    const availLines = sim.getAvailableLinesAtCurrentStation();
    const availDirs = selectedLineId ? sim.getAvailableDirections(selectedLineId) : [];
    ui.renderSelectors(
      availLines,
      selectedLineId,
      availDirs,
      selectedDirId,
      (lineId) => {
        selectedLineId = lineId;
        selectedDirId = null;
        refreshStationBoard();
      },
      (dirId) => {
        selectedDirId = dirId;
        refreshStationBoard();
      }
    );
    const departures = selectedLineId && selectedDirId
      ? sim.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds)
      : [];
    lastRenderedStateKey = buildBoardStateKey(departures);
    ui.renderTimetable(sim.currentStation, departures, (trainId) => {
      const boarded = sim.boardTrain(selectedLineId, selectedDirId, trainId, gameTimeSeconds);
      if (boarded) {
        ui.hideTimetable();
        const originText = boarded.train.origin ? `${boarded.train.origin}始発 ` : "";
        ui.setAnnouncement(`${boarded.line.name} ${boarded.train.type} ${originText}${boarded.train.destination}行に乗車しました。${boarded.stop.departure}の発車までお待ちください。`);
      }
    });
  }
  ui.bindTimeScale((scale) => {
    timeScale = scale;
  });
  ui.bindSkip(() => {
    const targetSec = sim.getNextTargetTime(gameTimeSeconds, selectedLineId, selectedDirId);
    if (targetSec !== null && targetSec > gameTimeSeconds) {
      if (sim.mode === "station") {
        gameTimeSeconds = targetSec;
      } else {
        gameTimeSeconds = Math.max(gameTimeSeconds, targetSec - 2);
      }
      lastRenderedStateKey = "";
    }
  });
  ui.bindChoice(
    () => {
      sim.stayOnTrain(gameTimeSeconds);
      ui.hideChoicePanel();
      const nextStop = sim.activeTrain.stops[sim.stopIndex + 1];
      ui.setAnnouncement(`そのまま乗車します。次は ${nextStop.name} に停まります。`);
    },
    () => {
      const stationName = sim.currentStation;
      sim.alightTrain();
      ui.hideChoicePanel();
      lastRenderedStateKey = "";
      ui.setAnnouncement(`${stationName}駅で下車しました。路線と方面を選んで乗り換えてください。`);
      refreshStationBoard();
    }
  );
  ui.bindReset(() => {
    sim.reset();
    gameTimeSeconds = 0;
    lastRenderedStateKey = "";
    selectedLineId = null;
    selectedDirId = null;
    ui.hideChoicePanel();
    ui.setAnnouncement("路線と方面を選び、ホームに入線している列車に乗車してください。");
    refreshStationBoard();
  });
  refreshStationBoard();
  let lastTime = performance.now();
  function gameLoop(now) {
    const deltaTime = (now - lastTime) / 1000;
    lastTime = now;
    const gameDeltaSeconds = sim.mode !== "arrived_choice" ? deltaTime * timeScale : 0;
    gameTimeSeconds += gameDeltaSeconds;
    const event = sim.update(gameTimeSeconds, gameDeltaSeconds);
    if (event) {
      if (event.type === "depart") {
        ui.setAnnouncement(`${event.station.name}を発車しました。次は ${event.nextStation.name}（${event.nextStation.arrival}着）です。`);
      } else if (event.type === "pass") {
        ui.setAnnouncement(`${event.stationName}駅を通過しました。`);
      } else if (event.type === "arrive") {
        ui.showChoicePanel(event.station.name, event.station.departure);
        ui.setAnnouncement(`${event.station.name}駅に到着しました。降りるか乗り続けるか選択してください。`);
      } else if (event.type === "terminal") {
        lastRenderedStateKey = "";
        ui.setAnnouncement(`終点、${event.station.name}駅に到着しました。乗り換える場合は路線と方面から選択してください。`);
        refreshStationBoard();
      }
    }
    if (sim.mode === "station" && selectedLineId && selectedDirId) {
      const deps = sim.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds);
      const stateKey = buildBoardStateKey(deps);
      if (stateKey !== lastRenderedStateKey) {
        refreshStationBoard();
      }
    }
    const env = sim.getEnvironmentContext(selectedLineId);
    const stationTrain = sim.getStationTrainVisualState(gameTimeSeconds, selectedLineId, selectedDirId);
    scenery.update(sim.currentSpeed, gameDeltaSeconds, env, stationTrain);
    const canSkip = sim.getNextTargetTime(gameTimeSeconds, selectedLineId, selectedDirId) !== null && sim.mode !== "arrived_choice";
    const signboardInfo = sim.getStationSignboardInfo(selectedLineId, selectedDirId);
    ui.update(sim.getStatus(), formatSecondsToTime(gameTimeSeconds), canSkip, signboardInfo);
    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
}
init();
