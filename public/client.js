import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const socket = window.io();
const $ = id => document.getElementById(id);
const stageNames = [
  ["THE IMPOSSIBLE RUN","SKY-CITY PARKOUR"],
  ["THE LIVING OBJECTS","HIDE FROM THE SEEKERS"],
  ["THE LAST ISLAND","FLOATING ISLAND SURVIVAL"],
  ["NEON OVERDRIVE","HOVER-RACE CIRCUIT"],
  ["THE MEMORY MAZE","REMEMBER THE SAFE PATH"],
  ["GRAVITY NIGHTMARE","FLOOR-TO-CEILING RUN"],
  ["THE REALITY BREAKER","THE FINAL TWO"]
];
let roomCode = "";
let isHost = false;
let latestRoom = null;
let activeStage = -1;
let localAlive = true;
let finished = false;
let lastSend = 0;
let lastToast = 0;
let role = "runner";
let stageStartedAt = 0;
let gravitySign = 1;
let lastGravityFlip = -1;
let memoryPath = [[4,2],[3,2],[3,3],[2,3],[2,2],[1,2],[0,2]];
let memoryShown = false;
let stageProgress = 0;

const canvas = $("world");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x091523);
scene.fog = new THREE.FogExp2(0x091523, 0.012);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 450);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
canvas.style.opacity = "0.9";

const clock = new THREE.Clock();
const keys = {};
const platforms = [];
const solidBoxes = [];
const movingObjects = [];
const remotePlayers = new Map();
let localMesh = null;
let localMaterial = null;
let local = { x:0, y:1, z:22, vx:0, vy:0, vz:0, yaw:0, pitch:0.22, onGround:true };
let worldTime = 0;
let stageConfig = null;
let playerRole = "runner";
let lastPositionSend = 0;
let pointerLocked = false;
let dragLook = false;
let lastMouse = {x:0,y:0};
let boostUntil = 0;
let boostReady = 0;
let localFinished = false;
let localEliminated = false;

function showScreen(id) {
  ["home","lobby","game"].forEach(name => $(name).classList.toggle("hidden", name !== id));
  canvas.style.opacity = id === "home" ? "0.9" : id === "lobby" ? "0.48" : "1";
}
function nameValue(){ return $("playerName").value.trim() || "Player"; }
function error(message){ $("homeError").textContent = message || ""; }
function toast(message){
  $("stageToast").textContent = message;
  $("stageToast").classList.remove("hidden");
  lastToast = Date.now();
  setTimeout(() => { if (Date.now() - lastToast >= 2400) $("stageToast").classList.add("hidden"); }, 2450);
}
function buildStagePreview(){
  $("stagePreview").innerHTML = "";
  stageNames.forEach((s,i) => {
    const row = document.createElement("div");
    row.className = "stage-item";
    row.innerHTML = '<span class="stage-number">'+String(i+1).padStart(2,"0")+'</span><div><b>'+s[0]+'</b><small>'+s[1]+'</small></div>';
    $("stagePreview").appendChild(row);
  });
}
function createRoom(){
  error("");
  socket.emit("room:create",{name:nameValue()},result=>{
    if(!result?.ok) return error("Could not create a tournament. Please try again.");
    roomCode=result.code; isHost=true; showScreen("lobby");
  });
}
function joinRoom(){
  error("");
  const code=$("roomCode").value.trim().toUpperCase();
  if(code.length!==5) return error("Enter the five-character room code.");
  socket.emit("room:join",{code,name:nameValue()},result=>{
    if(!result?.ok) return error(result?.error || "Could not join the tournament.");
    roomCode=result.code; isHost=false; showScreen("lobby");
  });
}
$("createBtn").addEventListener("click",createRoom);
$("joinBtn").addEventListener("click",joinRoom);
$("roomCode").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,5));
$("startBtn").addEventListener("click",()=>socket.emit("game:start",{code:roomCode},r=>{if(!r?.ok) $("lobbyNote").textContent=r?.error || "Could not start.";}));
$("returnBtn").addEventListener("click",()=>{roomCode="";latestRoom=null;localAlive=true;localEliminated=false;localFinished=false;$("winner").classList.add("hidden");showScreen("home");});
buildStagePreview();

