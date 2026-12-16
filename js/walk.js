const CESIUM_BASE="https://cesium.com/downloads/cesiumjs/releases/1.127/Build/Cesium/";
// 混雑しやすい単独サーバーに依存しないよう、複数の公開Overpassを順番に利用する。
const OVERPASS_ENDPOINTS=[
  // OSM Wiki掲載の公開インスタンス。障害時に別運営者へ切り替える。
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://maps.vk.com/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://ovp.dresel.systems/api-as/interpreter"
];
let cesiumPromise;
function loadCesium(){
  if(window.Cesium)return Promise.resolve(window.Cesium);
  if(cesiumPromise)return cesiumPromise;
  cesiumPromise=new Promise((resolve,reject)=>{
    const s=document.createElement("script");s.src=CESIUM_BASE+"Cesium.js";
    s.onload=()=>window.Cesium?resolve(window.Cesium):reject(new Error("CesiumJSを読み込めませんでした"));
    s.onerror=()=>reject(new Error("CesiumJSの読み込みに失敗しました"));document.head.appendChild(s);
  });return cesiumPromise;
}
const rad=d=>d*Math.PI/180;
function distanceM(a,b){
  const R=6371000,dl=rad(b.lat-a.lat),dn=rad(b.lng-a.lng);
  const x=Math.sin(dl/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dn/2)**2;
  return 2*R*Math.asin(Math.sqrt(x));
}
function bearing(a,b){
  const y=Math.sin(rad(b.lng-a.lng))*Math.cos(rad(b.lat));
  const x=Math.cos(rad(a.lat))*Math.sin(rad(b.lat))-Math.sin(rad(a.lat))*Math.cos(rad(b.lat))*Math.cos(rad(b.lng-a.lng));
  return (Math.atan2(y,x)*180/Math.PI+360)%360;
}
async function fetchRoadNetwork(center,radius){
  // 東京のような高密度地域では、最初から700mを取得すると応答が巨大になるため、
  // 必要な道路種別に絞り、出口探索に使う道路範囲を段階的に拡大する。
  // 出口ノード検索も道路取得範囲に合わせて絞り、巨大な駅周辺クエリを避ける。
  // 初回は250m、必要な場合だけ呼び出し側で450m/850mへ拡大する。
  const entranceRadius=Math.min(450,Math.max(250,radius));
  const q=`[out:json][timeout:12];(way(around:${radius},${center.lat},${center.lng})["highway"~"^(footway|pedestrian|path|steps|living_street|residential|unclassified|service|track|bridleway|cycleway|tertiary|secondary|primary|trunk)$"];node(around:${entranceRadius},${center.lat},${center.lng})["railway"="station_entrance"];);out body geom qt;`;
  const failures=[];
  for(const endpoint of OVERPASS_ENDPOINTS){
    const controller=new AbortController();
    const timeoutId=setTimeout(()=>controller.abort(),16000);
    try{
      const response=await fetch(endpoint,{
        method:"POST",
        headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8","Accept":"application/json"},
        body:"data="+encodeURIComponent(q),
        signal:controller.signal
      });
      const body=await response.text();
      if(!response.ok){
        failures.push(endpoint+" HTTP "+response.status+(body?" "+body.slice(0,90).replace(/\\s+/g," "):""));
        continue;
      }
      let data;
      try{data=JSON.parse(body);}
      catch{
        failures.push(endpoint+" JSON以外の応答: "+body.slice(0,90).replace(/\\s+/g," "));
        continue;
      }
      if(data.remark)throw new Error(String(data.remark));
      if(!Array.isArray(data.elements))throw new Error("道路データの形式が不正です");
      return data;
    }catch(error){
      failures.push(endpoint+" "+(error.name==="AbortError"?"16秒でタイムアウト":error.message||"通信エラー"));
    }finally{
      clearTimeout(timeoutId);
    }
  }
  console.error("Overpass API failures:",failures);
  throw new Error("駅周辺の道路データを取得できませんでした。接続先すべてが応答していない可能性があります。詳細: "+failures.join(" / ").slice(0,280));
}
const ROAD_NETWORK_CACHE_TTL=3*60*1000;
const ROAD_NETWORK_CACHE_LIMIT=2;
const roadNetworkCache=new Map();

