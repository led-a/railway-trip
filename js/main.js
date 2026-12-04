import { parseTimeToSeconds, formatSecondsToTime, cleanStationName } from "./utils.js";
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
        lastRenderedStateKey = "";
        refreshStationBoard();
      },
      (dirId) => {
        selectedDirId = dirId;
        lastRenderedStateKey = "";
        refreshStationBoard();
      }
    );
    const departures = selectedLineId && selectedDirId
      ? sim.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds)
      : [];
    ui.renderTimetable(sim.currentStation, departures, (trainId) => {
      const boarded = sim.boardTrain(selectedLineId, selectedDirId, trainId, gameTimeSeconds);
      if (boarded) {
        ui.hideTimetable();
        const originText = boarded.train.origin ? `${cleanStationName(boarded.train.origin)}始発 ` : "";
        const displayType = boarded.stop.type || boarded.train.type;
        ui.setAnnouncement(`${boarded.line.name} ${displayType} ${originText}${cleanStationName(boarded.train.destination)}行に乗車しました。${boarded.stop.departure}の発車までお待ちください。`);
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
      ui.setAnnouncement(`そのまま乗車します。次は ${cleanStationName(nextStop.name)} に停まります。`);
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
    gameTimeSeconds = parseTimeToSeconds(timetableData.startTime);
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
        ui.showChoicePanel(event.station.name, event.station.departure, event.nextStop);
        const nextText = event.nextStop ? `（次は ${event.nextStop.name}）` : "";
        ui.setAnnouncement(`${event.station.name}駅に到着しました${nextText}。降りるか乗り続けるか選択してください。`);
      } else if (event.type === "terminal") {
        lastRenderedStateKey = "";
        ui.setAnnouncement(`終点、${event.station.name}駅に到着しました。乗り換える場合は路線と方面から選択してください。`);
        refreshStationBoard();
      }
    }
    if (sim.mode === "station" && selectedLineId && selectedDirId) {
      const deps = sim.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds);
      const stateKey = `${sim.currentStation}_${selectedLineId}_${selectedDirId}_` + deps.map((d) => d.boardState).join(",");
      if (stateKey !== lastRenderedStateKey) {
        lastRenderedStateKey = stateKey;
        refreshStationBoard();
      }
    }
    const env = sim.getEnvironmentContext(selectedLineId);
    scenery.update(sim.currentSpeed, gameDeltaSeconds, env);
    const canSkip = sim.getNextTargetTime(gameTimeSeconds, selectedLineId, selectedDirId) !== null && sim.mode !== "arrived_choice";
    const signboardInfo = sim.getStationSignboardInfo(selectedLineId);
    ui.update(sim.getStatus(), formatSecondsToTime(gameTimeSeconds), canSkip, signboardInfo);
    requestAnimationFrame(gameLoop);
  }

  requestAnimationFrame(gameLoop);
}

init();