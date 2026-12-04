import { parseTimeToSeconds, normalizeStationName, getStationRomaji, getLineThemeColor } from "./utils.js";

export class TrainSimulator {
  constructor(timetableData) {
    this.lines = timetableData.lines || [];
    this.initialStation = timetableData.initialStation;
    this.currentStation = this.initialStation;
    this.activeLine = null;
    this.activeDirection = null;
    this.activeTrain = null;
    this.stopIndex = 0;
    this.mode = "station";
    this.currentSpeed = 0;
    this.remainingDistance = 0;
    this.segmentTotalDistance = 0;
    this.currentScenery = "urban";
    this.nextScenery = "urban";
    this.currStationInTunnel = false;
    this.nextStationInTunnel = false;
    this.electrified = true;
    this.earliestDepartSec = 0;
    this.segmentPassStations = [];
    this.currentPassingStationName = null;
  }

  reset() {
    this.currentStation = this.initialStation;
    this.activeLine = null;
    this.activeDirection = null;
    this.activeTrain = null;
    this.stopIndex = 0;
    this.mode = "station";
    this.currentSpeed = 0;
    this.remainingDistance = 0;
    this.segmentTotalDistance = 0;
    this.currentScenery = "urban";
    this.nextScenery = "urban";
    this.currStationInTunnel = false;
    this.nextStationInTunnel = false;
    this.electrified = true;
    this.earliestDepartSec = 0;
    this.segmentPassStations = [];
    this.currentPassingStationName = null;
  }

  isSameStation(a, b) {
    return normalizeStationName(a) === normalizeStationName(b);
  }

  findStationMeta(stationName, preferredLineId, preferredLineName) {
    const norm = normalizeStationName(stationName);
    const orderedLines = [];
    if (preferredLineId || preferredLineName) {
      const pref = this.lines.find(
        (l) => l.id === preferredLineId || l.name === preferredLineName
      );
      if (pref) orderedLines.push(pref);
    }
    this.lines.forEach((l) => {
      if (!orderedLines.includes(l)) orderedLines.push(l);
    });
    for (const line of orderedLines) {
      if (Array.isArray(line.stations)) {
        const found = line.stations.find((s) => normalizeStationName(s.name) === norm);
        if (found) return { meta: found, line };
      }
    }
    for (const line of orderedLines) {
      for (const dir of line.directions) {
        for (const tr of dir.trains) {
          const found = tr.stops.find((s) => normalizeStationName(s.name) === norm);
          if (found) return { meta: found, line };
        }
      }
    }
    return null;
  }

  getLineStations(lineId, lineName) {
    const line = this.lines.find((l) => l.id === lineId || l.name === lineName);
    if (!line) return [];
    if (Array.isArray(line.stations) && line.stations.length > 0) {
      return line.stations;
    }
    const map = new Map();
    line.directions.forEach((d) => {
      d.trains.forEach((t) => {
        t.stops.forEach((s) => {
          if ((!s.lineName || s.lineName === line.name) && !map.has(s.name)) {
            map.set(s.name, s);
          }
        });
      });
    });
    return Array.from(map.values());
  }

  computePassStationsBetween(currStop, nextStop) {
    if (!currStop || !nextStop) return [];
    const lineStations = this.getLineStations(currStop.lineId, currStop.lineName || this.activeLine?.name);
    if (lineStations.length === 0) return [];
    const idxA = lineStations.findIndex((s) => this.isSameStation(s.name, currStop.name));
    const idxB = lineStations.findIndex((s) => this.isSameStation(s.name, nextStop.name));
    if (idxA === -1 || idxB === -1 || Math.abs(idxA - idxB) <= 1) {
      return [];
    }
    const step = idxA < idxB ? 1 : -1;
    const distA = lineStations[idxA].distance;
    const distB = lineStations[idxB].distance;
    const totalSpan = Math.abs(distB - distA);
    const list = [];
    for (let i = idxA + step; i !== idxB; i += step) {
      const st = lineStations[i];
      const ratio = totalSpan > 0
        ? Math.min(0.92, Math.max(0.08, Math.abs(st.distance - distA) / totalSpan))
        : (Math.abs(i - idxA) / Math.abs(idxB - idxA));
      list.push({
        name: st.name,
        progress: ratio,
        triggered: false
      });
    }
    return list;
  }

