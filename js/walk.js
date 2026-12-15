const CESIUM_BASE = "https://cesium.com/downloads/cesiumjs/releases/1.127/Build/Cesium/";
let viewerPromise;

function loadCesium() {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  if (viewerPromise) return viewerPromise;
  viewerPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CESIUM_BASE + "Cesium.js";
    script.onload = () => window.Cesium ? resolve(window.Cesium) : reject(new Error("CesiumJSを読み込めませんでした"));
    script.onerror = () => reject(new Error("CesiumJSの読み込みに失敗しました"));
    document.head.appendChild(script);
  });
  return viewerPromise;
}

export async function createWalkView(container, stationName, startPosition, onStatus = () => {}) {
  const Cesium = await loadCesium();
  if (!startPosition || !Number.isFinite(startPosition.lat) || !Number.isFinite(startPosition.lng)) {
    throw new Error("この駅の位置データがありません");
  }
  const viewer = new Cesium.Viewer(container, {
    animation: false, timeline: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, baseLayerPicker: false,
    fullscreenButton: false, infoBox: false, selectionIndicator: false,
    shouldAnimate: false,
    imageryProvider: new Cesium.UrlTemplateImageryProvider({
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      credit: "© OpenStreetMap contributors"
    }),
    terrainProvider: new Cesium.EllipsoidTerrainProvider()
  });
  viewer.scene.globe.depthTestAgainstTerrain = false;
  viewer.scene.screenSpaceCameraController.minimumZoomDistance = 4;
  viewer.scene.screenSpaceCameraController.maximumZoomDistance = 2500;
  let position = { ...startPosition };
  const marker = viewer.entities.add({
    position: Cesium.Cartesian3.fromDegrees(position.lng, position.lat, 2),
    point: { pixelSize: 13, color: Cesium.Color.fromCssColorString("#d85b45"), outlineColor: Cesium.Color.WHITE, outlineWidth: 3 },
    label: { text: "現在地", font: "bold 13px sans-serif", pixelOffset: new Cesium.Cartesian2(0, -24), fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE }
  });
  viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(position.lng, position.lat, 420), orientation: { heading: 0, pitch: Cesium.Math.toRadians(-42), roll: 0 }, duration: 1.2 });
  onStatus(stationName + "駅周辺の地図を表示中");
  try {
    const tileset = await Cesium.Cesium3DTileset.fromUrl("https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/all-bldg-lod1-latest/tileset.json");
    viewer.scene.primitives.add(tileset);
    await tileset.readyPromise;
    onStatus(stationName + "駅周辺を表示中（PLATEAU建物データ対応地域）");
  } catch (error) {
    console.warn("PLATEAU 3D建物データを読み込めませんでした", error);
    onStatus("地図を表示中（この地域のPLATEAU建物データは未対応、または現在利用できません）");
  }
  const move = (direction) => {
    const distance = 0.000045;
    const latScale = Math.max(0.25, Math.cos(position.lat * Math.PI / 180));
    if (direction === "forward") position.lat += distance;
    if (direction === "back") position.lat -= distance;
    if (direction === "left") position.lng -= distance / latScale;
    if (direction === "right") position.lng += distance / latScale;
    marker.position = Cesium.Cartesian3.fromDegrees(position.lng, position.lat, 2);
    viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(position.lng, position.lat, 190), orientation: { heading: viewer.camera.heading, pitch: Cesium.Math.toRadians(-48), roll: 0 }, duration: 0.35 });
    onStatus("現在地を移動しました（道路に沿った移動判定は未実装）");
  };
  return { viewer, move, destroy: () => viewer.destroy() };
}
