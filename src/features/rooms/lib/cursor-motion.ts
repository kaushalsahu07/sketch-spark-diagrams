export type Position={x:number;y:number};

export function cursorInterval(editors:number,dragging:boolean,speed:number){
  if(editors<2) return Infinity;
  // Preserve the existing preview cadence for shape transforms and drawing.
  if(dragging) return Math.ceil(1000*Math.min(3,Math.max(1,editors/4))/6);
  const fast=speed>=650;
  const base=fast?120:150;
  return Math.min(fast?252:300,Math.ceil(base*Math.max(1,editors/3)));
}

export function distance(a:Position,b:Position,zoom:number){
  return Math.hypot(b.x-a.x,b.y-a.y)*zoom;
}

// Estimate speed over a short sampling window. Measuring from the last
// network send can misclassify a slow move arriving just after a flush.
export class MotionSpeed {
  private sample?:Position;
  private time=0;
  value=0;

  observe(point:Position,zoom:number,now:number){
    const elapsed=now-this.time;
    if(!this.sample || elapsed>250) this.value=0;
    else if(elapsed<40) return;
    else this.value=.35*this.value+.65*distance(this.sample,point,zoom)*1000/elapsed;
    this.sample=point;
    this.time=now;
  }
}

export function interpolate(from:Position,to:Position,fraction:number){
  const t=Math.min(1,Math.max(0,fraction));
  return {x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t};
}

// Blend the current velocity into each new segment, then coast until the
// next sample is due. Only the tail slows down if no more samples arrive.
export class CursorGlide {
  private from:Position;
  private target:Position;
  private confirmed:Position;
  private started=0;
  private duration=0;
  private interval=100;
  private continuous=false;
  private previousStep?:Position & {ms:number};
  private tail=0;
  private initialSpeed=0;
  private cruise=0;

  constructor(position:Position){
    this.from=this.target=this.confirmed=position;
  }

  private get endsAt(){return this.started+this.duration+this.tail;}

  private progress(now:number){
    return Math.max(0,(now-this.started)/this.duration);
  }

  private speed(t:number){
    if(t<.25) return this.initialSpeed+(this.cruise-this.initialSpeed)*t/.25;
    // Stretch only the end of a free move when the next packet is late.
    // The curve and its slope match the constant-speed segment at 80%.
    if(this.tail && t>=.8) return this.cruise/(1+(t-.8)/.12)**2;
    if(t<.84) return this.cruise;
    return this.cruise*(1-t)/.16;
  }

  sample(now:number){
    if(!this.duration || now>=this.endsAt){
      // A dropped final packet must never leave a pointer at a predicted position.
      if(this.target===this.confirmed) return this.target;
      return interpolate(this.target,this.confirmed,(now-this.endsAt)/90);
    }
    // Integrate the two short velocity ramps and constant-speed middle.
    const t=this.progress(now);
    const fraction=t<.25 ? t*(this.initialSpeed+this.speed(t))/2
      : this.tail && t>=.8 ? 1-.12*this.cruise/(1+(t-.8)/.12)
      : t<.84 ? .125*this.initialSpeed+(t-.125)*this.cruise
      : 1-(1-t)*this.speed(t)/2;
    return interpolate(this.from,this.target,fraction);
  }

  retarget(point:Position,now:number,reducedMotion=false,glideMs?:number,zoom=1){
    const elapsed=now-this.started;
    const current=this.sample(now);
    let target=point;
    const previous=this.previousStep;
    this.previousStep=undefined;
    if(glideMs && !reducedMotion && elapsed>=50 && elapsed<=Math.max(450,glideMs*1.6)){
      const vx=point.x-this.confirmed.x,vy=point.y-this.confirmed.y;
      const length=Math.hypot(vx,vy);
      // Extend the forecast only after two similar, widely spaced steps.
      // Turns, bursts and speed changes fall back to the short lead.
      const previousLength=previous?Math.hypot(previous.x,previous.y):0;
      const steady=previous && elapsed>=200 && previous.ms>=200 &&
        Math.abs(previous.ms-elapsed)<=elapsed*.2 &&
        Math.hypot(vx-previous.x,vy-previous.y)<length*.3;
      this.previousStep={x:vx,y:vy,ms:elapsed};
      // Average step lengths so network jitter doesn't amplify speed changes.
      const forecast=steady ? .65*(previousLength+length)/2 : length*Math.min(glideMs-95,65)/elapsed;
      const lead=length ? Math.min(forecast,(steady?72:20)/zoom)/length : 0;
      if(lead>0) target={x:point.x+vx*lead,y:point.y+vy*lead};
    }
    this.confirmed=point;
    const dx=target.x-current.x,dy=target.y-current.y;
    const lengthSquared=dx*dx+dy*dy;
    const velocity=this.duration && now<this.endsAt?this.speed(this.progress(now))/this.duration:0;
    // Ignore bursts and idle periods when estimating the next packet time.
    if(glideMs){
      // A slow round trip limits the sender to fewer samples than requested.
      // Adapt to actual arrivals, ignoring long gaps and isolated outliers.
      const previous=this.continuous?this.interval:glideMs;
      const observed=elapsed>0 && elapsed<550?Math.min(320,elapsed):glideMs;
      // Keep the constant-speed portion running until the expected arrival.
      this.interval=Math.max(glideMs,(previous+observed)/2);
    }
    else if(glideMs===0) this.interval=85;
    else if(elapsed>45 && elapsed<550) this.interval=.6*this.interval+.4*elapsed;
    else if(elapsed>=550) this.interval=100;
    this.continuous=!!glideMs;
    this.duration=reducedMotion||!lengthSquared?0:this.interval*1.22;
    this.tail=this.continuous && this.duration?320:0;
    const dot=dx*(this.target.x-this.from.x)+dy*(this.target.y-this.from.y);
    this.initialSpeed=lengthSquared?Math.max(0,Math.min(2,velocity*this.duration*dot/lengthSquared)):0;
    this.cruise=(1-.125*this.initialSpeed)/.795;
    this.from=current;
    this.target=target;
    this.started=now;
  }

  moving(now:number){return now<this.endsAt+(this.target===this.confirmed?0:90);}
}

export function peerColor(client:string){
  let hash=0;
  for(const c of client) hash=(hash*31+c.charCodeAt(0))>>>0;
  return "hsl("+(hash%360)+" 75% 34%)";
}