  getStopEntrySeconds(stop) {
    const depSec = parseTimeToSeconds(stop.departure);
    if (stop.arrival) {
      return parseTimeToSeconds(stop.arrival);
    }
    return depSec - 180;
  }

  // 指定路線(targetLine)において、現在駅から発車してtargetLine側へ進む列車か判定
  trainRunsOnTargetLineFromCurrentStation(train, srcLine, targetLine) {
    const idx = train.stops.findIndex(
      (st) => this.isSameStation(st.name, this.currentStation) && st.departure !== null
    );
    if (idx === -1) {
      return false;
    }
    const currStop = train.stops[idx];
    const nextStop = train.stops[idx + 1];
    if (!nextStop) {
      return false;
    }
    // lineNameメタデータが無い旧データの場合は所属路線(srcLine)と一致するときのみtrue
    if (!currStop.lineName && !nextStop.lineName) {
      return srcLine.id === targetLine.id;
    }
    // 現在駅または次駅、あるいは以降の区間でtargetLineを走行する場合のみ対象
    const runsInTarget =
      currStop.lineName === targetLine.name ||
      nextStop.lineName === targetLine.name ||
      train.stops.slice(idx + 1).some((s) => s.lineName === targetLine.name);

    // ただし、現在駅でtargetLineの運行を終えて別路線へ直通するだけの列車は除外
    if (
      srcLine.id !== targetLine.id &&
      currStop.lineName === targetLine.name &&
      nextStop.lineName &&
      nextStop.lineName !== targetLine.name
    ) {
      return false;
    }
    return runsInTarget;
  }

  // 列車がtargetLine上で「下り方向(駅順増加)」か「上り方向(駅順減少)」かを判定
  inferTravelOrientationOnLine(train, targetLine) {
    const lineStations = this.getLineStations(targetLine.id, targetLine.name);
    if (lineStations.length < 2) {
      return "unknown";
    }
    const idx = train.stops.findIndex((st) => this.isSameStation(st.name, this.currentStation));
    const relevantStops = idx >= 0 ? train.stops.slice(idx) : train.stops;
    const matchedIndices = relevantStops
      .map((st) => lineStations.findIndex((ls) => this.isSameStation(ls.name, st.name)))
      .filter((i) => i !== -1);

    if (matchedIndices.length >= 2) {
      const diff = matchedIndices[matchedIndices.length - 1] - matchedIndices[0];
      if (diff > 0) return "down";
      if (diff < 0) return "up";
    }
    return "unknown";
  }

  inferDirectionLabelOrientation(dirName) {
    if (dirName.includes("下り")) return "down";
    if (dirName.includes("上り")) return "up";
    return "unknown";
  }

  getAvailableLinesAtCurrentStation() {
    return this.lines.filter((targetLine) =>
      this.lines.some((srcLine) =>
        srcLine.directions.some((dir) =>
          dir.trains.some((tr) =>
            this.trainRunsOnTargetLineFromCurrentStation(tr, srcLine, targetLine)
          )
        )
      )
    );
  }

  // 選択中路線そのものの方面のみを返す（他路線の方面タブを混在させない）
  getAvailableDirections(lineId) {
    const targetLine = this.lines.find((l) => l.id === lineId);
    if (!targetLine) {
      return [];
    }
    return targetLine.directions
      .filter((dir) => {
        const dirOrient = this.inferDirectionLabelOrientation(dir.name);
        // 自路線に登録されている列車があるか
        const hasOwnTrain = dir.trains.some((tr) =>
          this.trainRunsOnTargetLineFromCurrentStation(tr, targetLine, targetLine)
        );
        if (hasOwnTrain) return true;

        // 他路線から直通してくる列車で、この方面と同じ向きの列車があるか
        return this.lines.some((srcLine) => {
          if (srcLine.id === targetLine.id) return false;
          return srcLine.directions.some((srcDir) =>
            srcDir.trains.some((tr) => {
              if (!this.trainRunsOnTargetLineFromCurrentStation(tr, srcLine, targetLine)) {
                return false;
              }
              const trainOrient = this.inferTravelOrientationOnLine(tr, targetLine);
              if (dirOrient !== "unknown" && trainOrient !== "unknown") {
                return dirOrient === trainOrient;
              }
              return srcDir.name === dir.name;
            })
          );
        });
      })
      .map((dir) => ({
        id: dir.id,
        name: dir.name
      }));
  }

