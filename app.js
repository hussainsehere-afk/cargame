import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as CANNON from 'cannon-es';
import { createInfiniteCity } from './city-map.js';

/* Vehicle physics follows the cannon-es RaycastVehicle example:
   https://github.com/pmndrs/cannon-es/blob/master/examples/raycast_vehicle.html */

const ASSETS={cars:[
  {name:'2019 BMW M5',url:'./2019-bm5.glb',yaw:Math.PI,wheelX:.84,wheelZ:1.52,wheelRadius:.39}
]};
const ui={loading:document.querySelector('#loading'),loadingTitle:document.querySelector('#loading-title'),detail:document.querySelector('#loading-detail'),progress:document.querySelector('#progress-bar'),speed:document.querySelector('#speed'),speedRing:document.querySelector('#speed-ring'),gear:document.querySelector('#gear'),select:document.querySelector('#car-select'),reset:document.querySelector('#reset-button'),sound:document.querySelector('#sound-button'),help:document.querySelector('#help-button'),gfx:document.querySelector('#gfx-button'),cam:document.querySelector('#cam-button'),horn:document.querySelector('#horn-button'),closeHelp:document.querySelector('#close-help'),controls:document.querySelector('#controls-card'),toast:document.querySelector('#toast')};
const state={ready:false,selectedCar:0,carTemplates:[],player:null,bots:[],keys:new Set(),lastTime:performance.now(),cameraLook:new THREE.Vector3(),toastTimer:0,roadY:0,map:null,gfx:'medium',camMode:0};

const scene=new THREE.Scene(); scene.fog=new THREE.FogExp2(0xc4dceb,.0038);
const camera=new THREE.PerspectiveCamera(56,innerWidth/innerHeight,.1,700); camera.position.set(0,5,10);
const audioListener=new THREE.AudioListener();camera.add(audioListener);
const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance',stencil:false});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.25)); renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.12;
document.querySelector('#game').appendChild(renderer.domElement);