async function loadRoadNetwork(center,radius=450){
  const key=`${center.lat.toFixed(5)},${center.lng.toFixed(5)},${radius}`;
  const cached=roadNetworkCache.get(key);
  if(cached&&cached.expiresAt>Date.now())return cached.promise;
  if(cached)roadNetworkCache.delete(key);

  // 生のOverpass JSONは大きいため、受信直後にグラフへ変換してからキャッシュする。
  const promise=fetchRoadNetwork(center,radius).then(data=>makeGraph(data.elements||[]));
  roadNetworkCache.set(key,{promise,expiresAt:Date.now()+ROAD_NETWORK_CACHE_TTL});
  while(roadNetworkCache.size>ROAD_NETWORK_CACHE_LIMIT){
    roadNetworkCache.delete(roadNetworkCache.keys().next().value);
  }
  try{
    return await promise;
  }catch(error){
    if(roadNetworkCache.get(key)?.promise===promise)roadNetworkCache.delete(key);
    throw error;
  }
}

function isSurfaceWalkableWay(way){
  const tags=way?.tags||{};
  const isEnabled=value=>value!==undefined&&value!==null&&
    !["","no","false","0"].includes(String(value).trim().toLowerCase());
  const hasNegativeLevel=value=>{
    if(value===undefined||value===null)return false;
    return String(value).split(/[;,]/).some(part=>{
      const number=Number(part.trim());
      return Number.isFinite(number)&&number<0;
    });
  };
  if(!way||way.type!=="way"||!Array.isArray(way.geometry)||way.geometry.length<2)return false;
  if(["private","no"].includes(String(tags.access||"").toLowerCase()))return false;
  if(["private","no"].includes(String(tags.foot||"").toLowerCase()))return false;
  if(isEnabled(tags.tunnel)||isEnabled(tags.covered)||isEnabled(tags.indoor))return false;
  if(String(tags.location||"").toLowerCase()==="underground")return false;
  if(Number.isFinite(Number(tags.layer))&&Number(tags.layer)<0)return false;
  if(hasNegativeLevel(tags.level))return false;
  if(isEnabled(tags.bridge))return false;
  return true;
}

function makeGraph(elements){
  const nodes=new Map(),edges=new Map(),ways=[];
  const addNode=(id,p)=>{if(!nodes.has(String(id)))nodes.set(String(id),{id:String(id),lat:p.lat, lng:p.lon??p.lng, edges:[]});};
  for(const way of elements){
    if(!isSurfaceWalkableWay(way))continue;
    const ids=way.nodes||[];
    const points=way.geometry;
    if(ids.length!==points.length)continue;
    points.forEach((p,i)=>addNode(ids[i],p));
    ways.push({id:way.id,points,tags:way.tags||{}});
    for(let i=0;i<ids.length-1;i++){
      const a=String(ids[i]),b=String(ids[i+1]),na=nodes.get(a),nb=nodes.get(b);
      if(!na||!nb||a===b)continue;
      const len=distanceM(na,nb);if(!Number.isFinite(len)||len>300)continue;
      const key=a<b?a+"|"+b:b+"|"+a;
      if(edges.has(key))continue;
      const edge={a,b,len};edges.set(key,edge);na.edges.push({to:b,len});nb.edges.push({to:a,len});
    }
  }
  const entrances=elements.filter(e=>e.type==="node"&&e.tags?.railway==="station_entrance")
    .map(e=>({id:String(e.id),lat:e.lat,lng:e.lon,name:e.tags.name||e.tags.ref||"駅出入口",tags:e.tags}));
  return {nodes,ways,entrances};
}
function nearestNode(graph,p,maxDistance=60){
  let best=null,bestD=Infinity;
  for(const n of graph.nodes.values()){const d=distanceM(p,n);if(d<bestD){best=n;bestD=d;}}
  return bestD<maxDistance?best:null;
}
async function getMunicipalityCode(position){
  const controller=new AbortController();
  const timeoutId=setTimeout(()=>controller.abort(),7000);
  try{
    const url="https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress"
      +"?lat="+encodeURIComponent(position.lat)
      +"&lon="+encodeURIComponent(position.lng);
    const response=await fetch(url,{signal:controller.signal,headers:{Accept:"application/json"}});
    if(!response.ok)throw new Error("GSI reverse geocoder HTTP "+response.status);
    const data=await response.json();
    const code=String(data?.results?.muniCd||"");
    const validCode=code.length===5&&Array.from(code).every(ch=>ch>="0"&&ch<="9");
    return validCode?code:null;
  }finally{
    clearTimeout(timeoutId);
  }
}