  // 選択された路線(lineId)と方面(directionId)に該当する全列車（直通含む）を重複なく収集
  collectTrainsForLineAndDirection(lineId, directionId) {
    const targetLine = this.lines.find((l) => l.id === lineId);
    const targetDir = targetLine?.directions.find((d) => d.id === directionId);
    if (!targetLine || !targetDir) {
      return [];
    }

    const collected = [];
    const seenTrainKeys = new Set();

    // 1. 選択路線・選択方面に直接登録されている列車
    targetDir.trains.forEach((train) => {
      if (!this.trainRunsOnTargetLineFromCurrentStation(train, targetLine, targetLine)) {
        return;
      }
      const key = `${train.id}_${train.stops[0]?.departure || ""}`;
      if (!seenTrainKeys.has(key)) {
        seenTrainKeys.add(key);
        collected.push({ line: targetLine, direction: targetDir, train });
      }
    });

    // 2. 他路線から直通してくる列車（進行方向がtargetDirと一致するもののみ）
    const targetOrient = this.inferDirectionLabelOrientation(targetDir.name);
    this.lines.forEach((srcLine) => {
      if (srcLine.id === targetLine.id) return;
      srcLine.directions.forEach((srcDir) => {
        srcDir.trains.forEach((train) => {
          if (!this.trainRunsOnTargetLineFromCurrentStation(train, srcLine, targetLine)) {
            return;
          }
          const trainOrient = this.inferTravelOrientationOnLine(train, targetLine);
          const matchesDir =
            targetOrient !== "unknown" && trainOrient !== "unknown"
              ? targetOrient === trainOrient
              : srcDir.name === targetDir.name;

          if (!matchesDir) return;

          const key = `${train.id}_${train.stops[0]?.departure || ""}`;
          if (!seenTrainKeys.has(key)) {
            seenTrainKeys.add(key);
            collected.push({ line: srcLine, direction: srcDir, train });
          }
        });
      });
    });

    return collected;
  }

  getDepartures(lineId, directionId, gameTimeSeconds) {
    const entries = this.collectTrainsForLineAndDirection(lineId, directionId);
    return entries
      .map(({ line, direction, train }) => {
        const idx = train.stops.findIndex(
          (s) => this.isSameStation(s.name, this.currentStation) && s.departure !== null
        );
        if (idx === -1) {
          return null;
        }
        const stop = train.stops[idx];
        const depSeconds = parseTimeToSeconds(stop.departure);
        const entrySeconds = this.getStopEntrySeconds(stop);
        const remainingStops = train.stops.slice(idx + 1).map((s) => s.name);
        let boardState = "before_arrival";
        if (gameTimeSeconds > depSeconds) {
          boardState = "departed";
        } else if (gameTimeSeconds >= entrySeconds) {
          boardState = "at_platform";
        }
        return {
          line,
          direction,
          train,
          stopIndex: idx,
          departure: stop.departure,
          platform: stop.platform || "-",
          depSeconds,
          entrySeconds,
          remainingStops,
          boardState,
          available: boardState === "at_platform"
        };
      })
      .filter((item) => item !== null)
      .sort((a, b) => a.depSeconds - b.depSeconds);
  }

