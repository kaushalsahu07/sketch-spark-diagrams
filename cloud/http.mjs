import {Buffer} from "node:buffer";

// Adapt the existing room and AI handlers to Workers without a second protocol.
export async function handle(handler,path,origin,user,bytes,expires){
  const req={
    method:"POST",url:path,headers:{origin,"content-type":"application/json"},
    socket:{remoteAddress:user},
    async *[Symbol.asyncIterator](){yield Buffer.from(bytes);}
  };
  let status,headers,response,controller,ping,expiry,closed=false;
  const listeners={};
  const finish=()=>{
    if(closed) return;
    closed=true;
    clearInterval(ping);
    clearTimeout(expiry);
    listeners.close?.();
  };
  const res={
    writeHead(code,values){status=code;headers=values;},
    on(event,callback){listeners[event]=callback;},
    get writableLength(){return controller?Math.max(0,65536-controller.desiredSize):0;},
    get writableNeedDrain(){return controller && controller.desiredSize<=0;},
    write(chunk){
      if(closed) return false;
      if(!controller){
        const stream=new ReadableStream({
          start(c){controller=c;},
          pull(){listeners.drain?.();},
          cancel:finish
        },{highWaterMark:65536,size:b=>b.byteLength});
        response=new Response(stream,{status,headers});
        ping=setInterval(()=>{if(!res.writableNeedDrain)res.write('{"type":"ping"}\n');},12000);
        expiry=setTimeout(()=>res.end(),Math.max(0,Math.min(3600000,expires-Date.now())));
      }
      controller.enqueue(new TextEncoder().encode(chunk));
      return !res.writableNeedDrain;
    },
    end(body){
      if(closed) return;
      if(controller){
        if(body)res.write(body);
        controller.close();
        finish();
      }else response=new Response(body??null,{status,headers});
    },
    destroy(){res.end();}
  };
  await handler(req,res,()=>{throw new Error("Unknown endpoint");});
  return response;
}