// Photorealistic atmospheric sky dome + baked HDR-like environment reflections
const sunDir=new THREE.Vector3(-.45,.52,-.72).normalize();
const skyMat=new THREE.ShaderMaterial({
  side:THREE.BackSide,depthWrite:false,
  uniforms:{sunDir:{value:sunDir}},
  vertexShader:'varying vec3 vPos;void main(){vPos=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader:`
    uniform vec3 sunDir; varying vec3 vPos;
    void main(){
      float h=clamp(vPos.y,0.0,1.0);
      vec3 zenith=vec3(0.14,0.36,0.74);
      vec3 horizon=vec3(0.76,0.86,0.94);
      vec3 col=mix(horizon,zenith,pow(h,0.48));
      float d=max(dot(vPos,sunDir),0.0);
      col+=vec3(1.0,0.92,0.76)*(pow(d,550.0)*5.5+pow(d,16.0)*0.28+pow(d,3.0)*0.08);
      if(vPos.y<0.0)col=mix(horizon,vec3(0.32,0.36,0.40),clamp(-vPos.y*5.0,0.0,1.0));
      gl_FragColor=vec4(col,1.0);
    }
  `
});
const skyDome=new THREE.Mesh(new THREE.SphereGeometry(520,24,16),skyMat);
scene.add(skyDome);
{
  const pmrem=new THREE.PMREMGenerator(renderer),envScene=new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100,24,16),skyMat));
  scene.environment=pmrem.fromScene(envScene,.02,1,500).texture;
  pmrem.dispose();
}
scene.add(new THREE.HemisphereLight(0xdbeafe,0x3f3f46,.52));
const sun=new THREE.DirectionalLight(0xfff1d6,3.0); sun.position.copy(sunDir).multiplyScalar(90); sun.castShadow=true;
sun.shadow.mapSize.set(1024,1024); sun.shadow.bias=-.0005; sun.shadow.normalBias=.02;
Object.assign(sun.shadow.camera,{left:-55,right:55,top:55,bottom:-55,near:10,far:240});
scene.add(sun,sun.target);

// Post-processing pipeline (HalfFloatType target + RenderPass + UnrealBloomPass + SMAAPass + OutputPass)
let composer=null,bloomPass=null,smaaPass=null;
function buildComposer(){
  const pr=renderer.getPixelRatio(),w=Math.max(1,Math.floor(innerWidth*pr)),h=Math.max(1,Math.floor(innerHeight*pr));
  const rt=new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
  composer=new EffectComposer(renderer,rt);
  composer.setPixelRatio(pr);
  composer.setSize(innerWidth,innerHeight);
  composer.addPass(new RenderPass(scene,camera));
  bloomPass=new UnrealBloomPass(new THREE.Vector2(w,h),.35,.3,.9);
  composer.addPass(bloomPass);
  smaaPass=new SMAAPass(w,h);
  composer.addPass(smaaPass);
  composer.addPass(new OutputPass());
}
buildComposer();

const GFX_ORDER=['low','medium','high'];
function applyGraphicsPreset(level){
  state.gfx=level;
  const isLow=level==='low',isHigh=level==='high';
  const pr=isLow?1:Math.min(devicePixelRatio,isHigh?1.5:1.25);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth,innerHeight);
  renderer.shadowMap.enabled=!isLow;
  sun.castShadow=!isLow;
  const shadowSize=isHigh?2048:1024;
  if(sun.shadow.mapSize.x!==shadowSize){
    sun.shadow.mapSize.set(shadowSize,shadowSize);
    sun.shadow.map?.dispose();
    sun.shadow.map=null;
  }
  if(composer){
    composer.setPixelRatio(pr);
    composer.setSize(innerWidth,innerHeight);
  }
  if(ui.gfx)ui.gfx.textContent=`GFX: ${level.toUpperCase()}`;
}

const world=new CANNON.World({gravity:new CANNON.Vec3(0,-11.2,0)}); world.broadphase=new CANNON.SAPBroadphase(world); world.allowSleep=true; world.solver.iterations=10; world.defaultContactMaterial.friction=.25;
const groundMaterial=new CANNON.Material('city'),wheelMaterial=new CANNON.Material('wheel');
world.addContactMaterial(new CANNON.ContactMaterial(wheelMaterial,groundMaterial,{friction:.45,restitution:0,contactEquationStiffness:1e7,contactEquationRelaxation:3}));
const groundBody=new CANNON.Body({mass:0,material:groundMaterial}); groundBody.addShape(new CANNON.Plane()); groundBody.quaternion.setFromEuler(-Math.PI/2,0,0); groundBody.position.y=-.08; world.addBody(groundBody);
const dracoLoader=new DRACOLoader();
dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/libs/draco/gltf/');
const loader=new GLTFLoader();
loader.setDRACOLoader(dracoLoader);
const cameraRayResult=new CANNON.RaycastResult();

function setLoading(progress,title,detail){ui.progress.style.width=`${Math.max(5,progress)}%`;ui.loadingTitle.textContent=title;ui.detail.textContent=detail}
function toast(message){clearTimeout(state.toastTimer);ui.toast.textContent=message;ui.toast.classList.add('show');state.toastTimer=setTimeout(()=>ui.toast.classList.remove('show'),1800)}
const audio={ready:false,enabled:true,context:null,engineGain:null,engineFilter:null,osc1:null,osc2:null,subOsc:null,skidGain:null,hornGain:null,noiseBuffer:null,lastCrash:0,hornActive:false};
function makeSaturationCurve(amount=18){const n=256,curve=new Float32Array(n);for(let i=0;i<n;i++){const x=(i*2)/n-1;curve[i]=((3+amount)*x*20*(Math.PI/180))/(Math.PI+amount*Math.abs(x))}return curve}
function setupAudio(){
  if(audio.ready)return;
  const context=audioListener.context,input=audioListener.getInput();
  const engineGain=context.createGain(),engineFilter=context.createBiquadFilter(),shaper=context.createWaveShaper();
  shaper.curve=makeSaturationCurve(22);shaper.oversample='2x';
  engineFilter.type='lowpass';engineFilter.frequency.value=220;engineFilter.Q.value=2.4;
  const osc1=context.createOscillator(),osc2=context.createOscillator(),subOsc=context.createOscillator();
  const g1=context.createGain(),g2=context.createGain(),gSub=context.createGain();
  osc1.type='sawtooth';osc2.type='triangle';subOsc.type='sine';
  osc1.frequency.value=42;osc2.frequency.value=84;subOsc.frequency.value=21;
  g1.gain.value=.55;g2.gain.value=.35;gSub.gain.value=.75;
  osc1.connect(g1);osc2.connect(g2);subOsc.connect(gSub);
  g1.connect(shaper);g2.connect(shaper);gSub.connect(engineFilter);
  shaper.connect(engineFilter);engineFilter.connect(engineGain);engineGain.connect(input);
  engineGain.gain.value=0;
  osc1.start();osc2.start();subOsc.start();

  const buffer=context.createBuffer(1,context.sampleRate*2,context.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(.5+.5*Math.random());
  const skid=context.createBufferSource(),skidF1=context.createBiquadFilter(),skidF2=context.createBiquadFilter(),skidGain=context.createGain();
  skid.buffer=buffer;skid.loop=true;
  skidF1.type='bandpass';skidF1.frequency.value=1050;skidF1.Q.value=2.8;
  skidF2.type='bandpass';skidF2.frequency.value=2200;skidF2.Q.value=3.2;
  skidGain.gain.value=0;
  skid.connect(skidF1);skid.connect(skidF2);skidF1.connect(skidGain);skidF2.connect(skidGain);skidGain.connect(input);
  skid.start();

  const hornOsc1=context.createOscillator(),hornOsc2=context.createOscillator(),hornFilter=context.createBiquadFilter(),hornGain=context.createGain();
  hornOsc1.type='sawtooth';hornOsc2.type='sawtooth';
  hornOsc1.frequency.value=400;hornOsc2.frequency.value=500;
  hornFilter.type='bandpass';hornFilter.frequency.value=880;hornFilter.Q.value=1.1;
  hornGain.gain.value=0;
  hornOsc1.connect(hornFilter);hornOsc2.connect(hornFilter);hornFilter.connect(hornGain);hornGain.connect(input);
  hornOsc1.start();hornOsc2.start();

  Object.assign(audio,{ready:true,context,engineGain,engineFilter,osc1,osc2,subOsc,skidGain,hornGain,noiseBuffer:buffer});
}
async function ensureAudio(){setupAudio();if(audio.context.state==='suspended')await audio.context.resume();audio.enabled=true;audioListener.setMasterVolume(.78);ui.sound.textContent='🔊';ui.sound.classList.remove('muted')}
function toggleAudio(){if(!audio.ready||!audio.enabled){ensureAudio();toast('Sound on');return}audio.enabled=false;audioListener.setMasterVolume(0);ui.sound.textContent='🔇';ui.sound.classList.add('muted');toast('Sound muted')}
function setHorn(on){if(!audio.ready||!audio.enabled){if(on)ensureAudio();else return}if(!audio.hornGain)return;audio.hornActive=on;const now=audio.context.currentTime;audio.hornGain.gain.setTargetAtTime(on&&audio.enabled?.24:0,now,on?.018:.045)}
function playCrash(strength){if(!audio.ready||!audio.enabled||strength<4)return;const now=audio.context.currentTime;if(now-audio.lastCrash<.18)return;audio.lastCrash=now;const source=audio.context.createBufferSource(),filter=audio.context.createBiquadFilter(),gain=audio.context.createGain(),thump=audio.context.createOscillator(),thumpGain=audio.context.createGain();source.buffer=audio.noiseBuffer;filter.type='lowpass';filter.frequency.setValueAtTime(900+strength*35,now);gain.gain.setValueAtTime(Math.min(.24,strength*.012),now);gain.gain.exponentialRampToValueAtTime(.001,now+.22);source.connect(filter);filter.connect(gain);gain.connect(audioListener.getInput());thump.type='sine';thump.frequency.setValueAtTime(90,now);thump.frequency.exponentialRampToValueAtTime(38,now+.18);thumpGain.gain.setValueAtTime(Math.min(.2,strength*.01),now);thumpGain.gain.exponentialRampToValueAtTime(.001,now+.2);thump.connect(thumpGain);thumpGain.connect(audioListener.getInput());source.start(now,Math.random());source.stop(now+.24);thump.start(now);thump.stop(now+.21)}
function updateAudio(){
  if(!audio.ready||!state.player)return;
  const p=state.player,speed=Math.hypot(p.chassis.velocity.x,p.chassis.velocity.z),kph=speed*3.6,throttle=state.keys.has('KeyW')||state.keys.has('ArrowUp')||state.keys.has('KeyS')||state.keys.has('ArrowDown'),handbrake=state.keys.has('Space'),now=audio.context.currentTime;
  const inverse=p.chassis.quaternion.conjugate(new CANNON.Quaternion()),local=inverse.vmult(p.chassis.velocity);
  const gearTop=kph<35?35:kph<70?70:kph<115?115:kph<160?160:kph<205?205:250;
  const gearMin=gearTop===35?0:gearTop===70?25:gearTop===115?55:gearTop===160?95:gearTop===205?135:175;
  const gearNorm=THREE.MathUtils.clamp((kph-gearMin)/(gearTop-gearMin),0,1);
  const baseFreq=36+gearNorm*88+(throttle?16:0);
  audio.osc1.frequency.setTargetAtTime(baseFreq,now,.045);
  audio.osc2.frequency.setTargetAtTime(baseFreq*2.01,now,.045);
  audio.subOsc.frequency.setTargetAtTime(baseFreq*.5,now,.06);
  audio.engineFilter.frequency.setTargetAtTime(210+gearNorm*950+(throttle?420:0),now,.06);
  audio.engineGain.gain.setTargetAtTime(audio.enabled?(.045+gearNorm*.07+(throttle?.06:0)):0,now,.05);
  const lateralSlip=Math.abs(local.x),skid=Math.min(1,speed/12)*(handbrake?.9:THREE.MathUtils.clamp((lateralSlip-3.2)/8,0,1));
  audio.skidGain.gain.setTargetAtTime(audio.enabled?skid*.14:0,now,.03);
}
function configureMesh(root,castShadow=true){
  const aniso=Math.min(renderer.capabilities.getMaxAnisotropy(),8);
  root.traverse(n=>{
    if(!n.isMesh)return;
    n.castShadow=castShadow;n.receiveShadow=true;
    const materials=Array.isArray(n.material)?n.material:[n.material];
    for(const material of materials){
      if(!material)continue;
      material.forceSinglePass=true;
      if(!material.transparent)material.side=THREE.FrontSide;
      for(const key of['map','normalMap','roughnessMap','metalnessMap']){
        const t=material[key];
        if(t){t.anisotropy=aniso;if(key==='map')t.colorSpace=THREE.SRGBColorSpace}
      }
    }
  });
}
function polishCar(root){
  root.traverse(n=>{
    if(!n.isMesh)return;
    const isArr=Array.isArray(n.material),materials=isArr?n.material:[n.material],name=n.name.toLowerCase();
    const upgraded=materials.map(material=>{
      if(!material)return material;
      const isGlass=/(glass|window)/.test(name),isPaint=/(car paint|body|paint|exterior|hood|door|fender|roof|bumper)/.test(name),isMetal=/(chrome|metal|rim|grille)/.test(name);
      if(isPaint&&!material.isMeshPhysicalMaterial&&material.isMeshStandardMaterial){
        const phys=new THREE.MeshPhysicalMaterial({color:material.color,map:material.map,normalMap:material.normalMap,roughnessMap:material.roughnessMap,metalnessMap:material.metalnessMap,roughness:.18,metalness:Math.max(material.metalness,.35),clearcoat:1,clearcoatRoughness:.08,envMapIntensity:2.0});
        material.dispose();
        return phys;
      }
      material.envMapIntensity=isGlass?1.2:2.0;
      if('roughness'in material)material.roughness=Math.min(material.roughness,.36);
      if(isPaint){material.roughness=.18;material.metalness=Math.max(material.metalness,.35);if('clearcoat'in material){material.clearcoat=1;material.clearcoatRoughness=.08}}
      else if(isMetal){material.roughness=.12;material.metalness=Math.max(material.metalness,.75)}
      material.needsUpdate=true;
      return material;
    });
    n.material=isArr?upgraded:upgraded[0];
  });
}
function initMap(){
  setLoading(14,'Building infinite city','Generating procedural roads and blocks…');
  state.map=createInfiniteCity(scene,world,groundMaterial,renderer.capabilities.getMaxAnisotropy());
  state.roadY=state.map.roadY;
  groundBody.position.y=state.roadY;
  groundBody.aabbNeedsUpdate=true;
}
function cloneMaterialSafe(object){const clone=object.clone(true);clone.traverse(n=>{if(!n.isMesh)return;const copy=material=>{const result=material?.clone();if(result){result.forceSinglePass=true;if(!result.transparent)result.side=THREE.FrontSide}return result};n.material=Array.isArray(n.material)?n.material.map(copy):copy(n.material)});return clone}
function prepareCarTemplate(source,config){
  // Preserve the GLB coordinate-system conversion; rotate a parent instead.
  const root=new THREE.Group(),model=new THREE.Group();model.add(source.clone(true));root.add(model);
  model.rotation.y=config.yaw;root.updateMatrixWorld(true);
  let box=new THREE.Box3().setFromObject(root),size=box.getSize(new THREE.Vector3());
  if(size.x>size.z){model.rotation.y+=Math.PI/2;root.updateMatrixWorld(true);box.setFromObject(root);size=box.getSize(new THREE.Vector3());}
  const length=size.z;root.scale.setScalar(length>0?4.85/length:1);root.updateMatrixWorld(true);box.setFromObject(root);
  const center=box.getCenter(new THREE.Vector3());model.position.x-=center.x/root.scale.x;model.position.z-=center.z/root.scale.z;
  // Tyre bottom relative to chassis: mount -.05, loaded spring ~.22, radius .39. Keep body at -.54 for clean ground clearance.
  model.position.y+=(-.54-box.min.y)/root.scale.y;
  root.updateMatrixWorld(true);
  model.traverse(n=>{if(!n.isMesh)return;const meshBox=new THREE.Box3().setFromObject(n),meshSize=meshBox.getSize(new THREE.Vector3()),meshCenter=meshBox.getCenter(new THREE.Vector3()),nearWheel=Math.abs(meshCenter.x)>.48&&Math.abs(meshCenter.z)>.7&&meshCenter.y<.2&&meshSize.x<.72&&meshSize.y<1.05&&meshSize.z<1.15;if(nearWheel)n.visible=false});configureMesh(root,true);polishCar(root);return root
}
async function loadCars(){for(let i=0;i<ASSETS.cars.length;i++){const config=ASSETS.cars[i];setLoading(56+i*11,`Loading ${config.name}`,`Car ${i+1} of ${ASSETS.cars.length}`);const gltf=await loader.loadAsync(config.url);state.carTemplates.push(prepareCarTemplate(gltf.scene,config))}}

function createWheelVisual(accent=0x8f969c){const wheel=new THREE.Group(),tire=new THREE.Mesh(new THREE.CylinderGeometry(1,1,.24,16),new THREE.MeshStandardMaterial({color:0x111315,roughness:.88})),rim=new THREE.Mesh(new THREE.CylinderGeometry(.52,.52,.255,12),new THREE.MeshStandardMaterial({color:accent,metalness:.85,roughness:.24}));tire.rotation.z=rim.rotation.z=Math.PI/2;wheel.add(tire,rim);scene.add(wheel);return wheel}
function createPlayer(){
  const chassis=new CANNON.Body({mass:1380,material:new CANNON.Material('chassis'),linearDamping:.04,angularDamping:.55,collisionFilterGroup:2,collisionFilterMask:1|4});chassis.addShape(new CANNON.Box(new CANNON.Vec3(.98,.36,2.20)),new CANNON.Vec3(0,.16,0));chassis.position.set(0,2.2,0);chassis.allowSleep=false;
  const vehicle=new CANNON.RaycastVehicle({chassisBody:chassis,indexRightAxis:0,indexUpAxis:1,indexForwardAxis:2});
  const options={radius:.39,directionLocal:new CANNON.Vec3(0,-1,0),suspensionStiffness:34,suspensionRestLength:.32,frictionSlip:2.8,dampingRelaxation:3.0,dampingCompression:4.2,maxSuspensionForce:24000,rollInfluence:.025,axleLocal:new CANNON.Vec3(-1,0,0),chassisConnectionPointLocal:new CANNON.Vec3(),maxSuspensionTravel:.24,customSlidingRotationalSpeed:-30,useCustomSlidingRotationalSpeed:true};
  [[-.84,-.05,-1.52],[.84,-.05,-1.52],[-.84,-.05,1.52],[.84,-.05,1.52]].forEach(([x,y,z])=>{options.chassisConnectionPointLocal.set(x,y,z);vehicle.addWheel(options)});vehicle.addToWorld(world);
  chassis.addEventListener('collide',event=>{const impact=Math.abs(event.contact?.getImpactVelocityAlongNormal?.()||0);playCrash(impact)});const wheels=vehicle.wheelInfos.map(()=>createWheelVisual()),visual=new THREE.Group(),shadowCanvas=document.createElement('canvas');shadowCanvas.width=shadowCanvas.height=128;const shadowContext=shadowCanvas.getContext('2d'),shadowGradient=shadowContext.createRadialGradient(64,64,5,64,64,62);shadowGradient.addColorStop(0,'rgba(0,0,0,.78)');shadowGradient.addColorStop(.52,'rgba(0,0,0,.42)');shadowGradient.addColorStop(1,'rgba(0,0,0,0)');shadowContext.fillStyle=shadowGradient;shadowContext.fillRect(0,0,128,128);const contactShadow=new THREE.Mesh(new THREE.PlaneGeometry(2.35,4.65),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadowCanvas),transparent:true,opacity:.72,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4}));contactShadow.rotation.x=-Math.PI/2;contactShadow.renderOrder=2;scene.add(visual,contactShadow);state.player={chassis,vehicle,wheels,visual,contactShadow,steer:0,engine:0,wheelSpin:0};setPlayerModel(state.selectedCar);resetPlayer(false)
}
function setPlayerModel(index){if(!state.player||!state.carTemplates[index])return;const config=ASSETS.cars[index];state.player.visual.clear();state.player.visual.add(cloneMaterialSafe(state.carTemplates[index]));state.player.vehicle.wheelInfos.forEach((wheel,i)=>{wheel.chassisConnectionPointLocal.x=(i%2?-1:1)*-config.wheelX;wheel.chassisConnectionPointLocal.z=i<2?-config.wheelZ:config.wheelZ;wheel.radius=config.wheelRadius;state.player.wheels[i].scale.setScalar(config.wheelRadius)});state.selectedCar=index;ui.select.value=String(index);toast(`${config.name} selected`)}
function resetPlayer(show=true){const b=state.player?.chassis;if(!b)return;const cell=state.map?.cellSize||60;let x=3.5,z=18,yaw=0;if(show){const snapX=Math.round(b.position.x/cell)*cell,snapZ=Math.round(b.position.z/cell)*cell;if(Math.abs(b.position.x-snapX)<=Math.abs(b.position.z-snapZ)){x=snapX+3.5;z=b.position.z;yaw=0}else{x=b.position.x;z=snapZ+3.5;yaw=Math.PI/2}}b.position.set(x,state.roadY+.78,z);b.quaternion.setFromEuler(0,yaw,0);b.velocity.setZero();b.angularVelocity.setZero();b.force.setZero();b.torque.setZero();state.player.steer=0;state.player.engine=0;state.player.wheelSpin=0;if(show)toast('Car reset to nearest road')}
function teleportPlayer(x,z,yaw=0){const b=state.player?.chassis;if(!b||!state.map)return false;b.position.set(x,state.roadY+.78,z);b.quaternion.setFromEuler(0,yaw,0);b.velocity.setZero();b.angularVelocity.setZero();b.force.setZero();b.torque.setZero();state.player.steer=0;state.player.engine=0;state.player.wheelSpin=0;state.map.update(x,z,performance.now()/1000);toast('Teleported to road');return true}
globalThis.cornerRoad=()=>teleportPlayer(3.5,18,0);
function updatePlayerControls(delta){
  const p=state.player;if(!p)return;
  const forward=state.keys.has('KeyW')||state.keys.has('ArrowUp'),reverse=state.keys.has('KeyS')||state.keys.has('ArrowDown'),left=state.keys.has('KeyA')||state.keys.has('ArrowLeft'),right=state.keys.has('KeyD')||state.keys.has('ArrowRight'),handbrake=state.keys.has('Space');
  const vx=p.chassis.velocity.x,vz=p.chassis.velocity.z,speed=Math.hypot(vx,vz);
  const inverse=p.chassis.quaternion.conjugate(new CANNON.Quaternion()),local=inverse.vmult(p.chassis.velocity);

  // Speed-sensitive steering (cannon-es: + is left, - is right)
  const steerLimit=THREE.MathUtils.lerp(.56,.22,Math.min(speed/55,1)),steerInput=(left?1:0)-(right?1:0);
  p.steer=THREE.MathUtils.damp(p.steer,steerInput*steerLimit,16,delta);
  p.vehicle.setSteeringValue(p.steer,0);p.vehicle.setSteeringValue(p.steer,1);

  // Smooth AWD torque curve up to ~240 km/h (no sudden speed cutoff!)
  const brakingForward=reverse&&local.z<-1.0,brakingReverse=forward&&local.z>1.0;
  let targetEngine=0;
  if(forward&&!brakingReverse){
    const speedRatio=Math.min(speed/68,1);
    targetEngine=4200*(1-.58*speedRatio*speedRatio);
  }else if(reverse&&!brakingForward){
    const revRatio=Math.min(speed/20,1);
    targetEngine=-2200*(1-revRatio);
  }
  p.engine=THREE.MathUtils.damp(p.engine,targetEngine,10,delta);
  // 40/60 AWD split (like BMW M5 xDrive) for smooth launch & traction
  p.vehicle.applyEngineForce(p.engine*.4,0);p.vehicle.applyEngineForce(p.engine*.4,1);
  p.vehicle.applyEngineForce(p.engine*.6,2);p.vehicle.applyEngineForce(p.engine*.6,3);

  // Smooth braking & natural coasting
  const serviceBrake=brakingForward||brakingReverse?95:0;
  const coastBrake=!forward&&!reverse?Math.min(8,2.5+speed*.08):0;
  const brake=handbrake?140:serviceBrake||coastBrake;
  for(let i=0;i<4;i++){
    p.vehicle.setBrake(handbrake&&i<2?12:i>1?brake:brake*.75,i);
    p.vehicle.wheelInfos[i].frictionSlip=handbrake&&i>1?1.15:2.8;
  }

  // Smooth aerodynamic drag + lateral stability + downforce
  if(speed>.05){
    const dragFactor=-.65*speed;
    p.chassis.applyForce(new CANNON.Vec3(vx*dragFactor,0,vz*dragFactor),new CANNON.Vec3());
  }
  p.chassis.applyLocalForce(new CANNON.Vec3(-local.x*(handbrake?180:520),0,0),new CANNON.Vec3());
  p.chassis.applyForce(new CANNON.Vec3(0,-Math.min(speed*speed*2.2,4500),0),new CANNON.Vec3());
  if(p.vehicle.wheelInfos.some(w=>w.isInContact)){
    const up=p.chassis.quaternion.vmult(new CANNON.Vec3(0,1,0));
    p.chassis.torque.x+=up.z*2200-p.chassis.angularVelocity.x*850;
    p.chassis.torque.z-=up.x*2200+p.chassis.angularVelocity.z*850;
  }
}
function syncPlayerVisual(delta){
  const p=state.player,radius=ASSETS.cars[state.selectedCar].wheelRadius;
  const pos=p.chassis.interpolatedPosition,quat=p.chassis.interpolatedQuaternion;
  p.visual.position.set(pos.x,pos.y,pos.z);p.visual.quaternion.set(quat.x,quat.y,quat.z,quat.w);
  const contacts=p.vehicle.wheelInfos.filter(w=>w.isInContact).map(w=>w.raycastResult.hitPointWorld.y),groundY=contacts.length?Math.max(...contacts):state.roadY;
  p.contactShadow.position.set(pos.x,groundY+.035,pos.z);
  const inverse=p.chassis.quaternion.conjugate(new CANNON.Quaternion()),local=inverse.vmult(p.chassis.velocity);
  p.wheelSpin-=local.z/radius*delta;
  const chassisQ=new THREE.Quaternion(quat.x,quat.y,quat.z,quat.w),up=new THREE.Vector3(0,1,0),axle=new THREE.Vector3(1,0,0);
  const wheelOffset=new THREE.Vector3();
  for(let i=0;i<4;i++){
    const w=p.vehicle.wheelInfos[i],cp=w.chassisConnectionPointLocal,len=w.suspensionLength??w.suspensionRestLength;
    wheelOffset.set(cp.x,cp.y-len,cp.z).applyQuaternion(chassisQ);
    p.wheels[i].position.set(pos.x+wheelOffset.x,pos.y+wheelOffset.y,pos.z+wheelOffset.z);
    const steerQ=new THREE.Quaternion().setFromAxisAngle(up,i<2?w.steering:0),spinQ=new THREE.Quaternion().setFromAxisAngle(axle,p.wheelSpin);
    p.wheels[i].quaternion.copy(chassisQ).multiply(steerQ).multiply(spinQ);
  }
}

const CAM_MODES=[
  {name:'Forza Chase',offset:[0,1.72,4.85],look:[0,.82,-2.4],fov:56},
  {name:'Hood Cam',offset:[0,1.18,-.55],look:[0,.95,-12],fov:62},
  {name:'Far Chase',offset:[0,2.35,6.6],look:[0,.75,-1.5],fov:54}
];
function updateCamera(delta){
  const b=state.player.chassis,ip=b.interpolatedPosition,iq=b.interpolatedQuaternion;
  const pos=new THREE.Vector3(ip.x,ip.y,ip.z),q=new THREE.Quaternion(iq.x,iq.y,iq.z,iq.w);
  const euler=new THREE.Euler().setFromQuaternion(q,'YXZ'),flatQ=new THREE.Quaternion().setFromEuler(new THREE.Euler(0,euler.y,0));
  const speed=Math.hypot(b.velocity.x,b.velocity.z),mode=CAM_MODES[state.camMode]||CAM_MODES[0];
  const desired=new THREE.Vector3(mode.offset[0],mode.offset[1]+Math.min(speed*.005,.22),mode.offset[2]+Math.min(speed*.012,.65)).applyQuaternion(state.camMode===1?q:flatQ).add(pos);
  const look=new THREE.Vector3(mode.look[0],mode.look[1],mode.look[2]-Math.min(speed*.015,.8)).applyQuaternion(state.camMode===1?q:flatQ).add(pos);
  if(state.camMode!==1){
    cameraRayResult.reset();
    const from=new CANNON.Vec3(look.x,look.y,look.z),to=new CANNON.Vec3(desired.x,desired.y,desired.z);
    if(world.raycastClosest(from,to,{collisionFilterMask:1,skipBackfaces:true},cameraRayResult)){
      desired.set(cameraRayResult.hitPointWorld.x,cameraRayResult.hitPointWorld.y,cameraRayResult.hitPointWorld.z);
      desired.x+=cameraRayResult.hitNormalWorld.x*.35;desired.y+=cameraRayResult.hitNormalWorld.y*.35;desired.z+=cameraRayResult.hitNormalWorld.z*.35;
    }
  }
  const camLerp=state.camMode===1?1:1-Math.exp(-16*delta),lookLerp=state.camMode===1?1:1-Math.exp(-20*delta);
  camera.position.lerp(desired,camLerp);
  state.cameraLook.lerp(look,lookLerp);
  camera.lookAt(state.cameraLook);
  camera.fov=THREE.MathUtils.damp(camera.fov,mode.fov+Math.min(speed*.18,12),7,delta);
  camera.updateProjectionMatrix();
}
function updateHud(){
  const b=state.player.chassis,kph=Math.round(Math.hypot(b.velocity.x,b.velocity.z)*3.6),inverse=b.quaternion.conjugate(new CANNON.Quaternion()),local=inverse.vmult(b.velocity);
  ui.speed.textContent=String(Math.min(kph,999));
  ui.speedRing.style.setProperty('--speed-angle',`${Math.min(kph/240,1)*300}deg`);
  let gear='N';
  if(kph>=2){
    if(local.z>.8)gear='R';
    else gear=kph<35?'1':kph<70?'2':kph<115?'3':kph<160?'4':kph<205?'5':'6';
  }
  ui.gear.textContent=gear;
}
const FIXED_DT=1/60;
world.addEventListener('preStep',()=>{if(state.ready)updatePlayerControls(FIXED_DT)});
function animate(now){
  requestAnimationFrame(animate);
  const delta=Math.min((now-state.lastTime)/1000,.05);state.lastTime=now;
  if(!state.ready)return;
  const p=state.player.chassis.position;
  state.map.update(p.x,p.z,now/1000);
  world.step(FIXED_DT,delta,6);
  if(p.y<state.roadY-1)resetPlayer(false);
  syncPlayerVisual(delta);updateCamera(delta);updateHud();updateAudio();
  skyDome.position.set(p.x,0,p.z);
  if(state.gfx!=='low'){sun.position.set(p.x+sunDir.x*90,sunDir.y*90,p.z+sunDir.z*90);sun.target.position.set(p.x,0,p.z);sun.target.updateMatrixWorld()}
  if(state.gfx!=='low'&&composer)composer.render();else renderer.render(scene,camera);
}
function bindEvents(){
  const blocked=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);
  addEventListener('keydown',e=>{
    if(blocked.has(e.code))e.preventDefault();
    if(!audio.ready)ensureAudio();
    state.keys.add(e.code);
    if(e.code==='KeyR'&&!e.repeat)resetPlayer();
    if(e.code==='KeyH'&&!e.repeat)setHorn(true);
    if(e.code==='KeyC'&&!e.repeat){state.camMode=(state.camMode+1)%CAM_MODES.length;toast(`Camera: ${CAM_MODES[state.camMode].name}`)}
  });
  addEventListener('keyup',e=>{state.keys.delete(e.code);if(e.code==='KeyH')setHorn(false)});
  addEventListener('blur',()=>{state.keys.clear();setHorn(false);document.querySelectorAll('.drive-key').forEach(button=>button.classList.remove('active'))});
  document.querySelectorAll('.drive-key').forEach(button=>{const code=button.dataset.code,release=()=>{state.keys.delete(code);button.classList.remove('active')};button.addEventListener('pointerdown',event=>{event.preventDefault();if(!audio.ready)ensureAudio();button.setPointerCapture(event.pointerId);state.keys.add(code);button.classList.add('active')});button.addEventListener('pointerup',release);button.addEventListener('pointercancel',release);button.addEventListener('lostpointercapture',release);button.addEventListener('contextmenu',event=>event.preventDefault())});
  addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();applyGraphicsPreset(state.gfx)});
  ui.select.addEventListener('change',()=>setPlayerModel(Number(ui.select.value)));
  ui.reset.addEventListener('click',()=>resetPlayer());
  ui.sound.addEventListener('click',toggleAudio);
  if(ui.gfx)ui.gfx.addEventListener('click',()=>{const next=GFX_ORDER[(GFX_ORDER.indexOf(state.gfx)+1)%GFX_ORDER.length];applyGraphicsPreset(next);toast(`Graphics: ${next.toUpperCase()}`)});
  if(ui.cam)ui.cam.addEventListener('click',()=>{state.camMode=(state.camMode+1)%CAM_MODES.length;toast(`Camera: ${CAM_MODES[state.camMode].name}`)});
  if(ui.horn){ui.horn.addEventListener('pointerdown',e=>{e.preventDefault();setHorn(true)});const off=()=>setHorn(false);ui.horn.addEventListener('pointerup',off);ui.horn.addEventListener('pointercancel',off);ui.horn.addEventListener('pointerleave',off)}
  ui.help.addEventListener('click',()=>ui.controls.classList.toggle('open'));
  ui.closeHelp.addEventListener('click',()=>ui.controls.classList.remove('open'));
}
async function init(){bindEvents();applyGraphicsPreset((navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4)?'low':'medium');try{initMap();await loadCars();setLoading(93,'Starting engines','Tuning suspension…');createPlayer();state.cameraLook.copy(state.player.chassis.position);state.ready=true;setLoading(100,'Ready','Drive safe. Or don’t.');setTimeout(()=>ui.loading.classList.add('hidden'),450)}catch(error){console.error(error);ui.loadingTitle.textContent='Could not start the game';ui.detail.textContent='Run this folder through XAMPP/localhost and check the browser console.';ui.progress.style.background='#ff6b6b'}}
requestAnimationFrame(animate);init();
