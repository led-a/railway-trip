import { createServer } from "node:http";

const host = "127.0.0.1";
const port = Number(process.env.ODPT_PROXY_PORT || 8787);
const consumerKey = process.env.ODPT_CONSUMER_KEY;

const routes = {
  "/api/odpt/stations": {
    endpoint: "odpt:Station",
    required: ["railway"],
    optional: []
  },
  "/api/odpt/station-timetable": {
    endpoint: "odpt:StationTimetable",
    required: ["railway", "station"],
    optional: ["direction", "calendar"]
  },
  "/api/odpt/train-timetable": {
    endpoint: "odpt:TrainTimetable",
    required: ["railway", "trainNumber"],
    optional: ["calendar"]
  }
};

const upstreamNames = {
  railway: "odpt:railway",
  station: "odpt:station",
  direction: "odpt:railDirection",
  calendar: "odpt:calendar",
  trainNumber: "odpt:trainNumber"
};

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Access-Control-Allow-Origin": "null",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "Access-Control-Allow-Origin": "null",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store"
    });
    response.end();
    return;
  }
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Only GET requests are supported." });
    return;
  }
  if (!consumerKey) {
    sendJson(response, 503, {
      error: "ODPT_CONSUMER_KEY is not configured in the local proxy environment."
    });
    return;
  }

  const requestUrl = new URL(request.url, `http://${host}:${port}`);
  const route = routes[requestUrl.pathname];
  if (!route) {
    sendJson(response, 404, { error: "Unknown local ODPT endpoint." });
    return;
  }

  const upstreamUrl = new URL(`https://api.odpt.org/api/v4/${route.endpoint}`);
  upstreamUrl.searchParams.set("acl:consumerKey", consumerKey);
  for (const name of [...route.required, ...route.optional]) {
    const value = requestUrl.searchParams.get(name);
    if (route.required.includes(name) && !value) {
      sendJson(response, 400, { error: `Missing required parameter: ${name}` });
      return;
    }
    if (value) upstreamUrl.searchParams.set(upstreamNames[name], value);
  }

  try {
    const upstream = await fetch(upstreamUrl, { signal: AbortSignal.timeout(15000) });
    const text = await upstream.text();
    if (!upstream.ok) {
      sendJson(response, upstream.status, {
        error: `ODPT returned HTTP ${upstream.status}. Check the key, permissions, and query.`
      });
      return;
    }
    try {
      sendJson(response, 200, JSON.parse(text));
    } catch {
      sendJson(response, 502, { error: "ODPT returned a response that was not valid JSON." });
    }
  } catch {
    sendJson(response, 502, { error: "Could not reach the ODPT API." });
  }
});

server.listen(port, host, () => {
  console.log(`Local ODPT proxy listening on http://${host}:${port}`);
  console.log("The consumer key is read from ODPT_CONSUMER_KEY and is never sent to the browser.");
});
