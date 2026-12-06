const DEFAULT_BASE_URL = "http://127.0.0.1:8787/api/odpt";
let baseUrl = DEFAULT_BASE_URL;

export function configureODPTApi(nextBaseUrl) {
  baseUrl = String(nextBaseUrl || DEFAULT_BASE_URL).replace(/\/$/, "");
}

async function request(endpoint, params) {
  const url = new URL(`${baseUrl}/${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  }

  const response = await fetch(url, { headers: { Accept: "application/json" } });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body?.error || `ODPT proxy returned HTTP ${response.status}.`);
  }
  return body;
}

export function getODPTStations(railway) {
  return request("stations", { railway });
}

export function getODPTStationTimetable({ railway, station, direction, calendar }) {
  return request("station-timetable", { railway, station, direction, calendar });
}

export function getODPTTrainTimetable({ railway, trainNumber, calendar }) {
  return request("train-timetable", { railway, trainNumber, calendar });
}