  syncEnvironmentFromStops(currStop, nextStop) {
    const currFound = this.findStationMeta(currStop.name, currStop.lineId, currStop.lineName);
    const currMeta = currFound?.meta || currStop;
    const nextFound = nextStop ? this.findStationMeta(nextStop.name, nextStop.lineId, nextStop.lineName) : null;
    const nextMeta = nextFound?.meta || nextStop;

    this.currBaseScenery = currMeta.scenery || currStop.scenery || "urban";
    this.nextBaseScenery = nextMeta ? (nextMeta.scenery || nextStop.scenery || this.currBaseScenery) : this.currBaseScenery;

    this.currStationAroundOnly = Boolean(currMeta.stationAroundOnly ?? currStop.stationAroundOnly);
    this.currStationAroundScenery = currMeta.stationAroundScenery || currStop.stationAroundScenery || "mid_urban";
    this.nextStationAroundOnly = nextMeta ? Boolean(nextMeta.stationAroundOnly ?? nextStop.stationAroundOnly) : false;
    this.nextStationAroundScenery = nextMeta ? (nextMeta.stationAroundScenery || nextStop.stationAroundScenery || "mid_urban") : "mid_urban";

    this.currentScenery = this.currBaseScenery;
    this.nextScenery = this.nextBaseScenery;
    this.currStationInTunnel = Boolean(currMeta.stationInTunnel ?? currStop.stationInTunnel);
    this.nextStationInTunnel = nextMeta ? Boolean(nextMeta.stationInTunnel ?? nextStop.stationInTunnel) : this.currStationInTunnel;
    if (currMeta.electrified !== undefined) {
      this.electrified = Boolean(currMeta.electrified);
    } else if (currStop.electrified !== undefined) {
      this.electrified = Boolean(currStop.electrified);
    } else if (this.activeLine && this.activeLine.electrified !== undefined) {
      this.electrified = Boolean(this.activeLine.electrified);
    } else {
      this.electrified = true;
    }
  }

  boardTrain(lineId, directionId, trainId, gameTimeSeconds) {
    const entries = this.collectTrainsForLineAndDirection(lineId, directionId);
    const matched = entries.find((e) => e.train.id === trainId);
    if (!matched) {
      return null;
    }
    const { line, direction: dir, train } = matched;
    const idx = train.stops.findIndex(
      (s) => this.isSameStation(s.name, this.currentStation) && s.departure !== null
    );
    if (idx === -1) {
      return null;
    }
    const stop = train.stops[idx];
    const depSec = parseTimeToSeconds(stop.departure);
    const entrySec = this.getStopEntrySeconds(stop);
    if (gameTimeSeconds < entrySec || gameTimeSeconds > depSec) {
      return null;
    }
    this.activeLine = line;
    this.activeDirection = dir;
    this.activeTrain = train;
    this.stopIndex = idx;
    this.mode = "dwelling";
    this.currentSpeed = 0;
    this.earliestDepartSec = depSec;
    const nextStop = train.stops[idx + 1];
    this.syncEnvironmentFromStops(stop, nextStop);
    this.segmentPassStations = this.computePassStationsBetween(stop, nextStop);
    this.currentPassingStationName = null;
    this.segmentTotalDistance = Math.abs(nextStop.distance - stop.distance);
    this.remainingDistance = this.segmentTotalDistance;
    return {
      line,
      direction: dir,
      train,
      stop,
      nextStop
    };
  }

