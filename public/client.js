import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const socket = window.io();
const $ = id => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x11131d);
scene.fog = new THREE.FogExp2(0x11131d, 0.009);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 500);
const renderer = new THREE.WebGLRenderer({ canvas: $("world"), antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const clock = new THREE.Clock();
const keys = {};
const remotePlayers = new Map();
const enemies = [];
const phaseObjects = [];
const decor = [];
const mats = {
  ground: new THREE.MeshStandardMaterial({color:0x282a32,roughness:.94}),
  concrete: new THREE.MeshStandardMaterial({color:0x484653,roughness:.82}),
  dark: new THREE.MeshStandardMaterial({color:0x171923,roughness:.48,metalness:.55}),
  metal: new THREE.MeshStandardMaterial({color:0x777481,roughness:.32,metalness:.72}),
  mint: new THREE.MeshStandardMaterial({color:0x70e0c0,roughness:.25,metalness:.48,emissive:0x145c48,emissiveIntensity:1.1}),
  gold: new THREE.MeshStandardMaterial({color:0xf0bd71,roughness:.28,metalness:.62,emissive:0x5d3510,emissiveIntensity:.6}),
  violet: new THREE.MeshStandardMaterial({color:0x8d6be8,roughness:.3,metalness:.4,emissive:0x3b1b80,emissiveIntensity:1.3}),
  red: new THREE.MeshStandardMaterial({color:0xff6373,roughness:.35,metalness:.35,emissive:0x7a1424,emissiveIntensity:.8})
};
let mode = "menu";
let selectedSkin = "volt";
const skinColors = {volt:0xe9b75f,nova:0x76b9ed,shade:0x9a7bd1};
let roomCode = "";
let isHost = false;
let latestRoom = null;
let player = {x:0,y:0,z:12,vx:0,vy:0,vz:0,yaw:0,health:100,energy:100,onGround:true};
let playerMesh = null;
let lastLook = {x:0,y:0};
let pointerLocked = false;
let dragLook = false;
let realityShift = false;
let attackCooldown = 0;
let weaponMode = 1;
const weaponProfiles = {
  1:{name:"PULSE RIFLE",short:"PULSE",capacity:24,reserve:120,damage:34,interval:.34,range:58,cone:.78,reload:1.35,color:0x70e0c0},
  2:{name:"RAPID SMG",short:"RAPID",capacity:48,reserve:192,damage:17,interval:.13,range:34,cone:.72,reload:1.1,color:0xf0bd71},
  3:{name:"NOVA SHOTGUN",short:"NOVA",capacity:8,reserve:48,damage:14,interval:.82,range:25,cone:.57,reload:1.55,color:0xff8b70},
  4:{name:"PHASE SNIPER",short:"SNIPER",capacity:5,reserve:30,damage:88,interval:1.15,range:95,cone:.965,reload:1.8,color:0x9c7cff},
  5:{name:"ARC SIDEARM",short:"SIDEARM",capacity:16,reserve:96,damage:23,interval:.22,range:40,cone:.84,reload:1.0,color:0x8be8ff}
};
let ammoByWeapon = {};
let reserveByWeapon = {};
let ammo = 24;
let reserveAmmo = 120;
let zoneElapsed = 0;
let zoneRadius = 57;
let zoneRing = null;
let zoneWarningCooldown = 0;
let reloading = false;
let reloadTimer = 0;
let tracerTimer = 0;
let tracers = [];
let dodgeCooldown = 0;
let pulseCooldown = 0;
let jumpQueued = false;
let lastNetSend = 0;
let worldTime = 0;
let kills = 0;
let missionEnded = false;
let extractionSent = false;
let toastTimer = 0;
const enemyStarts = [
  {id:"sentinel-1",x:-11,z:-13},{id:"sentinel-2",x:10,z:-19},
  {id:"sentinel-3",x:-8,z:-34},{id:"sentinel-4",x:12,z:-43},
  {id:"sentinel-5",x:0,z:-57}
];

function showScreen(id){
  ["home","lobby","game"].forEach(n=>$(n).classList.toggle("hidden",n!==id));
}
function nameValue(){return $("playerName").value.trim()||"Player";}
function showError(message){$("homeError").textContent=message||"";}
function toast(message){
  const el=$("gameToast");el.textContent=message;el.classList.remove("hidden");
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.add("hidden"),2300);
}
function makeBox(x,y,z,w,h,d,mat,group=scene){
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;
}
function addGlow(x,y,z,color=0x70e0c0,intensity=22,distance=18){
  const light=new THREE.PointLight(color,intensity,distance);light.position.set(x,y,z);scene.add(light);return light;
}
function makeCharacter(color=0xd6bd91,isLocal=false){
  const group=new THREE.Group();
  const body=new THREE.Mesh(new THREE.CapsuleGeometry(.48,.92,5,10),new THREE.MeshStandardMaterial({color,roughness:.4,metalness:.38,emissive:isLocal?0x38220c:0x07151a,emissiveIntensity:.5}));
  body.position.y=1.05;body.castShadow=true;group.add(body);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.31,18,14),new THREE.MeshStandardMaterial({color:0xe7dfd2,roughness:.48,metalness:.12}));
  head.position.y=1.94;head.castShadow=true;group.add(head);
  const visor=new THREE.Mesh(new THREE.BoxGeometry(.44,.13,.1),new THREE.MeshStandardMaterial({color:0x1a1b29,metalness:.7,roughness:.22,emissive:isLocal?0xffa45d:0x4cdbd0,emissiveIntensity:.9}));
  visor.position.set(0,1.98,-.25);group.add(visor);
  const gunBody=new THREE.Mesh(new THREE.BoxGeometry(.22,.22,.82),new THREE.MeshStandardMaterial({color:0x303746,metalness:.82,roughness:.25,emissive:isLocal?0x38220c:0x07151a,emissiveIntensity:.35}));
  gunBody.position.set(.53,.96,-.48);group.add(gunBody);
  const gunBarrel=new THREE.Mesh(new THREE.CylinderGeometry(.075,.09,.62,10),new THREE.MeshStandardMaterial({color:0x9ca6b5,metalness:.9,roughness:.2,emissive:0x3b8290,emissiveIntensity:.7}));
  gunBarrel.rotation.x=Math.PI/2;gunBarrel.position.set(.53,1.0,-1.12);group.add(gunBarrel);
  const gunCore=new THREE.Mesh(new THREE.BoxGeometry(.12,.12,.38),new THREE.MeshStandardMaterial({color:0x70e0c0,emissive:0x35c9a0,emissiveIntensity:1.8,metalness:.4}));
  gunCore.position.set(.53,1.1,-.55);group.add(gunCore);
  const glow=new THREE.PointLight(isLocal?0x70e0c0:0xff7d70,isLocal?1.8:.8,5);glow.position.y=1.4;group.add(glow);
  return group;
}
function makeEnemy(def){
  const group=new THREE.Group();
  const shell=new THREE.Mesh(new THREE.IcosahedronGeometry(1.05,1),new THREE.MeshStandardMaterial({color:0x3a3948,metalness:.8,roughness:.28,emissive:0x260c22,emissiveIntensity:.7}));
  shell.position.y=1.35;shell.castShadow=true;group.add(shell);
  const core=new THREE.Mesh(new THREE.SphereGeometry(.4,20,16),new THREE.MeshStandardMaterial({color:0xff6177,emissive:0xff243f,emissiveIntensity:2.4,metalness:.35,roughness:.2}));
  core.position.set(0,1.4,-.8);group.add(core);
  for(let i=0;i<3;i++){
    const spike=new THREE.Mesh(new THREE.ConeGeometry(.19,.72,6),mats.metal);
    spike.position.set(Math.cos(i*2.1)*.9,1.25+Math.sin(i*2.1)*.4,Math.sin(i*2.1)*.9);spike.rotation.z=Math.cos(i*2.1)*.7;group.add(spike);
  }
  const ring=new THREE.Mesh(new THREE.TorusGeometry(1.3,.055,8,28),new THREE.MeshStandardMaterial({color:0xff6a7c,emissive:0x9d2336,emissiveIntensity:1.5}));
  ring.rotation.x=Math.PI/2;ring.position.y=.2;group.add(ring);
  group.position.set(def.x,0,def.z);scene.add(group);
  const barBg=makeBox(0,2.75,0,1.8,.12,.12,mats.dark,group);
  const bar=makeBox(0,2.76,-.07,1.7,.08,.14,mats.red,group);
  const enemy={id:def.id,x:def.x,z:def.z,health:100,group,core,bar,attack:0,dead:false,phase:Math.random()*6};
  enemies.push(enemy);
  return enemy;
}
function clearScene(){
  for(const child of [...scene.children]){
    scene.remove(child);
    if(child.geometry)child.geometry.dispose();
    if(child.material){if(Array.isArray(child.material))child.material.forEach(m=>m.dispose());else child.material.dispose();}
  }
  enemies.length=0;phaseObjects.length=0;decor.length=0;remotePlayers.clear();playerMesh=null;
}
function buildCity(){
  clearScene();
  scene.background=new THREE.Color(realityShift?0x1a1230:0x11131d);
  scene.fog=new THREE.FogExp2(scene.background,.0085);
  scene.add(new THREE.HemisphereLight(0xd5dded,0x28202b,1.35));
  const sun=new THREE.DirectionalLight(0xffd9b0,2.3);sun.position.set(-28,45,18);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-90;sun.shadow.camera.right=90;sun.shadow.camera.top=90;sun.shadow.camera.bottom=-90;scene.add(sun);
  addGlow(-18,10,-20,0xff865c,75,75);addGlow(22,8,-40,0x8966ef,80,70);addGlow(0,6,-65,0x70e0c0,90,50);
  makeBox(0,-.7,-25,150,1.4,145,mats.ground);
  // Broken boulevard, side streets and raised curbs.
  makeBox(0,-.05,-25,13,.25,145,mats.concrete);
  makeBox(-7.1,.05,-25,.35,.35,145,mats.gold);makeBox(7.1,.05,-25,.35,.35,145,mats.gold);
  for(let i=0;i<15;i++){
    const z=20-i*10;
    makeBox(0,.09,z,.18,.08,4,mats.gold);
  }
  // City blocks with warm windows and varied silhouettes.
  const buildings=[
    [-19,8,-5,12,17,15],[-22,12,-31,15,25,17],[-20,10,-61,13,21,18],
    [20,11,-10,14,23,17],[22,8,-40,15,17,19],[19,14,-70,18,29,18],
    [-36,7,-20,12,15,14],[36,9,-55,13,19,15],[-38,12,-75,15,25,18],[39,8,-12,14,17,14]
  ];
  buildings.forEach((b,i)=>{
    const [x,y,z,w,h,d]=b;
    makeBox(x,y,z,w,h,d,i%2?mats.dark:mats.concrete);
    makeBox(x,y+h/2+.12,z,w+.4,.24,d+.4,mats.metal);
    for(let row=0;row<Math.floor(h/3);row++)for(let col=0;col<Math.floor(w/3);col++){
      const win=makeBox(x-w/2+1.5+col*3,1.8+row*3,z-d/2-.13,1.15,1.25,.08,(row+col+i)%4===0?mats.gold:mats.dark);
      if((row+col+i)%4===0)decor.push(win);
    }
    makeBox(x-w/2-.18,Math.max(2,h*.55),z,.22,Math.max(3,h*.7),.22,mats.mint);
  });
  // Street debris, lamps, barricades and a central landmark.
  for(let i=0;i<8;i++){
    const side=i%2?1:-1,z=8-i*9,x=side*(9+((i*7)%5));
    makeBox(x,.45,z,2.4,.9,2.2,i%3?mats.dark:mats.metal);
    const post=makeBox(side*9.4,2.4,z-3,.18,4.8,.18,mats.metal);
    makeBox(side*9.4,4.8,z-3,1.3,.16,.5,mats.gold);addGlow(side*9.4,4.5,z-3,0xffbd78,8,9);
  }
  // The Core gate at the end of the boulevard.
  makeBox(0,5,-77,16,10,1.2,mats.dark);
  makeBox(-7.1,5,-76.2,.35,10,.4,mats.gold);makeBox(7.1,5,-76.2,.35,10,.4,mats.gold);
  const gate=new THREE.Mesh(new THREE.TorusGeometry(4.3,.28,16,64),mats.mint);gate.position.set(0,5,-75.2);scene.add(gate);addGlow(0,5,-75,0x70e0c0,100,28);
  // Hidden phase objects: visible only when reality is shifted.
  for(let i=0;i<7;i++){
    const x=(i%2?1:-1)*(5+(i%3)*2),z=-8-i*9;
    const crystal=new THREE.Mesh(new THREE.OctahedronGeometry(1.15),mats.violet);crystal.position.set(x,2.4,z);crystal.rotation.set(.3,.5,.2);crystal.visible=false;scene.add(crystal);phaseObjects.push(crystal);
    const beam=makeBox(x,1,z,.12,2,.12,mats.violet);beam.visible=false;phaseObjects.push(beam);
  }
  enemyStarts.forEach(makeEnemy);
  zoneRing=new THREE.Mesh(new THREE.TorusGeometry(1,.12,8,128),new THREE.MeshBasicMaterial({color:0x72d9ff,transparent:true,opacity:.78}));
  zoneRing.rotation.x=Math.PI/2;zoneRing.position.set(0,.18,-30);zoneRing.scale.set(zoneRadius,zoneRadius,1);scene.add(zoneRing);
  playerMesh=makeCharacter(skinColors[selectedSkin]||skinColors.volt,true);scene.add(playerMesh);playerMesh.position.set(player.x,player.y,player.z);
  if(mode==="coop"&&latestRoom){
    for(const p of latestRoom.players){if(p.id!==socket.id)addRemotePlayer(p);}
    applyEnemySnapshot(latestRoom.enemies);
  }
}
function addRemotePlayer(p){
  if(remotePlayers.has(p.id))return;
  const avatar=makeCharacter(0x7c9bd2,false);scene.add(avatar);avatar.position.set(p.x,p.y,p.z);
  avatar.userData.playerId=p.id;remotePlayers.set(p.id,avatar);
}
function applyEnemySnapshot(snapshot){
  if(!snapshot)return;
  for(const enemy of enemies){if(snapshot[enemy.id]!==undefined)setEnemyHealth(enemy,snapshot[enemy.id]);}
}
function setEnemyHealth(enemy,value){
  enemy.health=Math.max(0,Math.min(100,value));enemy.bar.scale.x=Math.max(.001,enemy.health/100);enemy.bar.position.x=-(1.7-enemy.bar.scale.x*1.7)/2;
  enemy.dead=enemy.health<=0;enemy.group.visible=!enemy.dead;
  kills=enemies.filter(e=>e.dead).length;updateHud();
}
function updateHud(){
  const profile=weaponProfiles[weaponMode];
  $("ammoValue").textContent=(ammo+" / "+reserveAmmo)+(reloading?" · RELOAD":"");
  $("weaponValue").textContent=profile.short;
  const zoneLeft=Math.max(0,240-zoneElapsed);
  $("zoneValue").textContent=Math.floor(zoneLeft/60)+":"+String(Math.floor(zoneLeft%60)).padStart(2,"0");
  $("healthValue").textContent=Math.ceil(player.health);$("healthBar").style.width=Math.max(0,player.health)+"%";
  $("energyValue").textContent=Math.ceil(player.energy);$("realityValue").textContent=realityShift?"SHIFTED":"STABLE";
  $("killCount").textContent=kills+" / 5";$("squadCount").textContent=mode==="coop"?(latestRoom?.players.length||1):"1";
  $("objectiveText").textContent=kills>=5?"OBJECTIVE: REACH THE CORE GATE":"OBJECTIVE: ELIMINATE THE 5 SENTINELS";
}
function showGameOver(won){
  if(missionEnded)return;missionEnded=true;pointerLocked=false;
  if(document.pointerLockElement)document.exitPointerLock();
  $("resultTitle").textContent=won?"MISSION COMPLETE":"MISSION FAILED";
  $("resultText").textContent=won?"The Lost City is clear. The first Core fragment is yours.":"Your vitality reached zero. Regroup and try the mission again.";
  $("gameOver").classList.remove("hidden");
  if(won&&mode==="solo"){try{localStorage.setItem("twil_mission_01_complete","true");}catch{}}

}
function startMission(isNetwork=false){
  mode=isNetwork?"coop":"solo";missionEnded=false;extractionSent=false;realityShift=false;kills=0;
  player={x:0,y:0,z:12,vx:0,vy:0,vz:0,yaw:0,health:100,energy:100,onGround:true};
  attackCooldown=0;dodgeCooldown=0;pulseCooldown=0;weaponMode=1;
  ammoByWeapon={1:24,2:48,3:8,4:5,5:16};reserveByWeapon={1:120,2:192,3:48,4:30,5:96};
  ammo=ammoByWeapon[1];reserveAmmo=reserveByWeapon[1];reloading=false;reloadTimer=0;
  zoneElapsed=0;zoneRadius=57;zoneWarningCooldown=0;buildCity();showScreen("game");
  $("gameModeLabel").textContent=mode==="solo"?"SOLO CAMPAIGN":"CO-OP MISSION";
  $("gameOver").classList.add("hidden");$("missionTitle").textContent="FIND THE CORE";
  updateHud();toast("THE CITY IS LYING. CLEAR THE SENTINELS.");
  if(mode==="coop"&&latestRoom)renderSquad(latestRoom.players);
}
function renderSquad(players){
  $("squadList").innerHTML="";
  players.forEach(p=>{const row=document.createElement("div");row.textContent=p.name+(p.id===socket.id?" (YOU)":"");$("squadList").appendChild(row);});
}
function renderLobby(room){
  $("playerList").innerHTML="";
  room.players.forEach(p=>{const row=document.createElement("div");row.className="player";const n=document.createElement("span");n.textContent=p.name+(p.id===socket.id?" (YOU)":"");const tag=document.createElement("small");tag.textContent=p.id===room.hostId?"HOST":"READY";row.append(n,tag);$("playerList").appendChild(row);});
  $("playerCount").textContent=room.players.length+" / 4";
  $("startBtn").classList.toggle("hidden",room.hostId!==socket.id);
  $("lobbyNote").textContent=room.hostId===socket.id?"You are the host. Start when your squad is ready.":"Waiting for the host to start the mission.";
}
function handleRoom(room){
  latestRoom=room;roomCode=room.code;isHost=room.hostId===socket.id;
  $("roomCodeLabel").textContent=room.code;$("bigRoomCode").textContent=room.code;
  if(room.status==="lobby"){showScreen("lobby");renderLobby(room);}
  if(room.status==="playing"&&mode!=="coop")startMission(true);
  if(room.status==="playing"&&mode==="coop"){renderSquad(room.players);applyEnemySnapshot(room.enemies);}
  if(room.status==="completed")showGameOver(true);
}
function createRoom(){
  showError("");
  socket.emit("room:create",{name:nameValue()},result=>{
    if(!result?.ok)return showError("Could not create a co-op room. Try again.");
    roomCode=result.code;isHost=true;showScreen("lobby");
  });
}
function joinRoom(){
  showError("");const code=$("roomCode").value.trim().toUpperCase();
  if(code.length!==5)return showError("Enter the five-character room code.");
  socket.emit("room:join",{code,name:nameValue()},result=>{
    if(!result?.ok)return showError(result?.error||"Could not join this room.");
    roomCode=result.code;isHost=false;showScreen("lobby");
  });
}
document.querySelectorAll(".character-card").forEach(card=>card.addEventListener("click",()=>{document.querySelectorAll(".character-card").forEach(c=>c.classList.remove("selected"));card.classList.add("selected");selectedSkin=card.dataset.skin;}));
$("soloBtn").addEventListener("click",()=>{roomCode="";latestRoom=null;startMission(false);});
$("createBtn").addEventListener("click",createRoom);
$("joinBtn").addEventListener("click",joinRoom);
$("roomCode").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,5));
$("startBtn").addEventListener("click",()=>socket.emit("game:start",{code:roomCode},r=>{if(!r?.ok)toast(r?.error||"Could not start mission.");}));
$("cancelLobbyBtn").addEventListener("click",()=>{roomCode="";latestRoom=null;showScreen("home");});
$("replayBtn").addEventListener("click",()=>{if(mode==="solo")startMission(false);else toast("Create a new co-op room to replay.");});
$("menuBtn").addEventListener("click",()=>{if(document.pointerLockElement)document.exitPointerLock();roomCode="";latestRoom=null;mode="menu";showScreen("home");});
socket.on("room:update",handleRoom);
socket.on("player:position",p=>{
  if(p.id===socket.id)return;
  let avatar=remotePlayers.get(p.id);if(!avatar){addRemotePlayer(p);avatar=remotePlayers.get(p.id);}
  avatar.userData.target= new THREE.Vector3(p.x,p.y,p.z);
});
socket.on("enemy:update",({enemyId,health})=>{const enemy=enemies.find(e=>e.id===enemyId);if(enemy)setEnemyHealth(enemy,health);if(health<=0)toast("SENTINEL DESTROYED");});
socket.on("core:unlocked",()=>{toast("CORE GATE OPEN — REACH THE PORTAL");$("objectiveText").textContent="OBJECTIVE: REACH THE CORE GATE";});
socket.on("mission:complete",()=>showGameOver(true));
socket.on("connect_error",()=>showError("Connection problem. Refresh the page and try again."));

