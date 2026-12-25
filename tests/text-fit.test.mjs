import {test} from "node:test";
import assert from "node:assert/strict";
import {setEnv, Textbox, IText} from "fabric";
import { readProject } from "../src/shared/validation/project.ts";
import { createObjects } from "../src/features/editor/lib/rendering.ts";

// Fabric measures glyphs at 400px and scales to the chosen font size.
const context={measureText:text=>({width:200*text.length})};
setEnv({document:{createElement:()=>({getContext:()=>context})},window:{devicePixelRatio:1}});
const restore=box=>createObjects(readProject({objects:[box.toObject()]}),false)[0];

test("default short text fits its content while retaining its aligned position",()=>{
  for(const textAlign of ["left","center","right"]) {
    const original=new Textbox("kasushak",{width:200,fontSize:22,textAlign,left:10,top:20,angle:17});
    const fitted=restore(original);
    assert.ok(fitted instanceof IText && !(fitted instanceof Textbox));
    assert.ok(fitted.width<100);
    assert.ok(fitted.getPointByOrigin(textAlign,"top").distanceFrom(original.getPointByOrigin(textAlign,"top"))<.01);
    fitted.set("text","Hi");
    assert.ok(restore(fitted).width<40);
  }
});

test("custom widths and wrapped paragraphs keep their line layout",()=>{
  for(const box of [new Textbox("Short",{width:250}),new Textbox("A long line that must wrap",{width:200})]) {
    const restored=restore(box);
    assert.equal(restored.width,box.width);
    assert.deepEqual(restored.textLines,box.textLines);
  }
});