  stayOnTrain(gameTimeSeconds) {
    if (this.mode !== "arrived_choice") {
      return;
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const nextStop = this.activeTrain.stops[this.stopIndex + 1];
    const scheduledDep = parseTimeToSeconds(currStop.departure);
    this.earliestDepartSec = Math.max(scheduledDep, gameTimeSeconds + 15);
    this.syncEnvironmentFromStops(currStop, nextStop);
    this.segmentPassStations = this.computePassStationsBetween(currStop, nextStop);
    this.currentPassingStationName = null;
    this.segmentTotalDistance = Math.abs(nextStop.distance - currStop.distance);
    this.remainingDistance = this.segmentTotalDistance;
    this.mode = "dwelling";
  }

  alightTrain() {
    if (!this.activeTrain) {
      return;
    }
    const stop = this.activeTrain.stops[this.stopIndex];
    this.currentStation = stop.name;
    this.activeLine = null;
    this.activeDirection = null;
    this.activeTrain = null;
    this.stopIndex = 0;
    this.mode = "station";
    this.currentSpeed = 0;
    this.remainingDistance = 0;
    this.segmentTotalDistance = 0;
    this.segmentPassStations = [];
    this.currentPassingStationName = null;
  }

  getNextTargetTime(gameTimeSeconds, selectedLineId, selectedDirId) {
    if (this.mode === "dwelling" && this.activeTrain) {
      return this.earliestDepartSec;
    }
    if (this.mode === "running" && this.activeTrain) {
      const nextStop = this.activeTrain.stops[this.stopIndex + 1];
      return parseTimeToSeconds(nextStop.arrival);
    }
    if (this.mode === "station" && selectedLineId && selectedDirId) {
      const list = this.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds);
      const nextArrival = list.find((d) => d.boardState === "before_arrival");
      const atPlatform = list.find((d) => d.boardState === "at_platform");
      if (atPlatform && nextArrival) {
        return Math.min(atPlatform.depSeconds, nextArrival.entrySeconds);
      }
      if (atPlatform) {
        return atPlatform.depSeconds;
      }
      if (nextArrival) {
        return nextArrival.entrySeconds;
      }
    }
    return null;
  }

  computeScheduledCruiseSpeed(distanceKm, durationSec, maxSpeed, accelRate, decelRate) {
    if (durationSec <= 0 || distanceKm <= 0) {
      return maxSpeed;
    }
    const k = 0.5 / accelRate + 0.5 / decelRate;
    const disc = durationSec * durationSec - 14400 * k * distanceKm;
    if (disc >= 0) {
      const targetV = (durationSec - Math.sqrt(disc)) / (2 * k);
      return Math.min(maxSpeed, Math.max(25, targetV));
    }
    const peakV = Math.sqrt((3600 * distanceKm) / k);
    return Math.min(maxSpeed, Math.max(25, peakV));
  }

  getSegmentProgress() {
    if (this.segmentTotalDistance <= 0) {
      return 0;
    }
    return Math.min(1, Math.max(0, 1 - this.remainingDistance / this.segmentTotalDistance));
  }

  getStationSignboardInfo(selectedLineId) {
    if (this.mode === "station") {
      const line = this.lines.find((l) => l.id === selectedLineId) || this.lines[0];
      if (!line) {
        return null;
      }
      let prevName = "";
      let nextName = "";
      const lineStations = this.getLineStations(line.id, line.name);
      const stIdx = lineStations.findIndex((s) => this.isSameStation(s.name, this.currentStation));
      if (stIdx !== -1) {
        prevName = stIdx > 0 ? lineStations[stIdx - 1].name : "";
        nextName = stIdx < lineStations.length - 1 ? lineStations[stIdx + 1].name : "";
      }
      return {
        visible: true,
        stationName: this.currentStation,
        stationRomaji: getStationRomaji(this.currentStation),
        lineName: line.name,
        lineColor: getLineThemeColor(line.name),
        prevName,
        nextName
      };
    }
    if ((this.mode === "dwelling" || this.mode === "arrived_choice") && this.activeTrain) {
      const stops = this.activeTrain.stops;
      const curr = stops[this.stopIndex];
      const displayLineName = curr.lineName || this.activeLine.name;
      const lineStations = this.getLineStations(curr.lineId, displayLineName);
      const stIdx = lineStations.findIndex((s) => this.isSameStation(s.name, curr.name));
      let prevName = "";
      let nextName = "";
      if (stIdx !== -1) {
        prevName = stIdx > 0 ? lineStations[stIdx - 1].name : "";
        nextName = stIdx < lineStations.length - 1 ? lineStations[stIdx + 1].name : "";
      } else {
        const prev = this.stopIndex > 0 ? stops[this.stopIndex - 1] : null;
        const next = this.stopIndex < stops.length - 1 ? stops[this.stopIndex + 1] : null;
        prevName = prev ? prev.name : "";
        nextName = next ? next.name : "";
      }
      return {
        visible: true,
        stationName: curr.name,
        stationRomaji: getStationRomaji(curr.name),
        lineName: displayLineName,
        lineColor: getLineThemeColor(displayLineName),
        prevName,
        nextName
      };
    }
    return { visible: false };
  }

