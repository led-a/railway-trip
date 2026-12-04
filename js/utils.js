export function parseTimeToSeconds(timeStr) {
  const [h, m, s] = timeStr.split(":").map(Number);
  return h * 3600 + m * 60 + (s || 0);
}
export function formatSecondsToTime(totalSeconds) {
  const sec = Math.floor(totalSeconds) % 86400;
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}
export function normalizeStationName(name) {
  return name.replace(/ヶ/g, "ケ").trim();
}