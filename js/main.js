import { parseTimeToSeconds, formatSecondsToTime, registerStationInfo } from "./utils.js";
import { TrainSimulator } from "./train.js";
import { Scenery } from "./scenery.js";
import { UI } from "./ui.js";

function getInitialGameTimeSeconds(startTime) {
  const value = typeof startTime === "string" ? startTime.trim() : "";
  const match = value.match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return parseTimeToSeconds("05:15:00");

  const [, hoursText, minutesText, secondsText = "0"] = match;
  const hours = Number(hoursText);
  const minutes = Number(minutesText);
  const seconds = Number(secondsText);
  if (minutes > 59 || seconds > 59) return parseTimeToSeconds("05:15:00");
  return hours * 3600 + minutes * 60 + seconds;
}

function getServiceDayEndSeconds(timetableData, serviceStartSeconds) {
  let latest = 0;
  for (const line of timetableData.lines || []) {
    for (const direction of line.directions || []) {
      for (const train of direction.trains || []) {
        for (const stop of train.stops || []) {
          for (const timeValue of [stop.arrival, stop.departure]) {
            if (!timeValue) continue;
            let seconds = parseTimeToSeconds(timeValue);
            if (seconds < serviceStartSeconds) seconds += 86400;
            latest = Math.max(latest, seconds);
          }
        }
      }
    }
  }
  return latest || serviceStartSeconds + 86400;
}

async function init() {
  const response = await fetch("data/timetable.json");
  const stationData = await response.json();
  registerStationInfo(stationData.lines.flatMap((line) => line.stations || []));
  const sim = new TrainSimulator(stationData);
  const scenery = new Scenery();
  const ui = new UI();
  const initialGameTimeSeconds = getInitialGameTimeSeconds(stationData.startTime);
  const serviceDayEndSeconds = getServiceDayEndSeconds(stationData, initialGameTimeSeconds);
  let gameTimeSeconds = initialGameTimeSeconds;
  let lastResetServiceDay = Math.floor(gameTimeSeconds / 86400);
  let lastConditionTime = gameTimeSeconds;
  const journey = {
    energy: 100,
    fatigue: 0,
    fulfillment: 0,
    distanceKm: 0,
    visitedStations: new Set([sim.initialStation])
  };
  let lastRideProfile = sim.getVehicleConditionProfile();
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
  function updateJourneyCondition(seconds, onTrain, vehicleProfile) {
    const minutes = Math.max(0, seconds) / 60;
    if (onTrain) {
      journey.energy = Math.max(0, journey.energy - minutes * vehicleProfile.energyDrainPerMinute);
      journey.fatigue = Math.min(100, journey.fatigue + minutes * vehicleProfile.fatigueGainPerMinute);
    } else {
      const recovery = vehicleProfile.stationRestMultiplier;
      journey.energy = Math.min(100, journey.energy + minutes * 0.2 * recovery);
      journey.fatigue = Math.max(0, journey.fatigue - minutes * 0.14 * recovery);
    }
  }
  function recordStationVisit(stationName, fulfillmentBonus = 0) {
    if (!stationName || journey.visitedStations.has(stationName)) return;
    journey.visitedStations.add(stationName);
    journey.fulfillment = Math.min(100, journey.fulfillment + 8 + Math.max(0, Number(fulfillmentBonus) || 0));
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
  ui.bindRest(() => {
    if (sim.mode !== "station") return;
    gameTimeSeconds += 30 * 60;
    lastRenderedStateKey = "";
    refreshStationBoard();
    ui.setAnnouncement("駅で30分休憩しました。元気が戻り、疲労が少し下がります。");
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
      lastRideProfile = sim.getVehicleConditionProfile();
      sim.alightTrain();
      ui.hideChoicePanel();
      lastRenderedStateKey = "";
      ui.setAnnouncement(`${stationName}駅で下車しました。路線と方面を選んで乗り換えてください。`);
      refreshStationBoard();
    }
  );
  ui.bindReset(() => {
    sim.reset();
    gameTimeSeconds = initialGameTimeSeconds;
    lastResetServiceDay = Math.floor(gameTimeSeconds / 86400);
    lastConditionTime = gameTimeSeconds;
    journey.energy = 100;
    journey.fatigue = 0;
    journey.fulfillment = 0;
    journey.distanceKm = 0;
    journey.visitedStations = new Set([sim.initialStation]);
    lastRideProfile = sim.getVehicleConditionProfile();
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
    const wasOnTrain = sim.mode !== "station";
    const previousRemainingDistance = sim.remainingDistance;
    const vehicleProfile = wasOnTrain ? sim.getVehicleConditionProfile() : lastRideProfile;
    if (wasOnTrain) lastRideProfile = vehicleProfile;
    const event = sim.update(gameTimeSeconds, gameDeltaSeconds);
    updateJourneyCondition(gameTimeSeconds - lastConditionTime, wasOnTrain, vehicleProfile);
    journey.distanceKm += Math.max(0, previousRemainingDistance - sim.remainingDistance);
    lastConditionTime = gameTimeSeconds;
    if (event) {
      if (event.type === "depart") {
        ui.setAnnouncement(`${event.station.name}を発車しました。次は ${event.nextStation.name}（${event.nextStation.arrival}着）です。`);
      } else if (event.type === "pass") {
        ui.setAnnouncement(`${event.stationName}駅を通過しました。`);
      } else if (event.type === "arrive") {
        recordStationVisit(event.station.name, event.fulfillmentBonus);
        ui.showChoicePanel(event.station.name, event.station.departure);
        ui.setAnnouncement(`${event.station.name}駅に到着しました。降りるか乗り続けるか選択してください。`);
      } else if (event.type === "terminal") {
        recordStationVisit(event.station.name, event.fulfillmentBonus);
        lastRenderedStateKey = "";
        ui.setAnnouncement(`終点、${event.station.name}駅に到着しました。乗り換える場合は路線と方面から選択してください。`);
        refreshStationBoard();
      }
    }
    const currentServiceDay = Math.floor(gameTimeSeconds / 86400);
    const serviceDayEnd = lastResetServiceDay * 86400 + serviceDayEndSeconds;
    if (currentServiceDay > lastResetServiceDay && gameTimeSeconds >= serviceDayEnd && sim.mode === "station") {
      lastResetServiceDay = currentServiceDay;
      sim.reset();
      selectedLineId = null;
      selectedDirId = null;
      lastRenderedStateKey = "";
      ui.hideChoicePanel();
      ui.setAnnouncement(`${currentServiceDay + 1}日目になりました。初期駅から新しい一日を始めます。`);
      refreshStationBoard();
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
    ui.update(
      sim.getStatus(),
      formatSecondsToTime(gameTimeSeconds),
      canSkip,
      signboardInfo,
      currentServiceDay + 1,
      {
        energy: journey.energy,
        fatigue: journey.fatigue,
        fulfillment: journey.fulfillment,
        visits: journey.visitedStations.size,
        distanceKm: journey.distanceKm,
        vehicleType: vehicleProfile.vehicleType,
        onTrain: wasOnTrain
      },
      sim.mode === "station"
    );
    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
}
init();
