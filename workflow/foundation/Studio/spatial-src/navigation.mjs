import {sizeBounds} from "./engine/depth-mapping.mjs";

export const eyeHeight=1.64;
const radius=.29,headClearance=.19;
const headroom=2.4;
const bound=(value,min,max)=>Math.min(max,Math.max(min,value));

export function passageFor(span,width){
  const end=span*.72+2,half=[width/2,headroom/2,end+.6];
  return {
    width,headroom,start:[0,eyeHeight,end],end:[0,eyeHeight,-end],
    zone:{id:"walkway",kind:"Void",position:[0,0,0],rotation:[0,0,0],scale:half.map(n=>n*2),half,
      visual:"walkway",trace:[{id:"circulation",feature:"walkway",priority:"hard constraint",amount:width}]},
  };
}

export function navigationBounds(geometry,passage){
  const solids=geometry.elements.map(element=>{
    const half=sizeBounds(element);
    return {min:element.position.map((value,i)=>value-half[i]),max:element.position.map((value,i)=>value+half[i])};
  });
  return {solids,edge:Math.max(Math.abs(passage.start[2])+2,12),ceiling:Math.max(9,geometry.summary.top+2.5)};
}

export function clearAt([x,y,z],world){
  return !world.solids.some(({min,max})=>{
    if(y-eyeHeight>=max[1]||y+headClearance<=min[1]) return false;
    const nearX=bound(x,min[0],max[0]),nearZ=bound(z,min[2],max[2]);
    return (x-nearX)**2+(z-nearZ)**2<radius**2;
  });
}

export function moveThrough(position,offset,world){
  const next=[...position],limits=[[-world.edge,world.edge],[eyeHeight,world.ceiling],[-world.edge,world.edge]];
  const steps=Math.max(1,Math.ceil(Math.hypot(...offset)/.12));
  for(let repeat=0;repeat<steps;repeat++)for(let i=0;i<3;i++){
    const original=next[i];
    next[i]=bound(original+offset[i]/steps,...limits[i]);
    if(!clearAt(next,world)) next[i]=original;
  }
  return next;
}

export function checkPassage(passage,world){
  const [x,y,start]=passage.start,stop=passage.end[2],samples=Math.ceil((start-stop)/.15);
  return Array.from({length:samples+1},(_,i)=>[x,y,start+(stop-start)*i/samples]).every(point=>clearAt(point,world));
}

const keys={KeyW:"forward",ArrowUp:"forward",KeyS:"back",ArrowDown:"back",KeyA:"left",KeyD:"right",
  ArrowLeft:"lookLeft",ArrowRight:"lookRight",KeyE:"up",KeyQ:"down"};

export function walker(canvas,renderer,display){
  let active=false,position,yaw=0,pitch=0,world,passage,flight=false,drag,last=0,timer=0,raf=0;
  const held=new Map();
  const pressed=action=>[...held.values()].includes(action);
  const pose=()=>({position:[...position],yaw,pitch});
  function report(){display(pose());}

  function look(dx,dy){
    yaw-=dx*.0048;
    pitch=bound(pitch-dy*.0048,-1.47,1.47);
    renderer.setWalkPose(pose());
  }

  function step(time){
    if(!active)return;
    const dt=last?Math.min((time-last)/1000,.05):0;
    last=time;
    const x=Number(pressed("right"))-Number(pressed("left"));
    const z=Number(pressed("forward"))-Number(pressed("back"));
    const y=flight?Number(pressed("up"))-Number(pressed("down")):0;
    const rotation=Number(pressed("lookLeft"))-Number(pressed("lookRight"));
    yaw+=rotation*dt*1.65;
    if(x||y||z||rotation){
      const speed=dt*(held.has("ShiftLeft")||held.has("ShiftRight")?4.5:2.55)/Math.max(1,Math.hypot(x,y,z));
      position=moveThrough(position,[(x*Math.cos(yaw)-z*Math.sin(yaw))*speed,y*speed,
        (-x*Math.sin(yaw)-z*Math.cos(yaw))*speed],world);
      renderer.setWalkPose(pose());
      if(time-timer>=110){report();timer=time;}
    }
    raf=requestAnimationFrame(step);
  }

  function reset(){position=[...passage.start];yaw=0;pitch=0;renderer.setWalkPose(pose());report();}
  canvas.addEventListener("keydown",event=>{
    if(!active)return;
    const action=keys[event.code];
    if(action){event.preventDefault();held.set(event.code,action);}
    if(event.code.startsWith("Shift"))held.set(event.code,"fast");
  });
  window.addEventListener("keyup",event=>held.delete(event.code));
  window.addEventListener("blur",()=>held.clear());
  canvas.addEventListener("blur",()=>held.clear());
  canvas.addEventListener("pointerdown",event=>{
    if(!active||event.button!==0)return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId);
    drag=[event.pointerId,event.clientX,event.clientY];
  });
  canvas.addEventListener("pointermove",event=>{
    if(!active||drag?.[0]!==event.pointerId)return;
    look(event.clientX-drag[1],event.clientY-drag[2]);
    drag=[event.pointerId,event.clientX,event.clientY];
  });
  canvas.addEventListener("lostpointercapture",()=>{drag=null;});

  return {
    start(nextPassage,nextWorld){
      if(active)return;
      active=true;passage=nextPassage;world=nextWorld;
      position=[...passage.start];yaw=0;pitch=0;last=0;
      renderer.enterWalk(pose());
      report();
      canvas.focus({preventScroll:true});
      raf=requestAnimationFrame(step);
    },
    stop(){
      if(!active)return;
      active=false;held.clear();drag=null;cancelAnimationFrame(raf);
      renderer.exitWalk();
    },
    update(nextPassage,nextWorld){
      passage=nextPassage;world=nextWorld;
      if(active&&(!clearAt(position,world)||Math.abs(position[0])>world.edge||Math.abs(position[2])>world.edge)) reset();
    },
    reset,
    setFlight(enabled){
      flight=enabled;
      if(!enabled&&active&&position[1]>eyeHeight){
        const ground=[position[0],eyeHeight,position[2]];
        if(clearAt(ground,world)){position=ground;renderer.setWalkPose(pose());report();}
        else reset();
      }
    },
    hold(key,action){if(active)held.set(key,action);},
    release(key){held.delete(key);},
    pose(){return active?pose():null;},
  };
}