async function loadNearbyBuildingTileset(Cesium,viewer,position,isDestroyed,onStatus=()=>{}){
  const specs=[];
  try{
    const municipalityCode=await getMunicipalityCode(position);
    if(municipalityCode){
      // PLATEAU公式クイックスタートで案内されているLOD2を優先。
      // LOD1だけではデータが見つからない自治体があるため、LOD・範囲を変えて再試行する。
      specs.push(municipalityCode+"-bldg-lod2-latest");
      specs.push(municipalityCode+"-bldg-maxlod2-latest");
      specs.push(municipalityCode+"-bldg-lod1-latest");
      const prefectureCode=municipalityCode.slice(0,2);
      specs.push(prefectureCode+"-bldg-lod2-latest");
      specs.push(prefectureCode+"-bldg-maxlod2-latest");
      specs.push(prefectureCode+"-bldg-lod1-latest");
    }
  }catch(error){
    console.warn("Municipality lookup for PLATEAU buildings failed",error);
  }
  // 自治体別データがない地域のみ、都道府県・全国データへフォールバックする。
  specs.push("all-bldg-lod2-latest");
  specs.push("all-bldg-maxlod2-latest");
  specs.push("all-bldg-lod1-latest");

  let lastError=null;
  for(const spec of [...new Set(specs)]){
    if(isDestroyed())return null;
    onStatus("PLATEAU建物データを確認しています（"+spec+"）…");
    try{
      const tiles=await Cesium.Cesium3DTileset.fromUrl(
        "https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/"+spec+"/tileset.json",
        {
          maximumScreenSpaceError:20,
          cacheBytes:64*1024*1024,
          maximumCacheOverflowBytes:24*1024*1024,
          dynamicScreenSpaceError:true
        }
      );
      if(isDestroyed()||viewer.isDestroyed()){
        if(!tiles.isDestroyed())tiles.destroy();
        return null;
      }
      tiles.show=true;
      // tileset.jsonの取得成功と、実際の建物タイル表示完了は別。
      let sawTileLoad=false;
      tiles.tileLoadProgressEvent.addEventListener((pending)=>{
        if(isDestroyed()||viewer.isDestroyed())return;
        if(pending>0){
          sawTileLoad=true;
          onStatus("3D建物タイルを読み込んでいます（"+pending+"件待機）…");
        }else if(sawTileLoad){
          onStatus("駅周辺の3D建物を表示しました（"+spec+"）");
        }
      });
      tiles.tileFailed.addEventListener((error)=>{
        console.warn("PLATEAU building tile failed:",spec,error);
        if(!isDestroyed())onStatus("建物タイルの一部を取得できません。別のタイルを読み込んでいます…");
      });
      tiles.allTilesLoaded.addEventListener(()=>{
        if(!isDestroyed())onStatus("駅周辺の3D建物を表示しました（"+spec+"）");
      });
      viewer.scene.primitives.add(tiles);
      viewer.scene.requestRender();
      return {tiles,spec};
    }catch(error){
      lastError=error;
      console.warn("PLATEAU building tileset unavailable:",spec,error);
    }
  }
  throw lastError||new Error("PLATEAU建物タイルを読み込めませんでした");
}
function findEntranceStart(graph,stationPosition){
  const roadSearchRadii=[32,64,96,160,240,320];
  for(const radius of roadSearchRadii){
    const candidates=[];
    for(const entrance of graph.entrances){
      const stationDistance=distanceM(stationPosition,entrance);
      if(stationDistance>=700)continue;
      const roadNode=nearestNode(graph,entrance,radius);
      if(!roadNode||!roadNode.edges.length)continue;
      candidates.push({
        entrance,roadNode,stationDistance,
        roadDistance:distanceM(entrance,roadNode)
      });
    }
    candidates.sort((a,b)=>
      (a.stationDistance+a.roadDistance*1.5)-
      (b.stationDistance+b.roadDistance*1.5)
    );
    if(candidates.length)return{candidates,usedRadius:radius,source:"station_entrance"};
  }

  // OSMにrailway=station_entranceが登録されていない駅でも、
  // 地上の歩行可能道路が存在するなら駅中心から少し離れた道路を開始地点にする。
  // 地下・屋内・橋梁を除外したグラフだけを対象にし、駅構内への吸着を避ける。
  let fallback=null;
  for(const node of graph.nodes.values()){
    if(!node.edges.length)continue;
    const distance=distanceM(stationPosition,node);
    if(distance<35||distance>450)continue;
    if(!fallback||distance<fallback.stationDistance){
      fallback={entrance:{
        id:"fallback-"+node.id,
        lat:node.lat,lng:node.lng,
        name:"駅周辺の道路",
        tags:{fallback:true}
      },roadNode:node,stationDistance:distance,roadDistance:0};
    }
  }
  if(fallback)return{candidates:[fallback],usedRadius:fallback.stationDistance,source:"nearby_ground_road"};
  return null;
}
export async function createWalkView(container,stationName,startPosition,onStatus=()=>{},onEnterGate=()=>{}){
  if(!startPosition||!Number.isFinite(startPosition.lat)||!Number.isFinite(startPosition.lng))throw new Error("この駅の位置データがありません");
  onStatus("駅周辺の道路ネットワークを取得しています…");
  // 初回取得を250mに絞る。東京駅などの高密度地域でOverpassの504を避ける。
  // 道路が不足する場合のみ、後段で450m・850mへ段階的に拡大する。
  const [Cesium,initialGraph]=await Promise.all([loadCesium(),loadRoadNetwork(startPosition,250)]);
  let graph=initialGraph;
  const stationPosition={lat:startPosition.lat,lng:startPosition.lng};
  let entranceSearch=graph.nodes.size?findEntranceStart(graph,stationPosition):null;

  // 近い出口に道路がなければ、道路データ自体の取得範囲を広げて再探索する。
  if(!entranceSearch){
    onStatus("駅出口周辺の道路が見つからないため、取得範囲を広げています…");
    const widerGraph=await loadRoadNetwork(startPosition,850);
    const widerSearch=widerGraph.nodes.size?findEntranceStart(widerGraph,stationPosition):null;
    if(widerSearch){
      graph=widerGraph;
      entranceSearch=widerSearch;
    }
  }
  if(!graph.nodes.size)throw new Error("この駅周辺の道路データが見つかりませんでした");
  if(!entranceSearch)throw new Error("駅出口から320m以内に接続できる地上道路が見つかりません。OpenStreetMapの駅出口・歩道データが不足している可能性があります。");
  onStatus("実際の標高データを読み込んでいます…");
  let terrainProvider;
  let terrainAvailable=false;
  try{
    terrainProvider=await Cesium.CesiumTerrainProvider.fromUrl(
      "https://tile.plateauview.mlit.go.jp/terrain/layer.json",
      {requestVertexNormals:true}
    );
    terrainAvailable=true;
  }catch(error){
    console.warn("PLATEAU-Terrain unavailable; falling back to ellipsoid terrain",error);
    terrainProvider=new Cesium.EllipsoidTerrainProvider();
    onStatus("地形データを取得できませんでした。平面地形で表示します。");
  }
  const viewer=new Cesium.Viewer(container,{
    animation:false,timeline:false,geocoder:false,homeButton:false,sceneModePicker:false,navigationHelpButton:false,
    baseLayerPicker:false,fullscreenButton:false,infoBox:false,selectionIndicator:false,shouldAnimate:false,
    imageryProvider:new Cesium.UrlTemplateImageryProvider({url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",credit:"© OpenStreetMap contributors"}),
    terrainProvider
  });
  viewer.scene.globe.show=true;
  viewer.scene.globe.baseColor=Cesium.Color.fromCssColorString("#b9c8b0");
  viewer.scene.globe.depthTestAgainstTerrain=true;
  viewer.scene.globe.enableLighting=true;
  let terrainCredit=null;
  if(terrainAvailable){
    container.style.position=container.style.position||"relative";
    terrainCredit=document.createElement("div");
    terrainCredit.textContent="地形：PLATEAU | 国土地理院 ／ 地形データは、測量法に基づく国土地理院長承認（使用）R3JHs 778 を得て使用";
    Object.assign(terrainCredit.style,{
      position:"absolute",left:"8px",bottom:"8px",zIndex:"20",
      maxWidth:"calc(100% - 16px)",padding:"4px 7px",
      background:"rgba(255,255,255,.82)",color:"#333",
      borderRadius:"4px",font:"10px/1.4 sans-serif",
      pointerEvents:"none"
    });
    container.appendChild(terrainCredit);
  }
  const groundHeight=p=>{
    const height=viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(p.lng,p.lat));
    return Number.isFinite(height)?height:null;
  };

  // PLATEAUの地形タイルから標高が得られない場合に使う国土地理院API。
  // GSIの標高は正標高、Cesiumの座標は楕円体高なのでジオイド高を加算する。
  let gsiJsonpCounter=0;
  const gsiHeightCache=new Map();
  const requestGsiElevation=p=>new Promise((resolve,reject)=>{
    const callbackName="__railwayWalkGsiElevation"+(++gsiJsonpCounter);
    const script=document.createElement("script");
    let settled=false;
    const finish=(error,data)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timeoutId);
      script.remove();
      try{delete window[callbackName];}catch{window[callbackName]=undefined;}
      if(error)reject(error);else resolve(data);
    };
    const timeoutId=setTimeout(()=>finish(new Error("国土地理院の標高APIがタイムアウトしました")),9000);
    window[callbackName]=data=>finish(null,data);
    script.onerror=()=>finish(new Error("国土地理院の標高APIに接続できませんでした"));
    script.src="https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php"
      +"?lon="+encodeURIComponent(p.lng)
      +"&lat="+encodeURIComponent(p.lat)
      +"&callback="+encodeURIComponent(callbackName);
    document.head.appendChild(script);
  });
  const fetchGsiEllipsoidHeight=async p=>{
    const cacheKey=p.lat.toFixed(5)+","+p.lng.toFixed(5);
    const cached=gsiHeightCache.get(cacheKey);
    if(cached&&cached.expiresAt>Date.now())return cached.height;

    const elevationData=await requestGsiElevation(p);
    const orthometricHeight=Number(elevationData?.elevation);
    if(!Number.isFinite(orthometricHeight))throw new Error("国土地理院DEMに標高データがありません");

    // 国土地理院の現行仕様はoutputType・latitude・longitudeの3項目。
    const params=new URLSearchParams({
      outputType:"json",
      latitude:String(p.lat),
      longitude:String(p.lng)
    });
    const controller=new AbortController();
    const timeoutId=setTimeout(()=>controller.abort(),9000);
    let geoidData;
    try{
      const response=await fetch("https://vldb.gsi.go.jp/sokuchi/surveycalc/geoid/calcgh/cgi/geoidcalc.pl?"+params,{
        signal:controller.signal,
        headers:{Accept:"application/json"}
      });
      if(!response.ok)throw new Error("ジオイド高API HTTP "+response.status);
      geoidData=await response.json();
    }finally{
      clearTimeout(timeoutId);
    }
    let geoidValue=geoidData?.OutputData?.geoidHeight??geoidData?.geoidHeight;
    if(Array.isArray(geoidValue)){
      if(!geoidValue.length)throw new Error("ジオイド高APIが空の値を返しました");
      geoidValue=geoidValue[0];
    }
    const geoidHeight=Number(geoidValue);
    if(!Number.isFinite(geoidHeight))throw new Error("ジオイド高を取得できませんでした");
    const ellipsoidHeight=orthometricHeight+geoidHeight;
    gsiHeightCache.set(cacheKey,{height:ellipsoidHeight,expiresAt:Date.now()+10*60*1000});
    while(gsiHeightCache.size>8)gsiHeightCache.delete(gsiHeightCache.keys().next().value);
    return ellipsoidHeight;
  };

  const sampleGround=async(p,fallbackHeight=null,allowGsiFallback=false)=>{
    if(terrainAvailable){
      // sampleTerrainMostDetailedはavailabilityが未定義の地形プロバイダーでは必ずrejectする。
      // PLATEAU-Terrainでは固定レベルのsampleTerrainを先に試す。
      if(viewer.terrainProvider.availability){
        try{
          const points=await Cesium.sampleTerrainMostDetailed(
            viewer.terrainProvider,
            [Cesium.Cartographic.fromDegrees(p.lng,p.lat)]
          );
          if(Number.isFinite(points[0]?.height))return points[0].height;
        }catch(error){
          console.warn("Most-detailed terrain sampling failed",error);
        }
      }
      for(const level of [15,14,13,12,11,10,9,8,7,6,5,4,3,2,1,0]){
        try{
          const points=await Cesium.sampleTerrain(
            viewer.terrainProvider,level,
            [Cesium.Cartographic.fromDegrees(p.lng,p.lat)],false
          );
          if(Number.isFinite(points[0]?.height))return points[0].height;
        }catch(error){
          console.warn("Terrain sampling failed at level "+level,error);
        }
      }
      const renderedHeight=groundHeight(p);
      if(Number.isFinite(renderedHeight))return renderedHeight;
    }

    // 開始地点のみ、国土地理院DEM＋ジオイド高から楕円体高を算出して補完する。
    if(allowGsiFallback){
      try{
        const height=await fetchGsiEllipsoidHeight(p);
        if(Number.isFinite(height))return height;
      }catch(error){
        console.warn("GSI elevation fallback failed",error);
      }
    }
    // 歩行中に次地点だけタイル取得に失敗した場合は、直前の地面高を維持する。
    if(Number.isFinite(fallbackHeight))return fallbackHeight;
    throw new Error("この地点の地面標高を取得できませんでした");
  };
  // プレイヤーは道路上だけを移動する。マウス・タッチによる自由飛行やズームは禁止。
  const cameraController=viewer.scene.screenSpaceCameraController;
  cameraController.enableInputs=false;
  cameraController.enableTranslate=false;
  cameraController.enableZoom=false;
  cameraController.enableTilt=false;
  cameraController.enableLook=false;
  cameraController.enableRotate=false;
  cameraController.enableCollisionDetection=true;
  viewer.scene.screenSpaceCameraController.minimumZoomDistance=1.5;
  viewer.scene.screenSpaceCameraController.maximumZoomDistance=1.5;
  const entities=[];
  const roadBatchPrimitives=[];
  let destroyed=false;
  const pos=(p,height=1)=>{
    const sampled=groundHeight(p);
    const baseHeight=terrainAvailable&&Number.isFinite(sampled)?sampled:currentGroundHeight;
    return Cesium.Cartesian3.fromDegrees(p.lng,p.lat,baseHeight+height);
  };
  const addRoadEntities=()=>{
    for(const way of graph.ways){
      const coords=way.points.map(p=>Cesium.Cartesian3.fromDegrees(p.lon,p.lat));
      const roadWidth=way.tags.highway==="primary"||way.tags.highway==="secondary"?8:way.tags.highway==="tertiary"?6:4;
      entities.push(viewer.entities.add({polyline:{positions:coords,width:roadWidth+2,clampToGround:true,material:Cesium.Color.fromCssColorString("#777b7d").withAlpha(.95)}}));
      entities.push(viewer.entities.add({polyline:{positions:coords,width:roadWidth,clampToGround:true,material:Cesium.Color.fromCssColorString("#c9c7c0").withAlpha(.98)}}));
    }
  };
  // 外枠と路面を1つのGroundPolylinePrimitiveにまとめて描画負荷を抑える。
  // 非対応ブラウザでは従来のEntity描画へフォールバックする。
  try{
    if(!Cesium.GroundPolylinePrimitive.isSupported(viewer.scene))throw new Error("GroundPolylinePrimitive is not supported");
    const roadInstances=[];
    const outlineColor=Cesium.ColorGeometryInstanceAttribute.fromColor(
      Cesium.Color.fromCssColorString("#777b7d").withAlpha(.95)
    );
    const surfaceColor=Cesium.ColorGeometryInstanceAttribute.fromColor(
      Cesium.Color.fromCssColorString("#c9c7c0").withAlpha(.98)
    );
    for(const way of graph.ways){
      if(!way.points||way.points.length<2)continue;
      const positions=way.points.map(p=>Cesium.Cartesian3.fromDegrees(p.lon,p.lat));
      const roadWidth=way.tags.highway==="primary"||way.tags.highway==="secondary"?8:way.tags.highway==="tertiary"?6:4;
      roadInstances.push(new Cesium.GeometryInstance({
        geometry:new Cesium.GroundPolylineGeometry({positions,width:roadWidth+2}),
        attributes:{color:outlineColor}
      }));
      roadInstances.push(new Cesium.GeometryInstance({
        geometry:new Cesium.GroundPolylineGeometry({positions,width:roadWidth}),
        attributes:{color:surfaceColor}
      }));
    }
    const roads=viewer.scene.groundPrimitives.add(new Cesium.GroundPolylinePrimitive({
      geometryInstances:roadInstances,
      appearance:new Cesium.PolylineColorAppearance({translucent:true}),
      asynchronous:true,interleave:true,allowPicking:false
    }));
    roadBatchPrimitives.push(roads);
  }catch(error){
    for(const primitive of roadBatchPrimitives)viewer.scene.groundPrimitives.remove(primitive);
    roadBatchPrimitives.length=0;
    console.warn("Batched road rendering unavailable; using entity rendering",error);
    addRoadEntities();
  }
  const entranceCandidates=entranceSearch.candidates;
  if(entranceSearch.source==="nearby_ground_road"){
    onStatus("駅出口データがないため、駅から最寄りの地上道路で開始します");
  }else if(entranceSearch.usedRadius>32){
    onStatus("駅出口から"+entranceSearch.usedRadius+"mまで探索範囲を広げて道路を見つけました");
  }
  const startEntrance=entranceCandidates[0].entrance;
  let currentNode=entranceCandidates[0].roadNode;
  let position={lat:currentNode.lat,lng:currentNode.lng};
  // 地形タイルの取得直後は高さが未確定のことがあるため、最も詳細な標高を直接サンプリング。
  let currentGroundHeight;
  try{
    currentGroundHeight=await sampleGround(position,null,true);
    if(!Number.isFinite(currentGroundHeight))throw new Error("地面標高が数値ではありません");
  }catch(error){
    console.warn("Terrain height unavailable; switching this walk session to a flat ellipsoid",error);
    // 最終フォールバック：地形そのものを楕円体に切り替える。
    // 地形は海抜0mの面になるため、開始位置も0mに置けば地中に埋まらず、徒歩機能を継続できる。
    const flatTerrain=new Cesium.EllipsoidTerrainProvider();
    try{
      viewer.scene.globe.terrainProvider=flatTerrain;
    }catch(providerError){
      console.error("Failed to switch to ellipsoid terrain",providerError);
    }
    terrainAvailable=false;
    if(terrainCredit?.parentNode)terrainCredit.parentNode.removeChild(terrainCredit);
    currentGroundHeight=0;
    onStatus("標高データを取得できないため、平面地形に切り替えて徒歩を開始します");
  }
  const marker=viewer.entities.add({position:Cesium.Cartesian3.fromDegrees(position.lng,position.lat,currentGroundHeight+1.5),point:{pixelSize:11,color:Cesium.Color.fromCssColorString("#d85b45"),outlineColor:Cesium.Color.WHITE,outlineWidth:3},label:{text:"現在地",font:"bold 13px sans-serif",pixelOffset:new Cesium.Cartesian2(0,-24),fillColor:Cesium.Color.WHITE,outlineColor:Cesium.Color.BLACK,outlineWidth:3,style:Cesium.LabelStyle.FILL_AND_OUTLINE}});
  const nearbyEntrances=graph.entrances.map(e=>({...e,distance:distanceM(position,e)})).filter(e=>e.distance<500).sort((a,b)=>a.distance-b.distance);
  const entranceEntities=nearbyEntrances.map(e=>({data:e,entity:viewer.entities.add({position:pos(e,2),point:{pixelSize:15,color:Cesium.Color.fromCssColorString("#278b65"),outlineColor:Cesium.Color.WHITE,outlineWidth:3},label:{text:e.name+"（駅出口）",font:"bold 12px sans-serif",pixelOffset:new Cesium.Cartesian2(0,-22),fillColor:Cesium.Color.WHITE,outlineColor:Cesium.Color.BLACK,outlineWidth:3,style:Cesium.LabelStyle.FILL_AND_OUTLINE}})}));
  const gateButton=document.getElementById("btn-walk-enter-gate");
  if(gateButton){gateButton.classList.add("hidden");gateButton.onclick=()=>{onEnterGate();};}
  const updatePosition=()=>{
    marker.position=Cesium.Cartesian3.fromDegrees(position.lng,position.lat,currentGroundHeight+1.5);
    const close=entranceEntities.map(x=>({...x,distance:distanceM(position,x.data)})).filter(x=>x.distance<=22).sort((a,b)=>a.distance-b.distance)[0];
    if(gateButton)gateButton.classList.toggle("hidden",!close);
    if(close)onStatus(close.data.name+"の出口前です。改札に入れます。");
  };
  let walkHeading=0;
  // 人の目線の高さ。上空から見下ろすカメラにはしない。
  const eyePosition=()=>Cesium.Cartesian3.fromDegrees(position.lng,position.lat,currentGroundHeight+2.2);
  const setWalkingCamera=(heading)=>{
    walkHeading=heading;
    viewer.camera.setView({
      destination:eyePosition(),
      orientation:{heading:Cesium.Math.toRadians(heading),pitch:Cesium.Math.toRadians(-4),roll:0}
    });
  };
  // 道路の進行方向を初期向きにし、道路上の高さから開始する。
  const firstEdge=currentNode.edges.map(e=>graph.nodes.get(e.to)).filter(Boolean)[0];
  if(firstEdge)walkHeading=bearing(currentNode,firstEdge);
  if(terrainAvailable)onStatus("地形・標高を読み込みました");
  setWalkingCamera(walkHeading);
  if(!nearbyEntrances.length)onStatus("道路を表示中。駅出口データはOpenStreetMapに登録されていません");
  else onStatus("道路を表示中。緑の点が登録済み駅出口です");
  if(terrainAvailable)onStatus("実際の地形・標高を反映しています（PLATEAU | 国土地理院）");
  // 建物は地形APIの成否に関係なく表示する。
  // まず駅の市区町村データを読み、なければ都道府県・全国の順にフォールバックする。
  onStatus(terrainAvailable?"駅周辺の3D建物を読み込んでいます…":"平面地形で駅周辺の3D建物を読み込んでいます…");
  let buildingStatusTimer=setTimeout(()=>{
    if(!destroyed)onStatus("建物データの応答を待っています。建物タイルの読み込み状況を確認しています…");
  },12000);
  loadNearbyBuildingTileset(Cesium,viewer,stationPosition,()=>destroyed,onStatus)
    .then(result=>{
      clearTimeout(buildingStatusTimer);
      if(!result)return;
      onStatus("建物データに接続しました。周辺タイルを順次読み込んでいます…");
      viewer.scene.requestRender();
    })
    .catch(error=>{
      clearTimeout(buildingStatusTimer);
      console.warn("PLATEAU building tileset unavailable for this area",error);
      if(!destroyed)onStatus("建物データを読み込めませんでした。道路・徒歩機能はそのまま利用できます");
    });
  let moving=false;
  // 道路区間の途中では進行方向を固定し、交差点に着くまで別の道路へ逸れない。
  let activeEdgeNode=null;
  const move=async direction=>{
    if(moving)return;
    let next;
    if(activeEdgeNode){
      next=activeEdgeNode;
    }else{
      const desired={forward:walkHeading, right:walkHeading+90, back:walkHeading+180, left:walkHeading-90}[direction];
      const candidates=currentNode.edges.map(e=>({node:graph.nodes.get(e.to),len:e.len}))
        .filter(x=>x.node).map(x=>({...x,angle:bearing(currentNode,x.node)}))
        .map(x=>({...x,diff:Math.abs(((x.angle-desired+540)%360)-180)}))
        .filter(x=>x.diff<=70).sort((a,b)=>a.diff-b.diff);
      if(!candidates.length){onStatus("この先に道路がありません。交差点で別の方向を選んでください");return;}
      next=candidates[0].node;
      activeEdgeNode=next;
    }
    const heading=bearing(position,next);
    const segmentLength=distanceM(position,next);
    const travelDistance=Math.min(12,segmentLength);
    const ratio=segmentLength>0?travelDistance/segmentLength:1;
    const start={...position};
    const target={lat:start.lat+(next.lat-start.lat)*ratio,lng:start.lng+(next.lng-start.lng)*ratio};
    const startGroundHeight=currentGroundHeight;
    let targetGroundHeight;
    try{
      targetGroundHeight=await sampleGround(target,startGroundHeight,false);
      if(!Number.isFinite(targetGroundHeight))throw new Error("標高が取得できません");
    }catch(error){
      moving=false;
      onStatus("次の地点の地面標高を取得できないため移動を中止しました");
      console.warn("Walking move cancelled because terrain height is unavailable",error);
      return;
    }
    moving=true;
    const duration=Math.max(420,travelDistance/1.35*1000);
    const started=performance.now();
    const startHeading=walkHeading;
    const headingDelta=((heading-startHeading+540)%360)-180;
    const animate=now=>{
      const t=Math.min(1,(now-started)/duration);
      const eased=t*t*(3-2*t);
      position={lat:start.lat+(target.lat-start.lat)*eased,lng:start.lng+(target.lng-start.lng)*eased};
      currentGroundHeight=startGroundHeight+(targetGroundHeight-startGroundHeight)*eased;
      marker.position=Cesium.Cartesian3.fromDegrees(position.lng,position.lat,currentGroundHeight+1.5);
      // 進行方向へ少しずつ旋回しながら歩く。角度の境界（0/360度）も最短方向で補間。
      const smoothHeading=startHeading+headingDelta*eased;
      walkHeading=(smoothHeading+360)%360;
      viewer.camera.setView({
        destination:eyePosition(),
        orientation:{heading:Cesium.Math.toRadians(walkHeading),pitch:Cesium.Math.toRadians(-4),roll:0}
      });
      const close=entranceEntities.map(x=>({...x,distance:distanceM(position,x.data)})).filter(x=>x.distance<=22).sort((a,b)=>a.distance-b.distance)[0];
      if(gateButton)gateButton.classList.toggle("hidden",!close);
      if(t<1){requestAnimationFrame(animate);return;}
      if(travelDistance>=segmentLength-0.2){
        currentNode=next;
        activeEdgeNode=null;
      }
      updatePosition();
      const d=entranceEntities.length?Math.min(...entranceEntities.map(x=>distanceM(position,x.data))):Infinity;
      onStatus(d<=22?"駅出口前に到着しました。改札に入れます。":"道路に沿って歩いています。最寄り出口まで "+(Number.isFinite(d)?Math.round(d)+"m":"出口情報なし"));
      moving=false;
    };
    requestAnimationFrame(animate);
  };
  updatePosition();
  const keyHandler=e=>{
    const key=e.key.toLowerCase();
    const dirs={arrowup:"forward",w:"forward",arrowright:"right",d:"right",arrowdown:"back",s:"back",arrowleft:"left",a:"left"};
    if(dirs[key]){e.preventDefault();move(dirs[key]);}
  };
  window.addEventListener("keydown",keyHandler);
  return{viewer,move,destroy:()=>{destroyed=true;window.removeEventListener("keydown",keyHandler);if(gateButton)gateButton.onclick=null;viewer.destroy();}};
}