function toggleReality(){
  if(player.energy<18||missionEnded)return;
  player.energy-=18;realityShift=!realityShift;
  scene.background.set(realityShift?0x21163a:0x11131d);
  scene.fog.color.set(realityShift?0x21163a:0x11131d);
  phaseObjects.forEach(o=>o.visible=realityShift);
  enemies.forEach(e=>{if(!e.dead)e.core.material.emissive.set(realityShift?0x70e0c0:0xff243f);});
  $("realityValue").textContent=realityShift?"SHIFTED":"STABLE";
  toast(realityShift?"BROKEN REALITY — WEAK POINTS EXPOSED":"NORMAL REALITY RESTORED");
}
function addTracer(target){
  const from=new THREE.Vector3(player.x,player.y+1.25,player.z);
  const to=new THREE.Vector3(target.x,1.4,target.z);
  const direction=to.clone().sub(from);
  const length=direction.length();
  const beam=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,length,7),new THREE.MeshBasicMaterial({color:weaponMode===1?0x70e0c0:0xf0bd71,transparent:true,opacity:.9}));
  beam.position.copy(from).add(to).multiplyScalar(.5);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
  scene.add(beam);tracers.push({mesh:beam,life:.11});
  const flash=new THREE.Mesh(new THREE.SphereGeometry(.18,8,8),new THREE.MeshBasicMaterial({color:weaponMode===1?0x70e0c0:0xf0bd71}));
  flash.position.copy(from);scene.add(flash);tracers.push({mesh:flash,life:.08});
}
function reloadBlaster(){
  const profile=weaponProfiles[weaponMode];
  if(reloading||ammo>=profile.capacity||reserveAmmo<=0||missionEnded)return;
  reloading=true;reloadTimer=profile.reload;toast("RELOADING "+profile.short+"...");
}
function switchBlaster(which){
  if(!weaponProfiles[which]||which===weaponMode)return;
  ammoByWeapon[weaponMode]=ammo;reserveByWeapon[weaponMode]=reserveAmmo;
  weaponMode=which;ammo=ammoByWeapon[which]??weaponProfiles[which].capacity;
  reserveAmmo=reserveByWeapon[which]??weaponProfiles[which].reserve;
  reloading=false;reloadTimer=0;
  toast(weaponProfiles[which].name+" EQUIPPED");updateHud();
}
function attack(){
  if(mode==="menu"||missionEnded||attackCooldown>0||reloading)return;
  const profile=weaponProfiles[weaponMode];
  if(ammo<=0){reloadBlaster();return;}
  attackCooldown=profile.interval;ammo--;ammoByWeapon[weaponMode]=ammo;
  const forward=new THREE.Vector3(-Math.sin(player.yaw),0,-Math.cos(player.yaw));
  const candidates=[];
  for(const e of enemies){
    if(e.dead)continue;
    const dx=e.x-player.x,dz=e.z-player.z,dist=Math.hypot(dx,dz);
    const dot=(dx*forward.x+dz*forward.z)/(dist||1);
    if(dist<profile.range&&dot>profile.cone)candidates.push({enemy:e,dist});
  }
  candidates.sort((a,b)=>a.dist-b.dist);
  const hits=weaponMode===3?candidates.slice(0,3):candidates.slice(0,1);
  if(hits.length){
    for(const hit of hits){
      const damage=profile.damage+(realityShift?12:0);
      addTracer(hit.enemy);setEnemyHealth(hit.enemy,hit.enemy.health-damage);
      if(mode==="coop")socket.emit("enemy:damage",{code:roomCode,enemyId:hit.enemy.id,amount:damage});
      if(hit.enemy.dead){toast("RIVAL CLEARED · SUPPLIES DROPPED");dropSupply(hit.enemy.x,hit.enemy.z);}
    }
  }else{
    const point=new THREE.Vector3(player.x,player.y+1.2,player.z).add(forward.multiplyScalar(profile.range*.65));
    const spark=new THREE.Mesh(new THREE.SphereGeometry(.09,7,7),new THREE.MeshBasicMaterial({color:profile.color}));
    spark.position.copy(point);scene.add(spark);tracers.push({mesh:spark,life:.1});
  }
  if(ammo===0)toast("MAGAZINE EMPTY · PRESS R");
  updateHud();
}
function dropSupply(x,z){
  const group=new THREE.Group();
  const box=new THREE.Mesh(new THREE.BoxGeometry(.8,.65,.8),mats.gold);box.position.y=.65;group.add(box);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.65,.06,8,24),mats.mint);ring.rotation.x=Math.PI/2;ring.position.y=.15;group.add(ring);
  group.position.set(x,0,z);scene.add(group);decor.push({kind:"supply",group,x,z,spin:Math.random()*6});
}
function dodge(){
  if(dodgeCooldown>0||missionEnded)return;
  dodgeCooldown=1.05;
  const forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
  const side=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
  const len=Math.hypot(forward,side)||1;
  const fx=-Math.sin(player.yaw),fz=-Math.cos(player.yaw),rx=Math.cos(player.yaw),rz=-Math.sin(player.yaw);
  player.vx+=(fx*forward/len+rx*side/len)*15;player.vz+=(fz*forward/len+rz*side/len)*15;
  player.energy=Math.max(0,player.energy-5);
}
function updateCombat(dt){
  if(reloading){reloadTimer-=dt;if(reloadTimer<=0){const cap=weaponProfiles[weaponMode].capacity;const needed=cap-ammo;const taken=Math.min(needed,reserveAmmo);ammo+=taken;reserveAmmo-=taken;ammoByWeapon[weaponMode]=ammo;reserveByWeapon[weaponMode]=reserveAmmo;reloading=false;toast("WEAPON READY");}}
  zoneElapsed=Math.min(240,zoneElapsed+dt);
  zoneRadius=THREE.MathUtils.lerp(57,12,zoneElapsed/240);
  if(zoneRing)zoneRing.scale.set(zoneRadius,zoneRadius,1);
  const zoneDistance=Math.hypot(player.x,player.z+30);
  if(zoneDistance>zoneRadius){
    player.health=Math.max(0,player.health-(4+6*(zoneElapsed/240))*dt);
    zoneWarningCooldown-=dt;
    if(zoneWarningCooldown<=0){zoneWarningCooldown=5;toast("OUTSIDE SAFE ZONE — RETURN TO THE BLUE RING");}
  }
  for(let i=tracers.length-1;i>=0;i--){tracers[i].life-=dt;if(tracers[i].life<=0){scene.remove(tracers[i].mesh);tracers[i].mesh.geometry.dispose();tracers[i].mesh.material.dispose();tracers.splice(i,1);}}
  for(const item of decor){if(item.kind!=="supply")continue;item.group.rotation.y+=dt*.9;item.group.position.y=.12+Math.sin(worldTime*2+item.spin)*.12;if(Math.hypot(item.x-player.x,item.z-player.z)<2){reserveAmmo=Math.min(180,reserveAmmo+24);player.health=Math.min(100,player.health+12);scene.remove(item.group);item.kind="collected";toast("SUPPLY COLLECTED · +24 AMMO");}}
  attackCooldown=Math.max(0,attackCooldown-dt);dodgeCooldown=Math.max(0,dodgeCooldown-dt);pulseCooldown=Math.max(0,pulseCooldown-dt);
  player.energy=Math.min(100,player.energy+5*dt);
  for(const e of enemies){
    if(e.dead)continue;
    e.phase+=dt;
    const dx=player.x-e.x,dz=player.z-e.z,dist=Math.hypot(dx,dz);
    if(dist>2.15){
      const speed=realityShift?1.35:2.1;
      e.x+=(dx/(dist||1))*speed*dt;e.z+=(dz/(dist||1))*speed*dt;
      e.group.position.set(e.x,Math.sin(e.phase*2)*.12,e.z);
      e.group.rotation.y=Math.atan2(-dx,-dz);
    }else{
      e.attack-=dt;
      if(e.attack<=0){e.attack=1.25;player.health=Math.max(0,player.health-(realityShift?3:8));toast("SENTINEL HIT — DODGE!");}
    }
    e.core.scale.setScalar(1+Math.sin(e.phase*5)*.08);
  }
  if(player.health<=0)showGameOver(false);
}
function updateMovement(dt){
  if(mode==="menu"||missionEnded)return;
  const forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
  const side=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
  const len=Math.hypot(forward,side)||1;
  const fx=-Math.sin(player.yaw),fz=-Math.cos(player.yaw),rx=Math.cos(player.yaw),rz=-Math.sin(player.yaw);
  const sprint=keys.ShiftLeft||keys.ShiftRight;
  const speed=sprint?10:6.5;
  const tx=(fx*forward/len+rx*side/len)*speed,tz=(fz*forward/len+rz*side/len)*speed;
  player.vx=THREE.MathUtils.damp(player.vx,tx,(forward||side)?13:8,dt);
  player.vz=THREE.MathUtils.damp(player.vz,tz,(forward||side)?13:8,dt);
  player.x+=player.vx*dt;player.z+=player.vz*dt;
  player.x=THREE.MathUtils.clamp(player.x,-68,68);
  player.z=THREE.MathUtils.clamp(player.z,-92,22);
  if(kills>=5&&player.z<-71&&!missionEnded&&!extractionSent){
    if(mode==="solo")showGameOver(true);
    else {extractionSent=true;socket.emit("mission:extract",{code:roomCode});}
  }
  if(jumpQueued&&player.onGround){player.vy=8;player.onGround=false;}jumpQueued=false;
  player.vy-=22*dt;player.y+=player.vy*dt;
  if(player.y<=0){player.y=0;player.vy=0;player.onGround=true;}
  if(playerMesh){playerMesh.position.set(player.x,player.y,player.z);playerMesh.rotation.y=player.yaw;}
  if(Date.now()-lastNetSend>90&&mode==="coop"){
    lastNetSend=Date.now();socket.emit("player:update",{code:roomCode,x:player.x,y:player.y,z:player.z,yaw:player.yaw,health:player.health});
  }
}
function updateCamera(dt){
  if(!playerMesh)return;
  const dist=7.6;
  const desired=new THREE.Vector3(player.x+Math.sin(player.yaw)*dist,player.y+3.2,player.z+Math.cos(player.yaw)*dist);
  camera.position.lerp(desired,Math.min(1,dt*6));
  camera.lookAt(player.x,player.y+1.25,player.z-1.4);
}
function updateRemotes(dt){
  for(const avatar of remotePlayers.values()){
    if(avatar.userData.target){avatar.position.lerp(avatar.userData.target,Math.min(1,dt*10));}
  }
}
function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),.04);worldTime+=dt;
  if(mode!=="menu"&&!missionEnded){
    updateMovement(dt);updateCombat(dt);updateHud();updateCamera(dt);updateRemotes(dt);
  }else if(mode==="menu"){
    camera.position.lerp(new THREE.Vector3(Math.sin(worldTime*.08)*6,13,34),dt*.25);
    camera.lookAt(0,4,-24);
  }
  renderer.render(scene,camera);
}
function buildMenuScene(){
  clearScene();
  scene.background=new THREE.Color(0x11131d);scene.fog=new THREE.FogExp2(0x11131d,.009);
  scene.add(new THREE.HemisphereLight(0xcbd5e6,0x211b29,1.3));
  const sun=new THREE.DirectionalLight(0xffd7ad,2);sun.position.set(-20,35,15);scene.add(sun);
  addGlow(-14,9,-20,0xff865c,70,75);addGlow(20,9,-38,0x8b68e9,80,75);
  makeBox(0,-.7,-20,120,1.4,120,mats.ground);
  for(let i=0;i<9;i++){
    const side=i%2?1:-1,x=side*(16+(i%3)*7),z=12-i*12,h=10+(i%4)*5;
    makeBox(x,h/2,z,9,h,10,i%2?mats.dark:mats.concrete);
    makeBox(x,h*.65,z-5.1,5,.2,.12,mats.gold);
  }
  const ring=new THREE.Mesh(new THREE.TorusGeometry(5,.3,16,60),mats.mint);ring.position.set(0,5,-35);scene.add(ring);addGlow(0,5,-35,0x70e0c0,90,30);
}
function onResize(){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));}
window.addEventListener("resize",onResize);
$("world").addEventListener("click",()=>{if(mode!=="menu"&&!missionEnded&&!pointerLocked){$("world").requestPointerLock?.();}});
document.addEventListener("pointerlockchange",()=>{pointerLocked=document.pointerLockElement===$("world");});
document.addEventListener("mousemove",e=>{
  if(pointerLocked){player.yaw-=e.movementX*.0025;}
  else if(dragLook){player.yaw-=(e.clientX-lastLook.x)*.006;lastLook={x:e.clientX,y:e.clientY};}
});
$("world").addEventListener("pointerdown",e=>{if(mode!=="menu"&&!pointerLocked){dragLook=true;lastLook={x:e.clientX,y:e.clientY};}});
window.addEventListener("pointerup",()=>dragLook=false);
$("world").addEventListener("mousedown",e=>{if(mode!=="menu"&&pointerLocked&&e.button===0)attack();});
window.addEventListener("keydown",e=>{
  keys[e.code]=true;
  if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.code))e.preventDefault();
  if(e.repeat)return;
  if(e.code==="KeyQ")toggleReality();
  if(e.code==="KeyR")reloadBlaster();
  if(e.code.startsWith("Digit")&&Number(e.code.slice(5))>=1&&Number(e.code.slice(5))<=5)switchBlaster(Number(e.code.slice(5)));
  if(e.code==="Space")jumpQueued=true;
  if(e.code==="ShiftLeft"||e.code==="ShiftRight")dodge();
  if(e.code==="KeyE"&&player.energy>=35&&pulseCooldown<=0){
    pulseCooldown=4;player.energy-=35;
    enemies.forEach(enemy=>{if(!enemy.dead&&Math.hypot(enemy.x-player.x,enemy.z-player.z)<7){const damage=realityShift?55:35;setEnemyHealth(enemy,enemy.health-damage);if(mode==="coop")socket.emit("enemy:damage",{code:roomCode,enemyId:enemy.id,amount:damage});}});
    toast("ENERGY PULSE RELEASED");
    if(enemies.every(e=>e.dead))toast("CORE GATE OPEN — REACH THE PORTAL");
  }
});
window.addEventListener("keyup",e=>keys[e.code]=false);
window.addEventListener("blur",()=>{Object.keys(keys).forEach(k=>keys[k]=false);dragLook=false;});
buildMenuScene();
animate();
