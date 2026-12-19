import {
  parseTimeToSeconds,
  normalizeStationName,
  getStationHiragana,
  getStationRomaji,
  getLineThemeColor
} from "./utils.js";

const STATION_APPROACH_DURATION_SEC = 14;
const STATION_DEPART_DURATION_SEC = 12;
const PASSING_STATION_DISPLAY_RADIUS_KM = 0.35;
const STATION_AROUND_RADIUS_KM = 1;
const SHORT_SEGMENT_AROUND_RATIO = 0.18;
const SECONDS_PER_DAY = 86400;
const VEHICLE_CONDITION_PROFILES = Object.freeze({
  commuter: Object.freeze({
    energyDrainPerKm: 0.16,
    fatigueGainPerKm: 0.22,
    fulfillmentGainPerKm: 0.08,
    stationRestMultiplier: 0.85,
    stationFulfillmentBonus: 0
  }),
  regional: Object.freeze({
    energyDrainPerKm: 0.12,
    fatigueGainPerKm: 0.16,
    fulfillmentGainPerKm: 0.12,
    stationRestMultiplier: 1,
    stationFulfillmentBonus: 0
  }),
  limited_express: Object.freeze({
    energyDrainPerKm: 0.08,
    fatigueGainPerKm: 0.11,
    fulfillmentGainPerKm: 0.18,
    stationRestMultiplier: 1.05,
    stationFulfillmentBonus: 0
  }),
  shinkansen: Object.freeze({
    energyDrainPerKm: 0.05,
    fatigueGainPerKm: 0.07,
    fulfillmentGainPerKm: 0.16,
    stationRestMultiplier: 1.1,
    stationFulfillmentBonus: 0
  }),
  sightseeing: Object.freeze({
    energyDrainPerKm: 0.06,
    fatigueGainPerKm: 0.08,
    fulfillmentGainPerKm: 0.26,
    stationRestMultiplier: 1.15,
    stationFulfillmentBonus: 3
  }),
  sleeper: Object.freeze({
    energyDrainPerKm: 0.02,
    fatigueGainPerKm: 0.03,
    fulfillmentGainPerKm: 0.22,
    stationRestMultiplier: 1.25,
    stationFulfillmentBonus: 0
  })
});
const VALID_VEHICLE_TYPES = new Set(Object.keys(VEHICLE_CONDITION_PROFILES));
const HOKURIKU_JR_EAST_STATIONS = new Set([
  "東京", "上野", "大宮", "熊谷", "本庄早稲田",
  "高崎", "安中榛名", "軽井沢", "佐久平", "上田", "長野", "飯山", "上越妙高"
]);
const OITO_JR_WEST_STATIONS = new Set([
  "南小谷", "中土", "北小谷", "平岩", "小滝", "根知", "頸城大野", "姫川", "糸魚川"
]);

function getStationSignCompany(line, station) {
  const stationName = normalizeStationName(station?.name || "");

  // 会社境界をまたぐ路線は、駅ごとの管理会社を判定する。
  if (line?.name === "北陸新幹線") {
    if (station?.stationManagerCompany) return station.stationManagerCompany;
    return HOKURIKU_JR_EAST_STATIONS.has(stationName) ? "JR東日本" : "JR西日本";
  }
  if (line?.name === "大糸線") {
    if (station?.stationManagerCompany) return station.stationManagerCompany;
    return OITO_JR_WEST_STATIONS.has(stationName) ? "JR西日本" : "JR東日本";
  }
  if (line?.name === "北海道新幹線") return "JR北海道";

  // 標準データの jreast-* 路線は、古いJSONに別会社情報が残っていてもJR東日本を優先。
  if (String(line?.id || "").startsWith("jreast-")) return "JR東日本";

  // その他の追加路線のみ、個別の駅管理会社・路線会社設定を使う。
  return station?.stationManagerCompany || line?.company || "JR東日本";
}


export class TrainSimulator {
  constructor(timetableData) {
    this.lines = timetableData.lines || [];
    // 時刻表データは運転中に変化しないため、駅・路線検索結果を事前索引化して毎フレームの全列車走査を防ぐ。
    this.lineById = new Map();
    this.lineByName = new Map();
    this.stationMetaByLine = new Map();
    this.stationMetaGlobal = new Map();
    this.stationLookupCache = new Map();
    this.circularTrainCache = new WeakMap();
    for (const line of this.lines) {
      if (line.id) this.lineById.set(line.id, line);
      if (line.name) this.lineByName.set(line.name, line);
      const lineStations = new Map();
      for (const station of line.stations || []) {
        const key = normalizeStationName(station.name);
        if (key && !lineStations.has(key)) lineStations.set(key, station);
        if (key && !this.stationMetaGlobal.has(key)) this.stationMetaGlobal.set(key, { meta: station, line });
      }
      // 駅マスタがない路線だけ、列車停車駅から補完索引を作る。
      if (!lineStations.size) {
        for (const dir of line.directions || []) {
          for (const train of dir.trains || []) {
            for (const stop of train.stops || []) {
              if (stop.lineName && stop.lineName !== line.name) continue;
              const key = normalizeStationName(stop.name);
              if (key && !lineStations.has(key)) lineStations.set(key, stop);
              if (key && !this.stationMetaGlobal.has(key)) this.stationMetaGlobal.set(key, { meta: stop, line });
            }
          }
        }
      }
      this.stationMetaByLine.set(line.id || line.name, lineStations);
    }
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
    this.prevBaseScenery = null;
    this.currentScenery = "urban";
    this.nextScenery = "urban";
    this.currStationInTunnel = false;
    this.nextStationInTunnel = false;
    this.electrified = true;
    this.earliestDepartSec = 0;
    this.segmentPassStations = [];
    this.currentPassingStationName = null;
    this.activeLoopCount = 0;
    this.activeServiceDayOffset = 0;
    this.activeServiceStartSec = null;
    this.alightedTrainInfo = null;
    this.serviceYearIndex = 0;
    this.serviceDayOfYear = 0;
    this.temporaryOperatingDayCache = new Map();
    this.vehicleTypeByName = new Map(
      (timetableData._generatorConfig?.trainTypes || [])
        .filter((type) => type?.name && VALID_VEHICLE_TYPES.has(type.vehicleType))
        .map((type) => [type.name, type.vehicleType])
    );
  }

  setServiceDate(yearIndex, dayOfYear, resetSchedule = false) {
    this.serviceYearIndex = Math.max(0, Math.floor(Number(yearIndex) || 0));
    this.serviceDayOfYear = Math.max(0, Math.min(364, Math.floor(Number(dayOfYear) || 0)));
    if (resetSchedule) this.temporaryOperatingDayCache.clear();
  }

  isTemporaryTrainOperating(train, daysAhead = 0) {
    if (!train?.isTemporary) return true;
    const rawRate = Number(train.temporaryOperatingDayRate ?? 10);
    const rate = Number.isFinite(rawRate) ? Math.max(0, Math.min(100, rawRate)) : 10;
    if (rate <= 0) return false;
    if (rate >= 100) return true;

    const absoluteDay = this.serviceYearIndex * 365 + this.serviceDayOfYear + Math.max(0, Math.floor(Number(daysAhead) || 0));
    const yearIndex = Math.floor(absoluteDay / 365);
    const dayOfYear = absoluteDay % 365;
    // 同じ種別の臨時列車でも運転日を個別に抽選する。
    // これにより時刻表に登録された最大本数の中から、日ごとに異なる本数・列車が選ばれる。
    const trainKey = String(
      train.id ||
      `${train.temporaryTypeId || train.generatorTypeId || train.type || "temporary"}|${train.origin || ""}|${train.destination || ""}|${train.stops?.[0]?.departure || ""}`
    );
    const cacheKey = `${yearIndex}|${trainKey}|${rate}`;

    if (!this.temporaryOperatingDayCache.has(cacheKey)) {
      const candidates = Array.from({ length: 365 }, (_, index) => index);
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      const operatingDayCount = Math.round(365 * rate / 100);
      this.temporaryOperatingDayCache.set(cacheKey, new Set(candidates.slice(0, operatingDayCount)));
    }

    return this.temporaryOperatingDayCache.get(cacheKey).has(dayOfYear);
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
    this.prevBaseScenery = null;
    this.currentScenery = "urban";
    this.nextScenery = "urban";
    this.currStationInTunnel = false;
    this.nextStationInTunnel = false;
    this.electrified = true;
    this.earliestDepartSec = 0;
    this.segmentPassStations = [];
    this.currentPassingStationName = null;
    this.activeLoopCount = 0;
    this.activeServiceDayOffset = 0;
    this.activeServiceStartSec = null;
    this.alightedTrainInfo = null;
  }

