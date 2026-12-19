import geo from './counties.geo.json';
type Pt=number[];
export const isInset=(id:string)=>['kinmen','penghu','lienchiang'].includes(id);
const insetCenters:Record<string,[number,number]>={lienchiang:[90,170],kinmen:[90,306],penghu:[90,442]};
export const project=(p:Pt):[number,number]=>[200+(p[0]-120)*169,58+(25.36-p[1])*185];
export const shapes=geo.features.map(f=>{
 const coords=f.geometry.coordinates;const id=f.properties.id;
 let transform=project;
 if(isInset(id)){
  const pts=coords.flat(2),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),lo=Math.min(...xs),hi=Math.max(...xs),bot=Math.min(...ys),top=Math.max(...ys),cx=(hi+lo)/2,cy=(top+bot)/2;
  const scale=Math.min(87/Math.max(.001,hi-lo),67/Math.max(.001,top-bot));const [tx,ty]=insetCenters[id];
  transform=(p:Pt)=>[tx+(p[0]-cx)*scale,ty-(p[1]-cy)*scale];
 }
 const path=coords.map(poly=>poly.map(ring=>ring.map((p,i)=>{const [x,y]=transform(p);return (i===0?'M':'L')+x.toFixed(2)+','+y.toFixed(2)}).join('')+'Z').join('')).join('');
 return {...f.properties,path};
});
// Manually chosen label anchor points for map legibility. City labels outside the
// shape use a leader line; island groups are rendered at separate inset scales.
export const labels:Record<string,{p:Pt;offset?:[number,number]}> = {
 'keelung':{p:[121.73,25.13],offset:[61,-10]},'taipei':{p:[121.55,25.07],offset:[-65,-31]},'new-taipei':{p:[121.61,24.89],offset:[73,12]},
 'taoyuan':{p:[121.22,24.97],offset:[-40,-9]},'hsinchu-city':{p:[120.95,24.79],offset:[-63,-8]},'hsinchu':{p:[121.14,24.69],offset:[13,0]},'miaoli':{p:[120.89,24.49],offset:[-7,0]},
 'taichung':{p:[120.88,24.25]},'changhua':{p:[120.44,24.03],offset:[-18,0]},'nantou':{p:[120.91,23.92]},'yunlin':{p:[120.34,23.71],offset:[-12,-7]},
 'chiayi-city':{p:[120.45,23.48],offset:[-77,-3]},'chiayi':{p:[120.59,23.48],offset:[10,20]},'tainan':{p:[120.25,23.16]},'kaohsiung':{p:[120.53,22.98],offset:[16,-5]},
 'pingtung':{p:[120.65,22.5],offset:[0,15]},'yilan':{p:[121.63,24.64]},'hualien':{p:[121.34,23.75]},'taitung':{p:[121.04,22.85]}
};

// Shared topology retains exact borders while avoiding duplicated GeoJSON rings.
// Decode only on first use; subsequent pan/zoom never reparses coordinates.
import townshipTopology from './township-shapes.json';
type MapShape={id:string;path:string;center:[number,number]};
let townshipGeometry:{towns:MapShape[];counties:MapShape[]}|undefined;
export function getTownshipShapes(){
 if(townshipGeometry)return townshipGeometry;
 const arcs=townshipTopology.arcs.map(a=>{let x=0,y=0;return a.map(p=>{x+=p[0];y+=p[1];return [x/100000,y/100000]})});
 const insets=townshipTopology.insets as Record<string,number[]>;
 const transform=(id:string,p:Pt):[number,number]=>{
  if(!insets[id])return project(p);
  const [cx,cy,k]=insets[id],[ox,oy]=insetCenters[id];return [ox+(p[0]-cx)*k,oy-(p[1]-cy)*k];
 };
 const build=(g:typeof townshipTopology.towns[number]):MapShape=>{
  const path=g.polygons.map(poly=>poly.map(ring=>{
   const points=ring.flatMap((i,n)=>{const a=i<0?[...arcs[~i]].reverse():arcs[i];return n?a.slice(1):a});
   return points.map((p,k)=>{const [x,y]=transform(g.parent,p);return (k?'L':'M')+x.toFixed(2)+','+y.toFixed(2)}).join('')+'Z'
  }).join('')).join('');
  return {id:g.id,path,center:g.center as [number,number]};
 };
 townshipGeometry={towns:townshipTopology.towns.map(build),counties:townshipTopology.counties.map(build)};
 return townshipGeometry;
}
export function countyCenter(id:string):[number,number]{
 return insetCenters[id]??project(labels[id]?.p??[121,24]);
}