function material(color,roughness=0.72,metalness=0.08,emissive=0x000000){
  return new THREE.MeshStandardMaterial({color,roughness,metalness,emissive,emissiveIntensity:0.6});
}
const mats = {
  floor:material(0x252438,.92,.12),
  dark:material(0x171827,.8,.24),
  metal:material(0x77728a,.35,.72),
  cyan:material(0x42e6c5,.32,.55,0x08765e),
  blue:material(0x7956d8,.38,.45,0x29105e),
  gold:material(0xffc45e,.38,.5,0x805018),
  red:material(0xff5b72,.45,.3,0x641326),
  safe:material(0x42b879,.4,.3,0x105a36),
  unsafe:material(0xc34b72,.5,.25,0x68152f)
};
function addLight(){
  scene.add(new THREE.HemisphereLight(0xc9e6ff,0x182333,1.45));
  const sun=new THREE.DirectionalLight(0xffe9ce,2.25);
  sun.position.set(-24,42,18); sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.camera.left=-100; sun.shadow.camera.right=100;
  sun.shadow.camera.top=100; sun.shadow.camera.bottom=-100;
  scene.add(sun);
  const rim=new THREE.PointLight(0xff8b58,85,130);
  rim.position.set(18,15,-35); scene.add(rim);
  const accent=new THREE.PointLight(0x9c72ff,65,110);
  accent.position.set(-24,10,20);scene.add(accent);
}
function box(x,y,z,w,h,d,mat,collide=true){
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true;
  scene.add(mesh);
  if(collide){ platforms.push({x,y,z,w,h,d,top:y+h/2,bottom:y-h/2}); if(h>1.4&&w<30&&d<30) solidBoxes.push({x,y,z,w,h,d}); }
  return mesh;
}
function cylinder(x,y,z,r,h,mat){
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,16),mat);
  mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true; scene.add(mesh); return mesh;
}
function portal(z=-82){
  const ring=new THREE.Mesh(new THREE.TorusGeometry(3.2,.22,16,64),new THREE.MeshStandardMaterial({color:0x8afff1,emissive:0x20bdb1,emissiveIntensity:2,metalness:.65,roughness:.2}));
  ring.position.set(0,4,z); scene.add(ring);
  const core=new THREE.PointLight(0x54fff0,90,30);core.position.set(0,4,z);scene.add(core);
  const base=box(0,.2,z,10,.4,3,mats.dark,false);
  return ring;
}
function addPlayerMesh(id,isLocal=false,color=0x8de9e3){
  const group=new THREE.Group();
  const suit=new THREE.MeshStandardMaterial({color:isLocal?0xf4d58a:color,roughness:.38,metalness:.42,emissive:isLocal?0x6a3b13:0x07151d,emissiveIntensity:.7});
  const body=new THREE.Mesh(new THREE.CapsuleGeometry(.48,1.0,5,10),suit);
  body.position.y=1.12; body.castShadow=true; group.add(body);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.34,18,14),new THREE.MeshStandardMaterial({color:0xf1e8d8,roughness:.5,metalness:.12}));
  head.position.y=2.05;head.castShadow=true;group.add(head);
  const visor=new THREE.Mesh(new THREE.BoxGeometry(.48,.16,.12),new THREE.MeshStandardMaterial({color:0x241b38,metalness:.8,roughness:.2,emissive:0xff8a4c,emissiveIntensity:.75}));
  visor.position.set(0,2.08,-.25);group.add(visor);
  const light=new THREE.PointLight(color,isLocal?2:0.7,4);light.position.y=1.5;group.add(light);
  group.userData={id,isLocal,target:new THREE.Vector3()};
  scene.add(group);
  return group;
}
function clearWorld(){
  for(const child of [...scene.children]){
    scene.remove(child);
    if(child.geometry) child.geometry.dispose();
    if(child.material){if(Array.isArray(child.material))child.material.forEach(m=>m.dispose());else child.material.dispose();}
  }
  platforms.length=0;solidBoxes.length=0;movingObjects.length=0;
  remotePlayers.clear();localMesh=null;
}
function addArchitecture(){
  for(let i=0;i<12;i++){
    const x=(i%4-1.5)*24;
    const z=-i*11+25;
    const h=12+(i%3)*7;
    const tower=box(x,h/2,z,5,h,5,material(0x253b50,.55,.65),false);
    const stripe=box(x,h*.55,z-2.56,3,.22,.08,mats.cyan,false);
    tower.userData.decor=true; stripe.userData.decor=true;
  }
}
function buildRaceCourse(final=false){
  const xs=final?[0,5,-4,4,-5,0,3,-2,0]:[0,4,-3,3,-4,0,4,-2,0];
  for(let i=0;i<xs.length;i++){
    const z=18-i*12;
    // Wider, deeper platforms make jumps more forgiving while keeping the zig-zag course.
    const startOrFinish=i===0||i===xs.length-1;
    const width=startOrFinish?17:11;
    const depth=startOrFinish?13:10;
    const y=i%3===0?0:1.1;
    const top=y+.45;
    box(xs[i],y,z,width,.9,depth,i%2?mats.dark:mats.metal);
    // Warm metallic front/back trim and softly glowing side rails.
    box(xs[i],top+.06,z-depth/2,width,.12,.22,mats.gold,false);
    box(xs[i],top+.06,z+depth/2,width,.12,.22,mats.gold,false);
    box(xs[i]-width/2,top+.08,z,.18,.16,depth,mats.cyan,false);
    box(xs[i]+width/2,top+.08,z,.18,.16,depth,mats.cyan,false);
    if(i>0&&i<xs.length-1){
      box(xs[i]-width/2,.85,z,.25,1.5,depth,mats.cyan,false);
      box(xs[i]+width/2,.85,z,.25,1.5,depth,mats.cyan,false);
    }
    if(i%2===1){
      const bar=box(xs[i]*.5,.8,z-depth/2,5,.35,.45,mats.red,false);
      movingObjects.push({mesh:bar,kind:"bar",baseX:bar.position.x,baseZ:bar.position.z,phase:i});
    }
  }
  portal(-88);
}
function buildWarehouse(){
  box(0,-.5,-12,52,1,78,mats.floor);
  for(let i=0;i<24;i++){
    const x=((i*13)%39)-19;
    const z=12-((i*17)%60);
    if(Math.abs(x)<3&&z>0) continue;
    const w=2.4+(i%3)*.7,h=1.5+(i%4)*.45;
    box(x,h/2,z,w,h,2.5,i%4===0?mats.blue:mats.dark);
  }
  for(let x=-24;x<=24;x+=8){
    box(x,4,-48,.35,8,.35,mats.cyan,false);
  }
  const beacon=cylinder(0,2,-48,3,.5,mats.cyan);beacon.rotation.x=Math.PI/2;
}
function buildIslandArena(){
  const spots=[[0,0,22],[-3,0,14],[3,1,6],[-3,2,-2],[3,1,-10],[-3,0,-18],[3,2,-26],[-3,1,-34],[0,2,-42]];
  spots.forEach((p,i)=>{
    const r=i===0?8:5.3;
    cylinder(p[0],p[1]-.5,p[2],r,1.1,i%2?mats.blue:mats.safe);
    platforms.push({x:p[0],y:p[1]-.5,z:p[2],w:r*2,h:1.1,d:r*2,top:p[1]+.05,bottom:p[1]-1.05});
    const glow=cylinder(p[0],p[1]+.08,p[2],r*.75,.08,mats.cyan);glow.position.y=p[1]+.08;
  });
  const danger=new THREE.Mesh(new THREE.CylinderGeometry(30,30,.5,48),new THREE.MeshStandardMaterial({color:0xb63748,emissive:0x601020,emissiveIntensity:1,transparent:true,opacity:.75}));
  danger.position.set(0,-8,-18);scene.add(danger);movingObjects.push({mesh:danger,kind:"hazard"});
}
function buildRaceTrack(){
  box(0,-.55,-34,24,1.1,112,mats.dark);
  box(-12,.2,-34,.45,1.5,112,mats.cyan,false);box(12,.2,-34,.45,1.5,112,mats.cyan,false);
  for(let i=0;i<11;i++){
    const z=12-i*9;
    box(0,.12,z,22,.16,.3,i%2?mats.blue:mats.cyan,false);
    if(i%2===0){
      const obstacle=box((i%4-1.5)*3,.8,z-4,2.1,1.6,1.3,mats.red,false);
      movingObjects.push({mesh:obstacle,kind:"track",baseX:obstacle.position.x,baseZ:obstacle.position.z,phase:i});
    }
  }
  for(let i=0;i<5;i++){
    const pad=box((i%2?4:-4),.1,5-i*18,3,.15,4,mats.cyan,false);
    pad.material=material(0x27c9c6,.25,.55,0x0c7775);
  }
  portal(-91);
}
function buildMemoryMaze(){
  box(0,-.65,0,24,.5,50,mats.dark);
  box(0,.1,22,10,.7,5,mats.metal);
  const safe=new Set(memoryPath.map(p=>p.join(",")));
  for(let r=0;r<5;r++)for(let c=0;c<5;c++){
    const x=(c-2)*4,z=(r-2)*4;
    const tile=box(x,-.05,z,3.7,.55,3.7,safe.has(r+","+c)?mats.safe:mats.unsafe);
    tile.userData={row:r,col:c,safe:safe.has(r+","+c)};
    if(safe.has(r+","+c)) tile.material=material(0x36b8a8,.35,.35,0x0d665e);
    else tile.material=material(0x35465a,.55,.25,0x101b2a);
  }
  box(0,.1,13,10,.7,4,mats.metal);
  box(0,.1,-13,10,.7,4,mats.metal);
  portal(-19);
  setTimeout(()=>{
    if(activeStage!==4)return;
    memoryShown=true;
    for(const child of scene.children){
      if(child.userData?.row!==undefined){
        child.material=material(0x35465a,.55,.25,0x101b2a);
      }
    }
    toast("THE SAFE PATH IS GONE. TRUST YOUR MEMORY.");
  },5200);
}
function buildGravityCourse(){
  box(0,-.5,0,18,1,50,mats.dark);
  box(0,13.3,-28,18,1,38,mats.blue);
  for(let i=0;i<8;i++){
    const z=10-i*10;
    const x=(i%2?4:-4);
    box(x,.7,z,6,1.1,5,i%2?mats.metal:mats.safe);
    const ceiling=box(-x,12.5,z-5,6,1,5,mats.blue);
  }
  portal(-79);
}
function buildStage(index){
  worldTime=0;
  clearWorld();
  addLight();
  addArchitecture();
  stageConfig=latestRoom?.stage || {};
  gravitySign=1;lastGravityFlip=-1;memoryShown=false;localFinished=false;
  const skyColors=[0x211735,0x192c32,0x302044,0x171d38,0x35202b,0x182d3a,0x281a37];
  scene.background=new THREE.Color(skyColors[index]||0x211735);
  scene.fog=new THREE.FogExp2(scene.background, index===1?.006:.009);
  if(index===0)buildRaceCourse(false);
  if(index===1)buildWarehouse();
  if(index===2)buildIslandArena();
  if(index===3)buildRaceTrack();
  if(index===4)buildMemoryMaze();
  if(index===5)buildGravityCourse();
  if(index===6)buildRaceCourse(true);
  localMesh=addPlayerMesh(socket.id,true,playerRole==="seeker"?0xff697e:0x78eee2);
  localMesh.position.set(local.x,local.y,local.z);
  if(index===1&&playerRole==="seeker")toast("YOU ARE A SEEKER. TAG THE RUNNERS!");
  else if(index===1)toast("HIDE, MOVE AND SURVIVE THE SEEKERS.");
  else toast("STAGE "+String(index+1).padStart(2,"0")+" — "+stageNames[index][0]);
  $("roleBanner").classList.toggle("hidden",index!==1);
  $("roleBanner").textContent=playerRole==="seeker"?"SEEKER — TAG THE RUNNERS":"RUNNER — AVOID THE SEEKERS";
  $("eliminated").classList.add("hidden");
  $("winner").classList.add("hidden");
}
function resetLocalFromRoom(me){
  if(!me)return;
  local.x=me.x;local.y=me.y;local.z=me.z;
  local.vx=0;local.vy=0;local.vz=0;local.onGround=true;
  localFinished=false;stageProgress=0;localEliminated=me.alive===false;localAlive=me.alive!==false;
  if(localMesh)localMesh.position.set(local.x,local.y,local.z);
}
function updateRoom(room){
  latestRoom=room;roomCode=room.code;isHost=room.hostId===socket.id;
  $("roomCodeLabel").textContent=room.code;$("bigRoomCode").textContent=room.code;$("gameRoomCode").textContent=room.code;
  $("playerCount").textContent=room.players.length+" / 16";
  if(room.status==="lobby"){
    showScreen("lobby");
    renderLobbyPlayers(room.players);
    $("startBtn").classList.toggle("hidden",!isHost);
    $("lobbyNote").textContent=isHost?"You are the host. Start when at least two players are ready.":"Waiting for the host to start the tournament.";
  }else if(room.status==="playing"){
    showScreen("game");
    const me=room.players.find(p=>p.id===socket.id);
    if(activeStage!==room.stageIndex){
      activeStage=room.stageIndex;
      playerRole=me?.role||"runner";
      stageStartedAt=room.stageStartedAt||Date.now();
      buildStage(activeStage);
      resetLocalFromRoom(me);
    }
    if(me){
      if(me.alive===false&&!localEliminated){
        localAlive=false;localEliminated=true;$("eliminated").classList.remove("hidden");
      }
      $("yourScore").textContent=me.score;
      $("yourStatus").textContent=!me.alive?"ELIMINATED":me.finished?"FINISHED":me.role.toUpperCase();
    }
    $("stageEyebrow").textContent="STAGE "+String(room.stageIndex+1).padStart(2,"0")+" / 07";
    $("stageTitle").textContent=room.stage.name;
    $("stageDescription").textContent=room.stage.description;
    $("qualifiedCount").textContent=room.players.filter(p=>p.alive&&p.finished).length+" / "+room.stage.qualify;
    renderGamePlayers(room.players);
  }else if(room.status==="finished"){
    showScreen("game");
    const champ=room.players.find(p=>p.id===room.winnerId);
    $("winnerName").textContent=champ?champ.name.toUpperCase():"CHAMPION";
    $("winner").classList.remove("hidden");
    $("eliminated").classList.add("hidden");
  }
}
function renderLobbyPlayers(players){
  const target=$("playerList");target.innerHTML="";
  players.forEach(p=>{
    const row=document.createElement("div");row.className="player";
    const name=document.createElement("span");name.textContent=p.name+(p.id===socket.id?" (YOU)":"");
    const tag=document.createElement("small");tag.textContent=p.id===latestRoom.hostId?"HOST":"READY";
    row.append(name,tag);target.appendChild(row);
  });
}
function renderGamePlayers(players){
  const target=$("gamePlayers");target.innerHTML="";
  [...players].sort((a,b)=>Number(b.alive)-Number(a.alive)||b.progress-a.progress).slice(0,16).forEach(p=>{
    const row=document.createElement("div");row.className="mini-player"+(!p.alive?" out":"");
    const name=document.createElement("span");name.textContent=p.name+(p.id===socket.id?" •":"");
    const status=document.createElement("small");status.textContent=!p.alive?"OUT":p.finished?"DONE":Math.round(p.progress)+"%";
    row.append(name,status);target.appendChild(row);
  });
}
socket.on("room:update",updateRoom);
socket.on("players:positions",players=>{
  for(const p of players){
    if(p.id===socket.id){
      if(p.alive===false&&!localEliminated){localAlive=false;localEliminated=true;$("eliminated").classList.remove("hidden");}
      continue;
    }
    let avatar=remotePlayers.get(p.id);
    if(!avatar){
      avatar=addPlayerMesh(p.id,false,p.role==="seeker"?0xff667c:0x8da9ff);
      remotePlayers.set(p.id,avatar);
    }
    avatar.visible=p.alive!==false;
    avatar.userData.target.set(p.x,p.y,p.z);
  }
});
socket.on("connect_error",()=>error("Connection problem. Refresh the page and try again."));

