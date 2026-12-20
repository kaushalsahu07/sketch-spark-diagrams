import { PDFDocument, PageSizes, rgb } from "pdf-lib";

export async function diagramPDF(png:string | Uint8Array, name:string, dark=false) {
  const doc=await PDFDocument.create();
  doc.setTitle(name);
  doc.setCreator("SketchSpark");
  const image=await doc.embedPng(png);
  const [short,long]=PageSizes.A4;
  const [width,height]=image.width > image.height ? [long,short] : [short,long];
  const page=doc.addPage([width,height]);
  if (dark) page.drawRectangle({x:0,y:0,width,height,color:rgb(17/255,24/255,39/255)});
  const size=image.scaleToFit(width-40,height-40);
  page.drawImage(image,{...size,x:(width-size.width)/2,y:(height-size.height)/2});
  return doc.save();
}