  isSameStation(a, b) {
    return normalizeStationName(a) === normalizeStationName(b);
  }

  getVehicleConditionProfile(train = this.activeTrain, stop = train?.stops?.[this.stopIndex]) {
    const typeName = stop?.type || train?.type || "";
    const lineName = stop?.lineName || this.activeLine?.name || "";
    let vehicleType = stop?.vehicleType;
    if (!VALID_VEHICLE_TYPES.has(vehicleType)) vehicleType = this.vehicleTypeByName.get(typeName);
    if (!VALID_VEHICLE_TYPES.has(vehicleType) && stop?.type && stop.type !== train?.type) {
      vehicleType = this.inferVehicleType(typeName, lineName);
    }
    if (!VALID_VEHICLE_TYPES.has(vehicleType)) vehicleType = train?.vehicleType;
    if (!VALID_VEHICLE_TYPES.has(vehicleType)) vehicleType = this.inferVehicleType(typeName, lineName);
    return { vehicleType, ...VEHICLE_CONDITION_PROFILES[vehicleType] };
  }

  inferVehicleType(typeName = "", lineName = "") {
    const name = `${typeName} ${lineName}`;
    if (/新幹線|はやぶさ|はやて|やまびこ|こまち|つばさ|とき|たにがわ|かがやき|はくたか|あさま|つるぎ|のぞみ|ひかり|こだま/.test(name)) return "shinkansen";
    if (/寝台|夜行/.test(name)) return "sleeper";
    if (/観光|リゾート|ビュー|ものがたり/.test(name)) return "sightseeing";
    if (/特急|急行/.test(name)) return "limited_express";
    if (/通勤|快速/.test(name)) return "commuter";
    return "regional";
  }

  isCircularTrain(train) {
    // 列車ごとの判定は不変なのでキャッシュし、毎回全停車駅から路線を検索しない。
    if (!train || train.finiteCircularRoute) return false;
    const cached = this.circularTrainCache.get(train);
    if (cached !== undefined) return cached;
    const result = Boolean(train.circular || train.stops?.some((stop) => {
      const line = (stop.lineId && this.lineById.get(stop.lineId)) ||
        (stop.lineName && this.lineByName.get(stop.lineName));
      return line?.circular;
    }));
    this.circularTrainCache.set(train, result);
    return result;
  }

  isFiniteCircularLoop(train) {
    const stops = train?.stops || [];
    return Boolean(
      train?.finiteCircularRoute &&
      stops.length >= 3 &&
      this.isSameStation(stops[0]?.name, stops[stops.length - 1]?.name)
    );
  }

  getFiniteCircularLapCount(train) {
    return Math.max(1, Math.floor(Number(train?.circularLaps) || 1));
  }

  getNextStopIndex(train, index) {
    if (!train?.stops?.length) return -1;
    if (index + 1 < train.stops.length) return index + 1;
    if (
      this.isFiniteCircularLoop(train) &&
      (this.activeLoopCount || 0) < this.getFiniteCircularLapCount(train)
    ) {
      // 周回終端の始発駅は停車駅配列の末尾にあるため、
      // 次周回では先頭駅を重複させず2駅目へ進む。
      return 1;
    }
    return this.isCircularTrain(train) ? 0 : -1;
  }

  getNextStop(train, index) {
    const nextIndex = this.getNextStopIndex(train, index);
    return nextIndex < 0 ? null : train.stops[nextIndex];
  }

  getPreviousStop(train, index) {
    if (!train?.stops?.length) return null;
    if (
      index === 1 &&
      this.isFiniteCircularLoop(train) &&
      (this.activeLoopCount || 0) > 0
    ) {
      return train.stops[train.stops.length - 1];
    }
    if (index > 0) return train.stops[index - 1];
    return this.isCircularTrain(train) ? train.stops[train.stops.length - 1] : null;
  }

  getSegmentDistance(train, fromIndex, toIndex) {
    const stops = train.stops;
    const from = stops[fromIndex];
    const to = stops[toIndex];
    if (toIndex > fromIndex) return Math.abs(to.distance - from.distance);
    if (
      this.isFiniteCircularLoop(train) &&
      fromIndex === stops.length - 1 &&
      toIndex === 1
    ) {
      return Math.max(
        0.1,
        Number(to.distance || 0) - Number(stops[0]?.distance || 0)
      );
    }
    if (toIndex === 0 && this.isCircularTrain(train)) {
      const line = this.lines.find((item) => item.id === from.lineId || item.name === from.lineName);
      const circumference = Number(train.loopDistance || line?.loopDistance);
      if (circumference > 0) return Math.max(0.1, circumference - from.distance + to.distance);
      const previous = stops[Math.max(0, fromIndex - 1)];
      return previous ? Math.abs(from.distance - previous.distance) : 1;
    }
    return 0;
  }

  getLoopDurationSeconds(train) {
    const configured = Number(train?.loopDurationSeconds);
    if (configured > 0) return configured;
    const line = this.lines.find((item) => item.id === train?.stops?.[0]?.lineId || item.name === train?.stops?.[0]?.lineName);
    return Number(line?.loopDurationSeconds) > 0 ? Number(line.loopDurationSeconds) : 3600;
  }

  getScheduledStopTime(train, stopIndex, field, fromIndex = this.stopIndex) {
    const stop = train.stops[stopIndex];
    const timeValue = stop?.[field] || (field === "arrival" ? stop?.departure : "00:00:00");
    let base = parseTimeToSeconds(timeValue);
    if (this.activeServiceStartSec !== null && base < this.activeServiceStartSec) {
      base += SECONDS_PER_DAY;
    }
    if (this.isFiniteCircularLoop(train)) {
      return base +
        this.activeServiceDayOffset +
        (this.activeLoopCount || 0) * this.getLoopDurationSeconds(train);
    }
    if (!this.isCircularTrain(train)) return base + this.activeServiceDayOffset;
    const wrapped = stopIndex <= fromIndex;
    const loops = (this.activeLoopCount || 0) + (wrapped ? 1 : 0);
    return base + this.activeServiceDayOffset + loops * this.getLoopDurationSeconds(train);
  }

  findStationMeta(stationName, preferredLineId, preferredLineName) {
    const norm = normalizeStationName(stationName);
    if (!norm) return null;
    const preferredLine = (preferredLineId && this.lineById.get(preferredLineId)) ||
      (preferredLineName && this.lineByName.get(preferredLineName));
    const cacheKey = `${preferredLine?.id || preferredLine?.name || ""}|${norm}`;
    if (this.stationLookupCache.has(cacheKey)) return this.stationLookupCache.get(cacheKey);
    const preferredStations = preferredLine
      ? this.stationMetaByLine.get(preferredLine.id || preferredLine.name)
      : null;
    const result = (preferredStations?.has(norm)
      ? { meta: preferredStations.get(norm), line: preferredLine }
      : null) || this.stationMetaGlobal.get(norm) || null;
    this.stationLookupCache.set(cacheKey, result);
    return result;
  }