function addWorldDecor(){
  // intentionally empty: stage-specific scenery is built in buildStage()
}
function onResize(){
  camera.aspect=window.innerWidth/window.innerHeight;camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth,window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.8));
}
window.addEventListener("resize",onResize);
canvas.addEventListener("click",()=>{if($("game").classList.contains("hidden"))return;if(canvas.requestPointerLock)canvas.requestPointerLock();});
document.addEventListener("pointerlockchange",()=>{pointerLocked=document.pointerLockElement===canvas;});
document.addEventListener("mousemove",e=>{
  if(pointerLocked){
    local.yaw-=e.movementX*.0025;
    local.pitch=Math.max(-.15,Math.min(.75,local.pitch+e.movementY*.0018));
  }else if(dragLook){
    local.yaw-=(e.clientX-lastMouse.x)*.006;
    local.pitch=Math.max(-.15,Math.min(.75,local.pitch+(e.clientY-lastMouse.y)*.004));
    lastMouse={x:e.clientX,y:e.clientY};
  }
});
canvas.addEventListener("pointerdown",e=>{if(!pointerLocked){dragLook=true;lastMouse={x:e.clientX,y:e.clientY};}});
window.addEventListener("pointerup",()=>dragLook=false);
window.addEventListener("keydown",e=>{
  keys[e.code]=true;
  if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.code))e.preventDefault();
});
window.addEventListener("keyup",e=>keys[e.code]=false);
window.addEventListener("blur",()=>{Object.keys(keys).forEach(k=>keys[k]=false);dragLook=false;});