  getEnvironmentContext(selectedLineId) {
    if (this.mode === "station") {
      const found = this.findStationMeta(this.currentStation, selectedLineId, null);
      const meta = found?.meta;
      const line = found?.line;
      const scenery = meta?.stationAroundOnly
        ? (meta.stationAroundScenery || "mid_urban")
        : (meta?.scenery || "urban");
      const inTunnel = Boolean(meta?.stationInTunnel);
      const elec = meta?.electrified !== undefined
        ? Boolean(meta.electrified)
        : (line?.electrified !== false);
      return {
        mode: "station",
        currScenery: scenery,
        nextScenery: scenery,
        currStationInTunnel: inTunnel,
        nextStationInTunnel: inTunnel,
        progress: 0,
        electrified: elec,
        passingStation: null
      };
    }

    const p = this.getSegmentProgress();
    let effectiveCurr = this.currBaseScenery || this.currentScenery;
    let effectiveNext = this.nextBaseScenery || this.nextScenery;

    if (this.mode === "dwelling" || this.mode === "arrived_choice") {
      if (this.currStationAroundOnly) {
        effectiveCurr = this.currStationAroundScenery;
        effectiveNext = this.currStationAroundScenery;
      }
    } else if (this.mode === "running") {
      if (this.currStationAroundOnly && p < 0.18) {
        effectiveCurr = this.currStationAroundScenery;
        effectiveNext = this.currBaseScenery;
      } else if (this.nextStationAroundOnly && p > 0.82) {
        effectiveCurr = this.currBaseScenery;
        effectiveNext = this.nextStationAroundScenery;
      }
    }

    const currStop = this.activeTrain?.stops?.[this.stopIndex];
    const activeLineName = currStop?.lineName || this.activeLine?.name || "";
    return {
      mode: this.mode,
      currScenery: effectiveCurr,
      nextScenery: effectiveNext,
      currStationInTunnel: this.currStationInTunnel,
      nextStationInTunnel: this.nextStationInTunnel,
      progress: p,
      electrified: this.electrified,
      passingStation: this.currentPassingStationName,
      passingStationRomaji: this.currentPassingStationName ? getStationRomaji(this.currentPassingStationName) : "",
      activeLineColor: getLineThemeColor(activeLineName)
    };
  }