  getLineStations(lineId, lineName) {
    const line = this.lines.find((l) => l.id === lineId || l.name === lineName);
    if (!line) return [];
    if (Array.isArray(line.stations) && line.stations.length > 0) {
      return line.stations;
    }
    const map = new Map();
    line.directions.forEach((d) => {
      (d.trains || []).forEach((t) => {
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

    const resolveLine = (lineId, lineName, fallbackName = "") => {
      const line = this.lines.find((item) =>
        (lineId && item.id === lineId) ||
        (lineName && item.name === lineName) ||
        (!lineId && !lineName && fallbackName && item.name === fallbackName)
      ) || null;
      return {
        line,
        id: line?.id || lineId || null,
        name: line?.name || lineName || fallbackName || ""
      };
    };

    const startLine = resolveLine(
      currStop.lineId,
      currStop.lineName,
      this.activeLine?.name
    );
    const endLine = resolveLine(
      nextStop.lineId,
      nextStop.lineName,
      startLine.name
    );
    const startStations = this.getLineStations(startLine.id, startLine.name);
    if (!startStations.length) return [];

    const startIndex = startStations.findIndex((station) =>
      this.isSameStation(station.name, currStop.name)
    );
    if (startIndex < 0) return [];

    const getDistance = (station) => {
      const value = Number(station?.distance);
      return Number.isFinite(value) ? value : null;
    };
    const distanceBetween = (stations, fromIndex, toIndex) => {
      const fromDistance = getDistance(stations[fromIndex]);
      const toDistance = getDistance(stations[toIndex]);
      return fromDistance !== null && toDistance !== null
        ? Math.abs(toDistance - fromDistance)
        : Math.abs(toIndex - fromIndex);
    };
    const clampProgress = (value) => Math.max(0, Math.min(1, value));
    const createPassingStation = (station, nextStation, lineInfo, progress, nextProgress, fallbackSpeed) => ({
      name: station.name,
      progress: clampProgress(progress),
      nextProgress: clampProgress(nextProgress),
      lineId: lineInfo.id,
      lineName: lineInfo.name,
      maxSpeed: Number(station.maxSpeed) > 0
        ? Number(station.maxSpeed)
        : (Number(fallbackSpeed) || 100),
      scenery: station.stationAroundOnly
        ? (station.stationAroundScenery || station.scenery)
        : station.scenery,
      baseScenery: station.scenery || "urban",
      tunnelRatio: station.tunnelRatio ?? null,
      stationAroundOnly: Boolean(station.stationAroundOnly),
      stationAroundScenery: station.stationAroundScenery || "mid_urban",
      stationInTunnel: Boolean(station.stationInTunnel),
      triggered: false
    });

    const isSameLine = startLine.id && endLine.id
      ? startLine.id === endLine.id
      : startLine.name === endLine.name;

    // 同一路線内の区間は従来どおり、その路線の駅順で通過駅を求める。
    if (isSameLine) {
      const endIndex = startStations.findIndex((station) =>
        this.isSameStation(station.name, nextStop.name)
      );
      if (endIndex < 0 || Math.abs(startIndex - endIndex) <= 1) return [];

      const step = startIndex < endIndex ? 1 : -1;
      const totalSpan = distanceBetween(startStations, startIndex, endIndex);
      const progressAt = (index) => totalSpan > 0
        ? distanceBetween(startStations, startIndex, index) / totalSpan
        : Math.abs(index - startIndex) / Math.abs(endIndex - startIndex);

      const list = [];
      for (let index = startIndex + step; index !== endIndex; index += step) {
        const station = startStations[index];
        const followingStation = startStations[index + step] || startStations[endIndex];
        list.push(createPassingStation(
          station,
          followingStation,
          startLine,
          progressAt(index),
          progressAt(index + step === endIndex ? endIndex : index + step),
          currStop.maxSpeed
        ));
      }
      return list;
    }

    // 直通運転で路線が切り替わる区間は、両路線の共通駅を境界にして
    // 「乗車元路線の駅列」と「直通先路線の駅列」を連結する。
    const endStations = this.getLineStations(endLine.id, endLine.name);
    if (!endStations.length) return [];
    const endIndex = endStations.findIndex((station) =>
      this.isSameStation(station.name, nextStop.name)
    );
    if (endIndex < 0) return [];

    // 路線ごとに駅配列の並び順・distanceの基準が異なるため、
    // 乗車全体のdistance増減から両路線の進行方向を決めない。
    // 始点・終点の両方へつながる共通駅を探し、実際の駅配列上で
    // それぞれの区間距離が最短になる接続点を選ぶ。
    let junctionStartIndex = -1;
    let junctionEndIndex = -1;
    let bestJunctionDistance = Infinity;

    for (let index = 0; index < startStations.length; index++) {
      if (index === startIndex) continue;
      const candidate = startStations[index];
      const matchingEndIndex = endStations.findIndex((station) =>
        this.isSameStation(station.name, candidate.name)
      );
      if (matchingEndIndex < 0 || matchingEndIndex === endIndex) continue;

      const firstDistance = distanceBetween(startStations, startIndex, index);
      const secondDistance = distanceBetween(endStations, matchingEndIndex, endIndex);
      const totalDistance = firstDistance + secondDistance;
      if (totalDistance < bestJunctionDistance) {
        bestJunctionDistance = totalDistance;
        junctionStartIndex = index;
        junctionEndIndex = matchingEndIndex;
      }
    }

    if (junctionStartIndex < 0 || junctionEndIndex < 0) return [];

    const firstSpan = distanceBetween(startStations, startIndex, junctionStartIndex);
    const secondSpan = distanceBetween(endStations, junctionEndIndex, endIndex);
    const totalSpan = firstSpan + secondSpan;
    if (!(totalSpan > 0)) return [];

    const list = [];
    const addLinePart = (stations, fromIndex, toIndex, lineInfo, offsetDistance, fallbackSpeed) => {
      const partStep = fromIndex < toIndex ? 1 : -1;
      const partStartDistance = getDistance(stations[fromIndex]);
      const progressAt = (index) => {
        const currentDistance = getDistance(stations[index]);
        const localDistance = partStartDistance !== null && currentDistance !== null
          ? Math.abs(currentDistance - partStartDistance)
          : Math.abs(index - fromIndex);
        return (offsetDistance + localDistance) / totalSpan;
      };

      for (let index = fromIndex + partStep; index !== toIndex; index += partStep) {
        const station = stations[index];
        const followingStation = stations[index + partStep] || stations[toIndex];
        list.push(createPassingStation(
          station,
          followingStation,
          lineInfo,
          progressAt(index),
          progressAt(index + partStep === toIndex ? toIndex : index + partStep),
          fallbackSpeed
        ));
      }
    };

    // 乗車元路線側の通過駅
    addLinePart(
      startStations,
      startIndex,
      junctionStartIndex,
      startLine,
      0,
      currStop.maxSpeed
    );

    // 路線境界の共通駅も列車は停車しないため、通過駅として一度だけ追加する。
    const junctionStation = startStations[junctionStartIndex];
    const junctionProgress = firstSpan / totalSpan;
    const endStep = junctionEndIndex < endIndex ? 1 : -1;
    const endFollowingIndex = junctionEndIndex + endStep;
    const endFollowingStation = endStations[endFollowingIndex] || endStations[endIndex];
    list.push(createPassingStation(
      junctionStation,
      endFollowingStation,
      startLine,
      junctionProgress,
      (firstSpan + distanceBetween(endStations, junctionEndIndex, endFollowingIndex >= 0 && endFollowingIndex < endStations.length ? endFollowingIndex : endIndex)) / totalSpan,
      currStop.maxSpeed || nextStop.maxSpeed
    ));

    // 直通先路線側の通過駅
    addLinePart(
      endStations,
      junctionEndIndex,
      endIndex,
      endLine,
      firstSpan,
      nextStop.maxSpeed || currStop.maxSpeed
    );

    return list;
  }

  getArrivalJitterSeconds(train, stop) {
    const key = `${train?.id || ""}_${stop?.name || ""}_${stop?.departure || ""}`;
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) | 0;
    }
    return (Math.abs(hash) % 7) - 3;
  }

  getStopTiming(train, stop) {
    const depSec = parseTimeToSeconds(stop.departure);
    const hasArrival = Boolean(stop.arrival);
    const rawArrSec = hasArrival ? parseTimeToSeconds(stop.arrival) : depSec - 180;
    const jitter = hasArrival ? this.getArrivalJitterSeconds(train, stop) : 0;
    let stopSec = rawArrSec + jitter;
    if (depSec - stopSec < 10) {
      stopSec = Math.min(stopSec, depSec - 8);
    }
    const approachStartSec = stopSec - STATION_APPROACH_DURATION_SEC;
    const departEndSec = depSec + STATION_DEPART_DURATION_SEC;

    const dwellDuration = Math.max(1, depSec - stopSec);
    const doorOpenStartSec = stopSec + Math.min(0.8, dwellDuration * 0.1);
    const doorCloseStartSec = dwellDuration >= 12
      ? depSec - 3.2
      : stopSec + dwellDuration * 0.65;

    return {
      hasArrival,
      rawArrSec,
      stopSec,
      approachStartSec,
      depSec,
      departEndSec,
      doorOpenStartSec,
      doorCloseStartSec
    };
  }

  getDailyStopTiming(train, stop, gameTimeSeconds) {
    const timing = this.getStopTiming(train, stop);
    const currentDayStart = Math.floor(gameTimeSeconds / SECONDS_PER_DAY) * SECONDS_PER_DAY;
    let serviceDayOffset = currentDayStart;
    if (currentDayStart + timing.depSec < gameTimeSeconds) {
      serviceDayOffset += SECONDS_PER_DAY;
    }
    const shifted = { ...timing, serviceDayOffset };
    for (const key of ["rawArrSec", "stopSec", "approachStartSec", "depSec", "departEndSec", "doorOpenStartSec", "doorCloseStartSec"]) {
      shifted[key] += serviceDayOffset;
    }
    return shifted;
  }

  getStopEntrySeconds(stop) {
    const depSec = parseTimeToSeconds(stop.departure);
    if (stop.arrival) {
      return parseTimeToSeconds(stop.arrival);
    }
    return depSec - 180;
  }

  trainRunsOnTargetLineFromCurrentStation(train, srcLine, targetLine) {
    const idx = train.stops.findIndex(
      (st) => this.isSameStation(st.name, this.currentStation) && st.departure !== null
    );
    if (idx === -1) {
      return false;
    }
    const currStop = train.stops[idx];
    const nextStop = train.stops[idx + 1] ||
      ((train.circular || srcLine.circular || targetLine.circular) ? train.stops[0] : null);
    if (!nextStop) {
      return false;
    }
    if (!currStop.lineName && !nextStop.lineName) {
      return srcLine.id === targetLine.id;
    }
    const runsInTarget =
      currStop.lineName === targetLine.name ||
      nextStop.lineName === targetLine.name;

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
    if (dirName.includes("内回り")) return "up";
    if (dirName.includes("外回り")) return "down";
    if (dirName.includes("下り")) return "down";
    if (dirName.includes("上り")) return "up";
    return "unknown";
  }

  getDirectionDisplayName(dir, stationName = this.currentStation) {
    if (!dir) return "";
    const labels = dir.stationLabels;
    if (labels && stationName) {
      if (Object.prototype.hasOwnProperty.call(labels, stationName)) {
        return labels[stationName];
      }
      const normTarget = normalizeStationName(stationName);
      for (const [key, val] of Object.entries(labels)) {
        if (normalizeStationName(key) === normTarget) {
          return val;
        }
      }
    }
    return dir.name;
  }

  getAvailableLinesAtCurrentStation() {
    return this.lines.filter((line) =>
      this.getLineStations(line.id, line.name).some((station) =>
        this.isSameStation(station.name, this.currentStation)
      )
    );
  }

  getAvailableDirections(lineId) {
    const targetLine = this.lines.find((l) => l.id === lineId);
    if (!targetLine) {
      return [];
    }

    const lineStations = this.getLineStations(targetLine.id, targetLine.name);
    const stIdx = lineStations.findIndex((s) =>
      this.isSameStation(s.name, this.currentStation)
    );
    if (stIdx === -1) return [];
    const isFirstStation = lineStations.length >= 2 && stIdx === 0;
    const isLastStation = lineStations.length >= 2 && stIdx === lineStations.length - 1;

    return targetLine.directions
      .filter((dir) => {
        const displayName = this.getDirectionDisplayName(dir);
        let dirOrient = dir.orientation || this.inferDirectionLabelOrientation(dir.name);
        if (dirOrient === "unknown") {
          dirOrient = this.inferDirectionLabelOrientation(displayName);
        }

        if (!targetLine.circular && isFirstStation && dirOrient === "up") {
          return false;
        }
        if (!targetLine.circular && isLastStation && dirOrient === "down") {
          return false;
        }
        return true;
      })
      .map((dir) => ({
        id: dir.id,
        name: this.getDirectionDisplayName(dir)
      }));
  }

  collectTrainsForLineAndDirection(lineId, directionId) {
    const targetLine = this.lines.find((l) => l.id === lineId);
    const targetDir = targetLine?.directions.find((d) => d.id === directionId);
    if (!targetLine || !targetDir) {
      return [];
    }

    const collected = [];
    const seenTrainKeys = new Set();

    (targetDir.trains || []).forEach((train) => {
      if (!this.trainRunsOnTargetLineFromCurrentStation(train, targetLine, targetLine)) {
        return;
      }
      const key = `${train.id}_${train.stops[0]?.departure || ""}`;
      if (!seenTrainKeys.has(key)) {
        seenTrainKeys.add(key);
        collected.push({ line: targetLine, direction: targetDir, train });
      }
    });

    const targetOrient = this.inferDirectionLabelOrientation(targetDir.name);
    this.lines.forEach((srcLine) => {
      if (srcLine.id === targetLine.id) return;
      srcLine.directions.forEach((srcDir) => {
        (srcDir.trains || []).forEach((train) => {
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

  isJustAlightedTrain(train, timing) {
    const info = this.alightedTrainInfo;
    if (!info || info.trainId !== train?.id) return false;
    if (!this.isSameStation(info.stationName, this.currentStation)) return false;
    if (info.depSec === null) return true;
    return Math.abs(timing.depSec - info.depSec) <= 30;
  }

  hasAlightedTrainStillAtStation(gameTimeSeconds) {
    const info = this.alightedTrainInfo;
    if (!info || !this.isSameStation(info.stationName, this.currentStation)) return false;
    return info.depSec === null || gameTimeSeconds <= info.depSec;
  }

  getDepartures(lineId, directionId, gameTimeSeconds) {
    const entries = this.collectTrainsForLineAndDirection(lineId, directionId);
    const suppressApproaching = this.hasAlightedTrainStillAtStation(gameTimeSeconds);
    const maxHorizonSeconds = gameTimeSeconds + SECONDS_PER_DAY;

    return entries
      .flatMap(({ line, direction, train }) => {
        const matchingIndexes = train.stops
          .map((stop, index) => ({ stop, index }))
          .filter(({ stop, index }) =>
            this.isSameStation(stop.name, this.currentStation) &&
            stop.departure !== null &&
            !(train.finiteCircularRoute &&
              index === train.stops.length - 1 &&
              this.isSameStation(stop.name, train.origin || train.stops[0]?.name))
          )
          .map(({ index }) => index);
        return matchingIndexes.map((idx) => {
        const stop = train.stops[idx];
        const timing = this.getDailyStopTiming(train, stop, gameTimeSeconds);
        const departureServiceDay = Math.floor(timing.depSec / SECONDS_PER_DAY);
        const currentServiceDay = Math.floor(gameTimeSeconds / SECONDS_PER_DAY);
        const daysAhead = Math.max(0, departureServiceDay - currentServiceDay);
        if (!this.isTemporaryTrainOperating(train, daysAhead)) return null;

        // 現在時刻より前に発車済みの列車、および24時間後より先の列車は除外
        if (timing.depSec < gameTimeSeconds || timing.depSec > maxHorizonSeconds) {
          return null;
        }

        const trainStops = Array.isArray(train.stops) ? train.stops : [];
        const originName = train.origin || trainStops[0]?.name || "";
        const lastStopName = trainStops[trainStops.length - 1]?.name || "";
        const isFiniteCircularRoute = Boolean(train.finiteCircularRoute);
        const isCircularRoute = Boolean(
          train.circular || isFiniteCircularRoute || this.isCircularTrain(train)
        );
        const returnsToOrigin = Boolean(
          originName &&
          (this.isSameStation(train.destination, originName) ||
            this.isSameStation(lastStopName, originName))
        );
        // 一周したかどうかは周回数メタデータだけでなく、
        // 実際の停車駅列が始発駅へ戻っているかで判定する。
        // multi_lap_to_dest の一周未満運転を誤って環状運転表示にしない。
        const hasFullLap = Boolean(isCircularRoute && returnsToOrigin);

        // 発車標には、現在駅から次の一周分だけを表示する。
        // 終点に始発駅が重複している形式では、その重複分を周回駅数から除外する。
        const declaredLapStopCount = Math.max(0, Number(train.circularLapStationCount) || 0);
        const cycleStopCount = hasFullLap
          ? (returnsToOrigin
              ? Math.min(trainStops.length - 1, declaredLapStopCount || trainStops.length - 1)
              : trainStops.length)
          : 0;
        const isRepeatedTerminalStop = Boolean(
          isFiniteCircularRoute &&
          returnsToOrigin &&
          idx >= cycleStopCount
        );
        const remainingStops = hasFullLap && cycleStopCount > 1
          ? (isRepeatedTerminalStop
              ? []
              : Array.from({ length: cycleStopCount - 1 }, (_, offset) =>
                  trainStops[(idx % cycleStopCount + offset + 1) % cycleStopCount]?.name
                ).filter(Boolean))
          : trainStops.slice(idx + 1).map((s) => s.name);

        const rawDestination = String(train.destination || "");
        const circularDestination = !rawDestination || /^環状運転/.test(rawDestination)
          ? originName
          : rawDestination;
        const destinationLabel = hasFullLap
          ? `環状運転（${circularDestination || "環状線"}行き）`
          : `${train.origin ? `(${train.origin}始発)` : ""}${rawDestination}行き`;

        const justAlighted = this.isJustAlightedTrain(train, timing);
        let boardState = "before_arrival";
        if (justAlighted || gameTimeSeconds >= timing.stopSec) {
          boardState = "at_platform";
        } else if (gameTimeSeconds >= timing.approachStartSec && !suppressApproaching) {
          boardState = "approaching";
        }

        return {
          line,
          direction,
          train,
          stop,
          stopIndex: idx,
          departure: stop.departure,
          departureDisplay: timing.depSec >= (Math.floor(gameTimeSeconds / SECONDS_PER_DAY) + 1) * SECONDS_PER_DAY
            ? `翌日 ${stop.departure}`
            : stop.departure,
          platform: stop.platform || "-",
          depSeconds: timing.depSec,
          entrySeconds: timing.stopSec,
          timing,
          remainingStops,
          destinationLabel,
          boardState,
          justAlighted,
          available: boardState === "at_platform"
        };
        }).filter((item) => item !== null);
      })
      .flat()
      .sort((a, b) => a.depSeconds - b.depSeconds);
  }

  getStationTrainVisualState(gameTimeSeconds, selectedLineId, selectedDirId) {
    if (this.mode !== "station" || !selectedLineId || !selectedDirId) {
      return { visible: false };
    }
    const deps = this.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds);
    if (deps.length === 0) {
      return { visible: false };
    }

    const activeItem =
      deps.find((d) => d.justAlighted && gameTimeSeconds <= d.timing.departEndSec) ||
      deps.find(
        (d) =>
          d.boardState !== "before_arrival" &&
          gameTimeSeconds >= d.timing.approachStartSec &&
          gameTimeSeconds <= d.timing.departEndSec
      );
    if (!activeItem) {
      return { visible: false };
    }

    const { train, stop, line, timing, justAlighted } = activeItem;
    const displayLineName = stop.lineName || line.name;
    const lineColor = getLineThemeColor(displayLineName);

    let phase = "stopped";
    let positionRatio = 0;
    let doorOpenRatio = 0;

    if (!justAlighted && gameTimeSeconds < timing.stopSec) {
      phase = "approaching";
      const rem = Math.max(0, timing.stopSec - gameTimeSeconds);
      const u = Math.min(1, rem / STATION_APPROACH_DURATION_SEC);
      positionRatio = -(u * u);
      doorOpenRatio = 0;
    } else if (gameTimeSeconds <= timing.depSec) {
      phase = "stopped";
      positionRatio = 0;
      const openStart = justAlighted ? Math.min(timing.doorOpenStartSec, timing.rawArrSec) : timing.doorOpenStartSec;
      if (gameTimeSeconds < openStart) {
        doorOpenRatio = 0;
      } else if (gameTimeSeconds < openStart + 1.2) {
        doorOpenRatio = (gameTimeSeconds - openStart) / 1.2;
      } else if (gameTimeSeconds < timing.doorCloseStartSec) {
        doorOpenRatio = 1;
      } else if (gameTimeSeconds < timing.doorCloseStartSec + 1.5) {
        doorOpenRatio = 1 - (gameTimeSeconds - timing.doorCloseStartSec) / 1.5;
      } else {
        doorOpenRatio = 0;
      }
    } else {
      phase = "departing";
      const elapsed = Math.max(0, gameTimeSeconds - timing.depSec);
      const v = Math.min(1, elapsed / STATION_DEPART_DURATION_SEC);
      positionRatio = v * v;
      doorOpenRatio = 0;
    }

    return {
      visible: true,
      phase,
      positionRatio,
      doorOpenRatio: Math.max(0, Math.min(1, doorOpenRatio)),
      lineColor,
      trainType: train.type,
      destination: train.destination,
      departure: stop.departure,
      vehicleType: this.getVehicleConditionProfile(train, stop).vehicleType
    };
  }

  syncEnvironmentFromStops(currStop, nextStop, prevStop = null) {
    const currFound = this.findStationMeta(currStop.name, currStop.lineId, currStop.lineName);
    const currMeta = currFound?.meta || currStop;
    const nextFound = nextStop ? this.findStationMeta(nextStop.name, nextStop.lineId, nextStop.lineName) : null;
    const nextMeta = nextFound?.meta || nextStop;
    const prevFound = prevStop ? this.findStationMeta(prevStop.name, prevStop.lineId, prevStop.lineName) : null;
    const prevMeta = prevFound?.meta || prevStop;

    this.prevBaseScenery = prevMeta ? (prevMeta.scenery || prevStop.scenery || null) : null;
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

  boardTrain(lineId, directionId, trainId, gameTimeSeconds, requestedStopIndex = null) {
    const entries = this.collectTrainsForLineAndDirection(lineId, directionId);
    const matched = entries.find((e) => e.train.id === trainId);
    if (!matched) {
      return null;
    }
    const { line, direction: dir, train } = matched;
    const idx = Number.isInteger(requestedStopIndex)
      ? requestedStopIndex
      : train.stops.findIndex((s) => this.isSameStation(s.name, this.currentStation) && s.departure !== null);
    if (idx < 0 || idx >= train.stops.length || !this.isSameStation(train.stops[idx].name, this.currentStation) || train.stops[idx].departure === null) {
      return null;
    }
    const nextIndex = this.getNextStopIndex(train, idx);
    if (nextIndex < 0) return null;
    const stop = train.stops[idx];
    const prevStop = this.getPreviousStop(train, idx);
    const timing = this.getDailyStopTiming(train, stop, gameTimeSeconds);
    if (gameTimeSeconds < timing.stopSec || gameTimeSeconds > timing.depSec) {
      return null;
    }
    this.activeLine = line;
    this.activeDirection = dir;
    this.activeTrain = train;
    this.stopIndex = idx;
    this.activeLoopCount = 0;
    this.activeServiceDayOffset = timing.serviceDayOffset;
    this.activeServiceStartSec = parseTimeToSeconds(stop.departure);
    this.alightedTrainInfo = null;
    this.mode = "dwelling";
    this.currentSpeed = 0;
    this.earliestDepartSec = timing.depSec;
    const nextStop = train.stops[nextIndex];
    this.syncEnvironmentFromStops(stop, nextStop, prevStop);
    this.segmentPassStations = nextIndex <= idx
      ? []
      : this.computePassStationsBetween(stop, nextStop);
    this.currentPassingStationName = null;
    this.segmentTotalDistance = this.getSegmentDistance(train, idx, nextIndex);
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
    const prevStop = this.getPreviousStop(this.activeTrain, this.stopIndex);
    const nextIndex = this.getNextStopIndex(this.activeTrain, this.stopIndex);
    if (nextIndex < 0) return;
    const nextStop = this.activeTrain.stops[nextIndex];
    const isFiniteLoopBoundary = Boolean(
      this.isFiniteCircularLoop(this.activeTrain) &&
      this.stopIndex === this.activeTrain.stops.length - 1 &&
      (this.activeLoopCount || 0) < this.getFiniteCircularLapCount(this.activeTrain)
    );
    const scheduledDep = currStop.departure && !isFiniteLoopBoundary
      ? this.getScheduledStopTime(this.activeTrain, this.stopIndex, "departure")
      : gameTimeSeconds + 15;
    this.earliestDepartSec = Math.max(scheduledDep, gameTimeSeconds + 15);
    this.syncEnvironmentFromStops(currStop, nextStop, prevStop);
    this.segmentPassStations = nextIndex <= this.stopIndex
      ? []
      : this.computePassStationsBetween(currStop, nextStop);
    this.currentPassingStationName = null;
    this.segmentTotalDistance = this.getSegmentDistance(this.activeTrain, this.stopIndex, nextIndex);
    this.remainingDistance = this.segmentTotalDistance;
    this.mode = "dwelling";
  }

  alightTrain() {
    if (!this.activeTrain) {
      return;
    }
    const stop = this.activeTrain.stops[this.stopIndex];
    const depSec = stop?.departure
      ? this.getScheduledStopTime(this.activeTrain, this.stopIndex, "departure")
      : null;
    this.alightedTrainInfo = {
      trainId: this.activeTrain.id,
      stationName: stop.name,
      depSec
    };
    this.currentStation = stop.name;
    this.activeLine = null;
    this.activeDirection = null;
    this.activeTrain = null;
    this.activeLoopCount = 0;
    this.activeServiceDayOffset = 0;
    this.activeServiceStartSec = null;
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
      const nextIndex = this.getNextStopIndex(this.activeTrain, this.stopIndex);
      if (nextIndex < 0) return null;
      return this.getScheduledStopTime(this.activeTrain, nextIndex, "arrival");
    }
    if (this.mode === "station" && selectedLineId && selectedDirId) {
      const list = this.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds);
      const approaching = list.find((d) => d.boardState === "approaching");
      if (approaching) {
        return approaching.timing.stopSec;
      }
      const atPlatform = list.find((d) => d.boardState === "at_platform");
      const nextArrival = list.find((d) => d.boardState === "before_arrival");
      if (atPlatform) {
        const target = Math.max(gameTimeSeconds + 0.5, atPlatform.timing.depSec - 2.5);
        if (target > gameTimeSeconds + 0.2) {
          return target;
        }
        return atPlatform.timing.depSec;
      }
      if (nextArrival) {
        return Math.max(gameTimeSeconds + 1, nextArrival.timing.approachStartSec - 1);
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

  getSegmentSpeedLimitAtProgress(progress = this.getSegmentProgress()) {
    const currStop = this.activeTrain?.stops?.[this.stopIndex];
    let speedLimit = Number(currStop?.maxSpeed) || 100;
    for (const station of this.segmentPassStations || []) {
      if (station.progress <= progress + 1e-6 && Number(station.maxSpeed) > 0) {
        speedLimit = Number(station.maxSpeed);
      }
    }
    return speedLimit;
  }

  getSegmentSpeedCapWithLookahead(progress, decelRate) {
    let speedCap = this.getSegmentSpeedLimitAtProgress(progress);
    for (const station of this.segmentPassStations || []) {
      if (station.progress <= progress || !(Number(station.maxSpeed) > 0) || station.maxSpeed >= speedCap) continue;
      const distanceToLimitKm = Math.max(0, (station.progress - progress) * this.segmentTotalDistance);
      const brakeLimitedSpeed = Math.sqrt(station.maxSpeed ** 2 + 7200 * decelRate * distanceToLimitKm);
      speedCap = Math.min(speedCap, brakeLimitedSpeed);
    }
    return speedCap;
  }

  getStationSignboardInfo(selectedLineId, selectedDirId) {
    if (this.mode === "station") {
      const line = this.lines.find((l) => l.id === selectedLineId) || this.lines[0];
      if (!line) {
        return null;
      }
      const lineStations = this.getLineStations(line.id, line.name);
      const stIdx = lineStations.findIndex((s) => this.isSameStation(s.name, this.currentStation));
      const stationDetails = stIdx >= 0 ? lineStations[stIdx] : null;
      const selectedDir = line.directions.find((d) => d.id === selectedDirId);
      const isReverse = selectedDir
        ? (selectedDir.orientation || this.inferDirectionLabelOrientation(selectedDir.name)) === "up"
        : false;

      let leftName = "";
      let rightName = "";
      if (stIdx !== -1) {
        const rawPrev = stIdx > 0
          ? lineStations[stIdx - 1].name
          : (line.circular ? lineStations[lineStations.length - 1]?.name || "" : "");
        const rawNext = stIdx < lineStations.length - 1
          ? lineStations[stIdx + 1].name
          : (line.circular ? lineStations[0]?.name || "" : "");
        leftName = isReverse ? rawNext : rawPrev;
        rightName = isReverse ? rawPrev : rawNext;
      }
      return {
        visible: true,
        stationName: this.currentStation,
        stationHiragana: getStationHiragana(this.currentStation),
        stationRomaji: getStationRomaji(this.currentStation),
        lineName: line.name,
        lineColor: getLineThemeColor(line.name),
        signCompany: getStationSignCompany(line, stationDetails),
        signboardDesign: stationDetails?.signboardDesign || line.signboardDesign || "",
        signboardColor: stationDetails?.signboardColor || line.signboardColor || "",
        prevName: leftName,
        prevHiragana: leftName ? getStationHiragana(leftName) : "",
        prevRomaji: leftName ? getStationRomaji(leftName) : "",
        nextName: rightName,
        nextHiragana: rightName ? getStationHiragana(rightName) : "",
        nextRomaji: rightName ? getStationRomaji(rightName) : ""
      };
    }

    if ((this.mode === "dwelling" || this.mode === "arrived_choice") && this.activeTrain) {
      const stops = this.activeTrain.stops;
      const curr = stops[this.stopIndex];
      const prev = this.getPreviousStop(this.activeTrain, this.stopIndex);
      const next = this.getNextStop(this.activeTrain, this.stopIndex);

      // 駅名標の会社・デザインは、次駅ではなく現在駅の所属区間で判定する。
      // 直通列車では次駅のlineIdへ表示用路線を切り替えるため、判定用情報を先に保持する。
      const currentSegmentLineId = curr.lineId || this.activeLine.id;
      const currentSegmentLineName = curr.lineName || this.activeLine.name;
      const currentSegmentLine = this.lines.find((line) => line.id === currentSegmentLineId)
        || this.lines.find((line) => line.name === currentSegmentLineName)
        || this.activeLine;
      const currentSegmentStations = this.getLineStations(currentSegmentLineId, currentSegmentLineName);
      const currentSegmentStationIndex = currentSegmentStations.findIndex((station) =>
        this.isSameStation(station.name, curr.name)
      );
      const currentSegmentStationDetails = currentSegmentStationIndex >= 0
        ? currentSegmentStations[currentSegmentStationIndex]
        : curr;

      let displayLineId = currentSegmentLineId;
      let displayLineName = currentSegmentLineName;
      if (next && (next.lineName || next.lineId)) {
        const nextLineName = next.lineName || displayLineName;
        const nextLineId = next.lineId || displayLineId;
        if (nextLineName !== displayLineName) {
          displayLineId = nextLineId;
          displayLineName = nextLineName;
        }
      }

      // 駅名標の隣駅は「列車の次の停車駅」ではなく、現在駅の属する線路上の隣駅から求める。
      // ただし現在駅自体が直通先の路線にも存在する接続駅なら、直通先の駅順へ切り替える。
      let neighborLineId = currentSegmentLineId;
      let neighborLineName = currentSegmentLineName;
      let neighborLine = currentSegmentLine;
      let lineStations = currentSegmentStations;
      let stIdx = currentSegmentStationIndex;

      if (next && (next.lineId || next.lineName)) {
        const nextLineId = next.lineId || currentSegmentLineId;
        const nextLineName = next.lineName || currentSegmentLineName;
        if (nextLineId !== currentSegmentLineId || nextLineName !== currentSegmentLineName) {
          const nextLineStations = this.getLineStations(nextLineId, nextLineName);
          const currentStationOnNextLine = nextLineStations.findIndex((station) =>
            this.isSameStation(station.name, curr.name)
          );
          if (currentStationOnNextLine !== -1) {
            neighborLineId = nextLineId;
            neighborLineName = nextLineName;
            neighborLine = this.lines.find((line) => line.id === nextLineId)
              || this.lines.find((line) => line.name === nextLineName)
              || neighborLine;
            lineStations = nextLineStations;
            stIdx = currentStationOnNextLine;
          }
        }
      }

      const stationDetails = stIdx >= 0 ? lineStations[stIdx] : curr;
      const isCircularLine = Boolean(neighborLine?.circular);

      let isReverse = false;
      if (stIdx !== -1) {
        const nextIdx = next
          ? lineStations.findIndex((station) => this.isSameStation(station.name, next.name))
          : -1;
        const prevIdx = prev
          ? lineStations.findIndex((station) => this.isSameStation(station.name, prev.name))
          : -1;

        if (nextIdx !== -1) {
          const forwardWrap = isCircularLine && stIdx === lineStations.length - 1 && nextIdx === 0;
          const reverseWrap = isCircularLine && stIdx === 0 && nextIdx === lineStations.length - 1;
          isReverse = reverseWrap || (!forwardWrap && nextIdx < stIdx);
        } else if (prevIdx !== -1) {
          const reverseWrap = isCircularLine && stIdx === 0 && prevIdx === lineStations.length - 1;
          const forwardWrap = isCircularLine && stIdx === lineStations.length - 1 && prevIdx === 0;
          isReverse = forwardWrap || (!reverseWrap && prevIdx > stIdx);
        } else {
          const inferredOrientation = this.inferTravelOrientationOnLine(
            this.activeTrain,
            { id: neighborLineId, name: neighborLineName }
          );
          const directionOrientation = this.activeDirection?.orientation
            || this.inferDirectionLabelOrientation(this.activeDirection?.name || "");
          isReverse = inferredOrientation !== "unknown"
            ? inferredOrientation === "up"
            : directionOrientation === "up";
        }
      }

      let leftName = "";
      let rightName = "";
      if (stIdx !== -1) {
        const rawPrev = stIdx > 0
          ? lineStations[stIdx - 1].name
          : (isCircularLine ? lineStations[lineStations.length - 1]?.name || "" : "");
        const rawNext = stIdx < lineStations.length - 1
          ? lineStations[stIdx + 1].name
          : (isCircularLine ? lineStations[0]?.name || "" : "");
        leftName = isReverse ? rawNext : rawPrev;
        rightName = isReverse ? rawPrev : rawNext;
      }
      if (!leftName && prev) leftName = prev.name;
      if (!rightName && next) rightName = next.name;

      let previousLineColor = "";
      const previousLineName = prev?.lineName || (prev?.lineId ? this.lines.find((l) => l.id === prev.lineId)?.name : "") || "";
      const changedLineAtStation = Boolean(prev && previousLineName && displayLineName && previousLineName !== displayLineName);
      if (changedLineAtStation) {
        const oldLineStations = this.getLineStations(prev.lineId, previousLineName);
        const oldIdx = oldLineStations.findIndex((s) => this.isSameStation(s.name, curr.name));
        const prevIdx = oldLineStations.findIndex((s) => this.isSameStation(s.name, prev.name));
        if (oldIdx !== -1 && prevIdx !== -1) {
          const oldSideNeighbor = oldLineStations[oldIdx + (prevIdx < oldIdx ? 1 : -1)];
          if (oldSideNeighbor) {
            if (!leftName) leftName = oldSideNeighbor.name;
            else if (!rightName) rightName = oldSideNeighbor.name;
          }
        }
        previousLineColor = getLineThemeColor(previousLineName);
      }
      const lineColor = getLineThemeColor(displayLineName);

      return {
        visible: true,
        stationName: curr.name,
        stationHiragana: getStationHiragana(curr.name),
        stationRomaji: getStationRomaji(curr.name),
        lineName: displayLineName,
        lineColor,
        previousLineColor,
        signCompany: getStationSignCompany(currentSegmentLine, currentSegmentStationDetails),
        signboardDesign: currentSegmentStationDetails?.signboardDesign || currentSegmentLine?.signboardDesign || "",
        signboardColor: stationDetails?.signboardColor || neighborLine?.signboardColor || "",
        prevName: leftName,
        prevHiragana: leftName ? getStationHiragana(leftName) : "",
        prevRomaji: leftName ? getStationRomaji(leftName) : "",
        nextName: rightName,
        nextHiragana: rightName ? getStationHiragana(rightName) : "",
        nextRomaji: rightName ? getStationRomaji(rightName) : ""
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
        prevScenery: scenery,
        currScenery: scenery,
        nextScenery: scenery,
        currBaseScenery: scenery,
        nextBaseScenery: scenery,
        currTunnelRatio: meta?.tunnelRatio ?? null,
        currStationInTunnel: inTunnel,
        nextStationInTunnel: inTunnel,
        progress: 0,
        segmentTotalDistance: 0,
        traveledDistance: 0,
        remainingDistance: 0,
        electrified: elec,
        passingStation: null
      };
    }

    const p = this.getSegmentProgress();
    const traveledDistance = Math.max(0, this.segmentTotalDistance - this.remainingDistance);
    const remainingDistance = Math.max(0, this.remainingDistance);
    const baseCurr = this.currBaseScenery || this.currentScenery;
    const baseNext = this.nextBaseScenery || this.nextScenery;
    let effectiveCurr = baseCurr;
    let effectiveNext = baseNext;

    if (this.mode === "dwelling" || this.mode === "arrived_choice") {
      if (this.currStationAroundOnly) {
        effectiveCurr = this.currStationAroundScenery;
        effectiveNext = this.currStationAroundScenery;
      }
    } else if (this.mode === "running") {
      const useAbsoluteStationRadius = this.segmentTotalDistance >= STATION_AROUND_RADIUS_KM * 2;
      const nearCurrentStation = useAbsoluteStationRadius
        ? traveledDistance <= STATION_AROUND_RADIUS_KM
        : p < SHORT_SEGMENT_AROUND_RATIO;
      const nearNextStation = useAbsoluteStationRadius
        ? remainingDistance <= STATION_AROUND_RADIUS_KM
        : p > 1 - SHORT_SEGMENT_AROUND_RATIO;
      if (this.currStationAroundOnly && nearCurrentStation) {
        effectiveCurr = this.currStationAroundScenery;
        effectiveNext = baseCurr;
      } else if (this.nextStationAroundOnly && nearNextStation) {
        effectiveCurr = baseCurr;
        effectiveNext = this.nextStationAroundScenery;
      }
    }

    const currStop = this.activeTrain?.stops?.[this.stopIndex];
    const currFound = currStop ? this.findStationMeta(currStop.name, currStop.lineId, currStop.lineName) : null;
    const currTunnelRatio = currStop?.tunnelRatio ?? currFound?.meta?.tunnelRatio ?? null;
    const activeLineName = currStop?.lineName || this.activeLine?.name || "";
    const passingStation = this.segmentPassStations?.find((station) => station.name === this.currentPassingStationName);
    const nearbyAroundOnlyPass = (this.segmentPassStations || []).find((station) =>
      station.stationAroundOnly &&
      Math.abs(traveledDistance - station.progress * this.segmentTotalDistance) <= STATION_AROUND_RADIUS_KM
    );

    return {
      mode: this.mode,
      prevScenery: this.prevBaseScenery,
      currScenery: effectiveCurr,
      nextScenery: effectiveNext,
      currBaseScenery: baseCurr,
      nextBaseScenery: baseNext,
      currTunnelRatio,
      currStationAroundOnly: this.currStationAroundOnly,
      currStationAroundScenery: this.currStationAroundScenery,
      nextStationAroundOnly: this.nextStationAroundOnly,
      nextStationAroundScenery: this.nextStationAroundScenery,
      currStationInTunnel: this.currStationInTunnel,
      nextStationInTunnel: this.nextStationInTunnel,
      progress: p,
      segmentTotalDistance: this.segmentTotalDistance,
      traveledDistance,
      remainingDistance: this.remainingDistance,
      electrified: this.electrified,
      passingStation: this.currentPassingStationName,
      passingStationRomaji: this.currentPassingStationName ? getStationRomaji(this.currentPassingStationName) : "",
      passingStationScenery: nearbyAroundOnlyPass?.stationAroundScenery || passingStation?.scenery || null,
      passingStations: this.segmentPassStations || [],
      activeLineColor: getLineThemeColor(activeLineName)
    };
  }

  update(gameTimeSeconds, gameDeltaSeconds) {
    if (!this.activeTrain || this.mode === "station" || this.mode === "arrived_choice") {
      this.currentSpeed = 0;
      return null;
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const prevStop = this.getPreviousStop(this.activeTrain, this.stopIndex);
    const nextIndex = this.getNextStopIndex(this.activeTrain, this.stopIndex);
    if (nextIndex < 0) return null;
    const nextStop = this.activeTrain.stops[nextIndex];
    const segmentDistance = this.getSegmentDistance(this.activeTrain, this.stopIndex, nextIndex);
    const maxSpeed = currStop.maxSpeed || 100;
    this.segmentTotalDistance = segmentDistance;
    this.syncEnvironmentFromStops(currStop, nextStop, prevStop);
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
    const arrSec = this.getScheduledStopTime(this.activeTrain, nextIndex, "arrival");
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
      const segmentProgress = this.getSegmentProgress();
      const currentSpeedLimit = this.getSegmentSpeedLimitAtProgress(segmentProgress);
      const scheduledCruiseSpeed = this.computeScheduledCruiseSpeed(
        this.remainingDistance,
        remTimeSec,
        currentSpeedLimit,
        accelRate,
        decelRate
      );
      const profileSpeedCap = this.getSegmentSpeedCapWithLookahead(segmentProgress, decelRate);
      const cruiseSpeed = Math.min(scheduledCruiseSpeed, profileSpeedCap);
      const enforcingRestriction = profileSpeedCap < scheduledCruiseSpeed || this.currentSpeed > currentSpeedLimit;
      // 残距離から駅までに停止できる速度を逆算。進入最低速度は設けない。
      const stationBrakeSpeed = Math.sqrt(
        7200 * decelRate * Math.max(0, this.remainingDistance - 0.001)
      );
      const targetSpeed = Math.min(cruiseSpeed, profileSpeedCap, stationBrakeSpeed);
      const previousSpeed = this.currentSpeed;

      if (this.currentSpeed > targetSpeed + 0.02) {
        this.currentSpeed = Math.max(targetSpeed, this.currentSpeed - decelRate * dt);
      } else if (this.currentSpeed < targetSpeed - 0.02) {
        this.currentSpeed = Math.min(targetSpeed, this.currentSpeed + accelRate * dt);
      } else {
        this.currentSpeed = targetSpeed;
      }

      const movedKm = ((previousSpeed + this.currentSpeed) / 2 / 3600) * dt;
      if (movedKm >= this.remainingDistance) {
        this.remainingDistance = 0;
        this.currentSpeed = 0;
      } else {
        this.remainingDistance = Math.max(0, this.remainingDistance - movedKm);
      }
    }
    // 1 m以内に入り、ほぼ停止してから到着処理に移る。
    if (this.remainingDistance <= 0.001 && this.currentSpeed <= 0.8) {
      this.remainingDistance = 0;
      this.currentSpeed = 0;
    }
    const p = this.getSegmentProgress();
    let passedEvent = null;
    this.currentPassingStationName = null;
    const traveledKm = p * this.segmentTotalDistance;
    for (const ps of this.segmentPassStations) {
      if (Math.abs(traveledKm - ps.progress * this.segmentTotalDistance) <= PASSING_STATION_DISPLAY_RADIUS_KM) {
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
      this.stopIndex = nextIndex;
      if (
        this.isFiniteCircularLoop(this.activeTrain) &&
        nextIndex === this.activeTrain.stops.length - 1
      ) {
        this.activeLoopCount = (this.activeLoopCount || 0) + 1;
      } else if (nextIndex === 0 && this.isCircularTrain(this.activeTrain)) {
        this.activeLoopCount = (this.activeLoopCount || 0) + 1;
      }
      this.currentSpeed = 0;
      this.remainingDistance = 0;
      this.segmentTotalDistance = 0;
      this.currentStation = nextStop.name;
      this.currentPassingStationName = null;
      const afterStop = this.getNextStop(this.activeTrain, this.stopIndex);
      this.syncEnvironmentFromStops(nextStop, afterStop, currStop);
      const arrivalProfile = this.getVehicleConditionProfile(this.activeTrain, nextStop);
      const isFiniteLoopTerminal = this.isFiniteCircularLoop(this.activeTrain) &&
        this.stopIndex >= this.activeTrain.stops.length - 1 &&
        (this.activeLoopCount || 0) >= this.getFiniteCircularLapCount(this.activeTrain);
      const isTerminal = this.isFiniteCircularLoop(this.activeTrain)
        ? isFiniteLoopTerminal
        : (!this.isCircularTrain(this.activeTrain) && this.stopIndex >= this.activeTrain.stops.length - 1);
      if (isTerminal) {
        const finishedTrain = this.activeTrain;
        this.alightTrain();
        return {
          type: "terminal",
          station: nextStop,
          train: finishedTrain,
          vehicleType: arrivalProfile.vehicleType,
          fulfillmentBonus: arrivalProfile.stationFulfillmentBonus
        };
      }
      this.mode = "arrived_choice";
      return {
        type: "arrive",
        station: nextStop,
        vehicleType: arrivalProfile.vehicleType,
        fulfillmentBonus: arrivalProfile.stationFulfillmentBonus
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
        schedule: "時刻表データなし",
        remainingDistance: 0,
        speedText: "0 / - km/h"
      };
    }
    const currStop = this.activeTrain.stops[this.stopIndex];
    const nextStop = this.getNextStop(this.activeTrain, this.stopIndex);
    const maxSpeed = this.mode === "running"
      ? this.getSegmentSpeedLimitAtProgress()
      : (currStop.maxSpeed || 100);
    let displayLineName = currStop.lineName || this.activeLine.name;
    if ((this.mode === "dwelling" || this.mode === "arrived_choice") && nextStop && nextStop.lineName && nextStop.lineName !== displayLineName) {
      displayLineName = nextStop.lineName;
    }
    const originPrefix = this.activeTrain.origin ? `${this.activeTrain.origin}始発 ` : "";
    const remainingStops = Math.max(0, this.activeTrain.stops.length - 1 - this.stopIndex);
    const lapStationCount = Math.max(1, Number(this.activeTrain.circularLapStationCount) || 1);
    const hasFullLapRemaining = Boolean(
      this.activeTrain.finiteCircularRoute &&
      remainingStops >= lapStationCount
    );
    const destinationLabel = hasFullLapRemaining
      ? `環状運転（${this.activeTrain.destination}行）`
      : `${this.activeTrain.destination}行`;
    const title = `${displayLineName} ${this.activeTrain.type} ${originPrefix}${destinationLabel}`;
    const isTemporary = Boolean(this.activeTrain.isTemporary);
    if (this.mode === "dwelling") {
      return {
        title,
        isTemporary,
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
        isTemporary,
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
    const segmentProgress = this.getSegmentProgress();
    const nextPassingStation = (this.segmentPassStations || []).find((station) =>
      !station.triggered && Number(station.progress) > segmentProgress + 0.00001
    );
    const nextPassingStationInfo = nextPassingStation ? {
      name: nextPassingStation.name,
      distanceKm: Math.max(0,
        (Number(nextPassingStation.progress) - segmentProgress) * Number(this.segmentTotalDistance || 0)
      )
    } : null;
    return {
      title,
      isTemporary,
      locationBadge: runningText,
      route: runningText,
      schedule: `${nextStop.name} ${nextStop.arrival}着`,
      remainingDistance: this.remainingDistance,
      nextPassingStation: nextPassingStationInfo,
      speedText: `${Math.round(this.currentSpeed)} / ${maxSpeed} km/h`
    };
  }
}