function eliminateLocal(reason){
  if(localEliminated)return;
  localAlive=false;localEliminated=true;
  socket.emit("player:update",{code:roomCode,x:local.x,y:local.y,z:local.z,progress:stageProgress,alive:false});
  $("eliminated").classList.remove("hidden");
  if(reason)toast(reason);
}
function updateMovement(dt){
  if(!latestRoom||latestRoom.status!=="playing"||!localAlive||localFinished)return;
  const forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
  const side=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
  const len=Math.hypot(forward,side)||1;
  const f=forward/len,s=side/len;
  // Slower top speed and stronger braking make keyboard movement precise.
  const speedBase=activeStage===3?14:10;
  let speed=keys.ShiftLeft||keys.ShiftRight?speedBase*1.35:speedBase;
  if(activeStage===3&&Date.now()>boostReady&&(keys.ShiftLeft||keys.ShiftRight)){boostUntil=Date.now()+700;boostReady=Date.now()+3500;}
  if(Date.now()<boostUntil)speed=22;
  const forwardX=-Math.sin(local.yaw),forwardZ=-Math.cos(local.yaw);
  const rightX=Math.cos(local.yaw),rightZ=-Math.sin(local.yaw);
  const targetX=(forwardX*f+rightX*s)*speed;
  const targetZ=(forwardZ*f+rightZ*s)*speed;
  local.vx=THREE.MathUtils.damp(local.vx,targetX,12,dt);
  local.vz=THREE.MathUtils.damp(local.vz,targetZ,12,dt);
  const oldX=local.x,oldY=local.y,oldZ=local.z;
  local.x+=local.vx*dt;local.z+=local.vz*dt;
  // Basic solid-wall collision keeps players inside the maze and track.
  for(const b of solidBoxes){
    if(local.y>b.y+b.h/2+2.8||local.y+2.2<b.y-b.h/2)continue;
    const insideX=Math.abs(local.x-b.x)<b.w/2+.42;
    const insideZ=Math.abs(local.z-b.z)<b.d/2+.42;
    if(insideX&&insideZ){
      const dx=Math.abs(local.x-b.x),dz=Math.abs(local.z-b.z);
      if(dx/b.w>dz/b.d)local.x=oldX;else local.z=oldZ;
    }
  }
  if(activeStage===4){
    const elapsed=(Date.now()-stageStartedAt)/1000;
    if(elapsed>5.3&&Math.abs(local.x)<10&&local.z<10&&local.z>-10){
      const col=Math.round(local.x/4+2),row=Math.round(local.z/4+2);
      if(row>=0&&row<=4&&col>=0&&col<=4){
        const safe=memoryPath.some(p=>p[0]===row&&p[1]===col);
        if(!safe)eliminateLocal("WRONG TILE — THE MAZE HAS LIED.");
      }
    }
  }
  if(activeStage===5){
    const elapsed=(Date.now()-stageStartedAt)/1000;
    gravitySign=elapsed%14<7?1:-1;
    if(gravitySign!==lastGravityFlip){lastGravityFlip=gravitySign;toast(gravitySign===1?"GRAVITY: FLOOR":"GRAVITY: CEILING");}
    local.vy+=(-gravitySign*24)*dt;
    if(keys.Space&&local.onGround){local.vy=gravitySign===1?10:-10;local.onGround=false;}
    local.y+=local.vy*dt;
    if(gravitySign===1&&local.y<=1){local.y=1;local.vy=0;local.onGround=true;}
    if(gravitySign===-1&&local.y>=10.5){local.y=10.5;local.vy=0;local.onGround=true;}
  }else{
    local.vy-=24*dt;
    if(keys.Space&&local.onGround){local.vy=10;local.onGround=false;}
    const prev=local.y;
    local.y+=local.vy*dt;
    let landed=false;
    if(local.vy<=0){
      for(const p of platforms){
        if(local.x>p.x-p.w/2+.15&&local.x<p.x+p.w/2-.15&&local.z>p.z-p.d/2+.15&&local.z<p.z+p.d/2-.15){
          if(prev>=p.top-.25&&local.y<=p.top){local.y=p.top;local.vy=0;local.onGround=true;landed=true;break;}
        }
      }
    }
    if(!landed)local.onGround=false;
  }
  if(activeStage===2&&local.y<-7)eliminateLocal("YOU FELL INTO THE VOID.");
  if(local.y<-9)eliminateLocal("YOU FELL OUT OF THE WORLD.");
  if(activeStage===0||activeStage===3||activeStage===4||activeStage===5||activeStage===6){
    const finishZ=activeStage===3?-85:activeStage===4?-11:-80;
    if(local.z<finishZ&&!localFinished){
      localFinished=true;stageProgress=100;
      socket.emit("player:update",{code:roomCode,x:local.x,y:local.y,z:local.z,progress:100,finished:true,alive:true});
      toast("PORTAL REACHED — QUALIFIED!");
    }
  }
  if(activeStage===1||activeStage===2){
    stageProgress=Math.min(99,((Date.now()-stageStartedAt)/(stageConfig?.duration*1000||65000))*100);
  }else if(!localFinished){
    stageProgress=Math.max(stageProgress,Math.min(99,Math.max(0,(22-local.z)/105*100)));
  }
  if(localMesh){
    localMesh.position.set(local.x,local.y,local.z);
    localMesh.rotation.y=local.yaw;
  }
}
function updateWorld(dt){
  worldTime+=dt;
  for(const obj of movingObjects){
    if(obj.kind==="bar"){
      obj.mesh.position.x=obj.baseX+Math.sin(worldTime*1.6+obj.phase)*4.5;
    }else if(obj.kind==="track"){
      obj.mesh.position.x=obj.baseX+Math.sin(worldTime*1.2+obj.phase)*5;
    }else if(obj.kind==="hazard"){
      obj.mesh.position.y=-8+Math.sin(worldTime*.8)*1.4;
    }
  }
  for(const [id,avatar] of remotePlayers){
    const t=avatar.userData.target;
    avatar.position.lerp(t,Math.min(1,dt*9));
    avatar.rotation.y=Math.atan2(local.x-avatar.position.x,local.z-avatar.position.z);
  }
}
function updateCamera(dt){
  if(!localMesh)return;
  const distance=9.5;
  const desired=new THREE.Vector3(
    local.x+Math.sin(local.yaw)*distance,
    local.y+3.5+local.pitch*2.5,
    local.z+Math.cos(local.yaw)*distance
  );
  camera.position.lerp(desired,Math.min(1,dt*5));
  camera.lookAt(local.x,local.y+1.25,local.z);
}
function updateHud(){
  if(!latestRoom||latestRoom.status!=="playing")return;
  const remaining=Math.max(0,Math.ceil(((latestRoom.stageDeadline||Date.now())-Date.now())/1000));
  $("timer").textContent=String(Math.floor(remaining/60)).padStart(2,"0")+":"+String(remaining%60).padStart(2,"0");
  const me=latestRoom.players.find(p=>p.id===socket.id);
  if(me)$("yourScore").textContent=me.score;
  $("qualifiedCount").textContent=latestRoom.players.filter(p=>p.alive&&p.finished).length+" / "+(latestRoom.stage?.qualify||0);
}
function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),.04);
  if(latestRoom?.status==="playing"){
    updateMovement(dt);updateWorld(dt);updateCamera(dt);updateHud();
    if(Date.now()-lastPositionSend>120&&localAlive){
      lastPositionSend=Date.now();
      socket.emit("player:update",{code:roomCode,x:local.x,y:local.y,z:local.z,progress:stageProgress,alive:true,finished:localFinished});
    }
  }else{
    worldTime+=dt;
    camera.position.lerp(new THREE.Vector3(Math.sin(worldTime*.08)*5,13,38),dt*.25);
    camera.lookAt(0,0,-18);
  }
  renderer.render(scene,camera);
}
function buildMenuWorld(){
  clearWorld();addLight();addArchitecture();
  box(0,-2,-25,150,2,150,mats.dark,false);
  for(let i=0;i<8;i++){
    const x=(i%4-1.5)*15,z=-i*12+10;
    const p=box(x,Math.sin(i)*2,z,7,1,7,i%2?mats.blue:mats.metal,false);
    const beacon=cylinder(x,3,z,.08,5,mats.cyan);
  }
  portal(-40);
}
buildMenuWorld();
animate();

document.addEventListener("click",e=>{if(!$("game").classList.contains("hidden")&&!pointerLocked&&!e.target.closest("button,input,a")&&canvas.requestPointerLock)canvas.requestPointerLock();});
