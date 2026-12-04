import { parseTimeToSeconds } from "./utils.js";
export class TrainSimulator {
  constructor(timetableData) {
    this.trains = timetableData.trains;
    this.initialStation = timetableData.initialStation;
    this.currentStation = this.initialStation;
    this.activeTrain = null;
    this.stopIndex = 0;
    this.mode = "station";
    this.currentSpeed = 0;
    this.remainingDistance = 0;
    this.sceneryTheme = "urban";
  }
  reset() {
    this.currentStation = this.initialStation;
    this.activeTrain = null;
    this.stopIndex = 0;
    this.mode = "station";
    this.currentSpeed = 0;
    this.remainingDistance = 0;
    this.sceneryTheme = "urban";
  }
  getDeparturesAtCurrentStation(gameTimeSeconds) {
    return this.trains
      .map((train) => {
        const idx = train.stops.findIndex((s) => s.name === this.currentStation && s.departure !== null);
        if (idx === -1) {
          return null;
        }
        const stop = train.stops[idx];
        const depSeconds = parseTimeToSeconds(stop.departure);
        const remainingStops = train.stops.slice(idx + 1).map((s) => s.name);
        return {
          train,
          stopIndex: idx,
          departure: stop.departure,
          depSeconds,
          remainingStops,
          available: depSeconds >= gameTimeSeconds
        };
      })
      .filter((item) => item !== null)
      .sort((a, b) => a.depSeconds - b.depSeconds);
  }
  boardTrain(trainId, gameTimeSeconds) {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) {
      return null;
    }
    const idx = train.stops.findIndex((s) => s.name === this.currentStation && s.departure !== null);
    if (idx === -1) {
      return null;
    }
    const stop = train.stops[idx];
    if (parseTimeToSeconds(stop.departure) < gameTimeSeconds) {
      return null;
    }
    this.activeTrain = train;
    this.stopIndex = idx;
    this.mode = "dwelling";
    this.currentSpeed = 0;
    this.sceneryTheme = stop.scenery || "urban";
    const nextStop = train.stops[idx + 1];
    this.remainingDistance = Math.abs(nextStop.distance - stop.distance);
    return {
      train,
      stop,
      nextStop
    };
  }
  stayOnTrain() {
    if (this.mode !== "arrived_choice") {
      return;
    }
    this.mode = "dwelling";
  }
  alightTrain() {
    if (!this.activeTrain) {
      return;
    }
    const stop = this.activeTrain.stops[this.stopIndex];
    this.currentStation = stop.name;
    this.activeTrain = null;
    this.stopIndex = 0;
    this.mode = "station";
    this.currentSpeed = 0;
    this.remainingDistance = 0;
  }
  getNextTargetTime(gameTimeSeconds) {
    if (this.mode === "dwelling" && this.activeTrain) {
      const currStop = this.activeTrain.stops[this.stopIndex];
      return parseTimeToSeconds(currStop.departure);
    }
    if (this.mode === "running" && this.activeTrain) {
      const nextStop = this.activeTrain.stops[this.stopIndex + 1];
      return parseTimeToSeconds(nextStop.arrival);
    }
    if (this.mode === "station") {
      const list = this.getDeparturesAtCurrentStation(gameTimeSeconds).filter((d) => d.available);
      if (list.length > 0) {
        return list[0].depSeconds;
      }
    }
    return null;
  }
  update(gameTimeSeconds) {
    if (!this.activeTrain || this.mode === "station" || this.mode === "arrived_choice") {
      this.currentSpeed = 0;
      return null;
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const nextStop = this.activeTrain.stops[this.stopIndex + 1];
    const depSec = parseTimeToSeconds(currStop.departure);
    const arrSec = parseTimeToSeconds(nextStop.arrival);
    const segmentDistance = Math.abs(nextStop.distance - currStop.distance);
    this.sceneryTheme = currStop.scenery || "urban";
    if (gameTimeSeconds < depSec) {
      this.mode = "dwelling";
      this.currentSpeed = 0;
      this.remainingDistance = segmentDistance;
      return null;
    }
    if (gameTimeSeconds < arrSec) {
      const wasDwelling = this.mode === "dwelling";
      this.mode = "running";
      const durationSec = arrSec - depSec;
      const elapsedSec = gameTimeSeconds - depSec;
      const r = elapsedSec / durationSec;
      const accelRatio = 0.15;
      const decelRatio = 0.15;
      const effectiveArea = 1 - 0.5 * accelRatio - 0.5 * decelRatio;
      let speedRatio = 1;
      let areaSoFar = 0;
      if (r < accelRatio) {
        speedRatio = r / accelRatio;
        areaSoFar = (r * r) / (2 * accelRatio);
      } else if (r < 1 - decelRatio) {
        speedRatio = 1;
        areaSoFar = 0.5 * accelRatio + (r - accelRatio);
      } else {
        const rem = 1 - r;
        speedRatio = rem / decelRatio;
        areaSoFar = effectiveArea - (rem * rem) / (2 * decelRatio);
      }
      const progress = Math.min(1, Math.max(0, areaSoFar / effectiveArea));
      const maxSpeed = (segmentDistance / (durationSec / 3600)) / effectiveArea;
      this.currentSpeed = Math.round(maxSpeed * speedRatio);
      this.remainingDistance = Math.max(0, segmentDistance * (1 - progress));
      if (wasDwelling) {
        return {
          type: "depart",
          station: currStop,
          nextStation: nextStop
        };
      }
      return null;
    }
    this.stopIndex++;
    this.currentSpeed = 0;
    this.remainingDistance = 0;
    this.currentStation = nextStop.name;
    const isTerminal = this.stopIndex >= this.activeTrain.stops.length - 1;
    if (isTerminal) {
      const finishedTrain = this.activeTrain;
      this.alightTrain();
      return {
        type: "terminal",
        station: nextStop,
        train: finishedTrain,
        arrSec
      };
    }
    this.mode = "arrived_choice";
    return {
      type: "arrive",
      station: nextStop,
      arrSec
    };
  }
  getStatus() {
    if (this.mode === "station" || !this.activeTrain) {
      return {
        title: `${this.currentStation}駅 構内`,
        route: `${this.currentStation}駅 停車中`,
        schedule: "列車を選択",
        remainingDistance: 0,
        speed: 0
      };
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const nextStop = this.activeTrain.stops[this.stopIndex + 1];
    const title = `${this.activeTrain.lineName} ${this.activeTrain.type} ${this.activeTrain.destination}行`;
    if (this.mode === "dwelling") {
      return {
        title,
        route: `${currStop.name} 停車中`,
        schedule: `${currStop.departure} 発車予定`,
        remainingDistance: this.remainingDistance,
        speed: 0
      };
    }
    if (this.mode === "arrived_choice") {
      return {
        title,
        route: `${currStop.name} 到着`,
        schedule: `${currStop.departure} 発車予定`,
        remainingDistance: 0,
        speed: 0
      };
    }
    return {
      title,
      route: `${currStop.name} ➔ ${nextStop.name}`,
      schedule: `${nextStop.name} ${nextStop.arrival}着`,
      remainingDistance: this.remainingDistance,
      speed: this.currentSpeed
    };
  }
}