  update(gameTimeSeconds, gameDeltaSeconds) {
    if (!this.activeTrain || this.mode === "station" || this.mode === "arrived_choice") {
      this.currentSpeed = 0;
      return null;
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const nextStop = this.activeTrain.stops[this.stopIndex + 1];
    const segmentDistance = Math.abs(nextStop.distance - currStop.distance);
    const maxSpeed = currStop.maxSpeed || 100;
    this.segmentTotalDistance = segmentDistance;
    this.syncEnvironmentFromStops(currStop, nextStop);
    if (gameTimeSeconds < this.earliestDepartSec) {
      this.mode = "dwelling";
      this.currentSpeed = 0;
      this.remainingDistance = segmentDistance;
      return null;
    }
    const wasDwelling = this.mode === "dwelling";
    if (wasDwelling) {
      this.mode = "running";
      this.remainingDistance = segmentDistance;
      return {
        type: "depart",
        station: currStop,
        nextStation: nextStop,
        maxSpeed
      };
    }
    const arrSec = parseTimeToSeconds(nextStop.arrival);
    const accelRate = 2.5;
    const decelRate = 4.0;
    const stepSize = 0.25;
    let simClock = gameTimeSeconds - gameDeltaSeconds;
    let remainingDt = gameDeltaSeconds;
    while (remainingDt > 0 && this.remainingDistance > 0) {
      const dt = Math.min(stepSize, remainingDt);
      remainingDt -= dt;
      simClock += dt;
      const remTimeSec = Math.max(1, arrSec - simClock);
      const cruiseSpeed = this.computeScheduledCruiseSpeed(
        this.remainingDistance,
        remTimeSec,
        maxSpeed,
        accelRate,
        decelRate
      );
      const brakeDistanceKm = (this.currentSpeed * this.currentSpeed) / (7200 * decelRate);
      if (this.remainingDistance <= brakeDistanceKm + 0.008) {
        const minApproachSpeed = simClock >= arrSec ? 15 : 8;
        this.currentSpeed = Math.max(minApproachSpeed, this.currentSpeed - decelRate * dt);
      } else if (this.currentSpeed < cruiseSpeed) {
        this.currentSpeed = Math.min(cruiseSpeed, this.currentSpeed + accelRate * dt);
      } else {
        this.currentSpeed = Math.max(cruiseSpeed, this.currentSpeed - decelRate * 0.5 * dt);
      }
      const movedKm = (this.currentSpeed / 3600) * dt;
      this.remainingDistance = Math.max(0, this.remainingDistance - movedKm);
    }
    const p = this.getSegmentProgress();
    let passedEvent = null;
    this.currentPassingStationName = null;
    for (const ps of this.segmentPassStations) {
      if (Math.abs(p - ps.progress) < 0.05) {
        this.currentPassingStationName = ps.name;
      }
      if (!ps.triggered && p >= ps.progress) {
        ps.triggered = true;
        passedEvent = {
          type: "pass",
          stationName: ps.name
        };
      }
    }
    if (this.remainingDistance <= 0.0005) {
      this.stopIndex++;
      this.currentSpeed = 0;
      this.remainingDistance = 0;
      this.segmentTotalDistance = 0;
      this.currentStation = nextStop.name;
      this.currentPassingStationName = null;
      const afterStop = this.activeTrain.stops[this.stopIndex + 1] || null;
      this.syncEnvironmentFromStops(nextStop, afterStop);
      const isTerminal = this.stopIndex >= this.activeTrain.stops.length - 1;
      if (isTerminal) {
        const finishedTrain = this.activeTrain;
        this.alightTrain();
        return {
          type: "terminal",
          station: nextStop,
          train: finishedTrain
        };
      }
      this.mode = "arrived_choice";
      return {
        type: "arrive",
        station: nextStop
      };
    }
    return passedEvent;
  }

  getStatus() {
    if (this.mode === "station" || !this.activeTrain) {
      return {
        title: `${this.currentStation}駅 構内`,
        locationBadge: `現在地: ${this.currentStation}駅`,
        route: `${this.currentStation}駅 停車中`,
        schedule: "列車を選択",
        remainingDistance: 0,
        speedText: "0 / - km/h"
      };
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const nextStop = this.activeTrain.stops[this.stopIndex + 1];
    const maxSpeed = currStop.maxSpeed || 100;
    const displayLineName = currStop.lineName || this.activeLine.name;
    const originPrefix = this.activeTrain.origin ? `${this.activeTrain.origin}始発 ` : "";
    const title = `${displayLineName} ${this.activeTrain.type} ${originPrefix}${this.activeTrain.destination}行`;
    if (this.mode === "dwelling") {
      return {
        title,
        locationBadge: `現在地: ${currStop.name}駅`,
        route: `${currStop.name} 停車中`,
        schedule: `${currStop.departure} 発車予定`,
        remainingDistance: this.remainingDistance,
        speedText: `0 / ${maxSpeed} km/h`
      };
    }
    if (this.mode === "arrived_choice") {
      return {
        title,
        locationBadge: `現在地: ${currStop.name}駅`,
        route: `${currStop.name} 到着`,
        schedule: `${currStop.departure} 発車予定`,
        remainingDistance: 0,
        speedText: `0 / ${maxSpeed} km/h`
      };
    }
    const runningText = this.currentPassingStationName
      ? `${this.currentPassingStationName}駅 通過中`
      : `${currStop.name} → ${nextStop.name} を走行中`;
    return {
      title,
      locationBadge: runningText,
      route: runningText,
      schedule: `${nextStop.name} ${nextStop.arrival}着`,
      remainingDistance: this.remainingDistance,
      speedText: `${Math.round(this.currentSpeed)} / ${maxSpeed} km/h`
    };
  }
}