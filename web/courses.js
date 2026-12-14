import {extraCourses} from './course-catalog.js';

function svgNode(tag,attributes){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  return node;
}

function routeMap({name,route}){
  const svg=svgNode('svg',{viewBox:'0 0 108 108',role:'img','aria-label':name+' route and start direction'});
  // Join the midpoints of adjoining cells, rounding bends through their centers.
  const points=route.map(cell=>[12+12*(cell%8),12+12*Math.floor(cell/8)]);
  const [x,y]=points[0],[nx,ny]=points[1];
  let d='M'+[(x+nx)/2,(y+ny)/2];
  for(let i=1;i<=points.length;i++){
    const [a,b]=points[i%points.length],[c,e]=points[(i+1)%points.length];
    d+='Q'+[a,b,(a+c)/2,(b+e)/2];
  }
  svg.append(
    svgNode('path',{d:d+'Z',stroke:'currentColor','stroke-width':9}),
    svgNode('path',{d:d+'Z',stroke:'#202945','stroke-width':5})
  );
  const angle=Math.atan2(ny-y,nx-x)*180/Math.PI;
  const start=svgNode('g',{transform:'translate('+x+' '+y+') rotate('+angle+')'});
  start.append(
    svgNode('rect',{x:-4,y:-6,width:5,height:12,fill:'white'}),
    svgNode('path',{d:'M-3 -6v12 M0 -3v9',stroke:'#10142a','stroke-width':2.5,'stroke-dasharray':'3 3','stroke-linecap':'butt'}),
    svgNode('path',{d:'M3 -7L14 0 3 7Z',fill:'#ff794d',stroke:'#10142a','stroke-width':1.5})
  );
  svg.append(start);
  return svg;
}

export function coursePreview(){
  const element=document.createElement('figure'),caption=document.createElement('figcaption');
  const count=document.createElement('strong');
  element.className='course-preview';
  element.setAttribute('aria-live','polite');
  element.hidden=true;
  let current;
  function update(circuit,overrides=[]){
    const course=extraCourses.find(c=>c.id===circuit);
    element.hidden=!course;
    if(!course)return;
    if(course!==current){
      current=course;
      const hills=course.hills+(course.hills===1?' hill':' hills');
      const pickups=course.pickups+(course.pickups===1?' pickup':' pickups');
      caption.replaceChildren(count,hills+' · '+pickups);
      element.replaceChildren(routeMap(course),caption);
    }
    const laps=overrides.find(([id])=>id===circuit)?.[1]??course.laps;
    count.textContent=laps+(laps===1?' lap':' laps');
  }
  return {element,update};
}
