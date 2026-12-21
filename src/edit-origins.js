// One edit layer owns these origins until its player is canceled or completes.
export function ownEditOrigins(elements){
 const saved=[...elements].map(element=>[element,element.style.transformOrigin]);
 for(const[element]of saved)element.style.transformOrigin='center';
 let active=true;
 return()=>{if(!active)return;active=false;for(const[element,value]of saved)element.style.transformOrigin=value};
}
