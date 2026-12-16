const CESIUM_BASE="https://cesium.com/downloads/cesiumjs/releases/1.127/Build/Cesium/";
// 混雑しやすい単独サーバーに依存しないよう、複数の公開Overpassを順番に利用する。
const OVERPASS_ENDPOINTS=[
  "https://maps.vk.com/osm/tools/overpass/api/interpreter",
  "https://ovp.dresel.systems/api-as/interpreter",
  "https://overpass.private.coffee/api/interpreter"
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
  const q=`[out:json][timeout:18];(way(around:${radius},${center.lat},${center.lng})["highway"~"^(footway|pedestrian|path|steps|living_street|residential|unclassified|service|track|bridleway|cycleway|tertiary|secondary|primary|trunk)$"];node(around:700,${center.lat},${center.lng})["railway"="station_entrance"];);out body geom qt;`;
  const failures=[];
  for(const endpoint of OVERPASS_ENDPOINTS){
    const controller=new AbortController();
    const timeoutId=setTimeout(()=>controller.abort(),22000);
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
      failures.push(endpoint+" "+(error.name==="AbortError"?"22秒でタイムアウト":error.message||"通信エラー"));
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
      specs.push(municipalityCode+"-bldg-lod1-latest");
      specs.push(municipalityCode.slice(0,2)+"-bldg-lod1-latest");
    }
  }catch(error){
    console.warn("Municipality lookup for PLATEAU buildings failed",error);
  }
  specs.push("all-bldg-lod1-latest");

  let lastError=null;
  for(const spec of [...new Set(specs)]){
    try{
      const tiles=await Cesium.Cesium3DTileset.fromUrl(
        "https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/"+spec+"/tileset.json",
        {
          maximumScreenSpaceError:24,
          cacheBytes:48*1024*1024,
          maximumCacheOverflowBytes:16*1024*1024,
          dynamicScreenSpaceError:true
        }
      );
      if(isDestroyed()||viewer.isDestroyed()){
        if(!tiles.isDestroyed())tiles.destroy();
        return null;
      }
      tiles.show=true;
      // tileset.jsonの取得成功と、実際の建物タイル表示完了は別。
      // タイル読み込みイベントを監視し、接続しただけで「表示中」のままにしない。
      let sawTileLoad=false;
      let failedTileCount=0;
      tiles.tileLoadProgressEvent.addEventListener((pending)=>{
        if(isDestroyed()||viewer.isDestroyed())return;
        if(pending>0){
          sawTileLoad=true;
          onStatus("3D建物タイルを読み込んでいます（"+pending+"件待機）…");
        }else if(sawTileLoad){
          onStatus("駅周辺の3D建物を表示しました（"+spec+"）");
        }
      });
      tiles.tileFailed.addEventListener(()=>{
        failedTileCount++;
        if(!isDestroyed())onStatus("建物タイルの一部を取得できません。再試行しています…");
      });
      tiles.allTilesLoaded.addEventListener(()=>{
        if(!isDestroyed())onStatus("駅周辺の3D建物を表示しました（"+spec+"）");
      });
      viewer.scene.primitives.add(tiles);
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
  let graph=await loadRoadNetwork(startPosition,450);
  const stationPosition={lat:startPosition.lat,lng:startPosition.lng};
  let entranceSearch=graph.nodes.size?findEntranceStart(graph,stationPosition):null;
  if(!entranceSearch){
    onStatus("駅出口周辺の道路を広い範囲から探しています…");
    const wider=await loadRoadNetwork(startPosition,850);
    const found=wider.nodes.size?findEntranceStart(wider,stationPosition):null;
    if(found){graph=wider;entranceSearch=found;}
  }
  if(!graph.nodes.size)throw new Error("駅周辺の道路データが見つかりませんでした");
  if(!entranceSearch)throw new Error("駅出口から接続できる地上道路が見つかりませんでした");
  const start=entranceSearch.candidates[0];
  let currentNode=start.roadNode;
  let position={lat:currentNode.lat,lng:currentNode.lng};
  let heading=0,moving=false,activeEdgeNode=null,destroyed=false,frame=0;
  const canvas=document.createElement("canvas");
  canvas.className="walk-2d-canvas";
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label",stationName+"駅周辺の道路地図。道路に沿って移動します");
  container.replaceChildren(canvas);
  const ctx=canvas.getContext("2d");
  const gateButton=document.getElementById("btn-walk-enter-gate");
  if(gateButton){gateButton.classList.add("hidden");gateButton.onclick=onEnterGate;}
  const entrances=graph.entrances.map(e=>({...e,distance:distanceM(position,e)})).filter(e=>e.distance<600);
  const bounds=()=>{
    const rect=container.getBoundingClientRect();
    const dpr=Math.min(window.devicePixelRatio||1,2);
    const w=Math.max(320,rect.width),h=Math.max(300,rect.height);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    return{w,h};
  };
  const project=(p,w,h,scale)=>{
    const x=(p.lng-position.lng)*111320*Math.cos(position.lat*Math.PI/180);
    const y=(p.lat-position.lat)*110540;
    return{x:w/2+x*scale,y:h/2-y*scale};
  };
  const draw=()=>{
    if(destroyed)return;
    const {w,h}=bounds();
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle="#edf0e8";ctx.fillRect(0,0,w,h);
    const scale=Math.min(w,h)/760;
    for(const way of graph.ways){
      if(!way.points||way.points.length<2)continue;
      const highway=way.tags.highway;
      const width=/primary|trunk/.test(highway)?8:/secondary|tertiary/.test(highway)?6:4;
      ctx.beginPath();
      way.points.forEach((p,i)=>{const q=project({lat:p.lat,lng:p.lon},w,h,scale);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});
      ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#a8aaa4";ctx.lineWidth=width+2;ctx.stroke();
      ctx.strokeStyle="#fffdf7";ctx.lineWidth=width;ctx.stroke();
    }
    for(const e of entrances){
      const q=project(e,w,h,scale);
      ctx.beginPath();ctx.arc(q.x,q.y,5,0,Math.PI*2);ctx.fillStyle="#23865c";ctx.fill();ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke();
    }
    const p={x:w/2,y:h/2};
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(heading*Math.PI/180);
    ctx.beginPath();ctx.moveTo(0,-15);ctx.lineTo(10,12);ctx.lineTo(0,7);ctx.lineTo(-10,12);ctx.closePath();
    ctx.fillStyle="#d65343";ctx.fill();ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke();ctx.restore();
    ctx.fillStyle="#35433c";ctx.font="12px sans-serif";ctx.fillText("北 ↑",12,20);
    ctx.fillStyle="rgba(255,255,255,.92)";ctx.fillRect(8,h-34,Math.min(w-16,240),25);
    ctx.fillStyle="#34443b";ctx.font="12px sans-serif";ctx.fillText("道路上のみ移動できます ・ "+stationName+"駅周辺",16,h-17);
    const close=entrances.map(e=>({...e,distance:distanceM(position,e)})).filter(e=>e.distance<=22).sort((a,b)=>a.distance-b.distance)[0];
    if(gateButton)gateButton.classList.toggle("hidden",!close);
  };
  const updateStatus=()=>{
    const d=entrances.length?Math.min(...entrances.map(e=>distanceM(position,e))):Infinity;
    onStatus(d<=22?"駅出口前に到着しました。改札に入れます。":"道路に沿って歩いています。最寄り出口まで "+(Number.isFinite(d)?Math.round(d)+"m":"出口情報なし"));
  };
  const move=async direction=>{
    if(moving||destroyed)return;
    let next;
    if(activeEdgeNode)next=activeEdgeNode;
    else{
      const desired={forward:heading,right:heading+90,back:heading+180,left:heading-90}[direction];
      const candidates=currentNode.edges.map(e=>({node:graph.nodes.get(e.to),len:e.len})).filter(x=>x.node)
        .map(x=>({...x,angle:bearing(currentNode,x.node)}))
        .map(x=>({...x,diff:Math.abs(((x.angle-desired+540)%360)-180)}))
        .filter(x=>x.diff<=70).sort((a,b)=>a.diff-b.diff);
      if(!candidates.length){onStatus("その方向に続く道路がありません。交差点で別の方向を選んでください");return;}
      next=candidates[0].node;activeEdgeNode=next;
    }
    moving=true;
    const length=distanceM(position,next),travel=Math.min(12,length),ratio=length?travel/length:1;
    const from={...position},to={lat:from.lat+(next.lat-from.lat)*ratio,lng:from.lng+(next.lng-from.lng)*ratio};
    const startHeading=heading,targetHeading=bearing(position,next);
    const delta=((targetHeading-startHeading+540)%360)-180;
    const began=performance.now(),duration=Math.max(350,travel/1.25*1000);
    const animate=now=>{
      if(destroyed)return;
      const t=Math.min(1,(now-began)/duration),ease=t*t*(3-2*t);
      position={lat:from.lat+(to.lat-from.lat)*ease,lng:from.lng+(to.lng-from.lng)*ease};
      heading=(startHeading+delta*ease+360)%360;
      draw();
      if(t<1){frame=requestAnimationFrame(animate);return;}
      if(travel>=length-.2){currentNode=next;activeEdgeNode=null;}
      moving=false;updateStatus();
    };
    frame=requestAnimationFrame(animate);
  };
  const keyHandler=e=>{
    if(e.target instanceof HTMLElement&&/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
    const key=e.key.toLowerCase(),dirs={arrowup:"forward",w:"forward",arrowright:"right",d:"right",arrowdown:"back",s:"back",arrowleft:"left",a:"left"};
    if(dirs[key]){e.preventDefault();move(dirs[key]);}
  };
  window.addEventListener("keydown",keyHandler);
  const resizeObserver=new ResizeObserver(draw);resizeObserver.observe(container);
  const first= currentNode.edges.map(e=>graph.nodes.get(e.to)).find(Boolean);
  if(first)heading=bearing(currentNode,first);
  draw();updateStatus();
  if(entranceSearch.source==="nearby_ground_road")onStatus("駅出口データがないため、最寄りの地上道路から開始しました");
  else onStatus("2D道路地図を表示しました。道路に沿って移動できます");
  return{move,destroy:()=>{destroyed=true;cancelAnimationFrame(frame);resizeObserver.disconnect();window.removeEventListener("keydown",keyHandler);if(gateButton)gateButton.onclick=null;container.replaceChildren();}};
}
